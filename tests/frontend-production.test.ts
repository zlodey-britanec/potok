import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp, resolveClientDistPath } from "../server/src/app";
import { AppDatabase } from "../server/src/database/Database";
import { RoomRuntime } from "../server/src/rooms/RoomRuntime";
import { RoomService } from "../server/src/rooms/RoomService";
import { testConfig } from "./helpers";

describe("production frontend delivery", () => {
  const config = testConfig({ nodeEnv: "production" });
  const database = new AppDatabase(":memory:");
  const runtime = new RoomRuntime();
  const service = new RoomService(database, config);
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    app = createApp({ config, database, runtime, service });
  });

  afterAll(() => database.close());

  it("resolves client/dist independently of process.cwd and finds index.html", () => {
    const expected = path.resolve(__dirname, "..", "client", "dist");
    expect(resolveClientDistPath()).toBe(expected);
    expect(fs.existsSync(path.join(resolveClientDistPath(), "index.html"))).toBe(true);
  });

  it("serves index.html for the root and React routes", async () => {
    const root = await request(app).get("/").expect(200).expect("Content-Type", /html/);
    const reactRoute = await request(app).get("/join/7KmP4xQ9Ab").expect(200).expect("Content-Type", /html/);
    expect(root.text).toContain("<title>Поток");
    expect(reactRoute.text).toContain("<div id=\"root\"></div>");
  });

  it("keeps API responses and unknown API errors as JSON", async () => {
    const health = await request(app).get("/api/health").expect(200).expect("Content-Type", /json/);
    const missingApi = await request(app).get("/api/does-not-exist").expect(404).expect("Content-Type", /json/);
    expect(health.body).toEqual({ status: "ok" });
    expect(missingApi.body.error.code).toBe("NOT_FOUND");
  });

  it("trusts Render forwarding headers and emits secure production cookies", async () => {
    expect(app.get("trust proxy")).toBe(1);
    const response = await request(app)
      .post("/api/rooms")
      .set("X-Forwarded-Proto", "https")
      .set("X-Forwarded-For", "203.0.113.10")
      .send({})
      .expect(201);
    expect(response.headers["set-cookie"]?.[0]).toContain("Secure");
  });

  it("does not return the SPA document for the Socket.IO transport path", async () => {
    const response = await request(app).get("/socket.io/not-a-handshake").expect(404).expect("Content-Type", /json/);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });
});
