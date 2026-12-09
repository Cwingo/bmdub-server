import { randomBytes, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import Joi from "joi";
import { submissionTextIssue } from "./submission-quality.js";
import { hashToken } from "./catalog.js";

const text = (min, max) => Joi.string().trim().min(min).max(max);
function submissionText(field, min, max) {
  return text(min, max).required().custom((value, helpers) => {
    const issue = submissionTextIssue(field, value);
    return issue ? helpers.error("submission.text", { issue }) : value;
  }).messages({ "submission.text": "{#issue}" });
}
const image = Joi.alternatives().try(
  Joi.string().uri({ scheme: ["https"] }).max(2048),
  Joi.string().pattern(/^\/?images\/[\w-]+\.(?:png|jpe?g|webp|avif)$/i)
);
const tags = Joi.array().items(text(1, 40)).max(15).unique();
const schemas = {
  parts: Joi.object({
    name: submissionText("name", 2, 100), brand: submissionText("brand", 2, 100), category: submissionText("category", 2, 50),
    image: image.required(), price: Joi.number().min(0).max(10000000).required(),
  }).required(),
  builds: Joi.object({
    car: submissionText("car", 2, 100), instagram: submissionText("instagram", 2, 50), mods: submissionText("mods", 5, 500),
    image: image.allow(""), whp: Joi.number().positive().max(10000),
    sixty130: Joi.number().positive().max(3600), tags, chips: tags,
  }).required(),
};
export function validate(kind, body) {
  return schemas[kind].validate(body, { abortEarly: false });
}

export function createApp({ catalog, isReady, adminToken, render = false }) {
  const app = express();
  app.disable("x-powered-by");
  if (render) app.set("trust proxy", 1);
  app.use(cors({ methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"], allowedHeaders: ["Content-Type","X-Edit-Token","Authorization"] }));
  app.use((req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "no-referrer");
    next();
  });
  app.get("/health", (req, res) => {
    const ready = isReady();
    if (!ready) res.set("Retry-After","5");
    res.set("Cache-Control","no-store").status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable" });
  });
  app.use(express.static(fileURLToPath(new URL("../public/", import.meta.url))));
  app.use(["/stats", "/builds", "/parts"], (req, res, next) => {
    res.set("Cache-Control","no-store");
    if (!isReady()) return res.set("Retry-After","5").status(503).json({ ok: false, error: "Database temporarily unavailable. Please retry." });
    next();
  });
  const submissions = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: "draft-8", legacyHeaders: false,
    message: { ok: false, error: "Submission limit reached. Please try again later." },
  });
  const parseJson = express.json({ limit: "16kb" });
  const missing = (res) => res.status(404).json({ ok: false, error: "Record not found or unavailable to this edit token." });
  const input = (kind) => (req, res, next) => {
    const { error, value } = validate(kind, req.body);
    if (error) return res.status(400).json({ ok: false, errors: error.details.map(d => ({ field: d.path[0] || "body", message: d.message })) });
    req.record = value;
    next();
  };
  const authorize = (req, res, next) => {
    const bearer = req.get("Authorization") || "";
    req.isAdmin = Boolean(adminToken && bearer.startsWith("Bearer ") && timingSafeEqual(
      Buffer.from(hashToken(bearer.slice(7))), Buffer.from(hashToken(adminToken))
    ));
    req.editToken = req.get("X-Edit-Token") || "";
    if (!req.isAdmin && !/^[A-Za-z0-9_-]{43}$/.test(req.editToken)) {
      return res.status(403).json({ ok: false, error: "An owner edit token is required." });
    }
    next();
  };

  app.get("/stats", async (req, res) => res.json(await catalog.stats()));
  for (const kind of ["builds","parts"]) {
    const list = "/" + kind;
    const detail = list + "/:id";
    app.get(list, async (req, res) => {
      const records = await catalog.list(kind);
      res.json(kind === "parts" ? { items: records } : records);
    });
    app.get(detail, async (req, res) => {
      const item = await catalog.get(kind, req.params.id);
      return item ? res.json(item) : res.status(404).json({ error: "Record not found." });
    });
    app.post(list, submissions, parseJson, input(kind), async (req, res) => {
      const editToken = randomBytes(32).toString("base64url");
      const item = await catalog.create(kind, req.record, editToken);
      res.status(201).json({ ok: true, item, editToken });
    });
    app.put(detail, authorize, parseJson, input(kind), async (req, res) => {
      const item = await catalog.mutate(kind, req.params.id, req.editToken, req.isAdmin, req.record);
      return item ? res.json({ ok: true, item }) : missing(res);
    });
    app.delete(detail, authorize, async (req, res) => {
      const item = await catalog.mutate(kind, req.params.id, req.editToken, req.isAdmin, null);
      return item ? res.json({ ok: true, item }) : missing(res);
    });
  }
  app.use((req, res) => res.status(404).json({ error: "Route not found." }));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === "entity.parse.failed") return res.status(400).json({ ok: false, error: "Invalid JSON body." });
    if (err.type === "entity.too.large") return res.status(413).json({ ok: false, error: "Request body is too large." });
    const status = isReady() ? 500 : 503;
    res.status(status).json({ ok: false, error: status === 503 ? "Database temporarily unavailable." : "Unable to complete the request." });
  });
  return app;
}
