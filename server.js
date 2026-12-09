import dotenv from "dotenv";
import mongoose from "mongoose";
import { createApp } from "./src/app.js";
import { catalog } from "./src/catalog.js";
import { connectInitially } from "./src/connect.js";

dotenv.config({ quiet: true });
const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is required. Configure the database connection in the service environment.");
  process.exit(1);
}
const lifetime = new AbortController();
const app = createApp({
  catalog, isReady: () => mongoose.connection.readyState === 1,
  adminToken: process.env.ADMIN_TOKEN, render: process.env.RENDER === "true",
});
const port = Number(process.env.PORT || 3000);
const server = app.listen(port, process.env.HOST || "0.0.0.0", () => {
  console.log(`BMDub API listening on port ${server.address().port}`);
  // Preserve the database name in the URI, including legacy installations using Atlas's default.
  void connectInitially({
    connect: () => mongoose.connect(uri, { serverSelectionTimeoutMS: 12000 }),
    signal: lifetime.signal, report: message => console.warn(message),
  });
});
mongoose.connection.on("connected", () => console.log("MongoDB connected. The API is ready."));
mongoose.connection.on("disconnected", () => console.warn("MongoDB disconnected. Database requests are unavailable."));
// Driver errors can include credentials or hostnames. Health and the retry loop report safe diagnostics.
mongoose.connection.on("error", () => {});

function stop() {
  if (lifetime.signal.aborted) return;
  lifetime.abort();
  server.close(async () => { await mongoose.disconnect(); process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
