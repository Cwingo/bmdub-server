import assert from "node:assert/strict";
import test from "node:test";
import { buildTextIssue } from "../src/build-quality.js";

const rejected = [
  ["car", "jjjjjjjjjjjjjjjjjjjj"],
  ["instagram", "@Dd.D_d-Dd"],
  ["car", "ＢＭＷ ＪＪＪＪＪＪ"],
  ["mods", "A-A A_A A!"],
  ["mods", "aaaaa bbbbb"],
  ["mods", "ööÖööö"],
  ["instagram", "@_____"],
];
const accepted = [
  ["car", "M3"], ["car", "550i"], ["car", "BMW 2002"], ["car", "TT"],
  ["instagram", "@JJ"], ["instagram", "@boosted_335"], ["instagram", "@m3.crew"],
  ["mods", "stock"], ["mods", "100000 miles on stock hardware"],
  ["mods", "BBS wheels, ZF tune, E50 fuel"], ["mods", "Sooooo happy with the new brakes"],
  ["mods", "純正サスペンション"],
];

test("rejects repeated-letter filler and empty handles made of symbols", () => {
  for (const [field, value] of rejected) assert.ok(buildTextIssue(field, value), field + ": " + value);
});
test("accepts short models, ordinary repetitions, useful notes and multilingual descriptions", () => {
  for (const [field, value] of accepted) assert.equal(buildTextIssue(field, value), "", field + ": " + value);
});
