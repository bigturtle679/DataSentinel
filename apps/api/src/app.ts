import { csvInput } from "../../../packages/shared/src/quality.ts"
import { PlanningError } from "../../../packages/analysis-engine/src/topology.ts"
import { ingest } from "./monitor.ts"
import express, { type ErrorRequestHandler, type Request, type Response } from "express"
import mongoose from "mongoose"
import { randomBytes, createHash, randomUUID } from "node:crypto"
import { resolve } from "node:path"
import { parseCookie } from "cookie"
import helmet from "helmet"
import { rateLimit } from "express-rate-limit"
import { z } from "zod"
import { project, schema, submission } from "../../../packages/shared/src/input.ts"
import { workspace } from "./store.ts"
import { runJob } from "./jobs.ts"
import { Failure, config, log } from "./config.ts"
export const app = express()
const api = express.Router()
const connected = () => mongoose.connection.readyState === 1
app.use(helmet({ contentSecurityPolicy: { directives: { "upgrade-insecure-requests": null } } }))
app.use("/api/v1", api)
api.use((_req, res, next) => {
  res.locals.id = randomUUID()
  res.set("Cache-Control", "no-store")
  next()
})
api.use(
  rateLimit({
    windowMs: 60000,
    limit: 180,
    handler: () => {
      throw new Failure(429, "LIMIT", "Please retry in a minute")
    },
  }),
)

api.post("/events", express.json({ limit: "12kb" }), async (req, res) => {
  if (!connected()) throw new Failure(503, "DATABASE", "Database unavailable")
  if (!req.is("application/json")) throw new Failure(415, "CONTENT", "Use application/json")
  await ingest(req.get("authorization"), req.body)
  res.status(204).end()
})
api.use((req, res, next) => {
  const origin = req.get("origin")
  const prod = config.NODE_ENV === "production"
  if (
    req.method !== "GET" &&
    origin !== config.CLIENT_ORIGIN &&
    origin !== "http://localhost:" + config.PORT &&
    origin !== "http://127.0.0.1:" + config.PORT
  )
    throw new Failure(403, "ORIGIN", "Invalid request origin")
  let token = parseCookie(req.headers.cookie ?? "").ds
  if (!token || !/^[a-f0-9]{64}$/.test(token)) {
    token = randomBytes(32).toString("hex")
    res.cookie("ds", token, {
      httpOnly: true,
      sameSite: "strict",
      secure: prod,
      maxAge: 31536000000,
    })
  }
  res.locals.store = workspace(createHash("sha256").update(token).digest("hex"))
  next()
})
api.get("/health", (_, res) =>
  res
    .status(connected() ? 200 : 503)
    .json({ success: connected(), data: { api: true, database: connected() } }),
)
api.use(
  (req, _res, next) => {
    if (!connected()) throw new Failure(503, "DATABASE", "Database unavailable")
    if (["POST", "PATCH"].includes(req.method) && !req.is("application/json"))
      throw new Failure(415, "CONTENT", "Use application/json")
    next()
  },
  express.json({ limit: "5mb" }),
)
type Store = ReturnType<typeof workspace>
function route(fn: (store: Store, req: Request) => Promise<unknown>, status = 200) {
  return async (req: Request, res: Response) => {
    const data = await fn(res.locals.store, req)
    if (status === 204) res.status(status).end()
    else res.status(status).json({ success: true, data })
  }
}
api.param("id", (_, __, next, id) =>
  next(/^[a-f0-9]{24}$/.test(id) ? undefined : new Failure(400, "ID", "Invalid resource ID")),
)
const patch = project
  .pick({ name: true })
  .extend({ description: z.string().max(500) })
  .partial()
  .refine((x) => Object.keys(x).length > 0)
api.get(
  "/projects",
  route((s) => s.projects()),
)
api.post(
  "/projects",
  route((s, r) => s.create(project.parse(r.body)), 201),
)
api.get(
  "/projects/:id",
  route((s, r) => s.getProject(String(r.params.id))),
)
api.patch(
  "/projects/:id",
  route((s, r) => s.edit(String(r.params.id), patch.parse(r.body))),
)
api.delete(
  "/projects/:id",
  route((s, r) => s.removeProject(String(r.params.id)), 204),
)
api.post(
  "/schemas/validate",
  route((_, r) => runJob(schema.parse(r.body).sql)),
)
api.post(
  "/analyses",
  route((s, r) => {
    const { name, projectId, ...inputs } = submission.parse(r.body)
    return s.save(projectId, name, inputs)
  }, 201),
)
api.get(
  "/analyses",
  route((s) => s.history()),
)
api.get(
  "/analyses/:id",
  route((s, r) => s.getAnalysis(String(r.params.id))),
)
api.delete(
  "/analyses/:id",
  route((s, r) => s.removeAnalysis(String(r.params.id)), 204),
)
api.get("/analyses/:id/export", async (req, res) => {
  if (req.query.format !== "json") throw new Failure(400, "FORMAT", "Choose JSON")
  const record = await res.locals.store.getAnalysis(req.params.id)
  res.attachment("datasentinel-" + req.params.id + ".json").json(record)
})

api.get(
  "/pipelines",
  route((s) => s.monitor.list()),
)
api.post(
  "/pipelines",
  route((s, r) => s.monitor.create(r.body), 201),
)
api.post(
  "/pipelines/:id/key",
  route((s, r) => s.monitor.rotate(String(r.params.id))),
)
api.delete(
  "/pipelines/:id",
  route((s, r) => s.removeMonitor(String(r.params.id)), 204),
)
api.patch(
  "/pipelines/:id",
  route((s, r) => s.monitor.edit(String(r.params.id), r.body), 204),
)

api.get(
  "/projects/:id/recovery",
  route((s, r) => s.recovery.dashboard(String(r.params.id))),
)
api.patch(
  "/projects/:id/dependencies",
  route((s, r) => s.recovery.saveGraph(String(r.params.id), r.body), 204),
)
api.post(
  "/plans",
  route((s, r) => s.recovery.create(r.body), 201),
)
api.get(
  "/plans/:id",
  route((s, r) => s.recovery.get(String(r.params.id))),
)
api.patch(
  "/plans/:id",
  route((s, r) => s.recovery.advance(String(r.params.id), r.body), 204),
)
api.delete(
  "/plans/:id",
  route((s, r) => s.recovery.remove(String(r.params.id)), 204),
)

api.post(
  "/quality/profile",
  route((_, r) => runJob({ csv: z.strictObject({ csv: csvInput }).parse(r.body).csv, rules: [] })),
)
api.post(
  "/quality",
  route((s, r) => s.quality.create(r.body), 201),
)
api.get(
  "/projects/:id/quality",
  route((s, r) => s.quality.list(String(r.params.id))),
)
api.get(
  "/quality/:id",
  route((s, r) => s.quality.get(String(r.params.id))),
)
api.delete(
  "/quality/:id",
  route((s, r) => s.quality.remove(String(r.params.id)), 204),
)
const reportLink = z.strictObject({
  runId: z.string().min(1).max(120),
  analysisId: z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .nullable(),
})
api.patch(
  "/pipelines/:id/report",
  route((s, r) => {
    const { runId, analysisId } = reportLink.parse(r.body)
    return s.monitor.link(String(r.params.id), runId, analysisId)
  }, 204),
)
api.post(
  "/demo",
  route((s) => s.demonstration(), 201),
)
api.use(() => {
  throw new Failure(404, "NOT_FOUND", "Unknown endpoint")
})
app.use(express.static("apps/web/dist"))
app.get("/{*path}", (_, res) => res.sendFile(resolve("apps/web/dist/index.html")))
const errors: ErrorRequestHandler = (err, _req, res, _next) => {
  if (res.headersSent) return _next(err)
  let e = new Failure(500, "INTERNAL", "Unexpected error")
  if (err instanceof Failure) e = err
  else if (err instanceof PlanningError) e = new Failure(422, "PLANNING", err.message)
  else if (err instanceof z.ZodError) {
    const details = err.issues.map((i) => ({ field: i.path.join("."), reason: i.message }))
    e = new Failure(
      details.some((d) => /exceed|MiB|KiB/.test(d.reason)) ? 413 : 400,
      "INPUT",
      details[0].reason,
      details,
    )
  } else if (err.code === 11000) e = new Failure(409, "DUPLICATE", "Name already exists")
  else if (err.status === 413)
    e = new Failure(413, "SIZE", "Request exceeds the endpoint size limit")
  else if (err.status === 400) e = new Failure(400, "JSON", "Malformed JSON")
  else if (!connected() || err.name === "MongoNetworkError")
    e = new Failure(503, "DATABASE", "Database unavailable")
  const requestId = res.locals.id
  if (e.status >= 500) log.error({ requestId, code: e.code })
  res.status(e.status).json({
    success: false,
    error: { code: e.code, message: e.message, details: e.details, requestId },
  })
}
app.use(errors)
