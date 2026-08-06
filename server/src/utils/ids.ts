import crypto from "node:crypto";

const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

export function generateId(): string {
  return crypto.randomUUID();
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateInviteCode(length = 10): string {
  if (!Number.isInteger(length) || length < 8 || length > 32) {
    throw new Error("Invite code length must be between 8 and 32");
  }

  let result = "";
  const cutoff = 256 - (256 % INVITE_ALPHABET.length);
  while (result.length < length) {
    const bytes = crypto.randomBytes(length);
    for (const byte of bytes) {
      if (byte < cutoff) {
        result += INVITE_ALPHABET[byte % INVITE_ALPHABET.length];
        if (result.length === length) break;
      }
    }
  }
  return result;
}
