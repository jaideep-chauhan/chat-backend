import { Timestamp, type DocumentData } from "firebase-admin/firestore";
import { firestore } from "../firebase/client.js";
import { HttpError } from "../httpError.js";
import type { LastSeen, Message, ReadReceipt } from "../types.js";
import { assertMember, getChat } from "./chatService.js";

let lastCreatedAtMs = 0;

function nextCreatedAt(): Timestamp {
  const now = Date.now();
  // Bump 1ms on collision so same-millisecond sends stay in send order.
  lastCreatedAtMs = now > lastCreatedAtMs ? now : lastCreatedAtMs + 1;
  return Timestamp.fromMillis(lastCreatedAtMs);
}

function messages(chatId: string) {
  return firestore().collection("chats").doc(chatId).collection("messages");
}

function mapMessage(chatId: string, messageId: string, data: DocumentData): Message {
  const createdAt = data.createdAt;
  if (!(createdAt instanceof Timestamp)) {
    throw new HttpError(500, "Stored message is missing createdAt");
  }
  if (typeof data.senderId !== "string") {
    throw new HttpError(500, "Stored message is missing senderId");
  }

  const deleted = data.deleted === true;
  return {
    messageId,
    chatId,
    senderId: data.senderId,
    text: deleted || typeof data.text !== "string" ? null : data.text,
    createdAt: createdAt.toDate().toISOString(),
    editedAt: data.editedAt instanceof Timestamp ? data.editedAt.toDate().toISOString() : null,
    deleted,
  };
}

async function requireMessage(chatId: string, messageId: string) {
  const snapshot = await messages(chatId).doc(messageId).get();
  if (!snapshot.exists) {
    throw new HttpError(404, "Message not found");
  }
  const data = snapshot.data();
  if (!data) {
    throw new HttpError(404, "Message not found");
  }
  return { snapshot, data };
}

export async function sendMessage(chatId: string, senderId: string, text: string): Promise<Message> {
  await assertMember(chatId, senderId);
  const createdAt = nextCreatedAt();
  const ref = messages(chatId).doc();
  const stored = { senderId, text, createdAt, editedAt: null, deleted: false };
  await ref.set(stored);
  return mapMessage(chatId, ref.id, stored);
}

export async function listMessages(chatId: string, limit: number): Promise<Message[]> {
  const chat = await getChat(chatId);
  if (!chat) {
    throw new HttpError(404, "Chat not found");
  }

  const snapshot = await messages(chatId).orderBy("createdAt", "desc").limit(limit).get();
  // Latest page, returned oldest-first so clients can render top to bottom.
  return snapshot.docs.reverse().map((doc) => mapMessage(chatId, doc.id, doc.data()));
}

export async function markMessageRead(chatId: string, messageId: string, userId: string): Promise<ReadReceipt> {
  await assertMember(chatId, userId);
  const { snapshot } = await requireMessage(chatId, messageId);
  const readAt = Timestamp.now();
  await snapshot.ref.collection("reads").doc(userId).set({ userId, readAt });
  return {
    chatId,
    messageId,
    userId,
    readAt: readAt.toDate().toISOString(),
  };
}

export async function updateLastSeen(chatId: string, userId: string, messageId: string): Promise<LastSeen> {
  await assertMember(chatId, userId);
  await requireMessage(chatId, messageId);
  const updatedAt = Timestamp.now();
  await firestore().collection("chats").doc(chatId).collection("lastSeen").doc(userId).set({
    userId,
    messageId,
    updatedAt,
  });
  return { chatId, userId, messageId, updatedAt: updatedAt.toDate().toISOString() };
}

export async function editMessage(
  chatId: string,
  messageId: string,
  userId: string,
  text: string,
): Promise<Message> {
  await assertMember(chatId, userId);
  const { snapshot, data } = await requireMessage(chatId, messageId);
  if (data.senderId !== userId) {
    throw new HttpError(403, "Only the sender can edit this message");
  }
  if (data.deleted === true) {
    throw new HttpError(409, "Deleted messages cannot be edited");
  }
  const editedAt = Timestamp.now();
  await snapshot.ref.update({ text, editedAt });
  return mapMessage(chatId, messageId, { ...data, text, editedAt });
}

export async function deleteMessage(chatId: string, messageId: string, userId: string): Promise<Message> {
  await assertMember(chatId, userId);
  const { snapshot, data } = await requireMessage(chatId, messageId);
  if (data.senderId !== userId) {
    throw new HttpError(403, "Only the sender can delete this message");
  }
  if (data.deleted === true) {
    throw new HttpError(409, "Message is already deleted");
  }
  await snapshot.ref.update({ deleted: true, text: null });
  return mapMessage(chatId, messageId, { ...data, deleted: true, text: null });
}
