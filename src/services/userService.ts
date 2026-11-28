import { randomUUID } from "node:crypto";
import { pool } from "../db/pool.js";
import type { User } from "../types.js";

interface UserRow {
  id: string;
  display_name: string;
  created_at: Date;
}

function mapUser(row: UserRow): User {
  return {
    id: row.id,
    displayName: row.display_name,
    createdAt: row.created_at.toISOString(),
  };
}

export async function createUser(input: { id?: string; displayName: string }): Promise<User> {
  const id = input.id ?? randomUUID();
  const result = await pool().query<UserRow>(
    `INSERT INTO users (id, display_name)
     VALUES ($1, $2)
     ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name
     RETURNING id, display_name, created_at`,
    [id, input.displayName],
  );
  const row = result.rows[0];
  if (!row) {
    throw new Error("User insert did not return a row");
  }
  return mapUser(row);
}

export async function getUser(id: string): Promise<User | null> {
  const result = await pool().query<UserRow>(
    "SELECT id, display_name, created_at FROM users WHERE id = $1",
    [id],
  );
  const row = result.rows[0];
  return row ? mapUser(row) : null;
}
