import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { createConnection, createServer } from "node:net";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import mongoose from "mongoose";

const uri = process.env.TEST_MONGODB_URI;
test("the running service returns 503 while MongoDB is down, then recovers without restarting", {
  skip: !uri && "set TEST_MONGODB_URI to a localhost test instance", timeout: 40000,
}, async (t) => {
  assert.match(uri, /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/);
  const db = "bmdub_test_" + randomUUID().replaceAll("-", "");
  const upstream = new URL(uri);
  let available = false;
  const proxy = createServer(client => {
    if (!available) { client.destroy(); return; }
    const mongo = createConnection(Number(upstream.port || 27017), upstream.hostname);
    client.on("error", () => mongo.destroy()); mongo.on("error", () => client.destroy());
    client.once("close", () => mongo.destroy()); mongo.once("close", () => client.destroy());
    client.pipe(mongo); mongo.pipe(client);
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy,"listening");
  let log = "";
  const service = spawn(process.execPath, [new URL("../server.js",import.meta.url).pathname], {
    env:{...process.env, PORT:"0", HOST:"127.0.0.1", MONGODB_URI:`mongodb://127.0.0.1:${proxy.address().port}/${db}`},
    stdio:["ignore","pipe","pipe"],
  });
  const exited = once(service,"exit");
  service.stdout.on("data",chunk => { log += chunk; }); service.stderr.on("data",chunk => { log += chunk; });
  t.after(async () => {
    service.kill("SIGTERM");
    await exited;
    await new Promise(resolve => proxy.close(resolve));
    const cleanup = await mongoose.createConnection(uri,{dbName:db}).asPromise();
    try { await cleanup.dropDatabase(); } finally { await cleanup.close(); }
  });
  async function until(predicate, timeout) {
    const deadline = Date.now() + timeout;
    do {
      if (await predicate()) return;
      assert.equal(service.exitCode,null,"service exited before recovering");
      await delay(80);
    } while (Date.now() < deadline);
    assert.fail("timed out waiting for API startup");
  }
  await until(() => /listening on port (\d+)/.test(log), 5000);
  const base = "http://127.0.0.1:" + log.match(/listening on port (\d+)/)[1];
  const health = await fetch(base+"/health");
  assert.equal(health.status,503); assert.equal(health.headers.get("Retry-After"),"5");
  assert.equal((await fetch(base+"/stats")).status,503);
  await until(() => log.includes("Retrying"), 18000);
  available = true;
  await until(async () => (await fetch(base+"/health")).status===200, 8000);
  assert.deepEqual(await (await fetch(base+"/stats")).json(), {totalBuilds:0, publishedThisWeek:0, averageTopTenWhp:null});
  assert.ok(!log.includes("mongodb://"));
});
