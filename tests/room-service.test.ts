import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "../server/src/utils/errors";
import { EventRateLimiter } from "../server/src/socket/rateLimit";
import { createTestContext } from "./helpers";

describe("room service and runtime", () => {
  let context: ReturnType<typeof createTestContext>;

  beforeEach(() => { context = createTestContext(); });
  afterEach(() => context.database.close());

  it("creates a room and owner session", () => {
    const created = context.service.createRoom("Планёрка");
    expect(created.room.name).toBe("Планёрка");
    expect(created.room.inviteCode).toHaveLength(10);
    expect(created.owner.role).toBe("owner");
    expect(context.database.findSessionByTokenHash(created.owner.sessionTokenHash)?.id).toBe(created.owner.id);
  });

  it("limits simultaneous presence to six participants", () => {
    const created = context.service.createRoom();
    context.runtime.add(created.room.id, created.owner, "owner-socket", 6);
    for (let index = 0; index < 5; index += 1) {
      const joined = context.service.joinRoom(created.room.inviteCode, `Гость ${index}`, null);
      context.runtime.add(created.room.id, joined.session, `socket-${index}`, 6);
    }
    const seventh = context.service.joinRoom(created.room.inviteCode, "Седьмой", null);
    expect(() => context.runtime.add(created.room.id, seventh.session, "seventh-socket", 6)).toThrowError(AppError);
  });

  it("locks room entry and allows the owner to unlock it", () => {
    const created = context.service.createRoom();
    const locked = context.service.setLocked(created.room, created.owner, true);
    expect(() => context.service.joinRoom(created.room.inviteCode, "Новый гость", null)).toThrowError("Комната заблокирована");
    context.service.setLocked(locked, created.owner, false);
    expect(context.service.joinRoom(created.room.inviteCode, "Новый гость", null).session.role).toBe("guest");
  });

  it("checks owner rights, blocks kicked sessions and closes a room", () => {
    const created = context.service.createRoom();
    const guest = context.service.joinRoom(created.room.inviteCode, "Гость", null);
    expect(() => context.service.setLocked(created.room, guest.session, true)).toThrowError("Недостаточно прав");
    context.service.kick(created.room, created.owner, guest.session.id);
    expect(() => context.service.authenticate(guest.token, created.room.id)).toThrowError("Доступ в эту комнату заблокирован");
    context.service.closeRoom(created.room, created.owner);
    expect(() => context.service.getOpenRoom(created.room.inviteCode)).toThrowError("Комната закрыта");
  });

  it("enforces event frequency limits", () => {
    const limiter = new EventRateLimiter();
    expect(limiter.allow("chat", 2, 1_000, 1_000)).toBe(true);
    expect(limiter.allow("chat", 2, 1_000, 1_100)).toBe(true);
    expect(limiter.allow("chat", 2, 1_000, 1_200)).toBe(false);
    expect(limiter.allow("chat", 2, 1_000, 2_100)).toBe(true);
  });
});
