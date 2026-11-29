import type { AppConfig, PublicMessage, RoomRecord, SessionRecord } from "../types";
import type { PersistenceStore } from "../database/PersistenceStore";
import { AppError, roomErrors } from "../utils/errors";
import { addHoursIso, nowIso } from "../utils/time";
import { generateId, generateInviteCode, generateSessionToken, hashSessionToken } from "../utils/ids";

export interface CreatedRoom {
  room: RoomRecord;
  owner: SessionRecord;
  token: string;
}

export interface JoinedRoom {
  room: RoomRecord;
  session: SessionRecord;
  token: string;
}

export class RoomService {
  public constructor(
    private readonly database: PersistenceStore,
    private readonly config: AppConfig
  ) {}

  public createRoom(name = "Голосовая комната"): CreatedRoom {
    const timestamp = nowIso();
    const roomId = generateId();
    const ownerId = generateId();
    const token = generateSessionToken();
    let inviteCode = generateInviteCode();
    while (this.database.findRoomByInviteCode(inviteCode)) inviteCode = generateInviteCode();

    const room: RoomRecord = {
      id: roomId,
      inviteCode,
      name,
      ownerSessionId: ownerId,
      isLocked: false,
      status: "active",
      maxParticipants: 6,
      createdAt: timestamp,
      expiresAt: addHoursIso(this.config.roomTtlHours),
      closedAt: null
    };
    const owner: SessionRecord = {
      id: ownerId,
      roomId,
      displayName: "Владелец",
      sessionTokenHash: hashSessionToken(token),
      role: "owner",
      isBlocked: false,
      createdAt: timestamp,
      expiresAt: addHoursIso(this.config.sessionTtlHours),
      lastSeenAt: timestamp
    };
    this.database.createRoomWithOwner(room, owner);
    return { room, owner, token };
  }

  public getOpenRoom(inviteCode: string): RoomRecord {
    const room = this.database.findRoomByInviteCode(inviteCode);
    if (!room) throw roomErrors.notFound();
    if (room.status === "closed" || room.expiresAt <= nowIso()) throw roomErrors.closed();
    return room;
  }

  public findSessionFromToken(token: string | null): SessionRecord | null {
    if (!token) return null;
    return this.database.findSessionByTokenHash(hashSessionToken(token));
  }

  public authenticate(token: string | null, roomId?: string): SessionRecord {
    const session = this.findSessionFromToken(token);
    if (!session || session.expiresAt <= nowIso()) throw roomErrors.unauthorized();
    if (roomId && session.roomId !== roomId) throw roomErrors.unauthorized();
    if (session.isBlocked) throw roomErrors.blocked();
    this.database.touchSession(session.id, nowIso());
    return session;
  }

  public joinRoom(inviteCode: string, displayName: string, currentToken: string | null): JoinedRoom {
    const room = this.getOpenRoom(inviteCode);
    const currentSession = this.findSessionFromToken(currentToken);
    if (currentSession?.roomId === room.id) {
      if (currentSession.isBlocked) throw roomErrors.blocked();
      if (currentSession.expiresAt > nowIso()) {
        return { room, session: currentSession, token: currentToken ?? "" };
      }
    }
    if (room.isLocked) throw roomErrors.locked();

    const timestamp = nowIso();
    const token = generateSessionToken();
    const session: SessionRecord = {
      id: generateId(),
      roomId: room.id,
      displayName,
      sessionTokenHash: hashSessionToken(token),
      role: "guest",
      isBlocked: false,
      createdAt: timestamp,
      expiresAt: addHoursIso(this.config.sessionTtlHours),
      lastSeenAt: timestamp
    };
    this.database.insertSession(session);
    return { room, session, token };
  }

  public assertOwner(session: SessionRecord, room: RoomRecord): void {
    if (session.roomId !== room.id || session.role !== "owner" || room.ownerSessionId !== session.id) {
      throw roomErrors.forbidden();
    }
  }

  public setLocked(room: RoomRecord, actor: SessionRecord, locked: boolean): RoomRecord {
    this.assertOwner(actor, room);
    this.database.setRoomLocked(room.id, locked);
    this.database.addModerationAction(room.id, actor.id, null, locked ? "lock" : "unlock", nowIso());
    return { ...room, isLocked: locked };
  }

  public kick(room: RoomRecord, actor: SessionRecord, targetSessionId: string): SessionRecord {
    this.assertOwner(actor, room);
    const target = this.database.findSessionById(targetSessionId);
    if (!target || target.roomId !== room.id) throw new AppError(404, "PARTICIPANT_NOT_FOUND", "Участник не найден");
    if (target.role === "owner") throw roomErrors.forbidden();
    this.database.blockSession(target.id);
    this.database.addModerationAction(room.id, actor.id, target.id, "kick", nowIso());
    return target;
  }

  public closeRoom(room: RoomRecord, actor: SessionRecord): void {
    this.assertOwner(actor, room);
    const timestamp = nowIso();
    this.database.closeRoom(room.id, timestamp);
    this.database.addModerationAction(room.id, actor.id, null, "close", timestamp);
  }

  public createMessage(room: RoomRecord, actor: SessionRecord, content: string): PublicMessage {
    if (actor.roomId !== room.id) throw roomErrors.forbidden();
    const message = this.database.insertMessage(room.id, actor.id, content, nowIso());
    return {
      id: message.id,
      sessionId: message.sessionId,
      displayName: message.displayName,
      content: message.content,
      createdAt: message.createdAt
    };
  }

  public listMessages(roomId: string): PublicMessage[] {
    return this.database.listRecentMessages(roomId).map((message) => ({
      id: message.id,
      sessionId: message.sessionId,
      displayName: message.displayName,
      content: message.content,
      createdAt: message.createdAt
    }));
  }

  public deleteMessage(room: RoomRecord, actor: SessionRecord, messageId: number): void {
    this.assertOwner(actor, room);
    const message = this.database.findMessageById(messageId);
    if (!message || message.roomId !== room.id || message.deletedAt) {
      throw new AppError(404, "MESSAGE_NOT_FOUND", "Сообщение не найдено");
    }
    this.database.deleteMessage(message.id, nowIso());
    this.database.addModerationAction(room.id, actor.id, message.sessionId, "delete-message", nowIso());
  }
}
