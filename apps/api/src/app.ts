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
api.use((req, res, next) => {
  res.locals.id = randomUUID()
  res.set("Cache-Control", "no-store")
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
api.use(
  rateLimit({
    windowMs: 60000,
    limit: 180,
    handler: () => {
      throw new Failure(429, "LIMIT", "Please retry in a minute")
    },
  }),
)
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
  else if (err instanceof z.ZodError) {
    const details = err.issues.map((i) => ({ field: i.path.join("."), reason: i.message }))
    e = new Failure(
      details.some((d) => /exceed|MiB|KiB/.test(d.reason)) ? 413 : 400,
      "INPUT",
      details[0].reason,
      details,
    )
  } else if (err.code === 11000) e = new Failure(409, "DUPLICATE", "Project name already exists")
  else if (err.status === 413) e = new Failure(413, "SIZE", "Request exceeds 5 MiB")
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
