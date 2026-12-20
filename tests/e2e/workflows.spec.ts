import { test, expect, type Page } from "@playwright/test"
import { readFile } from "node:fs/promises"
const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true }).click()
const upload = (p: Page, index: number, sql: string) =>
  p
    .locator("input[type=file]")
    .nth(index)
    .setInputFiles({ name: "table.sql", mimeType: "text/plain", buffer: Buffer.from(sql) })
async function shot(p: Page, name: string) {
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ path: "docs/screenshots/" + name + ".png" })
}
async function verifyEdges(p: Page) {
  await expect
    .poll(() =>
      p
        .locator(".react-flow__edge-path")
        .evaluateAll(
          (paths) =>
            paths.length > 0 &&
            paths.every(
              (path) =>
                (path as SVGPathElement).getTotalLength() > 0 &&
                getComputedStyle(path).visibility === "visible",
            ),
        ),
    )
    .toBe(true)
}
test.beforeEach(async ({ page }) => {
  page.on("pageerror", (err) => {
    throw err
  })
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("422")) console.error(m.text())
  })
  await page.goto("/")
  await expect(page.getByText("Run Demo Analysis")).toBeVisible()
})
test("demo, graph, history, duplication, JSON and deletion", async ({ page: p }) => {
  await shot(p, "overview")
  await button(p, "Run Demo Analysis")
  await expect(p.getByText("Block pending review")).toBeVisible()
  await p.reload()
  await expect(p.getByText("Block pending review")).toBeVisible()
  await shot(p, "report")
  for (const [width, height] of [
    [1440, 900],
    [1366, 768],
    [1280, 720],
    [1024, 768],
    [768, 1024],
    [390, 844],
  ]) {
    await p.setViewportSize({ width, height })
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await p.setViewportSize({ width: 1440, height: 900 })
  await button(p, "Schema Changes")
  await p.getByPlaceholder("Search changes").fill("email")
  await expect(p.locator("tbody tr")).toHaveCount(2)
  await p.getByText("Details", { exact: true }).first().click()
  await button(p, "Close")
  await button(p, "Dependencies")
  await expect(p.getByText("broken reference")).toBeVisible()
  await verifyEdges(p)
  await shot(p, "dependencies")
  await button(p, "Data Contracts")
  await expect(p.getByText("FAIL", { exact: true })).toHaveCount(2)
  await button(p, "Schema Explorer")
  await expect(p.locator(".react-flow__node")).toHaveCount(11)
  await verifyEdges(p)
  await shot(p, "explorer")
  await button(p, "Export")
  await p.emulateMedia({ media: "print" })
  await expect(p.locator("article")).toBeVisible()
  await p.emulateMedia({ media: "screen" })
  await button(p, "Light theme")
  await button(p, "Dark theme")
  await p.getByText("Analysis History").click()
  await p.getByText("Commerce schema review").click()
  const download = p.waitForEvent("download")
  await button(p, "JSON")
  expect(JSON.parse(await readFile(await (await download).path(), "utf8")).summary.risk).toBe(100)
  await p.getByText("Duplicate").click()
  await expect(p.getByPlaceholder("Release review")).toHaveValue("Copy of Commerce schema review")
  await button(p, "Continue")
  await shot(p, "editors")
  await p.setViewportSize({ width: 390, height: 844 })
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await p.setViewportSize({ width: 1440, height: 900 })
  await p.getByText("Analysis History").click()
  p.once("dialog", (d) => d.accept())
  await p.getByTitle("Delete analysis").click()
  await expect(p.getByText("No analyses found.")).toBeVisible()
})
test("create project, reject invalid SQL, identical analysis, edit query and contract", async ({
  page: p,
}) => {
  await p.getByText("New Analysis").last().click()
  await p.getByLabel("Project name").fill("Warehouse")
  await button(p, "Save project")
  await p.getByPlaceholder("Release review").fill("Baseline")
  await button(p, "Continue")
  const sql = "create table customers(id int primary key,name text);"
  await upload(p, 0, sql)
  await upload(p, 1, "create table customers(")
  await button(p, "Validate schemas")
  await expect(p.getByRole("alert")).toContainText("Proposed")
  await upload(p, 1, sql)
  await button(p, "Validate schemas")
  await button(p, "Continue")
  await button(p, "Continue")
  await button(p, "Run Analysis")
  await expect(p.getByText("No detected structural incompatibility")).toBeVisible()
  await p.getByText("Duplicate").click()
  await button(p, "Continue")
  await upload(p, 1, "create table customers(id bigint primary key)")
  await button(p, "Validate schemas")
  await button(p, "Add query")
  await p.getByLabel("Query name").fill("Customers")
  await p.getByLabel("SQL", { exact: true }).fill("select name from customers")
  await button(p, "Continue")
  await button(p, "Use example")
  await button(p, "Continue")
  await button(p, "Run Analysis")

  await button(p, "Data Contracts")
  await expect(p.getByText("FAIL", { exact: true })).toBeVisible()
  await button(p, "Dependencies")
  await expect(p.getByText("broken reference")).toBeVisible()
  await verifyEdges(p)
})
