import assert from "node:assert/strict";
import test from "node:test";
import { validate } from "../src/app.js";
import { publicBuild, publicPart, statsFromRows } from "../src/catalog.js";
import { spawnSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";

const input = { car: "  2020 540i  ", instagram: "@driver", mods: "Charge pipe and tune" };

test("submission schema trims text, supports optional performance data and HTTPS images", () => {
  const { error, value } = validate("builds", { ...input, whp: 510, sixty130: 8.4, image: "https://example.com/bmw.jpg" });
  assert.ifError(error);
  assert.equal(value.car, "2020 540i");
  assert.ifError(validate("builds", { ...input, image: "" }).error);
});
test("validates missing or oversized fields, unsupported image sources, and private fields", () => {
  for (const value of [undefined, {}, {...input, image: "file:///photo"}, {...input, whp: -1}, {...input, source:"featured"}, {...input, editTokenHash:"test"}, {...input, mods:"x".repeat(501)}]) {
    assert.ok(validate("builds", value).error);
  }
  assert.ok(validate("parts", { name:"Part", brand:"Brand", category:"Engine", image:"/images/part.png", price:-1 }).error);
});
test("public serializers omit internal fields and preserve unknown dates", () => {
  const row = publicBuild({ _id:"a", editTokenHash:"private", car:"540i", createdAt:null, image:"/images/540.png" });
  assert.equal(row.createdAt, null);
  assert.equal(row.source, "community");
  assert.deepEqual(row.images, [{src:"/images/540.png"}]);
  assert.equal("editTokenHash" in row, false);
  assert.equal("editTokenHash" in publicPart({ _id:"b", editTokenHash:"private" }), false);
});
test("average uses only reported positive wheel horsepower", () => {
  assert.deepEqual(statsFromRows(0,0,[]), {totalBuilds:0,publishedThisWeek:0,averageTopTenWhp:null});
  assert.deepEqual(statsFromRows(5,1,[{whp:0},{whp:null},{whp:500},{whp:451}]), {totalBuilds:5,publishedThisWeek:1,averageTopTenWhp:476});
});
test("all recovered archive image references exist", async () => {
  const data = JSON.parse(await readFile(new URL("../data/archive.json", import.meta.url), "utf8"));
  assert.equal(new Set(data.builds.map(b => b.id)).size, 6);
  assert.equal(data.parts.length, 10);
  for (const image of [...data.builds.map(b => b.bg),...data.parts.map(p => p.image)]) {
    assert.ok((await stat(new URL("../public" + image, import.meta.url))).isFile());
  }
});
test("startup exits with a clear configuration error when the URI is absent", () => {
  const result = spawnSync(process.execPath, [new URL("../server.js", import.meta.url).pathname], {
    encoding: "utf8", env: {...process.env, MONGODB_URI: ""}, timeout: 10000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /MONGODB_URI is required/);
});
