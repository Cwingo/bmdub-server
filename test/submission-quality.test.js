import assert from "node:assert/strict";
import test from "node:test";
import { submissionTextIssue } from "../src/submission-quality.js";

const rejected = [
  ["name", "JJjjjJJjjj"], ["brand", "d.D_d-D d"], ["category", "ＳｓＳｓＳ"],
  ["name", "@__--"], ["brand", "!!!!!"], ["category", "X.X.X.X.X"],
  ["car", "jjjjjjjjjjjjjjjjjjjj"],
  ["instagram", "@Dd.D_d-Dd"],
  ["car", "ＢＭＷ ＪＪＪＪＪＪ"],
  ["mods", "A-A A_A A!"],
  ["mods", "aaaaa bbbbb"],
  ["mods", "ööÖööö"],
  ["instagram", "@_____"],
];
const accepted = [
  ["name", "B58 charge pipe"], ["name", "11 42 7 953 129"], ["name", "6000000"],
  ["brand", "BBS"], ["brand", "3M"], ["brand", "H&R"], ["brand", "KW"],
  ["category", "Brakes"], ["category", "燃料系統"],
  ["car", "M3"], ["car", "550i"], ["car", "BMW 2002"], ["car", "TT"],
  ["instagram", "@JJ"], ["instagram", "@boosted_335"], ["instagram", "@m3.crew"],
  ["mods", "stock"], ["mods", "100000 miles on stock hardware"],
  ["mods", "BBS wheels, ZF tune, E50 fuel"], ["mods", "Sooooo happy with the new brakes"],
  ["mods", "純正サスペンション"],
];

test("rejects repeated-letter and symbol-only filler in build and part details", () => {
  for (const [field, value] of rejected) assert.ok(submissionTextIssue(field, value), field + ": " + value);
});
test("accepts model and part numbers, brand acronyms and multilingual text", () => {
  for (const [field, value] of accepted) assert.equal(submissionTextIssue(field, value), "", field + ": " + value);
});
