# DataSentinel

**[Open the live demo](https://datasentinel-parth.onrender.com/)** · [API health](https://datasentinel-parth.onrender.com/api/v1/health) · [Run locally](#try-it-locally)

DataSentinel helps data teams answer four questions about a release, from the first schema change to the records a pipeline delivers.

| Phase | Module                                                               | Question                                                                      |
| ----- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1     | [SchemaGuard](https://datasentinel-parth.onrender.com/)              | Which PostgreSQL changes could break downstream queries or data contracts?    |
| 2     | [PipelineMonitor](https://datasentinel-parth.onrender.com/pipelines) | Which jobs failed, ran too long, or missed their expected start?              |
| 3     | [RecoveryPlanner](https://datasentinel-parth.onrender.com/recovery)  | Which consumers are affected, and in what order should the team recover them? |
| 4     | [DataQuality](https://datasentinel-parth.onrender.com/quality)       | Did a completed job produce missing, duplicate, or invalid records?           |

## Try the live demo

1. Open [DataSentinel](https://datasentinel-parth.onrender.com/) and select **Run Demo Analysis**. Review the four breaking changes in the Northstar Commerce project.
2. Open **Data Quality** in the same browser. Select **Load sample**, then **Run checks and save**. The report flags three of five orders, counting each affected record once.
3. Choose **Reuse rules** and run the checks on the [corrected CSV](docs/data-quality.md#try-it). All five checks should pass.

The free Render service may take about a minute to wake up after inactivity.

**Use sample data only.** A browser cookie controls workspace access. Clearing it can leave saved reports inaccessible. Schema reports and JSON exports include SQL, queries and contracts. Quality reports retain column names, rules and results, including allowed values and failing record numbers. The server processes raw CSV rows in memory.

## Phase 1 · SchemaGuard

Compare two PostgreSQL `CREATE TABLE` snapshots, trace changes to downstream `SELECT` queries and check consumer contracts before release.

![Northstar schema review](docs/screenshots/report.png)

1. Select **Run Demo Analysis** on an empty workspace or **Load Demo Project** later. Northstar Commerce supplies ten existing tables, eleven proposed tables, eight queries and three contracts through the ordinary analysis engine.
2. Expand the risk calculation. The verified fixtures produce 13 changes, four breaking changes, six affected queries and four active violations across two failing contracts. Risk reaches 100.
3. Filter Schema Changes for `email` and open Details. Compare a narrower string with loss of uniqueness. Inspect the suggested rename from `name` to `full_name`.
4. Inspect Dependencies, Data Contracts and Schema Explorer. Switch snapshots to see the new refunds table. Use Export to print or download JSON.
5. Open Analysis History and duplicate a report. Edit either snapshot, validate and save a new result. Projects support search, edit and confirmed cascade deletion.

[Overview](docs/screenshots/overview.png) · [SQL editors](docs/screenshots/editors.png) · [Dependencies](docs/screenshots/dependencies.png) · [Schema Explorer](docs/screenshots/explorer.png)

### Minimal schema example

Paste these into separate editors.

```sql
CREATE TABLE orders (id INT PRIMARY KEY, amount NUMERIC(10,2));
```

```sql
CREATE TABLE orders (id INT PRIMARY KEY, amount NUMERIC(10,4));
```

Add a query named Revenue with `SELECT SUM(amount) FROM orders`. The change leaves six integer digits instead of eight. This is a high, potentially breaking change. An affected query contributes two points on top of 55 for a total of 57. Existing values need independent verification.

## Phase 2 · PipelineMonitor

Register a pipeline in [Pipeline Monitor](https://datasentinel-parth.onrender.com/pipelines) and use its write-only key to report job events. Link a run to a saved schema review to investigate a failure. The monitor refreshes every 15 seconds and keeps up to 50 completed runs per pipeline.

The [local order rollup walkthrough](docs/pipeline-monitor.md) shows how to send a successful run and a failed run to your local instance.

![Pipeline Monitor showing a failed order rollup](docs/screenshots/pipelines.png)

## Phase 3 · RecoveryPlanner

In [Recovery Planner](https://datasentinel-parth.onrender.com/recovery), define which pipelines supply data to others. Select a failed or late run to see downstream impact and an ordered recovery checklist. Track completed steps, reopen a saved plan or export it as JSON. Operators perform the recovery steps manually.

[Recovery walkthrough and API](docs/recovery-planner.md)

![Recovery plan with downstream dependencies](docs/screenshots/recovery.png)

## Phase 4 · DataQuality

[Data Quality](https://datasentinel-parth.onrender.com/quality) profiles CSV batches and checks required values, uniqueness, numeric ranges, calendar dates and allowed values. Save a report, export the results or reuse the same rules on a corrected batch.

A job can finish successfully and still deliver invalid data. Link a completed run before saving a quality report. If checks fail, select **Create recovery plan** to investigate the affected batch while preserving the original run status.

[Quality rules, input limits and API](docs/data-quality.md)

![Data Quality report showing three affected orders](docs/screenshots/quality.png)

## Try it locally

Use Node.js 24, npm 11 and MongoDB 8. Run from the repository root. Start your existing MongoDB server or choose one option below if port 27017 is free.

```powershell
# Option A, installed mongod on Windows, in a separate terminal
New-Item -ItemType Directory -Force .local/db
mongod --dbpath .local/db --bind_ip 127.0.0.1
```

```sh
# Option B, MongoDB only, with a running Docker engine
docker compose up -d mongo
```

```sh
npm ci
npm run dev
```

Visit [the development UI](http://localhost:5173). The API runs on port 5000. For a compiled local application stop the development process, run the following and open [localhost:5000](http://localhost:5000). Use the same hostname and browser profile to retain access.

```powershell
npm run build
$env:NODE_ENV="production"
npm start
```

Check [API health](http://localhost:5000/api/v1/health). Defaults work without a .env file. Copy .env.example to .env for overrides. Use a shell environment variable for PORT when running Vite so the proxy sees it too. For a busy 5173 set CLIENT_ORIGIN to the replacement localhost URL and run Vite with the corresponding --port in a separate terminal alongside node apps/api/src/server.ts. Never stop unrelated processes.

| Setting       | Default                                |
| ------------- | -------------------------------------- |
| NODE_ENV      | development                            |
| PORT          | 5000                                   |
| MONGODB_URI   | mongodb://127.0.0.1:27017/datasentinel |
| CLIENT_ORIGIN | http://localhost:5173                  |
| LOG_LEVEL     | info                                   |

## Architecture

```mermaid
flowchart LR
  Web[React + Vite] --> API[Express API]
  API --> Monitor[Pipeline events and run history]
  Monitor --> Mongo
  API --> Recovery[Recovery plans and dependency order]
  Recovery --> Mongo
  Worker --> Quality[CSV profiles and checks]
  Quality --> Mongo
  Quality --> Recovery
  API --> Store[Workspace service]
  Store --> Mongo[(MongoDB)]
  Store --> Worker[Isolated Node.js process]
  Worker --> AST[PostgreSQL AST]
  AST --> Diff[Normalize and compare]
  Diff --> Checks[Queries and contracts]
  Checks --> Risk[Risk and report]
  Risk --> Store
```

| Location                 | Responsibility                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| apps/web                 | React, TypeScript, React Router, TanStack Query, React Hook Form, CodeMirror, Recharts, React Flow, Dagre, Tailwind and Lucide                           |
| apps/api                 | Express, Mongoose, Pino, Helmet, rate limiting and worker lifecycle                                                                                      |
| packages/shared          | Zod input schemas and shared request types                                                                                                               |
| packages/analysis-engine | pgsql-parser, canonical objects, deterministic comparison, contract evaluation, SQL dependency resolution, scoring, recovery planning and CSV validation |
| fixtures/demo            | Northstar snapshots, consumer queries and contracts                                                                                                      |
| tests/e2e                | Playwright production browser tests                                                                                                                      |

Severity ranks the review. Compatibility can be breaking, potentially breaking, compatible or unknown. The score uses the highest base of 80, 55, 25 or 5 and capped additions for extra findings and distinct affected queries. Unresolved analysis requires review even with zero points. See [rules](docs/compatibility-rules.md), [algorithms](docs/analysis-engine.md), [architecture](docs/architecture.md) and [API examples](docs/api.md).

## Development and tests

Use npm install to update dependencies and npm ci for locked installation. The development server uses npm run dev. npm run build and npm start serve a compiled application.

```sh
npm run lint
npm run typecheck
npm run format:check
npm test
npm run test:coverage
npm run build
npx playwright install chromium
npm run test:e2e
```

Use npm run format to apply Prettier. Tests require local MongoDB. E2E uses port 5017. On Windows ARM64 the verified run passed 123 Vitest tests and five Playwright scenarios. Engine statement coverage was 99.27% and branch coverage 94.66%. See [testing](docs/testing.md) and [five Code0 reviews](docs/code0-usage.md).

## Boundaries and next steps

SchemaGuard supports a [PostgreSQL subset](docs/limitations.md). Supply complete snapshots. Migration scripts and live connections are outside scope. Nested SQL can require manual review. Rename suggestions are uncertain. The next engineering priorities are richer query scopes, paginated server-side history and transactional cleanup. Future work could add a CLI and read-only metadata adapters.

[Demo and assessment notes](docs/delivery.md) · [Interview preparation](docs/interview-preparation.md)

Made by **Parth Mande**.
