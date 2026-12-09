import { once } from "node:events";
import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import { submissionTextIssue } from "../src/submission-quality.js";
import { catalog, models } from "../src/catalog.js";
import { seedArchive } from "../src/archive.js";

const uri = process.env.TEST_MONGODB_URI;
test("HTTP API with an isolated MongoDB database", { skip: !uri && "set TEST_MONGODB_URI to a localhost test instance" }, async (t) => {
  assert.match(uri, /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/, "Tests require a dedicated localhost MongoDB instance");
  const database = "bmdub_test_" + randomUUID().replaceAll("-", "");
  await mongoose.connect(uri, { dbName:database, serverSelectionTimeoutMS: 5000 });
  let dbReady = true;
  const adminToken = randomUUID();
  const app = createApp({ catalog, isReady:() => dbReady, adminToken });
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  });
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  async function call(route, method="GET", data, headers={}) {
    const response = await fetch(base + route, { method, headers: {"Content-Type":"application/json",...headers},
      ...(data === undefined ? {} : {body:typeof data === "string" ? data : JSON.stringify(data)}),
    });
    return { status:response.status, body:await response.json() };
  }
  const build = { car:"Test 540i", instagram:"@test", mods:"Stock hardware", whp:530, sixty130:8.2 };
  let editToken, id;
  await t.test("health and empty stats distinguish unavailability from zero records", async () => {
    assert.equal((await call("/health")).status,200);
    assert.deepEqual((await call("/stats")).body,{totalBuilds:0,publishedThisWeek:0,averageTopTenWhp:null});
    dbReady=false;
    assert.equal((await call("/health")).status,503);
    assert.equal((await call("/builds")).status,503);
    dbReady=true;
  });
  await t.test("unlisting the legacy test build leaves its document intact and excludes only that build", async (t) => {
    const hiddenId = new mongoose.Types.ObjectId("6936eb9d5cf33bce86fbae75");
    const recent = new Date(Date.now() - 3600000);
    const old = new Date(Date.now() - 9 * 86400000);
    const hidden = {
      _id: hiddenId, archiveId: "legacy-test", car: "j".repeat(20), instagram: "dddddddd",
      image: "", whp: 9999, createdAt: recent,
    };
    const visible = Array.from({length: 6}, (_, i) => ({
      _id: new mongoose.Types.ObjectId(), car: i === 0 ? hidden.car : "BMW " + i,
      instagram: i === 0 ? hidden.instagram : "@owner" + i,
      image: "", whp: 500 + 20 * i, createdAt: i === 0 ? recent : old,
    }));
    const builds = models.builds.collection;
    const parts = models.parts.collection;
    t.after(async () => {
      await builds.deleteMany({_id: {$in: [hiddenId, ...visible.map(row => row._id)]}});
      await parts.deleteOne({_id: hiddenId});
    });
    await builds.insertMany([hidden, ...visible]);
    await parts.insertOne({_id: hiddenId, name: "Test intercooler", price: 50});
    const original = await builds.findOne({_id: hiddenId});

    const list = await call("/builds");
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.map(b => b.id).sort(), visible.map(b => String(b._id)).sort());
    assert.equal((await call("/builds/" + hiddenId)).status, 404);
    assert.equal((await call("/builds/" + hidden.archiveId)).status, 404);
    assert.equal((await call("/builds/" + visible[0]._id)).body.title, hidden.car);
    assert.deepEqual((await call("/stats")).body, {totalBuilds: 6, publishedThisWeek: 1, averageTopTenWhp: 550});
    assert.equal((await call("/parts/" + hiddenId)).body.name, "Test intercooler");
    assert.deepEqual(await builds.findOne({_id: hiddenId}), original);
  });
  await t.test("a valid submission is persisted, counted and visible without its token", async () => {
    const created = await call("/builds","POST",build);
    assert.equal(created.status,201);
    editToken = created.body.editToken; id = created.body.item.id;
    assert.match(editToken,/^[A-Za-z0-9_-]{43}$/);
    assert.equal(await models.builds.countDocuments({ car:build.car }),1);
    assert.deepEqual((await call("/builds/"+id)).body,created.body.item);
    const list = (await call("/builds")).body;
    assert.equal(list.length,1); assert.ok(!JSON.stringify(list).includes("editToken"));
    assert.deepEqual((await call("/stats")).body, {totalBuilds:1,publishedThisWeek:1,averageTopTenWhp:530});
  });
  await t.test("unauthorized edits cannot modify or remove another build", async () => {
    assert.equal((await call("/builds/"+id,"PUT",build)).status,403);
    assert.equal((await call("/builds/"+id,"DELETE",undefined,{"X-Edit-Token":"x".repeat(43)})).status,404);
    assert.equal((await call("/builds/"+id)).body.whp,530);
    assert.equal((await call("/builds/"+id,"PUT",{...build,whp:540},{"X-Edit-Token":editToken})).body.item.whp,540);
  });
  await t.test("direct build submissions and owner edits reject repeated-letter filler without writing it", async (t) => {
    const filler = { car: "j".repeat(20), instagram: "@dddddddd", mods: "aaaaaaaa" };
    const collection = models.builds.collection;
    const beforeCount = await collection.countDocuments();
    const rejected = await call("/builds", "POST", filler);
    assert.equal(rejected.status, 400);
    assert.equal(rejected.body.ok, false);
    assert.deepEqual(rejected.body.errors, Object.entries(filler).map(([field, value]) => ({
      field, message: submissionTextIssue(field, value),
    })));
    assert.equal(await collection.countDocuments(), beforeCount);

    const clean = { car: "M3", instagram: "@bimmer_335i", mods: "stock" };
    const created = await call("/builds", "POST", clean);
    assert.equal(created.status, 201);
    const objectId = new mongoose.Types.ObjectId(created.body.item.id);
    const route = "/builds/" + objectId;
    t.after(() => collection.deleteOne({ _id: objectId }));
    const headers = { "X-Edit-Token": created.body.editToken };
    const original = await collection.findOne({ _id: objectId });
    assert.equal(original.car, "M3");
    for (const [field, value] of Object.entries(filler)) {
      const edited = await call(route, "PUT", { ...clean, [field]: value }, headers);
      assert.equal(edited.status, 400);
      assert.deepEqual(edited.body.errors, [{ field, message: submissionTextIssue(field, value) }]);
      assert.deepEqual(await collection.findOne({ _id: objectId }), original);
    }
    const updated = await call(route, "PUT", { ...clean, car: "550i" }, headers);
    assert.equal(updated.status, 200);
    assert.equal(updated.body.item.title, "550i");
  });
  await t.test("bad requests return JSON, malformed requests never persist", async () => {
    assert.equal((await call("/builds","POST",{...build, mods:""})).status,400);
    assert.equal((await call("/builds","POST","{")).status,400);
    assert.equal((await call("/builds","POST",{...build,mods:"x".repeat(18000)})).status,413);
    assert.equal((await call("/builds/unknown")).status,404);
  });
  await t.test("restoring the archive skips populated collections and is idempotent", async () => {
    const seeded = await seedArchive();
    assert.match(seeded.builds,/skipped/); assert.equal(seeded.parts,10);
    assert.equal((await call("/parts")).body.items.length,10);
    assert.equal((await call("/builds/"+id)).body.whp,540);
    assert.equal((await call("/builds/"+id,"DELETE",undefined,{"X-Edit-Token":editToken})).status,200);
    const filled = await seedArchive();
    assert.equal(filled.builds,6); assert.match(filled.parts,/skipped/);
    assert.equal((await call("/builds/g30-540i")).body.source,"featured");
    assert.deepEqual((await call("/stats")).body,{totalBuilds:6,publishedThisWeek:0,averageTopTenWhp:621});
    assert.match((await seedArchive()).builds,/skipped/);
  });
  await t.test("parts reject filler on create and edit without changing the catalog", async (t) => {
    const valid = { name: "CH-R 19x8.5 ET35", brand: "BBS", category: "Wheels", price: 385, image: "https://example.com/wheel.jpg" };
    const filler = { name: "jjjjjjjj", brand: "d.D_d-D_d", category: "ＡＡＡＡＡ" };
    const parts = models.parts.collection;
    const count = await parts.countDocuments();
    const invalid = await call("/parts", "POST", { ...valid, ...filler });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.ok, false);
    assert.deepEqual(invalid.body.errors, Object.entries(filler).map(([field, value]) => ({
      field, message: submissionTextIssue(field, value),
    })));
    assert.equal(await parts.countDocuments(), count);

    const created = await call("/parts", "POST", valid);
    assert.equal(created.status, 201);
    const objectId = new mongoose.Types.ObjectId(created.body.item._id);
    t.after(() => parts.deleteOne({ _id: objectId }));
    const route = "/parts/" + objectId;
    const headers = { "X-Edit-Token": created.body.editToken };
    const original = await parts.findOne({ _id: objectId });
    for (const [field, value] of Object.entries(filler)) {
      const rejected = await call(route, "PUT", { ...valid, [field]: value }, headers);
      assert.equal(rejected.status, 400);
      assert.deepEqual(rejected.body.errors, [{ field, message: submissionTextIssue(field, value) }]);
      assert.deepEqual(await parts.findOne({ _id: objectId }), original);
    }
    const stock = { ...valid, name: "V3 Coilovers", brand: "KW", category: "Suspension" };
    const saved = await call(route, "PUT", stock, headers);
    assert.equal(saved.status, 200);
    assert.equal((await call(route)).body.brand, "KW");
  });
  await t.test("part owners and administrators can maintain records", async () => {
    const data={name:"Charge pipe",brand:"Example",category:"Engine",price:29,image:"/images/chargepipe.png"};
    const created=await call("/parts","POST",data);
    assert.equal(created.status,201);
    const route="/parts/"+created.body.item._id;
    assert.equal((await call(route,"DELETE")).status,403);
    assert.equal((await call(route,"PUT",{...data,price:30},{"X-Edit-Token":created.body.editToken})).body.item.price,30);
    assert.equal((await call(route,"DELETE",undefined,{Authorization:"Bearer "+adminToken})).status,200);
    assert.equal((await call(route)).status,404);
  });
  await t.test("weekly counts exclude future and older entries, and horsepower uses the highest ten", async () => {
    const now = new Date("2030-01-15T12:00:00Z");
    const day = 86400000;
    await models.builds.insertMany(Array.from({length:12},(_,i)=>({
      car:"Dyno test", whp:1000+i, createdAt:new Date(+now+(i===0 ? -7*day : i===1 ? -7*day-1 : i===2 ? day : -day)),
    })));
    assert.deepEqual(await catalog.stats(now), {totalBuilds:18,publishedThisWeek:10,averageTopTenWhp:1007});
  });
  await t.test("rate-limits repeated public writes and allows cross-origin public reads", async () => {
    let last;
    for (let i=0; i<13; i++) last=await call("/builds","POST", {});
    assert.equal(last.status,429);
    assert.match(last.body.error,/limit/i);
    const health=await fetch(base+"/health",{headers:{Origin:"https://cwingo.github.io"}});
    assert.equal(health.status,200);
    assert.equal(health.headers.get("access-control-allow-origin"),"*");
    assert.equal(health.headers.get("cache-control"),"no-store");
  });
});
