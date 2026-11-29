import "dotenv/config";
import { createServer } from "node:http";
import { loadConfig } from "./config";
import { AppDatabase } from "./database/Database";
import { RoomRuntime } from "./rooms/RoomRuntime";
import { RoomService } from "./rooms/RoomService";
import { createApp } from "./app";
import { createSocketServer } from "./socket/createSocketServer";

const config = loadConfig();
const database = new AppDatabase(config.databasePath);
const runtime = new RoomRuntime();
const service = new RoomService(database, config);
const app = createApp({ config, database, runtime, service });
const httpServer = createServer(app);
const io = createSocketServer(httpServer, config, database, service, runtime);

if (!config.turn) {
  console.warn("TURN server is not configured. Some users may be unable to connect.");
}
if (config.nodeEnv === "production") {
  console.warn("SQLite on ephemeral storage loses rooms, sessions, and messages when the instance is replaced.");
}

const cleanupTimer = setInterval(() => {
  const removed = database.cleanupExpired(new Date().toISOString());
  if (removed > 0) console.info(`Removed ${removed} expired room(s).`);
}, 60 * 60 * 1000);
cleanupTimer.unref();

httpServer.listen(config.port, "0.0.0.0", () => {
  console.info(`Voice Social is listening on 0.0.0.0:${config.port}`);
});

let shuttingDown = false;

async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(cleanupTimer);
  const deadline = setTimeout(() => {
    console.error("Timed out while stopping the application.");
    process.exit(1);
  }, 8_000).unref();
  try {
    // Socket.IO closes both active transports and the attached HTTP server.
    await io.close();
    database.close();
  } catch (error) {
    console.error("Failed to stop the application.", error);
    process.exitCode = 1;
  } finally {
    clearTimeout(deadline);
  }
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
