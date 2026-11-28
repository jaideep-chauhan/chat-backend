import "dotenv/config";
import { createApp } from "./app.js";
import { getEnv } from "./config.js";
import { migrate } from "./db/migrate.js";
import { firestore } from "./firebase/client.js";
import { shutdown } from "./shutdown.js";

async function main(): Promise<void> {
  const env = getEnv();
  await migrate();
  firestore();

  const server = createApp().listen(env.port, () => {
    console.log(`chat backend listening on ${env.port}`);
  });

  const stop = (signal: string) => {
    console.log(`shutting down on ${signal}`);
    server.close(() => {
      shutdown()
        .then(() => process.exit(0))
        .catch((error: unknown) => {
          console.error(error);
          process.exit(1);
        });
    });
  };

  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
