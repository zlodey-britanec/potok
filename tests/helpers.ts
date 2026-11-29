import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import { io as createClient, type Socket as ClientSocket } from "socket.io-client";
import { createApp } from "../server/src/app";
import { AppDatabase } from "../server/src/database/Database";
import { RoomRuntime } from "../server/src/rooms/RoomRuntime";
import { RoomService } from "../server/src/rooms/RoomService";
import { createSocketServer } from "../server/src/socket/createSocketServer";
import type { ClientToServerEvents, ServerToClientEvents } from "../server/src/socket/events";
import type { AppConfig } from "../server/src/types";

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    nodeEnv: "test",
    port: 3000,
    clientOrigin: "http://localhost:5173",
    databasePath: ":memory:",
    sessionTtlHours: 24,
    roomTtlHours: 24,
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    ...overrides
  };
}

export function createTestContext(config = testConfig()) {
  const database = new AppDatabase(":memory:");
  const runtime = new RoomRuntime();
  const service = new RoomService(database, config);
  const app = createApp({ config, database, runtime, service });
  return { config, database, runtime, service, app };
}

export type TestClientSocket = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

export async function startSocketTestServer({ sameOrigin = false } = {}): Promise<{
  httpServer: HttpServer;
  url: string;
  context: ReturnType<typeof createTestContext>;
}> {
  const httpServer = createServer();
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const address = httpServer.address() as AddressInfo;
  const url = `http://127.0.0.1:${address.port}`;
  const context = createTestContext(sameOrigin ? testConfig({ clientOrigin: url }) : testConfig());
  httpServer.on("request", context.app);
  createSocketServer(httpServer, context.config, context.database, context.service, context.runtime);
  return { httpServer, url, context };
}

export function cookieHeader(setCookie: string[] | string | undefined): string {
  const cookies = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

export function connectSocket(
  url: string,
  cookie: string,
  inviteCode: string,
  transports: Array<"websocket" | "polling"> = ["websocket"],
  headers: Record<string, string> = { Origin: "http://localhost:5173" }
): Promise<TestClientSocket> {
  return new Promise((resolve, reject) => {
    const socket: TestClientSocket = createClient(url, {
      transports,
      extraHeaders: { ...headers, Cookie: cookie },
      reconnection: false,
      timeout: 5_000
    });
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error("Socket connection timed out"));
    }, 6_000);
    socket.once("connect_error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.once("connect", () => socket.emit("room:join", { inviteCode }));
    socket.once("room:joined", () => {
      clearTimeout(timer);
      resolve(socket);
    });
  });
}
