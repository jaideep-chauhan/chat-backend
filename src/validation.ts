import type { Request } from "express";
import { z } from "zod";
import { HttpError } from "./httpError.js";

export const userId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,128}$/, "Invalid id");

export const messageText = z.string().trim().min(1, "Text is required").max(4000, "Text is too long");

export const messageId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{1,128}$/, "Invalid message id");

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const message = result.error.issues
      .map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join(".") : "body";
        return `${path}: ${issue.message}`;
      })
      .join("; ");
    throw new HttpError(400, message);
  }
  return result.data;
}

export function routeParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== "string" || value.length === 0) {
    throw new HttpError(400, `Missing ${name}`);
  }
  return value;
}

export function chatIdOf(req: Request): string {
  const parsed = z.string().uuid().safeParse(routeParam(req, "chatId"));
  if (!parsed.success) {
    throw new HttpError(400, "Invalid chat id");
  }
  return parsed.data;
}

export function messageIdOf(req: Request): string {
  const parsed = messageId.safeParse(routeParam(req, "messageId"));
  if (!parsed.success) {
    throw new HttpError(400, "Invalid message id");
  }
  return parsed.data;
}

export function userIdOf(req: Request): string {
  const parsed = userId.safeParse(routeParam(req, "userId"));
  if (!parsed.success) {
    throw new HttpError(400, "Invalid user id");
  }
  return parsed.data;
}

export function parseLimit(value: unknown): number {
  if (value === undefined) {
    return 50;
  }
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = z.coerce.number().int().min(1).max(100).safeParse(raw);
  if (!parsed.success) {
    throw new HttpError(400, "limit must be an integer from 1 to 100");
  }
  return parsed.data;
}
