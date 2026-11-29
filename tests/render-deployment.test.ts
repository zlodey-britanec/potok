import { createHmac } from "node:crypto";
import path from "node:path";
import type { Server as HttpServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { io as createClient, type Socket } from "socket.io-client";
import { loadConfig } from "../server/src/config";
import { connectSocket, cookieHeader, createTestContext, startSocketTestServer } from "./helpers";

describe("Render deployment configuration", () => {
  let httpServer: HttpServer | null = null;
  let socket: Socket | null = null;
  let closeDatabase: (() => void) | null = null;

  afterEach(async () => {
    socket?.disconnect();
    if (httpServer) await new Promise<void>((resolve) => httpServer?.close(() => resolve()));
    closeDatabase?.();
    httpServer = null;
    socket = null;
    closeDatabase = null;
  });

  it("loads the Render port, normalizes STUN, and resolves SQLite independently of cwd", () => {
    const config = loadConfig({
      NODE_ENV: "production",
      PORT: "10000",
      CLIENT_ORIGIN: "https://potok.onrender.com",
      STUN_URL: "stun.l.google.com:19302"
    });

    expect(config.port).toBe(10000);
    expect(config.clientOrigin).toBe("https://potok.onrender.com");
    expect(config.iceServers).toEqual([{ urls: "stun:stun.l.google.com:19302" }]);
    expect(path.isAbsolute(config.databasePath)).toBe(true);
    expect(config.databasePath).toBe(path.resolve(__dirname, "..", "server", "data", "app.sqlite"));
  });

  it("requires a production origin outside Render", () => {
    expect(() => loadConfig({ NODE_ENV: "production", PORT: "10000" })).toThrow("CLIENT_ORIGIN");
  });

  it("uses the Render service URL by default and honors an explicit origin", () => {
    const renderEnv = { NODE_ENV: "production", RENDER_EXTERNAL_URL: "https://potok-2ug4.onrender.com" };
    expect(loadConfig({ ...renderEnv, CLIENT_ORIGIN: "" }).clientOrigin).toBe(renderEnv.RENDER_EXTERNAL_URL);
    expect(loadConfig({ ...renderEnv, CLIENT_ORIGIN: "https://voice.example.com" }).clientOrigin)
      .toBe("https://voice.example.com");
  });

  it("joins a room via browser-style same-origin polling without an Origin header", async () => {
    const started = await startSocketTestServer({ sameOrigin: true });
    httpServer = started.httpServer;
    closeDatabase = () => started.context.database.close();
    const ownerResponse = await request(started.context.app).post("/api/rooms").send({}).expect(201);
    const cookie = cookieHeader(ownerResponse.headers["set-cookie"]);

    socket = await connectSocket(started.url, cookie, ownerResponse.body.room.inviteCode as string, ["polling"], {
      "Sec-Fetch-Site": "same-origin"
    });
    expect(socket.connected).toBe(true);
  });

  it("rejects polling from another site, the wrong host, or an explicit untrusted origin", async () => {
    const started = await startSocketTestServer();
    httpServer = started.httpServer;
    closeDatabase = () => started.context.database.close();
    const handshake = () => request(started.url).get("/socket.io/?EIO=4&transport=polling");
    const host = new URL(started.context.config.clientOrigin).host;

    await handshake().set("Host", host).set("Sec-Fetch-Site", "same-site").expect(403);
    await handshake().set("Host", "other.example").set("Sec-Fetch-Site", "same-origin").expect(403);
    await handshake().set("Host", host).set("Sec-Fetch-Site", "same-origin")
      .set("Origin", "https://other.example").expect(403);
  });

  it("issues expiring TURN credentials only to a session in an active room", async () => {
    const urls = ["turn:relay.example.com:3478?transport=udp", "turns:relay.example.com:443?transport=tcp"];
    const sharedSecret = "test-only-turn-secret";
    const config = loadConfig({ NODE_ENV: "test", TURN_URL: urls.join(", "), TURN_SHARED_SECRET: sharedSecret });
    const context = createTestContext(config);
    closeDatabase = () => context.database.close();

    const anonymous = await request(context.app).get("/api/config").expect(200);
    expect(anonymous.body.iceServers).toEqual(config.iceServers);

    const created = await request(context.app).post("/api/rooms").send({}).expect(201);
    const cookie = cookieHeader(created.headers["set-cookie"]);
    const activeRoom = context.service.getOpenRoom(created.body.room.inviteCode as string);
    const session = context.database.findSessionById(activeRoom.ownerSessionId)!;
    const expiresAt = Math.floor(Math.min(Date.parse(activeRoom.expiresAt), Date.parse(session.expiresAt)) / 1000);
    const username = `${expiresAt}:${session.id}`;
    const credential = createHmac("sha1", sharedSecret).update(username).digest("base64");
    const authenticated = await request(context.app).get("/api/config").set("Cookie", cookie)
      .expect("Cache-Control", "private, no-store").expect(200);
    expect(authenticated.body.iceServers).toEqual([...config.iceServers, { urls, username, credential }]);

    context.service.closeRoom(activeRoom, session);
    const closed = await request(context.app).get("/api/config").set("Cookie", cookie).expect(200);
    expect(closed.body.iceServers).toEqual(config.iceServers);
  });

  it("keeps the single-URL configuration for a managed TURN service", () => {
    const config = loadConfig({
      NODE_ENV: "test",
      TURN_URL: "relay.example.com:3478",
      TURN_USERNAME: "test-username",
      TURN_PASSWORD: "test-password"
    });
    expect(config.turn).toEqual({
      urls: "turn:relay.example.com:3478",
      username: "test-username",
      credential: "test-password"
    });
  });

  it("rejects Socket.IO handshakes from an unconfigured origin", async () => {
    const started = await startSocketTestServer();
    httpServer = started.httpServer;
    closeDatabase = () => started.context.database.close();
    socket = createClient(started.url, {
      transports: ["websocket"],
      extraHeaders: { Origin: "https://attacker.example" },
      reconnection: false
    });

    const error = await new Promise<Error>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Socket.IO origin rejection timed out")), 5_000);
      socket?.once("connect", () => {
        clearTimeout(timer);
        reject(new Error("Disallowed origin connected"));
      });
      socket?.once("connect_error", (caught) => {
        clearTimeout(timer);
        resolve(caught);
      });
    });
    expect(error).toBeInstanceOf(Error);
  });
});
