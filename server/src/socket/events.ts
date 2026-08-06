import type { PublicMessage, PublicParticipant } from "../types";

export interface SocketErrorPayload {
  code: string;
  message: string;
}

export type Ack<T = undefined> = (result: { ok: true; data: T } | { ok: false; error: SocketErrorPayload }) => void;

export interface JoinedPayload {
  sessionId: string;
  room: { id: string; inviteCode: string; name: string; isLocked: boolean; maxParticipants: number };
  participants: PublicParticipant[];
  messages: PublicMessage[];
  activeScreenSessionId: string | null;
}

export interface ServerToClientEvents {
  "room:joined": (payload: JoinedPayload) => void;
  "room:participant-joined": (participant: PublicParticipant) => void;
  "room:participant-left": (payload: { sessionId: string }) => void;
  "room:participants": (participants: PublicParticipant[]) => void;
  "room:locked": () => void;
  "room:unlocked": () => void;
  "room:closed": () => void;
  "peer:offer": (payload: { senderSessionId: string; description: RTCSessionDescriptionInit }) => void;
  "peer:answer": (payload: { senderSessionId: string; description: RTCSessionDescriptionInit }) => void;
  "peer:ice-candidate": (payload: { senderSessionId: string; candidate: RTCIceCandidateInit }) => void;
  "media:microphone-state": (payload: { sessionId: string; enabled: boolean }) => void;
  "media:speaking-state": (payload: { sessionId: string; speaking: boolean }) => void;
  "screen:started": (payload: { sessionId: string }) => void;
  "screen:stopped": (payload: { sessionId: string }) => void;
  "screen:share-denied": (payload: SocketErrorPayload) => void;
  "chat:message": (message: PublicMessage) => void;
  "chat:delete": (payload: { messageId: number }) => void;
  "moderation:kick": (payload: { message: string }) => void;
  "system:error": (payload: SocketErrorPayload) => void;
}

export interface ClientToServerEvents {
  "room:join": (payload: { inviteCode: string }) => void;
  "room:leave": () => void;
  "room:locked": (ack: Ack) => void;
  "room:unlocked": (ack: Ack) => void;
  "room:closed": (ack: Ack) => void;
  "peer:offer": (payload: { targetSessionId: string; description: RTCSessionDescriptionInit }) => void;
  "peer:answer": (payload: { targetSessionId: string; description: RTCSessionDescriptionInit }) => void;
  "peer:ice-candidate": (payload: { targetSessionId: string; candidate: RTCIceCandidateInit }) => void;
  "media:microphone-state": (payload: { enabled: boolean }) => void;
  "media:speaking-state": (payload: { speaking: boolean }) => void;
  "screen:start-request": (ack: Ack<{ granted: true }>) => void;
  "screen:stopped": () => void;
  "chat:send": (payload: { content: string }, ack: Ack) => void;
  "chat:delete": (payload: { messageId: number }, ack: Ack) => void;
  "moderation:kick": (payload: { targetSessionId: string }, ack: Ack) => void;
  "moderation:stop-screen": (payload: { targetSessionId: string }, ack: Ack) => void;
}

export interface SocketData {
  roomId?: string;
  inviteCode?: string;
  sessionId?: string;
}
