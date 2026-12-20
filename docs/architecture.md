# Architecture

The React client uses a relative /api/v1 URL. Vite proxies it during development. Express serves the compiled client in production. One MongoDB instance stores application documents. The PostgreSQL grammar runs locally in a Node worker and requires no PostgreSQL server.

1. The browser loads projects before history so the first response sets the cookie before further reads. TanStack Query caches server data. React Hook Form handles projects and wizard state holds editable SQL.
2. Express checks origin, request size, workspace and Zod inputs. Shared schemas define request defaults and bounds. Report types are inferred from engine output and imported as types by the web app.
3. The workspace service verifies ownership before starting a worker. Each worker accepts SQL for validation or structured inputs for analysis. Four concurrent workers are allowed. A 30-second timer terminates CPU work. Per-job startup costs more than a pool but isolates parser state.
4. The service measures BSON size before storing one immutable document. It includes input, engine and rule versions, normalized snapshots used by the explorer, findings, project name at creation and UTC timestamp. No AST is stored. Lists project only summary fields. JSON export reads the saved document.
5. The browser retrieves reports by ID. Duplication loads original inputs and saves a separate record under the current engine. Exact historical reproduction requires the corresponding source revision and lockfile.

## Isolation and consistency

A random 32-byte token resides in an HttpOnly SameSite Strict cookie. MongoDB stores its SHA-256 digest. Every application lookup includes that workspace key. Project names use a trimmed lowercase unique compound index. A partial index permits one demonstration project per workspace. Analysis indexes order by workspace and date, with a second including project ID.

Standalone MongoDB allows a repeatable cascade without replica-set transactions. Mark a project deleting, delete scoped children, then delete the parent. New saves check again after insert and compensate if deletion raced. A failed cascade can be retried with the same project DELETE while the parent remains. A crash between operations can leave hidden parents or orphaned analyses. Production would benefit from transactions and reconciliation.

The modular monolith keeps deployment small. The engine imports no app runtime. A future CLI could validate inputs and call analyze or provide canonical objects to analyzeTables. TypeScript compiles the repository and Vite emits browser assets separately.
