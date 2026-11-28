import type { NextFunction, Request, Response } from "express";
import { HttpError } from "../httpError.js";

function isPgError(error: unknown): error is { code: string } {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code: unknown }).code === "string"
  );
}

export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }

  if (error instanceof SyntaxError && "body" in error) {
    res.status(400).json({ error: "Invalid JSON body" });
    return;
  }

  if (isPgError(error)) {
    if (error.code === "22P02") {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    if (error.code === "23503") {
      res.status(404).json({ error: "Related record not found" });
      return;
    }
    if (error.code === "23505") {
      res.status(409).json({ error: "Conflict" });
      return;
    }
  }

  console.error(error);
  res.status(500).json({ error: "Internal server error" });
}
