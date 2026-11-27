import { z } from "zod";

// Shared with emailAndPassword in src/lib/auth.ts, which enforces the same limits on the server.
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

const email = z.email("Enter a valid email address.").max(254, "That email address is too long.");

export const signInSchema = z
  .object({
    email,
    password: z.string().min(1, "Enter your password.").max(MAX_PASSWORD_LENGTH, "That password is too long."),
  })
  .strict();

export const signUpSchema = z
  .object({
    name: z.string().trim().min(1, "Enter your name.").max(100, "Use 100 characters or fewer for your name."),
    email,
    password: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters for your password.`)
      .max(MAX_PASSWORD_LENGTH, `Use ${MAX_PASSWORD_LENGTH} characters or fewer for your password.`),
  })
  .strict();
