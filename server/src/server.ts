import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import { loadConfig } from "./config";
import { AppDatabase } from "./database/Database";
import { RoomRuntime } from "./rooms/RoomRuntime";
import { RoomService } from "./rooms/RoomService";
import { createApp } from "./app";
import { createSocketServer } from "./socket/createSocketServer";

const config = loadConfig();
fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });
const database = new AppDatabase(config.databasePath);
const runtime = new RoomRuntime();
const service = new RoomService(database, config);
const app = createApp({ config, database, runtime, service });
const httpServer = createServer(app);
createSocketServer(httpServer, config, database, service, runtime);

if (!config.turnConfigured) {
  console.warn("TURN server is not configured. Some users may be unable to connect.");
}

const cleanupTimer = setInterval(() => {
  const removed = database.cleanupExpired(new Date().toISOString());
  if (removed > 0) console.info(`Removed ${removed} expired room(s).`);
}, 60 * 60 * 1000);
cleanupTimer.unref();

httpServer.listen(config.port, "0.0.0.0", () => {
  console.info(`Voice Social is running at http://localhost:${config.port}`);
});

function shutdown(): void {
  clearInterval(cleanupTimer);
  httpServer.close(() => {
    database.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
