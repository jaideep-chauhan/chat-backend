import "dotenv/config";
import { randomUUID } from "node:crypto";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

process.env.DATABASE_URL ??= "postgresql://chat:chat@127.0.0.1:5433/chat";
process.env.FIREBASE_PROJECT_ID ??= "chat-backend-local";
process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8088";
process.env.GCLOUD_PROJECT ??= process.env.FIREBASE_PROJECT_ID;

let app: Express;
let shutdown: (() => Promise<void>) | undefined;

beforeAll(async () => {
  const [{ createApp }, { migrate }, life] = await Promise.all([
    import("../src/app.js"),
    import("../src/db/migrate.js"),
    import("../src/shutdown.js"),
  ]);
  app = createApp();
  shutdown = life.shutdown;
  await migrate();
});

beforeEach(async () => {
  const { pool } = await import("../src/db/pool.js");
  await pool().query("TRUNCATE TABLE chat_members, chats, users CASCADE");

  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const response = await fetch(
    `http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`,
    { method: "DELETE" },
  );
  if (!response.ok) {
    throw new Error(`Failed to clear Firestore emulator (${response.status})`);
  }
});

afterAll(async () => {
  await shutdown?.();
});

async function createUsers(...ids: string[]): Promise<void> {
  for (const id of ids) {
    const response = await request(app).post("/user").send({ id, displayName: id });
    expect(response.status).toBe(201);
    expect(response.body.id).toBe(id);
  }
}

async function openDirect(userAId: string, userBId: string): Promise<string> {
  const response = await request(app).post("/chat/create").send({ userAId, userBId });
  expect(response.status).toBe(200);
  return response.body.chatId as string;
}

describe("chat backend", () => {
  it("reports health and rejects unknown routes", async () => {
    const health = await request(app).get("/health");
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ ok: true });

    const missing = await request(app).get("/missing");
    expect(missing.status).toBe(404);

    const badJson = await request(app)
      .post("/chat/create")
      .set("Content-Type", "application/json")
      .send("{");
    expect(badJson.status).toBe(400);
  });

  it("creates users and returns one direct chat for a pair", async () => {
    await createUsers("alice", "bob", "cara");

    const sameUser = await request(app).post("/chat/create").send({ userAId: "alice", userBId: "alice" });
    expect(sameUser.status).toBe(400);

    const missingUser = await request(app).post("/chat/create").send({ userAId: "alice", userBId: "nobody" });
    expect(missingUser.status).toBe(404);

    const [first, second] = await Promise.all([
      request(app).post("/chat/create").send({ userAId: "alice", userBId: "bob" }),
      request(app).post("/chat/create").send({ userAId: "bob", userBId: "alice" }),
    ]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.body.chatId).toBe(second.body.chatId);

    const again = await request(app).post("/chat/create").send({ userAId: "alice", userBId: "bob" });
    expect(again.body.chatId).toBe(first.body.chatId);

    const aliceChats = await request(app).get("/user/alice/chats");
    expect(aliceChats.status).toBe(200);
    expect(aliceChats.body.chats).toHaveLength(1);
    expect(aliceChats.body.chats[0]).toMatchObject({
      chatId: first.body.chatId,
      type: "direct",
      title: null,
      memberIds: ["alice", "bob"],
    });

    const bobChats = await request(app).get("/user/bob/chats");
    expect(bobChats.body.chats.map((chat: { chatId: string }) => chat.chatId)).toEqual([first.body.chatId]);

    const caraChats = await request(app).get("/user/cara/chats");
    expect(caraChats.body.chats).toEqual([]);

    const unknown = await request(app).get("/user/nobody/chats");
    expect(unknown.status).toBe(404);

    const badId = await request(app).get("/user/not a user/chats");
    expect(badId.status).toBe(400);
  });

  it("stores messages in timestamp order and honors limit", async () => {
    await createUsers("alice", "bob", "cara");
    const chatId = await openDirect("alice", "bob");
    const specs = [
      { senderId: "alice", text: "one" },
      { senderId: "bob", text: "two" },
      { senderId: "alice", text: "three" },
    ];

    const ids: string[] = [];
    for (const spec of specs) {
      const sent = await request(app).post(`/chat/${chatId}/message/send`).send(spec);
      expect(sent.status).toBe(201);
      expect(sent.body).toMatchObject({
        chatId,
        senderId: spec.senderId,
        text: spec.text,
        deleted: false,
        editedAt: null,
      });
      ids.push(sent.body.messageId as string);
    }

    const all = await request(app).get(`/chat/${chatId}/messages`);
    expect(all.status).toBe(200);
    expect(all.body.messages.map((message: { text: string }) => message.text)).toEqual(["one", "two", "three"]);
    expect(all.body.messages.map((message: { messageId: string }) => message.messageId)).toEqual(ids);
    for (let index = 1; index < all.body.messages.length; index += 1) {
      expect(all.body.messages[index - 1].createdAt < all.body.messages[index].createdAt).toBe(true);
    }

    const page = await request(app).get(`/chat/${chatId}/messages?limit=2`);
    expect(page.body.messages.map((message: { text: string }) => message.text)).toEqual(["two", "three"]);

    const latest = await request(app).get(`/chat/${chatId}/messages?limit=1`);
    expect(latest.body.messages.map((message: { text: string }) => message.text)).toEqual(["three"]);

    const forbidden = await request(app)
      .post(`/chat/${chatId}/message/send`)
      .send({ senderId: "cara", text: "nope" });
    expect(forbidden.status).toBe(403);

    const blank = await request(app).post(`/chat/${chatId}/message/send`).send({ senderId: "alice", text: "   " });
    expect(blank.status).toBe(400);

    const missingChat = await request(app)
      .post(`/chat/${randomUUID()}/message/send`)
      .send({ senderId: "alice", text: "hi" });
    expect(missingChat.status).toBe(404);

    const badLimit = await request(app).get(`/chat/${chatId}/messages?limit=0`);
    expect(badLimit.status).toBe(400);

    const badChat = await request(app).get("/chat/not-a-uuid/messages");
    expect(badChat.status).toBe(400);

    const emptyChat = await request(app).get(`/chat/${randomUUID()}/messages`);
    expect(emptyChat.status).toBe(404);
  });

  it("records read receipts and last seen per user", async () => {
    await createUsers("alice", "bob", "cara");
    const chatId = await openDirect("alice", "bob");
    const sent = await request(app).post(`/chat/${chatId}/message/send`).send({ senderId: "alice", text: "hello" });
    const messageId = sent.body.messageId as string;

    const read = await request(app).post(`/chat/${chatId}/message/${messageId}/read`).send({ userId: "bob" });
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ chatId, messageId, userId: "bob" });
    expect(new Date(read.body.readAt as string).toISOString()).toBe(read.body.readAt);

    const again = await request(app).post(`/chat/${chatId}/message/${messageId}/read`).send({ userId: "bob" });
    expect(again.status).toBe(200);
    expect(again.body.readAt >= read.body.readAt).toBe(true);

    const outsider = await request(app).post(`/chat/${chatId}/message/${messageId}/read`).send({ userId: "cara" });
    expect(outsider.status).toBe(403);

    const missingMessage = await request(app)
      .post(`/chat/${chatId}/message/doesnotexist123/read`)
      .send({ userId: "alice" });
    expect(missingMessage.status).toBe(404);

    const seen = await request(app).post(`/chat/${chatId}/lastseen`).send({ userId: "bob", messageId });
    expect(seen.status).toBe(200);
    expect(seen.body).toMatchObject({ chatId, userId: "bob", messageId });
    expect(new Date(seen.body.updatedAt as string).toISOString()).toBe(seen.body.updatedAt);

    const seenMissing = await request(app)
      .post(`/chat/${chatId}/lastseen`)
      .send({ userId: "alice", messageId: "doesnotexist123" });
    expect(seenMissing.status).toBe(404);

    const seenForbidden = await request(app)
      .post(`/chat/${chatId}/lastseen`)
      .send({ userId: "cara", messageId });
    expect(seenForbidden.status).toBe(403);
  });

  it("edits and deletes a message only for the sender", async () => {
    await createUsers("alice", "bob");
    const chatId = await openDirect("alice", "bob");
    const sent = await request(app).post(`/chat/${chatId}/message/send`).send({ senderId: "alice", text: "draft" });
    const messageId = sent.body.messageId as string;
    const createdAt = sent.body.createdAt as string;

    const blocked = await request(app)
      .patch(`/chat/${chatId}/message/${messageId}`)
      .send({ userId: "bob", text: "hijack" });
    expect(blocked.status).toBe(403);

    const edited = await request(app)
      .patch(`/chat/${chatId}/message/${messageId}`)
      .send({ userId: "alice", text: "final" });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ messageId, text: "final", createdAt, deleted: false });
    expect(typeof edited.body.editedAt).toBe("string");

    const blockedDelete = await request(app)
      .delete(`/chat/${chatId}/message/${messageId}`)
      .send({ userId: "bob" });
    expect(blockedDelete.status).toBe(403);

    const deleted = await request(app)
      .delete(`/chat/${chatId}/message/${messageId}`)
      .send({ userId: "alice" });
    expect(deleted.status).toBe(200);
    expect(deleted.body).toMatchObject({ messageId, text: null, deleted: true, senderId: "alice" });

    const listed = await request(app).get(`/chat/${chatId}/messages`);
    expect(listed.body.messages).toEqual([
      expect.objectContaining({ messageId, text: null, deleted: true, senderId: "alice" }),
    ]);

    const editDeleted = await request(app)
      .patch(`/chat/${chatId}/message/${messageId}`)
      .send({ userId: "alice", text: "nope" });
    expect(editDeleted.status).toBe(409);

    const deleteAgain = await request(app)
      .delete(`/chat/${chatId}/message/${messageId}`)
      .send({ userId: "alice" });
    expect(deleteAgain.status).toBe(409);
  });

  it("creates a group and lets members add or remove people", async () => {
    await createUsers("alice", "bob", "cara", "dave");

    const tooSmall = await request(app).post("/chat/group").send({ creatorId: "alice", memberIds: ["alice"] });
    expect(tooSmall.status).toBe(400);

    const missingMember = await request(app)
      .post("/chat/group")
      .send({ creatorId: "alice", memberIds: ["nobody"] });
    expect(missingMember.status).toBe(404);

    const created = await request(app)
      .post("/chat/group")
      .send({ creatorId: "alice", memberIds: ["bob"], title: "Team" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      type: "group",
      title: "Team",
      memberIds: ["alice", "bob"],
    });
    const chatId = created.body.chatId as string;

    const added = await request(app).post(`/chat/${chatId}/members`).send({ actorId: "alice", userId: "cara" });
    expect(added.status).toBe(200);
    expect(added.body.memberIds).toEqual(["alice", "bob", "cara"]);

    const duplicate = await request(app).post(`/chat/${chatId}/members`).send({ actorId: "bob", userId: "cara" });
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.memberIds).toEqual(["alice", "bob", "cara"]);

    const stranger = await request(app).post(`/chat/${chatId}/members`).send({ actorId: "dave", userId: "alice" });
    expect(stranger.status).toBe(403);

    const removed = await request(app).delete(`/chat/${chatId}/members/bob`).send({ actorId: "alice" });
    expect(removed.status).toBe(200);
    expect(removed.body.memberIds).toEqual(["alice", "cara"]);

    const aliceChats = await request(app).get("/user/alice/chats");
    expect(aliceChats.body.chats.map((chat: { chatId: string }) => chat.chatId)).toContain(chatId);

    const bobChats = await request(app).get("/user/bob/chats");
    expect(bobChats.body.chats.map((chat: { chatId: string }) => chat.chatId)).not.toContain(chatId);

    const caraChats = await request(app).get("/user/cara/chats");
    const group = caraChats.body.chats.find((chat: { chatId: string }) => chat.chatId === chatId);
    expect(group).toMatchObject({ type: "group", title: "Team", memberIds: ["alice", "cara"] });

    const sent = await request(app).post(`/chat/${chatId}/message/send`).send({ senderId: "cara", text: "hi team" });
    expect(sent.status).toBe(201);

    const directId = await openDirect("alice", "bob");
    const addToDirect = await request(app)
      .post(`/chat/${directId}/members`)
      .send({ actorId: "alice", userId: "cara" });
    expect(addToDirect.status).toBe(400);
  });
});
