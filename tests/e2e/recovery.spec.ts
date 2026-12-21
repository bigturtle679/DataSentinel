import { test, expect } from "@playwright/test"
import { readFile } from "node:fs/promises"
test("trace a linked failure, persist recovery progress and export the ordered plan", async ({
  page: p,
  baseURL,
}) => {
  const api = "/api/v1"
  const headers = { Origin: baseURL ?? "" }
  const click = (name: string) => p.getByRole("button", { name, exact: true }).click()
  await p.goto("/")
  await click("Run Demo Analysis")
  await expect(p.getByText("Block pending review")).toBeVisible()
  const report = (await (await p.request.get(api + "/analyses")).json()).data[0]
  async function register(name: string) {
    const response = await p.request.post(api + "/pipelines", {
      headers,
      data: { name, projectId: report.projectId, intervalMinutes: 1440, timeoutMinutes: 45 },
    })
    expect(response.status()).toBe(201)
    return (await response.json()).data
  }
  const source = await register("Customer import")
  await register("Order enrichment")
  const time = new Date().toISOString()
  const event = await p.request.post(api + "/events", {
    headers: { Authorization: "Bearer " + source.token },
    data: {
      runId: "customers-014",
      status: "failed",
      error: "Column name does not exist in customers",
      startedAt: time,
      finishedAt: time,
    },
  })
  expect(event.status()).toBe(204)
  const link = await p.request.patch(api + "/pipelines/" + source._id + "/report", {
    headers,
    data: { runId: "customers-014", analysisId: report._id },
  })
  expect(link.status()).toBe(204)
  await p.getByRole("link", { name: "Recovery Planner" }).click()
  await click("Dependencies (0)")
  await p.getByLabel("Upstream source").selectOption({ label: "Customer import" })
  await p.getByLabel("Downstream consumer").selectOption({ label: "Order enrichment" })
  await click("Add dependency")
  await expect(p.getByText("Dependencies (1)")).toBeVisible()
  await click("Incidents (1)")
  await click("Create plan")
  await expect(p.getByText("Possible cause · Schema mismatch")).toBeVisible()
  await expect(p.getByText("Stage 1 · Order enrichment")).toBeVisible()
  await expect(p.getByText(/4 breaking changes/)).toBeVisible()
  await click("Mark complete")
  await expect(p.getByText("1 of 6 complete")).toBeVisible()
  await p.reload()
  await expect(p.getByText("1 of 6 complete")).toBeVisible()
  await p.screenshot({ path: "docs/screenshots/recovery.png", fullPage: true })
  const download = p.waitForEvent("download")
  await click("Export plan")
  const exported = JSON.parse(await readFile(await (await download).path(), "utf8"))
  expect(exported.progress).toBe(1)
  expect(exported.workspaceId).toBeUndefined()
  expect(exported.impact[1].parents).toEqual(["Customer import"])
  await click("Undo last step")
  await expect(p.getByText("0 of 6 complete")).toBeVisible()
  await p.setViewportSize({ width: 390, height: 844 })
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await click("All plans")
  await click("Open plan")
  p.once("dialog", (d) => d.accept())
  await click("Delete plan")
  await expect(p.getByText("No plans saved yet.")).toBeVisible()
})
