export interface AppEnv {
  port: number;
  databaseUrl: string;
  firebaseProjectId: string;
}

export function getEnv(): AppEnv {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error("PORT must be an integer from 1 to 65535");
  }

  const databaseUrl = process.env.DATABASE_URL ?? "postgresql://chat:chat@127.0.0.1:5433/chat";
  const firebaseProjectId = process.env.FIREBASE_PROJECT_ID ?? "chat-backend-local";

  return { port, databaseUrl, firebaseProjectId };
}
