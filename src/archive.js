import { readFile } from "node:fs/promises";
import { hashToken, models } from "./catalog.js";

// Recovered from Cwingo/bmdub-server at 58e0deebf1338432dda4e9ae6aa6b4ca4cccb72f.
// Only the explicit seed command calls this. Normal startup never imports data.
export async function seedArchive() {
  const archive = JSON.parse(await readFile(new URL("../data/archive.json", import.meta.url), "utf8"));
  const result = {};
  for (const [kind, model] of Object.entries(models)) {
    if (await model.exists({})) { result[kind] = "skipped (collection already populated)"; continue; }
    const records = archive[kind].map((item) => {
      const key = kind === "builds" ? item.id : item._id;
      const data = kind === "builds" ? {
        car: item.title, instagram: item.user, mods: item.meta, image: item.bg, specs: item.specs,
        tags: item.tags, chips: item.chips, whp: item.whp, sixty130: item.sixty130,
        createdAt: new Date(item.createdAt), source: "featured", archiveId: item.id,
      } : { name: item.name, brand: item.brand, category: item.category, image: item.image, price: item.price };
      return { updateOne: { filter: { _id: hashToken(`bmdub-archive/${kind}/${key}`).slice(0,24) },
        update: { $setOnInsert: data }, upsert: true } };
    });
    const write = await model.bulkWrite(records);
    result[kind] = write.upsertedCount;
  }
  return result;
}
