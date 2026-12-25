import { z } from "zod"
import { pino } from "pino"
import { existsSync } from "node:fs"
if (existsSync(".env")) process.loadEnvFile()
export const config = z
  .object({
    RENDER_EXTERNAL_URL: z.url({ protocol: /^https$/ }).optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    MONGODB_URI: z
      .string()
      .regex(/^mongodb(\+srv)?:\/\//)
      .default("mongodb://127.0.0.1:27017/datasentinel"),
    CLIENT_ORIGIN: z.url().default("http://localhost:5173"),
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    LOG_LEVEL: z.enum(["info", "warn", "error", "debug", "silent"]).default("info"),
  })
  .parse(process.env)
export const hostedOrigin = config.RENDER_EXTERNAL_URL && new URL(config.RENDER_EXTERNAL_URL).origin
export function acceptsOrigin(origin: string | undefined, hosted = hostedOrigin) {
  if (hosted) return origin === hosted
  return (
    origin === config.CLIENT_ORIGIN ||
    origin === "http://localhost:" + config.PORT ||
    origin === "http://127.0.0.1:" + config.PORT
  )
}
export const log = pino({ level: config.LOG_LEVEL })
export class Failure extends Error {
  status: number
  code: string
  details: unknown[]
  constructor(status: number, code: string, message: string, details: unknown[] = []) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}
