import type { PublicParticipant, SessionRecord } from "../types";
import { roomErrors } from "../utils/errors";

interface PresenceEntry {
  socketId: string;
  participant: PublicParticipant;
}

export interface AddPresenceResult {
  isNew: boolean;
  replacedSocketId: string | null;
}

export class RoomRuntime {
  private readonly presence = new Map<string, Map<string, PresenceEntry>>();
  private readonly activeScreens = new Map<string, string>();

  public add(roomId: string, session: SessionRecord, socketId: string, limit: number): AddPresenceResult {
    const roomPresence = this.presence.get(roomId) ?? new Map<string, PresenceEntry>();
    const existing = roomPresence.get(session.id);
    if (!existing && roomPresence.size >= limit) throw roomErrors.full();
    roomPresence.set(session.id, {
      socketId,
      participant: {
        id: session.id,
        displayName: session.displayName,
        role: session.role,
        microphoneEnabled: false,
        speaking: false
      }
    });
    this.presence.set(roomId, roomPresence);
    return { isNew: !existing, replacedSocketId: existing?.socketId ?? null };
  }

  public removeBySocket(roomId: string, socketId: string): PublicParticipant | null {
    const roomPresence = this.presence.get(roomId);
    if (!roomPresence) return null;
    for (const [sessionId, entry] of roomPresence) {
      if (entry.socketId === socketId) {
        roomPresence.delete(sessionId);
        if (roomPresence.size === 0) this.presence.delete(roomId);
        if (this.activeScreens.get(roomId) === sessionId) this.activeScreens.delete(roomId);
        return entry.participant;
      }
    }
    return null;
  }

  public removeSession(roomId: string, sessionId: string): PublicParticipant | null {
    const roomPresence = this.presence.get(roomId);
    const entry = roomPresence?.get(sessionId);
    if (!entry || !roomPresence) return null;
    roomPresence.delete(sessionId);
    if (roomPresence.size === 0) this.presence.delete(roomId);
    if (this.activeScreens.get(roomId) === sessionId) this.activeScreens.delete(roomId);
    return entry.participant;
  }

  public list(roomId: string): PublicParticipant[] {
    return [...(this.presence.get(roomId)?.values() ?? [])].map((entry) => entry.participant);
  }

  public count(roomId: string): number {
    return this.presence.get(roomId)?.size ?? 0;
  }

  public has(roomId: string, sessionId: string): boolean {
    return this.presence.get(roomId)?.has(sessionId) ?? false;
  }

  public socketId(roomId: string, sessionId: string): string | null {
    return this.presence.get(roomId)?.get(sessionId)?.socketId ?? null;
  }

  public updateMicrophone(roomId: string, sessionId: string, enabled: boolean): PublicParticipant | null {
    const entry = this.presence.get(roomId)?.get(sessionId);
    if (!entry) return null;
    entry.participant = { ...entry.participant, microphoneEnabled: enabled, speaking: enabled && entry.participant.speaking };
    return entry.participant;
  }

  public updateSpeaking(roomId: string, sessionId: string, speaking: boolean): PublicParticipant | null {
    const entry = this.presence.get(roomId)?.get(sessionId);
    if (!entry) return null;
    entry.participant = {
      ...entry.participant,
      speaking: entry.participant.microphoneEnabled && speaking
    };
    return entry.participant;
  }

  public requestScreen(roomId: string, sessionId: string): boolean {
    const active = this.activeScreens.get(roomId);
    if (active && active !== sessionId) return false;
    this.activeScreens.set(roomId, sessionId);
    return true;
  }

  public activeScreen(roomId: string): string | null {
    return this.activeScreens.get(roomId) ?? null;
  }

  public stopScreen(roomId: string, expectedSessionId?: string): string | null {
    const active = this.activeScreens.get(roomId);
    if (!active || (expectedSessionId && active !== expectedSessionId)) return null;
    this.activeScreens.delete(roomId);
    return active;
  }

  public clearRoom(roomId: string): string[] {
    const socketIds = [...(this.presence.get(roomId)?.values() ?? [])].map((entry) => entry.socketId);
    this.presence.delete(roomId);
    this.activeScreens.delete(roomId);
    return socketIds;
  }
}
