export type RoomStatus = "active" | "closed";
export type SessionRole = "owner" | "guest";

export interface RoomRecord {
  id: string;
  inviteCode: string;
  name: string;
  ownerSessionId: string;
  isLocked: boolean;
  status: RoomStatus;
  maxParticipants: number;
  createdAt: string;
  expiresAt: string;
  closedAt: string | null;
}

export interface SessionRecord {
  id: string;
  roomId: string;
  displayName: string;
  sessionTokenHash: string;
  role: SessionRole;
  isBlocked: boolean;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string;
}

export interface MessageRecord {
  id: number;
  roomId: string;
  sessionId: string;
  content: string;
  createdAt: string;
  deletedAt: string | null;
  displayName: string;
}

export interface PublicParticipant {
  id: string;
  displayName: string;
  role: SessionRole;
  microphoneEnabled: boolean;
  speaking: boolean;
}

export interface PublicMessage {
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

export type TurnConfig = { urls: IceServerConfig["urls"] } & (
  { sharedSecret: string } | { username: string; credential: string }
);

export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  port: number;
  clientOrigin: string;
  databasePath: string;
  sessionTtlHours: number;
  roomTtlHours: number;
  iceServers: IceServerConfig[];
  turn?: TurnConfig;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}
