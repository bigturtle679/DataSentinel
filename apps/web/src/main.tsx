import { createRoot } from "react-dom/client"
import { useState, lazy, Suspense } from "react"
import { BrowserRouter, useLocation, NavLink, Routes, Route, Link } from "react-router-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  ClipboardCheck,
  ListChecks,
  Activity,
  ShieldCheck,
  History,
  LayoutGrid,
  BookOpen,
  Folder,
  SquarePlus,
  Menu,
  Database,
  LockKeyhole,
} from "lucide-react"
import { useWorkspace } from "./api.ts"
import { Overview, Projects, HistoryPage, Docs } from "./workspace.tsx"
import "@fontsource-variable/inter/wght.css"
import "@fontsource/jetbrains-mono/latin-400.css"
import "./style.css"
const Quality = lazy(() => import("./quality.tsx"))
const Recovery = lazy(() => import("./recovery.tsx"))
const Pipelines = lazy(() => import("./pipelines.tsx"))
const Wizard = lazy(() => import("./wizard.tsx")),
  Report = lazy(() => import("./report.tsx"))
const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
})
const links = [
  ["/", LayoutGrid, "Overview"],
  ["/projects", Folder, "Projects"],
  ["/analyses/new", SquarePlus, "New Analysis"],
  ["/history", History, "Analysis History"],
  ["/pipelines", Activity, "Pipeline Monitor"],
  ["/recovery", ListChecks, "Recovery Planner"],
  ["/quality", ClipboardCheck, "Data Quality"],
  ["/docs", BookOpen, "Documentation"],
] as const
function App() {
  const { pathname } = useLocation()
  const recovery = pathname === "/recovery"
  const monitor = pathname === "/pipelines"
  const [open, set] = useState(false),
    [light, theme] = useState(localStorage.theme === "light")
  const { data, error, refetch } = useWorkspace()
  return (
    <div className={light ? "light" : ""}>
      <aside className={open ? "open" : ""}>
        <div className="brand">
          <ShieldCheck size={28} /> DataSentinel
        </div>
        <nav>
          {links.map(([path, Icon, text], i) => (
            <div key={path}>
              {(i === 0 || path === "/docs") && <small>{i ? "Resources" : "Workspace"}</small>}
              <NavLink onClick={() => set(false)} to={path}>
                <Icon />
                {text}
              </NavLink>
            </div>
          ))}
        </nav>
        <footer>
          <LockKeyhole /> Browser workspace
          <p>Clearing cookies can remove access to saved reports.</p>
        </footer>
      </aside>
      {open && <button aria-label="Close menu" className="overlay" onClick={() => set(false)} />}
      <main>
        <header>
          <button aria-label="Menu" onClick={() => set(true)} className="mobile">
            <Menu />
          </button>
          {pathname === "/quality" ? (
            <>
              <ClipboardCheck /> DataQuality
            </>
          ) : recovery ? (
            <>
              <ListChecks /> RecoveryPlanner
            </>
          ) : monitor ? (
            <>
              <Activity /> PipelineMonitor
            </>
          ) : (
            <>
              <Database /> SchemaGuard <span className="muted">/ PostgreSQL</span>
            </>
          )}
          <span className="ml-auto text-xs">
            {pathname === "/quality"
              ? "CSV validation"
              : recovery
                ? "Manual recovery"
                : monitor
                  ? "Run monitoring"
                  : "Static analysis"}
          </span>
          <button
            onClick={() => {
              localStorage.theme = light ? "dark" : "light"
              theme(!light)
            }}
          >
            {light ? "Dark" : "Light"} theme
          </button>
        </header>
        <div className="page">
          {location.hostname.endsWith(".onrender.com") && (
            <p>
              Public demo · Use sample data only. Saved reports remain on the server until deleted.
            </p>
          )}
          <Suspense fallback="Loading module…">
            {error ? (
              <div role="alert">
                {error.message} <button onClick={() => refetch()}>Retry</button>
              </div>
            ) : !data ? (
              "Loading workspace…"
            ) : (
              <Routes>
                <Route path="/" element={<Overview {...data} />} />
                <Route path="/projects" element={<Projects {...data} />} />
                <Route path="/history" element={<HistoryPage {...data} />} />
                <Route path="/analyses/new" element={<Wizard projects={data.projects} />} />
                <Route path="/analyses/:id" element={<Report />} />
                <Route path="/pipelines" element={<Pipelines {...data} />} />
                <Route path="/quality" element={<Quality projects={data.projects} />} />{" "}
                <Route path="/recovery" element={<Recovery projects={data.projects} />} />
                <Route path="/docs" element={<Docs />} />
                <Route path="*" element={<Link to="/">Return to overview</Link>} />
              </Routes>
            )}
          </Suspense>
        </div>
      </main>
    </div>
  )
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </QueryClientProvider>,
)
