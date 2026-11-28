import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { createUser } from "../services/userService.js";
import { listChatsForUser } from "../services/chatService.js";
import { parseBody, userId, userIdOf } from "../validation.js";

export const userRouter = Router();

userRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = parseBody(
      z.object({
        id: userId.optional(),
        displayName: z.string().trim().min(1, "Display name is required").max(80, "Display name is too long"),
      }),
      req.body,
    );
    const user = await createUser({
      displayName: body.displayName,
      ...(body.id !== undefined ? { id: body.id } : {}),
    });
    res.status(201).json(user);
  }),
);

userRouter.get(
  "/:userId/chats",
  asyncHandler(async (req, res) => {
    const chats = await listChatsForUser(userIdOf(req));
    res.status(200).json({ chats });
  }),
);
