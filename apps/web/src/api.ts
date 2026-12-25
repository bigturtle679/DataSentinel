import type { Monitor } from "../../../packages/shared/src/pipelines.ts"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
import type { Project } from "../../../packages/shared/src/input.ts"
import type { Analysis, RecordSummary } from "../../../packages/analysis-engine/src/analysis.ts"
export type { Project, Analysis, RecordSummary }
export const root = "/api/v1"
export async function api<T>(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
): Promise<T> {
  const response = await fetch(root + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (response.status === 204) return undefined as T
  const { success, data, error } = await response.json()
  if (!success) {
    const d = error?.details?.[0]
    throw Error(
      [
        d?.field,
        d?.line && "line " + d.line + " column " + d.column,
        error?.message ?? "Database unavailable",
      ]
        .filter(Boolean)
        .join(" · "),
    )
  }
  return data
}
export function useWorkspace() {
  return useQuery({
    queryKey: ["workspace"],
    queryFn: async () => ({
      projects: await api<Project[]>("/projects"),
      history: await api<RecordSummary[]>("/analyses"),
    }),
  })
}
export function useReport(id: string | null) {
  return useQuery({
    queryKey: ["report", id],
    queryFn: () => api<Analysis>("/analyses/" + id),
    enabled: !!id,
  })
}
export function useWrite() {
  const cache = useQueryClient(),
    navigate = useNavigate()
  return useMutation({
    mutationFn: ({ path, body, method }: { path: string; body?: unknown; method?: string }) =>
      api<{ _id: string } | undefined>(path, body, method),
    onSuccess: async (data, { path }) => {
      await cache.invalidateQueries({ queryKey: ["workspace"] })
      if (path.startsWith("/analyses/") || path.startsWith("/projects/"))
        cache.removeQueries({ queryKey: ["report"], type: "inactive" })
      if (data && (path === "/demo" || path === "/analyses")) navigate("/analyses/" + data._id)
    },
  })
}
export const date = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
export const matches = (text: string, query: string) =>
  text.toLowerCase().includes(query.toLowerCase())

export function useMonitors() {
  return useQuery({
    queryKey: ["pipelines"],
    queryFn: () => api<Monitor[]>("/pipelines"),
    refetchInterval: 15000,
  })
}

export function downloadJson(name: string, data: unknown) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  )
  link.download = name + ".json"
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}
