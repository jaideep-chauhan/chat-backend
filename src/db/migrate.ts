import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { pool } from "./pool.js";

function readSchema(): string {
  const candidates = [
    fileURLToPath(new URL("./schema.sql", import.meta.url)),
    fileURLToPath(new URL("../../src/db/schema.sql", import.meta.url)),
  ];
  const found = candidates.find((path) => existsSync(path));
  if (!found) {
    throw new Error("schema.sql not found");
  }
  return readFileSync(found, "utf8");
}

function statements(sql: string): string[] {
  return sql
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.replace(/--.*$/gm, "").trim().length > 0);
}

export async function migrate(): Promise<void> {
  for (const statement of statements(readSchema())) {
    await pool().query(statement);
  }
}
