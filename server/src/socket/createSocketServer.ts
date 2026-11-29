import type { Server as HttpServer } from "node:http";
import { z, ZodError } from "zod";
import { Server as SocketServer, type Socket } from "socket.io";
import type { AppConfig, RoomRecord, SessionRecord } from "../types";
import type { PersistenceStore } from "../database/PersistenceStore";
import { RoomService } from "../rooms/RoomService";
import { RoomRuntime } from "../rooms/RoomRuntime";
import { SESSION_COOKIE, readCookieHeader } from "../sessions/cookies";
import { AppError, roomErrors } from "../utils/errors";
import { inviteCodeSchema, messageContentSchema } from "../rooms/validation";
import { EventRateLimiter } from "./rateLimit";
import type {
  Ack,
  ClientToServerEvents,
  ServerToClientEvents,
  SocketData,
  SocketErrorPayload
} from "./events";

type VoiceSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const signalDescriptionSchema = z.object({
  targetSessionId: z.string().uuid(),
  description: z.object({
    type: z.enum(["offer", "answer"]),
    sdp: z.string()
  })
});

const iceCandidateSchema = z.object({
  targetSessionId: z.string().uuid(),
  candidate: z.object({
    candidate: z.string(),
    sdpMid: z.string().nullable().optional(),
    sdpMLineIndex: z.number().int().nullable().optional(),
    usernameFragment: z.string().nullable().optional()
  })
});

function socketError(error: unknown): SocketErrorPayload {
  if (error instanceof AppError) return { code: error.code, message: error.message };
  if (error instanceof ZodError) return { code: "VALIDATION_ERROR", message: error.issues[0]?.message ?? "Некорректные данные" };
  return { code: "INTERNAL_ERROR", message: "Не удалось выполнить действие" };
}

function fail<T>(ack: Ack<T>, error: unknown): void {
  ack({ ok: false, error: socketError(error) });
}

interface AuthorizedContext {
  room: RoomRecord;
  session: SessionRecord;
}

export function createSocketServer(
  httpServer: HttpServer,
  config: AppConfig,
  database: PersistenceStore,
  service: RoomService,
  runtime: RoomRuntime
): SocketServer<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData> {
  const clientHost = new URL(config.clientOrigin).host;
  const io = new SocketServer<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(httpServer, {
    cors: {
      origin: config.clientOrigin,
      credentials: true,
      methods: ["GET", "POST"]
    },
    allowRequest: (request, callback) => {
      const origin = request.headers.origin;
      // Same-origin polling GETs can omit Origin. WebSocket upgrades still require it.
      const sameOriginPolling = request.method === "GET"
        && request.headers.upgrade === undefined
        && request.headers["sec-fetch-site"] === "same-origin"
        && request.headers.host?.toLowerCase() === clientHost;
      callback(null, origin === undefined ? sameOriginPolling : origin === config.clientOrigin);
    },
    transports: ["websocket", "polling"],
    pingTimeout: 20_000,
    pingInterval: 25_000
  });
  const eventLimiter = new EventRateLimiter();

  const roomChannel = (roomId: string): string => `room:${roomId}`;

  function authorize(socket: VoiceSocket): AuthorizedContext {
    const { roomId, sessionId } = socket.data;
    if (!roomId || !sessionId || !runtime.has(roomId, sessionId)) throw roomErrors.unauthorized();
    const room = database.findRoomById(roomId);
    if (!room) throw roomErrors.notFound();
    if (room.status === "closed" || room.expiresAt <= new Date().toISOString()) throw roomErrors.closed();
    const token = readCookieHeader(socket.handshake.headers.cookie, SESSION_COOKIE);
    const session = service.authenticate(token, room.id);
    if (session.id !== sessionId) throw roomErrors.unauthorized();
    return { room, session };
  }

  function relayTarget(socket: VoiceSocket, roomId: string, targetSessionId: string): string {
    const targetSocketId = runtime.socketId(roomId, targetSessionId);
    if (!targetSocketId || targetSocketId === socket.id) {
      throw new AppError(404, "PEER_NOT_FOUND", "Участник недоступен");
    }
    return targetSocketId;
  }

  io.on("connection", (socket) => {
    socket.use((_packet, next) => {
      if (!eventLimiter.allow(`all:${socket.id}`, 100, 10_000)) {
        socket.emit("system:error", { code: "RATE_LIMIT", message: "Слишком много действий. Попробуйте чуть позже" });
        next(new Error("rate limit"));
        return;
      }
      next();
    });

    socket.on("room:join", (rawPayload) => {
      try {
        const payload = z.object({ inviteCode: inviteCodeSchema }).parse(rawPayload);
        const room = service.getOpenRoom(payload.inviteCode);
        const token = readCookieHeader(socket.handshake.headers.cookie, SESSION_COOKIE);
        const session = service.authenticate(token, room.id);
        const presence = runtime.add(room.id, session, socket.id, room.maxParticipants);
        socket.data.roomId = room.id;
        socket.data.inviteCode = room.inviteCode;
        socket.data.sessionId = session.id;
        void socket.join(roomChannel(room.id));

        if (presence.replacedSocketId && presence.replacedSocketId !== socket.id) {
          io.sockets.sockets.get(presence.replacedSocketId)?.disconnect(true);
        }

        const participant = runtime.list(room.id).find((item) => item.id === session.id);
        if (participant) socket.to(roomChannel(room.id)).emit("room:participant-joined", participant);
        io.to(roomChannel(room.id)).emit("room:participants", runtime.list(room.id));
        socket.emit("room:joined", {
          sessionId: session.id,
          room: {
            id: room.id,
            inviteCode: room.inviteCode,
            name: room.name,
            isLocked: room.isLocked,
            maxParticipants: room.maxParticipants
          },
          participants: runtime.list(room.id),
          messages: service.listMessages(room.id),
          activeScreenSessionId: runtime.activeScreen(room.id)
        });
      } catch (error) {
        socket.emit("system:error", socketError(error));
      }
    });

    socket.on("room:leave", () => socket.disconnect(true));

    socket.on("room:locked", (ack) => {
      try {
        const { room, session } = authorize(socket);
        service.setLocked(room, session, true);
        io.to(roomChannel(room.id)).emit("room:locked");
        ack({ ok: true, data: undefined });
      } catch (error) {
        fail(ack, error);
      }
    });

    socket.on("room:unlocked", (ack) => {
      try {
        const { room, session } = authorize(socket);
        service.setLocked(room, session, false);
        io.to(roomChannel(room.id)).emit("room:unlocked");
        ack({ ok: true, data: undefined });
      } catch (error) {
        fail(ack, error);
      }
    });

    socket.on("room:closed", (ack) => {
      try {
        const { room, session } = authorize(socket);
        service.closeRoom(room, session);
        io.to(roomChannel(room.id)).emit("room:closed");
        ack({ ok: true, data: undefined });
        const socketIds = runtime.clearRoom(room.id);
        setTimeout(() => {
          for (const socketId of socketIds) io.sockets.sockets.get(socketId)?.disconnect(true);
        }, 100);
      } catch (error) {
        fail(ack, error);
      }
    });

    socket.on("peer:offer", (rawPayload) => {
      try {
        const payload = signalDescriptionSchema.parse(rawPayload);
        const { room, session } = authorize(socket);
        const targetSocketId = relayTarget(socket, room.id, payload.targetSessionId);
        io.to(targetSocketId).emit("peer:offer", {
          senderSessionId: session.id,
          description: { type: payload.description.type, sdp: payload.description.sdp }
        });
      } catch (error) {
        socket.emit("system:error", socketError(error));
      }
    });

    socket.on("peer:answer", (rawPayload) => {
      try {
        const payload = signalDescriptionSchema.parse(rawPayload);
        const { room, session } = authorize(socket);
        const targetSocketId = relayTarget(socket, room.id, payload.targetSessionId);
        io.to(targetSocketId).emit("peer:answer", {
          senderSessionId: session.id,
          description: { type: payload.description.type, sdp: payload.description.sdp }
        });
      } catch (error) {
        socket.emit("system:error", socketError(error));
      }
    });

    socket.on("peer:ice-candidate", (rawPayload) => {
      try {
        const payload = iceCandidateSchema.parse(rawPayload);
        const { room, session } = authorize(socket);
        const targetSocketId = relayTarget(socket, room.id, payload.targetSessionId);
        const candidate: RTCIceCandidateInit = {
          candidate: payload.candidate.candidate,
          ...(payload.candidate.sdpMid !== undefined ? { sdpMid: payload.candidate.sdpMid } : {}),
          ...(payload.candidate.sdpMLineIndex !== undefined ? { sdpMLineIndex: payload.candidate.sdpMLineIndex } : {}),
          ...(payload.candidate.usernameFragment !== undefined ? { usernameFragment: payload.candidate.usernameFragment } : {})
        };
        io.to(targetSocketId).emit("peer:ice-candidate", { senderSessionId: session.id, candidate });
      } catch (error) {
        socket.emit("system:error", socketError(error));
      }
    });

    socket.on("media:microphone-state", (rawPayload) => {
      try {
        const payload = z.object({ enabled: z.boolean() }).parse(rawPayload);
        const { room, session } = authorize(socket);
        runtime.updateMicrophone(room.id, session.id, payload.enabled);
        io.to(roomChannel(room.id)).emit("media:microphone-state", { sessionId: session.id, enabled: payload.enabled });
      } catch (error) {
        socket.emit("system:error", socketError(error));
      }
    });

    socket.on("media:speaking-state", (rawPayload) => {
      try {
        const payload = z.object({ speaking: z.boolean() }).parse(rawPayload);
        const { room, session } = authorize(socket);
        if (!eventLimiter.allow(`speaking:${socket.id}`, 10, 2_000)) return;
        const participant = runtime.updateSpeaking(room.id, session.id, payload.speaking);
        io.to(roomChannel(room.id)).emit("media:speaking-state", {
          sessionId: session.id,
          speaking: participant?.speaking ?? false
        });
      } catch (error) {
        socket.emit("system:error", socketError(error));
      }
    });

    socket.on("screen:start-request", (ack) => {
      try {
        const { room, session } = authorize(socket);
        if (!runtime.requestScreen(room.id, session.id)) {
          const error = { code: "SCREEN_BUSY", message: "Другой участник уже демонстрирует экран" };
          socket.emit("screen:share-denied", error);
          ack({ ok: false, error });
          return;
        }
        io.to(roomChannel(room.id)).emit("screen:started", { sessionId: session.id });
        ack({ ok: true, data: { granted: true } });
      } catch (error) {
        fail(ack, error);
      }
    });

    socket.on("screen:stopped", () => {
      try {
        const { room, session } = authorize(socket);
        if (runtime.stopScreen(room.id, session.id)) {
          io.to(roomChannel(room.id)).emit("screen:stopped", { sessionId: session.id });
        }
      } catch (error) {
        socket.emit("system:error", socketError(error));
      }
    });

    socket.on("chat:send", (rawPayload, ack) => {
      try {
        if (!eventLimiter.allow(`chat:${socket.id}`, 5, 10_000)) {
          throw new AppError(429, "CHAT_RATE_LIMIT", "Слишком много сообщений. Подождите немного");
        }
        const payload = z.object({ content: messageContentSchema }).parse(rawPayload);
        const { room, session } = authorize(socket);
        const message = service.createMessage(room, session, payload.content);
        io.to(roomChannel(room.id)).emit("chat:message", message);
        ack({ ok: true, data: undefined });
      } catch (error) {
        fail(ack, error);
      }
    });

    socket.on("chat:delete", (rawPayload, ack) => {
      try {
        const payload = z.object({ messageId: z.number().int().positive() }).parse(rawPayload);
        const { room, session } = authorize(socket);
        service.deleteMessage(room, session, payload.messageId);
        io.to(roomChannel(room.id)).emit("chat:delete", payload);
        ack({ ok: true, data: undefined });
      } catch (error) {
        fail(ack, error);
      }
    });

    socket.on("moderation:kick", (rawPayload, ack) => {
      try {
        const payload = z.object({ targetSessionId: z.string().uuid() }).parse(rawPayload);
        const { room, session } = authorize(socket);
        const target = service.kick(room, session, payload.targetSessionId);
        const targetSocketId = runtime.socketId(room.id, target.id);
        runtime.removeSession(room.id, target.id);
        if (targetSocketId) {
          io.to(targetSocketId).emit("moderation:kick", { message: "Владелец удалил вас из комнаты" });
          setTimeout(() => io.sockets.sockets.get(targetSocketId)?.disconnect(true), 100);
        }
        io.to(roomChannel(room.id)).emit("room:participant-left", { sessionId: target.id });
        io.to(roomChannel(room.id)).emit("room:participants", runtime.list(room.id));
        ack({ ok: true, data: undefined });
      } catch (error) {
        fail(ack, error);
      }
    });

    socket.on("moderation:stop-screen", (rawPayload, ack) => {
      try {
        const payload = z.object({ targetSessionId: z.string().uuid() }).parse(rawPayload);
        const { room, session } = authorize(socket);
        service.assertOwner(session, room);
        const stoppedSessionId = runtime.stopScreen(room.id, payload.targetSessionId);
        if (!stoppedSessionId) throw new AppError(409, "SCREEN_NOT_ACTIVE", "Демонстрация уже завершена");
        database.addModerationAction(room.id, session.id, stoppedSessionId, "stop-screen", new Date().toISOString());
        io.to(roomChannel(room.id)).emit("screen:stopped", { sessionId: stoppedSessionId });
        ack({ ok: true, data: undefined });
      } catch (error) {
        fail(ack, error);
      }
    });

    socket.on("disconnect", () => {
      eventLimiter.clearPrefix(`all:${socket.id}`);
      eventLimiter.clearPrefix(`chat:${socket.id}`);
      eventLimiter.clearPrefix(`speaking:${socket.id}`);
      const { roomId, sessionId } = socket.data;
      if (!roomId || !sessionId) return;
      const wasScreenSharing = runtime.activeScreen(roomId) === sessionId;
      const removed = runtime.removeBySocket(roomId, socket.id);
      if (!removed) return;
      if (wasScreenSharing) io.to(roomChannel(roomId)).emit("screen:stopped", { sessionId });
      socket.to(roomChannel(roomId)).emit("room:participant-left", { sessionId });
      io.to(roomChannel(roomId)).emit("room:participants", runtime.list(roomId));
    });
  });

  return io;
}
