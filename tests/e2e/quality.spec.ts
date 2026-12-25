import { test, expect } from "@playwright/test"
import { readFile } from "node:fs/promises"
test("check a completed run, investigate failures and verify corrected data", async ({
  page: p,
  baseURL,
}) => {
  const click = (name: string) => p.getByRole("button", { name, exact: true }).click()
  await p.goto("/")
  await click("Run Demo Analysis")
  await expect(p.getByText("Block pending review")).toBeVisible()
  const projectId = (await (await p.request.get("/api/v1/analyses")).json()).data[0].projectId
  const registration = await p.request.post("/api/v1/pipelines", {
    headers: { Origin: baseURL ?? "" },
    data: { name: "Orders import", projectId, intervalMinutes: 1440, timeoutMinutes: 45 },
  })
  const { token } = (await registration.json()).data
  const time = new Date().toISOString()
  expect(
    (
      await p.request.post("/api/v1/events", {
        headers: { Authorization: "Bearer " + token },
        data: {
          runId: "orders-024",
          status: "succeeded",
          startedAt: time,
          finishedAt: time,
          rows: 5,
        },
      })
    ).status(),
  ).toBe(204)
  await p.getByRole("link", { name: "Data Quality" }).click()
  await p.getByLabel("CSV data").fill('id\n"unterminated')
  await click("Profile CSV")
  await expect(p.getByRole("alert")).toContainText("Malformed CSV")
  await click("Load sample")
  await expect(p.getByText("5 records · 4 columns")).toBeVisible()
  await p.getByLabel("Completed run").selectOption({ label: "Orders import · orders-024" })
  await click("Run checks and save")
  await expect(p.getByText("2, 3", { exact: true })).toBeVisible()
  await p.reload()
  await expect(p.getByText("Orders import · orders-024")).toBeVisible()
  await p.screenshot({ path: "docs/screenshots/quality.png", fullPage: true })
  const wait = p.waitForEvent("download")
  await click("Export JSON")
  const raw = await readFile(await (await wait).path(), "utf8")
  expect(JSON.parse(raw)).toMatchObject({ status: "Fail", affected: 3 })
  expect(raw).not.toContain("A102")
  await click("Create recovery plan")
  await expect(p.getByText(/Invalid output records/)).toBeVisible()
  await p.getByRole("link", { name: "View quality report" }).click()
  await click("Reuse rules")
  await p.setViewportSize({ width: 390, height: 844 })
  await p.getByLabel("Choose CSV").setInputFiles({
    name: "orders.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("order_id,amount,status,ordered_on\nA101,20,paid,2026-02-01"),
  })
  await expect(p.getByText("1 record · 4 columns")).toBeVisible()
  await p.getByLabel("Check type").selectOption("required")
  await click("Add rule")
  await expect(p.getByText("Rules (6)")).toBeVisible()
  const fits = async () =>
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await fits()
  await click("Run checks and save")
  await expect(p.getByText("6 / 6")).toBeVisible()
  await fits()
  p.once("dialog", (d) => d.accept())
  await click("Delete report")
  await expect(p.getByRole("button", { name: "Open report" })).toHaveCount(1)
  await click("Open report")
  await expect(p.getByText("2, 3", { exact: true })).toBeVisible()
})
