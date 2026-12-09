import { createHash } from "node:crypto";
import mongoose from "mongoose";

mongoose.set("bufferCommands", false);
const secretField = { type: String, select: false };
const Part = mongoose.model("Part", new mongoose.Schema({
  name: String, brand: String, category: String, image: String, price: Number,
  editTokenHash: secretField,
}));
const Build = mongoose.model("Build", new mongoose.Schema({
  car: String, instagram: String, mods: String, image: String, whp: Number, sixty130: Number,
  specs: [String], chips: [String], tags: [String],
  createdAt: { type: Date, default: Date.now }, source: String, archiveId: String,
  editTokenHash: secretField,
}));

export const hashToken = (token) => createHash("sha256").update(token).digest("hex");
const strings = (value) => Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
const positive = (value) => Number.isFinite(value) && value > 0 ? value : null;
const dateValue = (date) => date == null ? null : (Number.isFinite(+new Date(date)) ? +new Date(date) : null);

// A single public representation for list, detail and mutation responses. Older Atlas
// records may contain the original featured-catalog field names.
export function publicBuild(doc) {
  const image = doc.image || doc.bg || doc.images?.[0]?.src || "";
  return {
    id: String(doc.archiveId || doc._id), title: doc.car || doc.title || "",
    user: doc.instagram || doc.user || "", meta: doc.mods || doc.meta || "",
    specs: strings(doc.specs).length ? strings(doc.specs) : [doc.car || doc.title].filter(Boolean),
    chips: strings(doc.chips), tags: strings(doc.tags), image, bg: image,
    images: image ? [{ src: image }] : [], whp: positive(doc.whp) ?? 0,
    sixty130: positive(doc.sixty130), createdAt: dateValue(doc.createdAt),
    source: doc.source === "featured" ? "featured" : "community",
  };
}

export function publicPart(doc) {
  return { _id: String(doc._id), name: doc.name, brand: doc.brand, category: doc.category, image: doc.image, price: doc.price };
}

export function statsFromRows(totalBuilds, publishedThisWeek, best) {
  const values = best.map(row => positive(row.whp)).filter(value => value !== null);
  return {
    totalBuilds, publishedThisWeek,
    averageTopTenWhp: values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null,
  };
}

export const models = { builds: Build, parts: Part };
const formats = { builds: publicBuild, parts: publicPart };
// Unlist the original test submission without changing its stored build sheet.
const unlistedBuildId = new mongoose.Types.ObjectId("6936eb9d5cf33bce86fbae75");
function publicReadFilter(kind, match = {}) {
  if (kind !== "builds") return match;
  // Keep the exclusion even when a detail request supplies its own _id.
  return { $and: [match, { _id: { $ne: unlistedBuildId } }] };
}
function selector(kind, id) {
  if (mongoose.isObjectIdOrHexString(id)) return { _id: new mongoose.Types.ObjectId(id) };
  if (kind === "builds" && /^[a-z][a-z0-9-]{0,70}$/.test(id)) return { archiveId: id };
  return null;
}

export const catalog = {
  async list(kind) {
    const rows = await models[kind].find(publicReadFilter(kind)).sort(kind === "builds" ? { createdAt: -1, _id: -1 } : { _id: 1 }).lean();
    return rows.map(formats[kind]);
  },
  async get(kind, id) {
    const key = selector(kind, id);
    const row = key && await models[kind].findOne(publicReadFilter(kind, key)).lean();
    return row ? formats[kind](row) : null;
  },
  async create(kind, data, token) {
    const row = await models[kind].create({ ...data, editTokenHash: hashToken(token) });
    return formats[kind](row.toObject());
  },
  async mutate(kind, id, token, admin, data) {
    const key = selector(kind, id);
    if (!key) return null;
    // Associate authorization with the record in the same atomic update/delete.
    if (!admin) key.editTokenHash = hashToken(token);
    const model = models[kind];
    const row = data
      ? await model.findOneAndUpdate(key, { $set: data }, { returnDocument: "after", runValidators: true }).lean()
      : await model.findOneAndDelete(key).lean();
    return row ? formats[kind](row) : null;
  },
  async stats(now = new Date()) {
    const cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const [total, recent, best] = await Promise.all([
      Build.countDocuments(publicReadFilter("builds")),
      Build.countDocuments(publicReadFilter("builds", { createdAt: { $gte: cutoff, $lte: now } })),
      Build.find(publicReadFilter("builds", { whp: { $gt: 0 } }), { whp: 1 }).sort({ whp: -1 }).limit(10).lean(),
    ]);
    return statsFromRows(total, recent, best);
  },
};
