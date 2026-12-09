import assert from "node:assert/strict";
import test from "node:test";
import { connectInitially } from "../src/connect.js";

test("initial connection retries with capped backoff, succeeds and never logs driver errors", async () => {
  const pauses = [], logs = [];
  let attempts = 0;
  await connectInitially({
    connect: async () => { if (++attempts <= 6) throw new Error("private URI detail"); },
    signal: new AbortController().signal,
    report: message => logs.push(message),
    wait: async ms => { pauses.push(ms); },
  });
  assert.equal(attempts,7);
  assert.deepEqual(pauses,[2000,4000,8000,16000,30000,30000]);
  assert.equal(logs.some(log => log.includes("private")),false);
});
test("shutdown cancels the first-connection retry", async () => {
  const controller = new AbortController();
  let attempts = 0;
  await connectInitially({
    connect: async () => { attempts++; throw new Error(); }, signal:controller.signal,
    report:() => {}, wait:async () => { controller.abort(); throw new Error("aborted"); },
  });
  assert.equal(attempts,1);
});
