# PipelineMonitor · Phase 2

SchemaGuard answers which consumers could break before a schema change. PipelineMonitor records what a job actually reported. A human can associate a run with a schema review to investigate a failure. The link alone cannot establish causation.

![Order rollup failure with a related schema report](screenshots/pipelines.png)

## Try a real job locally

1. Start MongoDB and DataSentinel using the README. Use a project you own or run the Northstar demo once to create one with a report.
2. Open **Pipeline Monitor** and select **Add pipeline**. Name it Order rollup. Set the maximum interval between starts and the maximum runtime in minutes. Save and copy the one-time key. Keep the key out of source code, shared logs and screenshots.
3. From the repository root in PowerShell 7, run the following. Paste the key at the masked prompt. The example reads a small local JSON file, validates order amounts, totals revenue in integer cents and reports its real outcome. The second invocation uses a missing file to demonstrate failure and exits with an error.

```powershell
$env:DATASENTINEL_KEY = Read-Host "Pipeline key" -MaskInput
npm run example:orders
npm run example:orders -- examples/missing-orders.json
Remove-Item Env:DATASENTINEL_KEY
```

4. Refresh the monitor or wait 15 seconds with the tab active. The first run processed three orders totaling 9,079 cents. The second run shows the sanitized failure. Select it and choose a related report from this project. Open that review to investigate dependencies. This missing-file example demonstrates troubleshooting and does not imply a schema change caused the failure.
5. Edit the interval and runtime without losing history. Rotate the key if it is lost or disclosed. Update the reporting process to use the new key. Rotation invalidates the previous key immediately.

The example targets loopback port 5000. Set PORT in the shell if you chose a different API port. It only transmits ID, timestamps, status and row count or a generic error. Use your normal scheduler to launch real jobs.

## Integration contract

All URLs are relative to /api/v1. A machine posts JSON to **POST /events** with Authorization set to Bearer followed by a space and the pipeline key. The key identifies exactly one pipeline and does not grant read access. The endpoint ignores workspace cookies. Example start and finish bodies follow.

```json
{ "runId": "batch-2026-01-02", "status": "running", "startedAt": "2026-01-02T10:00:00Z" }
```

```json
{
  "runId": "batch-2026-01-02",
  "status": "succeeded",
  "startedAt": "2026-01-02T10:00:00Z",
  "finishedAt": "2026-01-02T10:02:00Z",
  "rows": 360
}
```

For a failure use status failed, omit rows and provide error with a sanitized message of 1–1,000 characters. Do not send logs or credentials. Maximum body size is 12 KiB. A run ID has 1–120 characters. A terminal event may arrive without a previous start. Always preserve the start timestamp across events. Finish cannot precede start. Include a timezone. The server tolerates up to a minute of positive clock skew.

Success and exact replays of retained events return 204. Use a fresh run ID for a new execution. Conflicting outcomes or changed start times return 409. Missing or malformed keys return 401 and unknown keys return 404. Retry transient failures with the same payload. A terminal event cannot revert to running. The API applies the shared IP limit of 180 requests per minute.

## Workspace routes

Use the browser cookie and origin rules in [the API reference](api.md). Requests for other workspaces return 404.

| Method | Path                  | Behavior                                                                          |
| ------ | --------------------- | --------------------------------------------------------------------------------- |
| GET    | /pipelines            | Current workspace monitors and retained runs without keys or hashes               |
| POST   | /pipelines            | Register using the example below. Returns _id and token once                      |
| PATCH  | /pipelines/:id        | Same body, same project. Changes name and timing, preserves runs and key          |
| POST   | /pipelines/:id/key    | Send {} to rotate and return a replacement token once                             |
| PATCH  | /pipelines/:id/report | Send runId and analysisId from the same project, or null for analysisId to unlink |
| DELETE | /pipelines/:id        | Revoke the key and remove the monitor with all runs                               |

```json
{
  "projectId": "0123456789abcdef01234567",
  "name": "Order rollup",
  "intervalMinutes": 1440,
  "timeoutMinutes": 60
}
```

Names are unique per workspace and project after trimming and lowercasing. Both thresholds accept whole minutes from 1 through 525600. Deleting a project removes its monitors. Deleting a linked review leaves its former ID in the run and the UI shows it as unavailable.

## State, retention and scope

MongoDB stores a SHA-256 digest of a random 32-byte key and embedded runs. Optimistic version checks retry competing updates against fresh state up to five times. The 50 most recent completions by finish time and up to 50 active runs are stored per pipeline. A late completion can close an old active run even after the history window advances. An older historical import outside the window returns 409. Replay protection applies inside the retention window. Run history displays newest starts first.

The browser computes health as of refresh. The latest start plus the configured interval determines the next deadline. Before the first event, registration time is the baseline. Any still-running job past its timeout is overdue. The status prioritizes a failed latest start, then overdue runs, then missed starts. An active job stays active until its producer reports a terminal event. No failed result is inferred from silence. If a producer crashes, reconcile the outcome before sending a terminal event with the original ID and start. Success rate counts completed runs only. Changing thresholds reevaluates current health.

This local module has no job executor, cron calendar, push notifications, automatic recovery or live database connector. Polling reads all workspace monitors. For larger installations prioritize paginated history, per-producer throttling and authenticated access before scheduling notifications.
