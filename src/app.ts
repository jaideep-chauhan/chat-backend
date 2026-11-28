import express from "express";
import { pool } from "./db/pool.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { asyncHandler } from "./middleware/asyncHandler.js";
import { chatRouter } from "./routes/chat.js";
import { userRouter } from "./routes/user.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  app.get(
    "/health",
    asyncHandler(async (_req, res) => {
      await pool().query("SELECT 1");
      res.status(200).json({ ok: true });
    }),
  );

  app.use("/chat", chatRouter);
  app.use("/user", userRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  app.use(errorHandler);

  return app;
}
