import "dotenv/config";
import { closePool } from "./pool.js";
import { migrate } from "./migrate.js";

migrate()
  .then(() => closePool())
  .catch(async (error: unknown) => {
    console.error(error);
    await closePool();
    process.exit(1);
  });
