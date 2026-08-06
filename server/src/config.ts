import path from "node:path";
import { z } from "zod";
import type { AppConfig, IceServerConfig } from "./types";

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  CLIENT_ORIGIN: z.string().default("http://localhost:5173"),
  DATABASE_PATH: z.string().optional(),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(24),
  ROOM_TTL_HOURS: z.coerce.number().positive().default(24),
  STUN_URL: z.string().default("stun:stun.l.google.com:19302"),
  TURN_URL: z.string().optional(),
  TURN_USERNAME: z.string().optional(),
  TURN_PASSWORD: z.string().optional()
});

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = environmentSchema.parse(environment);
  const iceServers: IceServerConfig[] = [];

  if (parsed.STUN_URL.trim()) {
    iceServers.push({ urls: parsed.STUN_URL.trim() });
  }

  const turnConfigured = Boolean(
    parsed.TURN_URL?.trim() && parsed.TURN_USERNAME?.trim() && parsed.TURN_PASSWORD?.trim()
  );

  if (turnConfigured && parsed.TURN_URL && parsed.TURN_USERNAME && parsed.TURN_PASSWORD) {
    iceServers.push({
      urls: parsed.TURN_URL.trim(),
      username: parsed.TURN_USERNAME,
      credential: parsed.TURN_PASSWORD
    });
  }

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    clientOrigin: parsed.CLIENT_ORIGIN,
    databasePath: parsed.DATABASE_PATH ?? path.resolve(process.cwd(), "server/data/app.sqlite"),
    sessionTtlHours: parsed.SESSION_TTL_HOURS,
    roomTtlHours: parsed.ROOM_TTL_HOURS,
    iceServers,
    turnConfigured
  };
}
