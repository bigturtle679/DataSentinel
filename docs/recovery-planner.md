# Phase 3 · RecoveryPlanner

RecoveryPlanner turns an observed incident into a saved manual checklist. It covers retained failures, overdue runs and missed starts. It cannot stop work, change schedules, roll back a migration or trigger a retry.

![A failed import and its downstream enrichment job](screenshots/recovery.png)

## Walkthrough

1. Use the [PipelineMonitor sample](pipeline-monitor.md) to report a failed job. In Pipeline Monitor open the failed run. Optionally link a SchemaGuard report from the same project. A link gives the reviewer context without proving that a migration caused the incident.
2. Register a second pipeline in that project, such as Order enrichment. Open Recovery Planner and select the project. Under Dependencies, choose the upstream source and downstream consumer, then add the dependency. Add one edge for every known input. No relationships are inferred from names or SQL.
3. Under Incidents choose Create plan. Inspect the original event, suggested cause, linked review, warnings and impact order. Record the affected partition and checkpoint in your incident system.
4. Carry out each check externally before marking it complete. Verify partial writes and idempotency before any manual replay. Check each consumer against all inputs, including parents outside the affected branch. Skip unnecessary replays when output is already correct.
5. Export JSON for handoff or return through Saved plans. Undo last step corrects a mistaken check. Completion is a review record only. It does not change PipelineMonitor history or certify a successful recovery.

## How the plan is generated

Incident eligibility is rechecked on the server. A missing start uses the expected deadline and no run ID. Overdue means an active job exceeded its configured runtime. A failed run remains selectable until it leaves retained history. If another run succeeded later, the plan warns that the affected partition may already have been processed.

The diagnosis checks a short list of error patterns for missing columns, credentials, constraint violations, transient service errors and invalid inputs. Unrecognized failures receive general investigation steps. A timeout is never treated as proof that the original worker stopped. Review any active work before retrying.

The dependency graph belongs to one project and allows up to 500 edges. Kahn's topological sort rejects cycles, including self-links. Unknown endpoints and repeated edges are rejected. Stage zero is the selected pipeline. Each reachable consumer takes the maximum stage of its affected parents plus one. This handles branches that rejoin after different numbers of steps. Equal stages are shown alphabetically. Graph traversal uses O(V + E) time and space, followed by O(A log A) ordering of A affected pipelines. Input names outside the affected set remain visible for verification.

## Persistence and limitations

- MongoDB stores dependency edges and revision on the project. Removing a pipeline prunes its edges. The server rejects stale graph writes and plans based on an older graph revision.
- A plan stores its own event, linked review summary when available, dependency stages, suggestions, creation time and checklist. Version checks protect edits across tabs. Refresh after a conflict. Plans retain their evidence after run eviction or pipeline deletion. Project deletion removes plans.
- A snapshot may become stale immediately. Check live pipeline status and deployed schema before acting. A warning indicates when the graph revision differs on reload. A deleted report may leave a historical summary whose link no longer opens.
- Saved plans and JSON exports include failure details and pipeline names. Send sanitized errors only. No ingestion keys, SQL inputs or workspace token are included in the plan. Keep exports private.
- Multiple plans can be created for one incident. The workspace lists every saved plan for the selected project. There is no background remediation or notification service. Writes spanning collections use separate operations on standalone MongoDB.

## API

Use the browser cookie and write Origin described in [the REST guide](api.md). All paths below use /api/v1. Identifiers are MongoDB object IDs.

| Method | Path                       | Request and response                                                                                            |
| ------ | -------------------------- | --------------------------------------------------------------------------------------------------------------- |
| GET    | /projects/:id/recovery     | Current revision, edges and newest-first plan summaries                                                         |
| PATCH  | /projects/:id/dependencies | Replace edges with {"revision":0,"edges":[{"source":"upstreamId","target":"consumerId"}]}. Returns 204          |
| POST   | /plans                     | Send projectId, pipelineId, runId and revision. Use null for runId only for a missed start. Returns 201 and _id |
| GET    | /plans/:id                 | Complete snapshot and checklist. The browser exports this data as JSON                                          |
| PATCH  | /plans/:id                 | Send {"version":0,"direction":"complete"} or use undo. Returns 204                                              |
| DELETE | /plans/:id                 | Remove one saved plan. Returns 204                                                                              |

A stale revision, stale checklist version or step beyond the checklist boundary returns 409. Invalid topology and unavailable incidents return 422. Other workspaces cannot read or update these resources.
