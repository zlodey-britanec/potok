import { z } from "zod";

const plainText = (value: string): boolean => !/[<>]/.test(value);

export const inviteCodeSchema = z.string().regex(/^[A-Za-z0-9]{8,32}$/);

export const displayNameSchema = z
  .string()
  .transform((value) => value.trim().replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .min(2, "Имя должно содержать не менее 2 символов")
      .max(24, "Имя должно содержать не более 24 символов")
      .refine(plainText, "HTML в имени запрещён")
  );

export const messageContentSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(
    z
      .string()
      .min(1, "Введите сообщение")
      .max(1000, "Сообщение не должно превышать 1000 символов")
      .refine(plainText, "HTML в сообщениях запрещён")
  );

export const joinRoomSchema = z.object({ displayName: displayNameSchema });
export const createRoomSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(48)
    .refine(plainText)
    .optional()
});
