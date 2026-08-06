import type { Server as HttpServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { TestClientSocket } from "./helpers";
import { connectSocket, cookieHeader, startSocketTestServer } from "./helpers";

describe("full room flow", () => {
  let httpServer: HttpServer | null = null;
  let ownerSocket: TestClientSocket | null = null;
  let guestSocket: TestClientSocket | null = null;
  let closeDatabase: (() => void) | null = null;

  afterEach(async () => {
    ownerSocket?.disconnect();
    guestSocket?.disconnect();
    if (httpServer) await new Promise<void>((resolve) => httpServer?.close(() => resolve()));
    closeDatabase?.();
  });

  it("creates room → joins guest → sends message → closes room", async () => {
    const started = await startSocketTestServer();
    httpServer = started.httpServer;
    closeDatabase = () => started.context.database.close();

    const ownerResponse = await request(started.context.app).post("/api/rooms").send({}).expect(201);
    const inviteCode = ownerResponse.body.room.inviteCode as string;
    const ownerCookie = cookieHeader(ownerResponse.headers["set-cookie"]);

    const guestResponse = await request(started.context.app)
      .post(`/api/rooms/${inviteCode}/join`)
      .send({ displayName: "Гость" })
      .expect(201);
    const guestCookie = cookieHeader(guestResponse.headers["set-cookie"]);

    ownerSocket = await connectSocket(started.url, ownerCookie, inviteCode);
    guestSocket = await connectSocket(started.url, guestCookie, inviteCode);
    expect(started.context.runtime.count(started.context.service.getOpenRoom(inviteCode).id)).toBe(2);

    const receivedMessage = new Promise<string>((resolve) => {
      ownerSocket?.once("chat:message", (message) => resolve(message.content));
    });
    const sent = await new Promise<boolean>((resolve) => {
      guestSocket?.emit("chat:send", { content: "Всем привет!" }, (result) => resolve(result.ok));
    });
    expect(sent).toBe(true);
    expect(await receivedMessage).toBe("Всем привет!");

    const roomClosed = new Promise<void>((resolve) => guestSocket?.once("room:closed", resolve));
    const closed = await new Promise<boolean>((resolve) => {
      ownerSocket?.emit("room:closed", (result) => resolve(result.ok));
    });
    expect(closed).toBe(true);
    await roomClosed;
    await request(started.context.app).get(`/api/rooms/${inviteCode}`).expect(410);
  });
});
