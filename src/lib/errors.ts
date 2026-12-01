// One error type for domain modules and one result shape for Server Actions (BACKEND-DESIGN.md §5).
// Pure: safe to import from client components for the types.

import { ZodError } from "zod";

export type ErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "VALIDATION"
  | "NOT_FOUND"
  | "OUT_OF_STOCK"
  | "CART_CHANGED"
  | "INVALID_TRANSITION"
  | "INTERNAL";

/** Thrown by domain modules and guards; `message` is safe to show to the shopper. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: { code: ErrorCode; message: string } };

/** Runs a Server Action's work and maps any error to a safe result, so actions need no try/catch of their own. */
export async function toActionResult<T>(work: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: { code: error.code, message: error.message } };
    if (error instanceof ZodError) {
      return { ok: false, error: { code: "VALIDATION", message: "Please check the details and try again." } };
    }
    console.error("Action failed", error);
    return { ok: false, error: { code: "INTERNAL", message: "Something went wrong. Please try again." } };
  }
}
