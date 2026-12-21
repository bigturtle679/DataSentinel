import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
const key = process.env.DATASENTINEL_KEY
if (!key) throw Error("Set DATASENTINEL_KEY to the key shown when registering your pipeline.")
const endpoint = new URL("http://127.0.0.1:5000/api/v1/events")
if (process.env.PORT) endpoint.port = process.env.PORT
const run = { runId: randomUUID(), startedAt: new Date().toISOString() }
async function report(event) {
  const response = await fetch(endpoint, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ ...run, ...event }),
  })
  if (!response.ok)
    throw Error(
      "Reporting failed (HTTP " + response.status + "). Check the local API and pipeline key.",
    )
}
await report({ status: "running" })
let orders
try {
  orders = JSON.parse(
    await readFile(process.argv[2] ?? new URL("./orders.json", import.meta.url), "utf8"),
  )
  if (
    !Array.isArray(orders) ||
    !orders.every((row) => row && Number.isSafeInteger(row.amountCents) && row.amountCents >= 0)
  )
    throw Error("Invalid order")
  const revenue = orders.reduce((sum, row) => sum + row.amountCents, 0)
  if (!Number.isSafeInteger(revenue)) throw Error("Revenue out of range")
  console.log("Revenue in cents", revenue)
} catch (error) {
  await report({
    status: "failed",
    finishedAt: new Date().toISOString(),
    error: "Order rollup failed. Check file access, JSON format and integer amountCents.",
  })
  throw error
}
await report({ status: "succeeded", finishedAt: new Date().toISOString(), rows: orders.length })
