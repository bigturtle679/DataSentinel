// @vitest-environment jsdom
import { afterEach, it, expect, vi } from "vitest"
import { render, screen, cleanup, fireEvent } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { Overview, ProjectForm } from "./workspace.tsx"
import { Summary, Changes, Contracts } from "./report.tsx"
import type { Analysis } from "./api.ts"
import { analyze } from "../../../packages/analysis-engine/src/analysis.ts"
import { inputs } from "../../../packages/shared/src/input.ts"
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const view = (node: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  )
it("offers a demo on first visit", () => {
  view(<Overview projects={[]} history={[]} />)
  expect(screen.getByText("Run Demo Analysis")).toBeTruthy()
  expect(screen.queryByText("Critical findings")).toBeNull()
})
it("retains project name after conflict", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      json: async () => ({ success: false, error: { message: "Conflict" } }),
    }),
  )
  view(<ProjectForm done={() => {}} />)
  fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "Sales" } })
  fireEvent.click(screen.getByText("Save project"))
  expect((await screen.findByRole("alert")).textContent).toBe("Conflict")
  expect(screen.getByDisplayValue("Sales")).toBeTruthy()
})
it("shows risk, contract results and filtered changes", async () => {
  const input = inputs.parse({
    existingSchemaSql: "create table u(x int,y int)",
    proposedSchemaSql: "create table u(x int)",
    contracts: [{ name: "sales", table: "u", version: 1, columns: [{ name: "y" }] }],
  })
  const r: Analysis = {
    ...(await analyze(input)),
    inputs: input,
    name: "test",
    _id: "1",
    projectId: "2",
    projectName: "Sales",
    createdAt: "2026",
  }
  view(
    <>
      <Summary r={r} select={() => {}} />
      <Changes r={r} />
      <Contracts r={r} />
    </>,
  )
  expect(screen.getByText("Block pending review")).toBeTruthy()
  expect(screen.getByText("FAIL")).toBeTruthy()
  fireEvent.change(screen.getByLabelText("severity"), { target: { value: "HIGH" } })
  expect(screen.getByText("No matching changes.")).toBeTruthy()
})
