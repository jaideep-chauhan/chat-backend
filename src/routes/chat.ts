import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  addGroupMember,
  createGroupChat,
  createOrGetDirectChat,
  removeGroupMember,
} from "../services/chatService.js";
import {
  deleteMessage,
  editMessage,
  listMessages,
  markMessageRead,
  sendMessage,
  updateLastSeen,
} from "../services/messageService.js";
import {
  chatIdOf,
  messageId,
  messageIdOf,
  messageText,
  parseBody,
  parseLimit,
  userId,
  userIdOf,
} from "../validation.js";

export const chatRouter = Router();

chatRouter.post(
  "/create",
  asyncHandler(async (req, res) => {
    const body = parseBody(z.object({ userAId: userId, userBId: userId }), req.body);
    const chatId = await createOrGetDirectChat(body.userAId, body.userBId);
    res.status(200).json({ chatId });
  }),
);

chatRouter.post(
  "/group",
  asyncHandler(async (req, res) => {
    const body = parseBody(
      z.object({
        creatorId: userId,
        memberIds: z.array(userId).min(1).max(50),
        title: z.string().trim().min(1).max(120).nullable().optional(),
      }),
      req.body,
    );
    const chat = await createGroupChat({
      creatorId: body.creatorId,
      memberIds: body.memberIds,
      title: body.title ?? null,
    });
    res.status(201).json(chat);
  }),
);

chatRouter.post(
  "/:chatId/members",
  asyncHandler(async (req, res) => {
    const chatId = chatIdOf(req);
    const body = parseBody(z.object({ actorId: userId, userId }), req.body);
    const memberIds = await addGroupMember(chatId, body.actorId, body.userId);
    res.status(200).json({ chatId, memberIds });
  }),
);

chatRouter.delete(
  "/:chatId/members/:userId",
  asyncHandler(async (req, res) => {
    const chatId = chatIdOf(req);
    const memberUserId = userIdOf(req);
    const body = parseBody(z.object({ actorId: userId }), req.body);
    const memberIds = await removeGroupMember(chatId, body.actorId, memberUserId);
    res.status(200).json({ chatId, memberIds });
  }),
);

chatRouter.post(
  "/:chatId/message/send",
  asyncHandler(async (req, res) => {
    const chatId = chatIdOf(req);
    const body = parseBody(z.object({ senderId: userId, text: messageText }), req.body);
    const message = await sendMessage(chatId, body.senderId, body.text);
    res.status(201).json(message);
  }),
);

chatRouter.get(
  "/:chatId/messages",
  asyncHandler(async (req, res) => {
    const messages = await listMessages(chatIdOf(req), parseLimit(req.query.limit));
    res.status(200).json({ messages });
  }),
);

chatRouter.post(
  "/:chatId/message/:messageId/read",
  asyncHandler(async (req, res) => {
    const body = parseBody(z.object({ userId }), req.body);
    const receipt = await markMessageRead(chatIdOf(req), messageIdOf(req), body.userId);
    res.status(200).json(receipt);
  }),
);

chatRouter.post(
  "/:chatId/lastseen",
  asyncHandler(async (req, res) => {
    const body = parseBody(z.object({ userId, messageId }), req.body);
    const lastSeen = await updateLastSeen(chatIdOf(req), body.userId, body.messageId);
    res.status(200).json(lastSeen);
  }),
);

chatRouter.patch(
  "/:chatId/message/:messageId",
  asyncHandler(async (req, res) => {
    const body = parseBody(z.object({ userId, text: messageText }), req.body);
    const message = await editMessage(chatIdOf(req), messageIdOf(req), body.userId, body.text);
    res.status(200).json(message);
  }),
);

chatRouter.delete(
  "/:chatId/message/:messageId",
  asyncHandler(async (req, res) => {
    const body = parseBody(z.object({ userId }), req.body);
    const message = await deleteMessage(chatIdOf(req), messageIdOf(req), body.userId);
    res.status(200).json(message);
  }),
);
