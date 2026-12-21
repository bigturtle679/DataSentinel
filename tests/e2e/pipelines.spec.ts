import { test, expect } from "@playwright/test"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
test("register, report through the sample job, diagnose and delete", async ({ page, baseURL }) => {
  await page.goto("/")
  await page.getByText("Run Demo Analysis").click()
  await expect(page.getByText("Block pending review")).toBeVisible()
  await page.getByRole("link", { name: "Pipeline Monitor" }).click()
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click()
  await click("Add pipeline")
  await page.getByLabel("Pipeline name").fill("Order rollup")
  await click("Create pipeline")
  const key = await page.locator(".key-notice > code").innerText()
  await click("Dismiss key")
  const env = { ...process.env, PORT: new URL(baseURL ?? "").port, DATASENTINEL_KEY: key }
  const job = (...args: string[]) =>
    promisify(execFile)(process.execPath, ["examples/orders.mjs", ...args], {
      env,
      windowsHide: true,
    })
  expect((await job()).stdout).toContain("9079")
  await expect(job("examples/missing-orders.json")).rejects.toThrow()
  await click("Refresh")
  await expect(page.getByText("50% succeeded")).toBeVisible()
  await expect(page.getByText(/Order rollup failed/)).toBeVisible()
  await page.getByLabel("Related SchemaGuard report").selectOption({ index: 1 })
  await expect(page.getByText(/Open review/)).toBeVisible()
  await page.reload()
  await click("View runs (2)")
  await expect(page.getByText(/Open review/)).toBeVisible()
  await page.screenshot({ path: "docs/screenshots/pipelines.png", fullPage: true })
  await click("Edit pipeline")
  await page.getByLabel("Maximum runtime (minutes)").fill("45")
  await click("Save changes")
  await expect(page.getByText(/Timeout 45 min/)).toBeVisible()
  await page.getByLabel("Run status").selectOption("succeeded")
  await expect(page.getByText("3 rows processed")).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  page.once("dialog", (d) => d.accept())
  await click("Delete Order rollup")
  await expect(page.getByText("Connect your first job")).toBeVisible()
})
