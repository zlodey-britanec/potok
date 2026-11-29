import fs from "node:fs";
import path from "node:path";
import DatabaseDriver from "better-sqlite3";
import { databaseSchema } from "./schema";
import type { MessageRecord, RoomRecord, SessionRecord, SessionRole } from "../types";
import type { PersistenceStore } from "./PersistenceStore";

interface RoomRow {
  id: string;
  invite_code: string;
  name: string;
  owner_session_id: string;
  is_locked: number;
  status: "active" | "closed";
  max_participants: number;
  created_at: string;
  expires_at: string;
  closed_at: string | null;
}

interface SessionRow {
  id: string;
  room_id: string;
  display_name: string;
  session_token_hash: string;
  role: SessionRole;
  is_blocked: number;
  created_at: string;
  expires_at: string;
  last_seen_at: string;
}

interface MessageRow {
  id: number;
  room_id: string;
  session_id: string;
  content: string;
  created_at: string;
  deleted_at: string | null;
  display_name: string;
}

function mapRoom(row: RoomRow): RoomRecord {
  return {
    id: row.id,
    inviteCode: row.invite_code,
    name: row.name,
    ownerSessionId: row.owner_session_id,
    isLocked: Boolean(row.is_locked),
    status: row.status,
    maxParticipants: row.max_participants,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    closedAt: row.closed_at
  };
}

function mapSession(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    roomId: row.room_id,
    displayName: row.display_name,
    sessionTokenHash: row.session_token_hash,
    role: row.role,
    isBlocked: Boolean(row.is_blocked),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    lastSeenAt: row.last_seen_at
  };
}

function mapMessage(row: MessageRow): MessageRecord {
  return {
    id: row.id,
    roomId: row.room_id,
    sessionId: row.session_id,
    content: row.content,
    createdAt: row.created_at,
    deletedAt: row.deleted_at,
    displayName: row.display_name
  };
}

export class AppDatabase implements PersistenceStore {
  private readonly driver: DatabaseDriver.Database;

  public constructor(filePath: string) {
    if (filePath !== ":memory:") {
      if (!path.isAbsolute(filePath)) {
        throw new Error(`SQLite database path must be absolute: ${filePath}`);
      }
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
    }
    this.driver = new DatabaseDriver(filePath);
    this.driver.pragma("foreign_keys = ON");
    this.driver.exec(databaseSchema);
  }

  public checkReady(): void {
    this.driver.prepare("SELECT 1 FROM rooms LIMIT 0").get();
  }

  public close(): void {
    this.driver.close();
  }

  public createRoomWithOwner(room: RoomRecord, owner: SessionRecord): void {
    this.driver.transaction(() => {
      this.driver.prepare(`
        INSERT INTO rooms (id, invite_code, name, owner_session_id, is_locked, status, max_participants, created_at, expires_at, closed_at)
        VALUES (@id, @inviteCode, @name, @ownerSessionId, @isLocked, @status, @maxParticipants, @createdAt, @expiresAt, @closedAt)
      `).run({ ...room, isLocked: Number(room.isLocked) });
      this.insertSession(owner);
    })();
  }

  public insertSession(session: SessionRecord): void {
    this.driver.prepare(`
      INSERT INTO guest_sessions (id, room_id, display_name, session_token_hash, role, is_blocked, created_at, expires_at, last_seen_at)
      VALUES (@id, @roomId, @displayName, @sessionTokenHash, @role, @isBlocked, @createdAt, @expiresAt, @lastSeenAt)
    `).run({ ...session, isBlocked: Number(session.isBlocked) });
  }

  public findRoomByInviteCode(inviteCode: string): RoomRecord | null {
    const row = this.driver.prepare("SELECT * FROM rooms WHERE invite_code = ?").get(inviteCode) as RoomRow | undefined;
    return row ? mapRoom(row) : null;
  }

  public findRoomById(id: string): RoomRecord | null {
    const row = this.driver.prepare("SELECT * FROM rooms WHERE id = ?").get(id) as RoomRow | undefined;
    return row ? mapRoom(row) : null;
  }

  public findSessionByTokenHash(tokenHash: string): SessionRecord | null {
    const row = this.driver.prepare("SELECT * FROM guest_sessions WHERE session_token_hash = ?").get(tokenHash) as SessionRow | undefined;
    return row ? mapSession(row) : null;
  }

  public findSessionById(id: string): SessionRecord | null {
    const row = this.driver.prepare("SELECT * FROM guest_sessions WHERE id = ?").get(id) as SessionRow | undefined;
    return row ? mapSession(row) : null;
  }

  public touchSession(id: string, timestamp: string): void {
    this.driver.prepare("UPDATE guest_sessions SET last_seen_at = ? WHERE id = ?").run(timestamp, id);
  }

  public setRoomLocked(roomId: string, locked: boolean): void {
    this.driver.prepare("UPDATE rooms SET is_locked = ? WHERE id = ?").run(Number(locked), roomId);
  }

  public closeRoom(roomId: string, timestamp: string): void {
    this.driver.prepare("UPDATE rooms SET status = 'closed', closed_at = ? WHERE id = ?").run(timestamp, roomId);
  }

  public blockSession(id: string): void {
    this.driver.prepare("UPDATE guest_sessions SET is_blocked = 1 WHERE id = ?").run(id);
  }

  public insertMessage(roomId: string, sessionId: string, content: string, createdAt: string): MessageRecord {
    const result = this.driver.prepare(`
      INSERT INTO messages (room_id, session_id, content, created_at)
      VALUES (?, ?, ?, ?)
    `).run(roomId, sessionId, content, createdAt);
    const row = this.driver.prepare(`
      SELECT messages.*, guest_sessions.display_name
      FROM messages JOIN guest_sessions ON guest_sessions.id = messages.session_id
      WHERE messages.id = ?
    `).get(result.lastInsertRowid) as MessageRow;
    return mapMessage(row);
  }

  public listRecentMessages(roomId: string, limit = 50): MessageRecord[] {
    const rows = this.driver.prepare(`
      SELECT messages.*, guest_sessions.display_name
      FROM messages JOIN guest_sessions ON guest_sessions.id = messages.session_id
      WHERE messages.room_id = ? AND messages.deleted_at IS NULL
      ORDER BY messages.created_at DESC LIMIT ?
    `).all(roomId, limit) as MessageRow[];
    return rows.reverse().map(mapMessage);
  }

  public findMessageById(id: number): MessageRecord | null {
    const row = this.driver.prepare(`
      SELECT messages.*, guest_sessions.display_name
      FROM messages JOIN guest_sessions ON guest_sessions.id = messages.session_id
      WHERE messages.id = ?
    `).get(id) as MessageRow | undefined;
    return row ? mapMessage(row) : null;
  }

  public deleteMessage(id: number, timestamp: string): void {
    this.driver.prepare("UPDATE messages SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL").run(timestamp, id);
  }

  public addModerationAction(
    roomId: string,
    actorSessionId: string,
    targetSessionId: string | null,
    action: string,
    createdAt: string
  ): void {
    this.driver.prepare(`
      INSERT INTO moderation_actions (room_id, actor_session_id, target_session_id, action, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(roomId, actorSessionId, targetSessionId, action, createdAt);
  }

  public cleanupExpired(timestamp: string): number {
    const result = this.driver.prepare(`
      DELETE FROM rooms WHERE expires_at <= ? OR (status = 'closed' AND closed_at <= datetime(?, '-24 hours'))
    `).run(timestamp, timestamp);
    return result.changes;
  }
}
