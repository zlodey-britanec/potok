import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "../types/socket";

export type VoiceSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function createVoiceSocket(): VoiceSocket {
  return io({
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: 8,
    reconnectionDelay: 800,
    reconnectionDelayMax: 5_000,
    timeout: 10_000
  });
}
