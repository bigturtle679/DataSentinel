# REST reference

Use /api/v1. Browser writes require the configured Origin or local server origin. Send application/json for POST and PATCH. Retain the ds cookie across calls. Standard successes wrap data in {"success":true,"data":...}. POST creates return 201, validation and reads 200. DELETE returns 204 with no body. Examples abbreviate returned documents. Replace :id with the relevant 24-digit hexadecimal identifier.

| Method and path                      | Request body                                            | Returned data                                                                                                                     |
| ------------------------------------ | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| GET /health                          | None                                                    | {"api":true,"database":true} or 503 when disconnected                                                                             |
| POST /projects                       | {"name":"Shop","description":"Retail"}                  | Project with _id, timestamps and postgresql dialect                                                                               |
| GET /projects                        | None                                                    | Array of workspace projects                                                                                                       |
| GET /projects/:id                    | None                                                    | One project                                                                                                                       |
| PATCH /projects/:id                  | {"name":"Shop v2"}                                      | Updated project                                                                                                                   |
| DELETE /projects/:id                 | None                                                    | Deletes associated analyses                                                                                                       |
| POST /schemas/validate               | {"sql":"CREATE TABLE t(id INT)","dialect":"postgresql"} | {"valid":true,"tableCount":1,"columnCount":1,"warnings":[]}                                                                       |
| POST /analyses                       | Example below                                           | {"_id":"..."}                                                                                                                     |
| GET /analyses                        | None                                                    | Newest first, metadata and summary only                                                                                           |
| GET /analyses/:id                    | None                                                    | Full record with inputs, versions, summary, changes, queryImpacts, contractResults, warnings, renames and both normalized schemas |
| GET /analyses/:id/export?format=json | None                                                    | Raw attachment containing the same record                                                                                         |
| DELETE /analyses/:id                 | None                                                    | Deletes one report                                                                                                                |
| POST /demo                           | {}                                                      | {"_id":"..."} for a fresh analysis in the demo project                                                                            |

## Example analysis request

```json
{
  "projectId": "0123456789abcdef01234567",
  "name": "May release",
  "existingSchemaSql": "CREATE TABLE t(id INT PRIMARY KEY, label TEXT)",
  "proposedSchemaSql": "CREATE TABLE t(id INT PRIMARY KEY)",
  "queries": [{ "name": "Labels", "sql": "SELECT label FROM t" }],
  "contracts": [
    { "version": 1, "name": "UI", "table": "t", "columns": [{ "name": "label", "type": "TEXT" }] }
  ]
}
```

The saved record contains a COLUMN_REMOVED finding, a BROKEN_REFERENCE and a new required-column violation.

## Errors

```json
{
  "success": false,
  "error": {
    "code": "INVALID_SQL",
    "message": "Duplicate table",
    "details": [{ "field": "sql", "reason": "Duplicate table" }],
    "requestId": "..."
  }
}
```

Parser errors can include line and column. Input errors use 400, forbidden origins 403, unavailable resources 404, conflicts 409, oversized requests or reports 413, wrong content 415 and unsupported SQL 422. Rate limits and worker contention return 429. Unexpected errors return 500, unavailable MongoDB 503 and worker timeouts 504. Health is a connectivity probe with a boolean database field. Retry a failed delete by ID. Check history before retrying an interrupted POST because there is no idempotency key.

## PipelineMonitor

See [the pipeline reference](pipeline-monitor.md) for registration, key rotation, run history and report linking. POST /api/v1/events is the exception to browser cookie and Origin requirements. It authenticates each job with its own write-only bearer key.

## RecoveryPlanner

The [recovery API reference](recovery-planner.md#api) covers project dependencies, saved snapshots and versioned checklist edits.

## DataQuality

See the [quality API](data-quality.md#api) for CSV profiling, report history and planning from a failed report.
