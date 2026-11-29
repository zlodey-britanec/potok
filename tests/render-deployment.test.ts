import path from "node:path";
import type { Server as HttpServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { io as createClient, type Socket } from "socket.io-client";
import { loadConfig } from "../server/src/config";
import { connectSocket, cookieHeader, startSocketTestServer } from "./helpers";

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

  it("accepts Socket.IO polling from the configured origin", async () => {
    const started = await startSocketTestServer();
    httpServer = started.httpServer;
    closeDatabase = () => started.context.database.close();
    const ownerResponse = await request(started.context.app).post("/api/rooms").send({}).expect(201);
    const cookie = cookieHeader(ownerResponse.headers["set-cookie"]);

    socket = await connectSocket(started.url, cookie, ownerResponse.body.room.inviteCode as string, ["polling"]);
    expect(socket.connected).toBe(true);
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
