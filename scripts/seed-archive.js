import dotenv from "dotenv";
import mongoose from "mongoose";
import { seedArchive } from "../src/archive.js";
dotenv.config({ quiet: true });
try {
  if (!process.env.MONGODB_URI) throw new Error("missing URI");
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 12000 });
  console.log(await seedArchive());
} catch {
  console.error("Archive initialization failed. Check the database connection and the collection counts before retrying.");
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
