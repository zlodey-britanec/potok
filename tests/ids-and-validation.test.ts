import { describe, expect, it } from "vitest";
import { generateInviteCode, generateSessionToken, hashSessionToken } from "../server/src/utils/ids";
import { displayNameSchema, messageContentSchema } from "../server/src/rooms/validation";

describe("room codes and session tokens", () => {
  it("generates non-sequential invitation codes with the expected alphabet", () => {
    const codes = new Set(Array.from({ length: 200 }, () => generateInviteCode()));
    expect(codes.size).toBe(200);
    for (const code of codes) expect(code).toMatch(/^[A-Za-z0-9]{10}$/);
  });

  it("stores only a stable hash of a random session token", () => {
    const token = generateSessionToken();
    expect(token.length).toBeGreaterThan(30);
    expect(hashSessionToken(token)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashSessionToken(token)).not.toContain(token);
  });
});

describe("plain text validation", () => {
  it("normalizes a valid display name", () => {
    expect(displayNameSchema.parse("  Анна   П.  ")).toBe("Анна П.");
  });

  it.each(["", "A", "<b>Анна</b>", "x".repeat(25)])("rejects invalid display name %s", (value) => {
    expect(displayNameSchema.safeParse(value).success).toBe(false);
  });

  it("accepts plain messages up to 1000 characters and rejects HTML", () => {
    expect(messageContentSchema.parse("  Привет!  ")).toBe("Привет!");
    expect(messageContentSchema.safeParse("<script>alert(1)</script>").success).toBe(false);
    expect(messageContentSchema.safeParse("x".repeat(1001)).success).toBe(false);
  });
});
