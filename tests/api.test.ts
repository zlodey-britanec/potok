import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../server/src/app";
import { AppDatabase } from "../server/src/database/Database";
import { RoomRuntime } from "../server/src/rooms/RoomRuntime";
import { RoomService } from "../server/src/rooms/RoomService";
import { testConfig } from "./helpers";
import { createTestContext } from "./helpers";

describe("room HTTP API", () => {
  let context: ReturnType<typeof createTestContext>;

  beforeEach(() => { context = createTestContext(); });
  afterEach(() => context.database.close());

  it("creates a room with a protected session cookie", async () => {
    const response = await request(context.app).post("/api/rooms").send({ name: "Команда" }).expect(201);
    expect(response.body.room.name).toBe("Команда");
    expect(response.body.room.inviteCode).toMatch(/^[A-Za-z0-9]{10}$/);
    const cookie = response.headers["set-cookie"]?.[0] ?? "";
    expect(cookie).toContain("voice_session=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("joins through a valid link and rejects invalid links", async () => {
    const created = context.service.createRoom();
    const joined = await request(context.app)
      .post(`/api/rooms/${created.room.inviteCode}/join`)
      .send({ displayName: "Мария" })
      .expect(201);
    expect(joined.body.session.role).toBe("guest");
    await request(context.app).get("/api/rooms/abcdefghij").expect(404);
    await request(context.app).get("/api/rooms/bad!").expect(400);
  });

  it("refuses new sessions while the room is locked", async () => {
    const created = context.service.createRoom();
    context.service.setLocked(created.room, created.owner, true);
    const response = await request(context.app)
      .post(`/api/rooms/${created.room.inviteCode}/join`)
      .send({ displayName: "Мария" })
      .expect(423);
    expect(response.body.error.code).toBe("ROOM_LOCKED");
  });

  it("distinguishes process health from database readiness", async () => {
    await request(context.app).get("/api/ready").expect("Cache-Control", "private, no-store")
      .expect(200, { status: "ok" });
    const unavailable = createTestContext();
    unavailable.database.close();
    await request(unavailable.app).get("/api/ready").expect(503, { status: "unavailable" });
    await request(unavailable.app).get("/api/health").expect(200, { status: "ok" });
  });

  it("rate-limits user API requests without blocking liveness checks", async () => {
    const config = testConfig({ nodeEnv: "development" });
    const database = new AppDatabase(":memory:");
    const runtime = new RoomRuntime();
    const service = new RoomService(database, config);
    const app = createApp({ config, database, runtime, service });
    try {
      for (let index = 0; index < 120; index += 1) {
        await request(app).get("/api/config").expect(200);
      }
      const limited = await request(app).get("/api/config").expect(429);
      expect(limited.body.error.code).toBe("RATE_LIMIT");
      await request(app).get("/api/health").expect(200, { status: "ok" });
    } finally {
      database.close();
    }
  });
});
