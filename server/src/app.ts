import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import type { AppConfig, IceServerConfig, TurnConfig } from "./types";
import type { PersistenceStore } from "./database/PersistenceStore";
import { RoomService } from "./rooms/RoomService";
import { RoomRuntime } from "./rooms/RoomRuntime";
import { createRoomSchema, inviteCodeSchema, joinRoomSchema } from "./rooms/validation";
import { SESSION_COOKIE, readSessionToken, sessionCookieOptions } from "./sessions/cookies";
import { roomErrors } from "./utils/errors";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";

export interface AppDependencies {
  config: AppConfig;
  database: PersistenceStore;
  service: RoomService;
  runtime: RoomRuntime;
}

export function resolveClientDistPath(): string {
  return path.resolve(__dirname, "..", "..", "client", "dist");
}

function isBackendPath(pathname: string): boolean {
  return pathname === "/api"
    || pathname.startsWith("/api/")
    || pathname === "/socket.io"
    || pathname.startsWith("/socket.io/");
}

function turnIceServer(turn: TurnConfig, sessionId: string, expiresAt: number): IceServerConfig {
  if (!("sharedSecret" in turn)) return turn;
  const username = `${Math.floor(expiresAt / 1000)}:${sessionId}`;
  const credential = createHmac("sha1", turn.sharedSecret).update(username).digest("base64");
  return { urls: turn.urls, username, credential };
}

export function createApp(dependencies: AppDependencies): Express {
  const { config, database, service, runtime } = dependencies;
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(config.nodeEnv === "production" ? helmet() : helmet({ contentSecurityPolicy: false }));
  app.use(express.json({ limit: "16kb" }));
  app.use(cookieParser());
  app.use("/api", (_request, response, next) => {
    response.set("Cache-Control", "private, no-store");
    next();
  });
  app.get("/api/health", (_request, response) => response.json({ status: "ok" }));

  const apiLimiter = rateLimit({
    windowMs: 60_000,
    limit: config.nodeEnv === "test" ? 10_000 : 120,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMIT", message: "Слишком много запросов. Попробуйте позже" } }
  });
  const roomCreationLimiter = rateLimit({
    windowMs: 10 * 60_000,
    limit: config.nodeEnv === "test" ? 10_000 : 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: { code: "CREATE_RATE_LIMIT", message: "Слишком много созданных комнат" } }
  });
  app.use("/api", apiLimiter);

  app.get("/api/ready", async (_request, response) => {
    try {
      await database.checkReady();
      response.json({ status: "ok" });
    } catch {
      response.status(503).json({ status: "unavailable" });
    }
  });
  app.get("/api/config", (request, response) => {
    const iceServers = [...config.iceServers];
    const session = config.turn ? service.findSessionFromToken(readSessionToken(request)) : null;
    const room = session && !session.isBlocked ? database.findRoomById(session.roomId) : null;
    if (config.turn && session && room?.status === "active") {
      const expiresAt = Math.min(Date.parse(session.expiresAt), Date.parse(room.expiresAt));
      if (expiresAt > Date.now()) iceServers.push(turnIceServer(config.turn, session.id, expiresAt));
    }
    response.json({ iceServers });
  });

  app.post("/api/rooms", roomCreationLimiter, (request, response, next) => {
    try {
      const input = createRoomSchema.parse(request.body ?? {});
      const created = service.createRoom(input.name);
      response.cookie(SESSION_COOKIE, created.token, sessionCookieOptions(config));
      response.status(201).json({
        room: {
          inviteCode: created.room.inviteCode,
          name: created.room.name,
          role: created.owner.role
        }
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/rooms/:inviteCode", (request, response, next) => {
    try {
      const inviteCode = inviteCodeSchema.parse(request.params.inviteCode);
      const room = service.getOpenRoom(inviteCode);
      const session = service.findSessionFromToken(readSessionToken(request));
      const validSession = session?.roomId === room.id && !session.isBlocked && session.expiresAt > new Date().toISOString();
      response.json({
        room: {
          inviteCode: room.inviteCode,
          name: room.name,
          isLocked: room.isLocked,
          maxParticipants: room.maxParticipants,
          activeParticipants: runtime.count(room.id)
        },
        session: validSession && session
          ? { id: session.id, displayName: session.displayName, role: session.role }
          : null
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/rooms/:inviteCode/join", (request, response, next) => {
    try {
      const inviteCode = inviteCodeSchema.parse(request.params.inviteCode);
      const input = joinRoomSchema.parse(request.body);
      const room = service.getOpenRoom(inviteCode);
      const token = readSessionToken(request);
      const existing = service.findSessionFromToken(token);
      const isReturning = existing?.roomId === room.id && !existing.isBlocked && existing.expiresAt > new Date().toISOString();
      if (!isReturning && runtime.count(room.id) >= room.maxParticipants) throw roomErrors.full();
      const joined = service.joinRoom(inviteCode, input.displayName, token);
      response.cookie(SESSION_COOKIE, joined.token, sessionCookieOptions(config));
      response.status(201).json({
        session: { id: joined.session.id, displayName: joined.session.displayName, role: joined.session.role },
        room: { inviteCode: joined.room.inviteCode, name: joined.room.name }
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/rooms/:inviteCode/bootstrap", (request, response, next) => {
    try {
      const inviteCode = inviteCodeSchema.parse(request.params.inviteCode);
      const room = service.getOpenRoom(inviteCode);
      const session = service.authenticate(readSessionToken(request), room.id);
      response.json({
        room: {
          inviteCode: room.inviteCode,
          name: room.name,
          isLocked: room.isLocked,
          maxParticipants: room.maxParticipants
        },
        session: { id: session.id, displayName: session.displayName, role: session.role },
        messages: service.listMessages(room.id)
      });
    } catch (error) {
      next(error);
    }
  });

  if (config.nodeEnv === "production") {
    const clientDirectory = resolveClientDistPath();
    const clientIndexFile = path.join(clientDirectory, "index.html");

    if (!fs.existsSync(clientIndexFile)) {
      throw new Error(`Client production build was not found: ${clientIndexFile}. Run npm run build first.`);
    }

    app.use(express.static(clientDirectory, { maxAge: "1d", index: false }));
    app.use((request, response, next) => {
      const isPageRequest = request.method === "GET" || request.method === "HEAD";
      if (isPageRequest && !isBackendPath(request.path)) {
        response.set("Cache-Control", "private, no-store");
        response.sendFile(clientIndexFile, { cacheControl: false });
        return;
      }
      next();
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
