import { closePool } from "./db/pool.js";
import { closeFirestore } from "./firebase/client.js";

export async function shutdown(): Promise<void> {
  await closePool();
  await closeFirestore();
}
