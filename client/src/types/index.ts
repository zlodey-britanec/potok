export type SessionRole = "owner" | "guest";
export type ConnectionStatus = "connected" | "lost" | "reconnecting" | "failed";

export interface SessionInfo {
  id: string;
  displayName: string;
  role: SessionRole;
}

export interface RoomInfo {
  inviteCode: string;
  name: string;
  isLocked: boolean;
  maxParticipants: number;
  activeParticipants?: number;
}

export interface Participant {
  id: string;
  displayName: string;
  role: SessionRole;
  microphoneEnabled: boolean;
  speaking: boolean;
}

export interface ChatMessage {
  id: number;
  sessionId: string;
  displayName: string;
  content: string;
  createdAt: string;
}

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface ApiErrorPayload {
  error: { code: string; message: string };
}

export interface RoomStatusResponse {
  room: RoomInfo;
  session: SessionInfo | null;
}

export interface BootstrapResponse {
  room: RoomInfo;
  session: SessionInfo;
  messages: ChatMessage[];
}
