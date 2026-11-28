export type ChatType = "direct" | "group";

export interface User {
  id: string;
  displayName: string;
  createdAt: string;
}

export interface ChatSummary {
  chatId: string;
  type: ChatType;
  title: string | null;
  memberIds: string[];
  createdAt: string;
}

export interface Message {
  messageId: string;
  chatId: string;
  senderId: string;
  text: string | null;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
}

export interface ReadReceipt {
  chatId: string;
  messageId: string;
  userId: string;
  readAt: string;
}

export interface LastSeen {
  chatId: string;
  userId: string;
  messageId: string;
  updatedAt: string;
}
