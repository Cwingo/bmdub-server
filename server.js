import dotenv from "dotenv";
import mongoose from "mongoose";
import { createApp } from "./src/app.js";
import { catalog } from "./src/catalog.js";

dotenv.config({ quiet: true });
const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is required. Configure the database connection in the service environment.");
  process.exit(1);
}
try {
  // Keep the database name from the URI. Existing installations may use Atlas's default.
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 12000 });
} catch {
  console.error("MongoDB connection failed. Check the database user, URI and Atlas network access.");
  process.exit(1);
}
const app = createApp({
  catalog, isReady: () => mongoose.connection.readyState === 1,
  adminToken: process.env.ADMIN_TOKEN, render: process.env.RENDER === "true",
});
const port = Number(process.env.PORT || 3000);
const server = app.listen(port, "0.0.0.0", () => console.log(`BMDub API listening on port ${port}`));

async function stop() {
  server.close(async () => { await mongoose.disconnect(); process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
