import type { MessageRecord, RoomRecord, SessionRecord } from "../types";

/**
 * Persistence boundary used by the application services.
 * A future PostgreSQL adapter can replace AppDatabase without changing room,
 * API, or Socket.IO contracts.
 */
export interface PersistenceStore {
  checkReady(): void | Promise<void>;
  close(): void;
  createRoomWithOwner(room: RoomRecord, owner: SessionRecord): void;
  insertSession(session: SessionRecord): void;
  findRoomByInviteCode(inviteCode: string): RoomRecord | null;
  findRoomById(id: string): RoomRecord | null;
  findSessionByTokenHash(tokenHash: string): SessionRecord | null;
  findSessionById(id: string): SessionRecord | null;
  touchSession(id: string, timestamp: string): void;
  setRoomLocked(roomId: string, locked: boolean): void;
  closeRoom(roomId: string, timestamp: string): void;
  blockSession(id: string): void;
  insertMessage(roomId: string, sessionId: string, content: string, createdAt: string): MessageRecord;
  listRecentMessages(roomId: string, limit?: number): MessageRecord[];
  findMessageById(id: number): MessageRecord | null;
  deleteMessage(id: number, timestamp: string): void;
  addModerationAction(
    roomId: string,
    actorSessionId: string,
    targetSessionId: string | null,
    action: string,
    createdAt: string
  ): void;
  cleanupExpired(timestamp: string): number;
}
