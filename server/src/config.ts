import path from "node:path";
import { z } from "zod";
import type { AppConfig, IceServerConfig, TurnConfig } from "./types";

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  CLIENT_ORIGIN: z.string().optional(),
  RENDER_EXTERNAL_URL: z.string().optional(),
  DATABASE_PATH: z.string().optional(),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(24),
  ROOM_TTL_HOURS: z.coerce.number().positive().default(24),
  STUN_URL: z.string().default("stun:stun.l.google.com:19302"),
  TURN_URL: z.string().optional(),
  TURN_USERNAME: z.string().optional(),
  TURN_PASSWORD: z.string().optional(),
  TURN_SHARED_SECRET: z.string().optional()
});

function resolveClientOrigin(value: string | undefined, nodeEnv: AppConfig["nodeEnv"]): string {
  const candidate = value?.trim();
  if (!candidate) {
    if (nodeEnv === "production") {
      throw new Error("Set CLIENT_ORIGIN when NODE_ENV=production and RENDER_EXTERNAL_URL is unavailable");
    }
    return "http://localhost:5173";
  }

  const url = new URL(candidate);
  if (!["http:", "https:"].includes(url.protocol) || url.origin !== candidate.replace(/\/$/, "")) {
    throw new Error("CLIENT_ORIGIN must be an HTTP(S) origin without a path");
  }
  return url.origin;
}

function resolveDatabasePath(value: string | undefined): string {
  const candidate = value?.trim();
  if (!candidate) return path.resolve(__dirname, "..", "data", "app.sqlite");
  if (candidate === ":memory:") return candidate;
  return path.isAbsolute(candidate) ? path.normalize(candidate) : path.resolve(__dirname, "..", candidate);
}

function normalizeIceUrl(value: string, scheme: "stun" | "turn"): string {
  const candidate = value.trim();
  return candidate && !/^(?:stun|stuns|turn|turns):/i.test(candidate) ? `${scheme}:${candidate}` : candidate;
}

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = environmentSchema.parse(environment);
  const iceServers: IceServerConfig[] = [];

  if (parsed.STUN_URL.trim()) {
    iceServers.push({ urls: normalizeIceUrl(parsed.STUN_URL, "stun") });
  }

  const turnUrls = parsed.TURN_URL?.split(",")
    .map((url) => normalizeIceUrl(url, "turn"))
    .filter((url) => /^turns?:/i.test(url)) ?? [];
  const urls = turnUrls.length === 1 ? turnUrls[0] : turnUrls;
  const sharedSecret = parsed.TURN_SHARED_SECRET?.trim();
  const username = parsed.TURN_USERNAME?.trim();
  const credential = parsed.TURN_PASSWORD;
  let turn: TurnConfig | undefined;
  if (urls && turnUrls.length > 0) {
    if (sharedSecret) turn = { urls, sharedSecret };
    else if (username && credential?.trim()) turn = { urls, username, credential };
  }

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    clientOrigin: resolveClientOrigin(
      parsed.CLIENT_ORIGIN?.trim() || (parsed.NODE_ENV === "production" ? parsed.RENDER_EXTERNAL_URL : undefined),
      parsed.NODE_ENV
    ),
    databasePath: resolveDatabasePath(parsed.DATABASE_PATH),
    sessionTtlHours: parsed.SESSION_TTL_HOURS,
    roomTtlHours: parsed.ROOM_TTL_HOURS,
    iceServers,
    ...(turn ? { turn } : {})
  };
}
