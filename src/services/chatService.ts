import { pool, withTransaction, type Queryable } from "../db/pool.js";
import { HttpError } from "../httpError.js";
import type { ChatSummary, ChatType } from "../types.js";

interface ChatRow {
  id: string;
  type: ChatType;
  title: string | null;
  created_at: Date;
}

interface ChatListRow extends ChatRow {
  member_ids: string[];
}

export interface ChatRecord {
  chatId: string;
  type: ChatType;
  title: string | null;
  createdAt: string;
}

function mapRecord(row: ChatRow): ChatRecord {
  return {
    chatId: row.id,
    type: row.type,
    title: row.title,
    createdAt: row.created_at.toISOString(),
  };
}

function mapSummary(row: ChatListRow): ChatSummary {
  if (!Array.isArray(row.member_ids)) {
    throw new HttpError(500, "Failed to load chat members");
  }
  return {
    ...mapRecord(row),
    memberIds: row.member_ids,
  };
}

export async function getChat(chatId: string): Promise<ChatRecord | null> {
  const result = await pool().query<ChatRow>(
    "SELECT id, type, title, created_at FROM chats WHERE id = $1",
    [chatId],
  );
  const row = result.rows[0];
  return row ? mapRecord(row) : null;
}

export async function assertMember(chatId: string, userId: string): Promise<ChatRecord> {
  const chat = await getChat(chatId);
  if (!chat) {
    throw new HttpError(404, "Chat not found");
  }
  const member = await pool().query("SELECT 1 FROM chat_members WHERE chat_id = $1 AND user_id = $2", [
    chatId,
    userId,
  ]);
  if (member.rows.length === 0) {
    throw new HttpError(403, "User is not a member of this chat");
  }
  return chat;
}

async function memberIdsOf(db: Queryable, chatId: string): Promise<string[]> {
  const result = await db.query<{ user_id: string }>(
    "SELECT user_id FROM chat_members WHERE chat_id = $1 ORDER BY user_id",
    [chatId],
  );
  return result.rows.map((row) => row.user_id);
}

export async function createOrGetDirectChat(userAId: string, userBId: string): Promise<string> {
  if (userAId === userBId) {
    throw new HttpError(400, "A direct chat needs two different users");
  }

  const directKey = [userAId, userBId].sort().join(":");

  return withTransaction(async (client) => {
    // Serializes create-or-get for the same pair so two requests cannot fork a direct chat.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [directKey]);

    const users = await client.query<{ id: string }>("SELECT id FROM users WHERE id = ANY($1::text[])", [
      [userAId, userBId],
    ]);
    if (users.rows.length !== 2) {
      throw new HttpError(404, "Both users must exist");
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO chats (type, direct_key)
       VALUES ('direct', $1)
       ON CONFLICT (direct_key) DO NOTHING
       RETURNING id`,
      [directKey],
    );

    let chatId = inserted.rows[0]?.id;
    if (!chatId) {
      const existing = await client.query<{ id: string }>("SELECT id FROM chats WHERE direct_key = $1", [directKey]);
      chatId = existing.rows[0]?.id;
    }
    if (!chatId) {
      throw new HttpError(500, "Direct chat row missing after insert");
    }

    await client.query(
      `INSERT INTO chat_members (chat_id, user_id)
       VALUES ($1, $2), ($1, $3)
       ON CONFLICT DO NOTHING`,
      [chatId, userAId, userBId],
    );

    return chatId;
  });
}

export async function createGroupChat(input: {
  creatorId: string;
  memberIds: string[];
  title: string | null;
}): Promise<ChatSummary> {
  const memberIds = [...new Set([input.creatorId, ...input.memberIds])];
  if (memberIds.length < 2) {
    throw new HttpError(400, "A group needs at least two members");
  }
  if (memberIds.length > 50) {
    throw new HttpError(400, "A group can have at most 50 members");
  }

  return withTransaction(async (client) => {
    const users = await client.query<{ id: string }>("SELECT id FROM users WHERE id = ANY($1::text[])", [memberIds]);
    if (users.rows.length !== memberIds.length) {
      throw new HttpError(404, "One or more users do not exist");
    }

    const inserted = await client.query<ChatRow>(
      `INSERT INTO chats (type, title)
       VALUES ('group', $1)
       RETURNING id, type, title, created_at`,
      [input.title],
    );
    const row = inserted.rows[0];
    if (!row) {
      throw new HttpError(500, "Group chat insert did not return a row");
    }

    await client.query(
      `INSERT INTO chat_members (chat_id, user_id)
       SELECT $1, member_id FROM unnest($2::text[]) AS member_id`,
      [row.id, memberIds],
    );

    return {
      ...mapRecord(row),
      memberIds: [...memberIds].sort(),
    };
  });
}

async function requireGroup(chatId: string, actorId: string): Promise<ChatRecord> {
  const chat = await getChat(chatId);
  if (!chat) {
    throw new HttpError(404, "Chat not found");
  }
  if (chat.type !== "group") {
    throw new HttpError(400, "Members can only be changed on a group chat");
  }
  await assertMember(chatId, actorId);
  return chat;
}

export async function addGroupMember(chatId: string, actorId: string, userId: string): Promise<string[]> {
  await requireGroup(chatId, actorId);
  const user = await pool().query("SELECT 1 FROM users WHERE id = $1", [userId]);
  if (user.rows.length === 0) {
    throw new HttpError(404, "User not found");
  }
  await pool().query(
    `INSERT INTO chat_members (chat_id, user_id)
     VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [chatId, userId],
  );
  return memberIdsOf(pool(), chatId);
}

export async function removeGroupMember(chatId: string, actorId: string, userId: string): Promise<string[]> {
  await requireGroup(chatId, actorId);
  const deleted = await pool().query("DELETE FROM chat_members WHERE chat_id = $1 AND user_id = $2", [
    chatId,
    userId,
  ]);
  if ((deleted.rowCount ?? 0) === 0) {
    throw new HttpError(404, "User is not a member of this chat");
  }
  return memberIdsOf(pool(), chatId);
}

export async function listChatsForUser(userId: string): Promise<ChatSummary[]> {
  const user = await pool().query("SELECT 1 FROM users WHERE id = $1", [userId]);
  if (user.rows.length === 0) {
    throw new HttpError(404, "User not found");
  }

  const result = await pool().query<ChatListRow>(
    `SELECT c.id, c.type, c.title, c.created_at,
            array_agg(m.user_id ORDER BY m.user_id) AS member_ids
     FROM chats c
     JOIN chat_members self ON self.chat_id = c.id AND self.user_id = $1
     JOIN chat_members m ON m.chat_id = c.id
     GROUP BY c.id
     ORDER BY c.created_at DESC, c.id ASC`,
    [userId],
  );

  return result.rows.map(mapSummary);
}
