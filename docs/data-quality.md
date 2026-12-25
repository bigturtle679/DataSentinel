# Phase 4 · Data Quality

## Goal and design

A successful job can write invalid records. Phase 4 checks a specific CSV batch independently of the job status. The workflow has four steps.

1. Profile the batch before choosing rules.
2. Save reproducible checks with record numbers and a count of distinct affected records.
3. Connect failed output to a manual recovery plan when the user links a completed pipeline run.
4. Repeat the checks against corrected data and compare the saved reports.

## Try it

Create a project or run the demo analysis. Open **Data Quality**, choose the project and select **Load sample**. Optionally choose a completed run from Pipeline Monitor. Select **Run checks and save**.

The five orders illustrate overlapping failures. Records 2 and 3 share an ID. Record 2 also has a negative amount. Record 4 has a missing amount, an unknown status and an invalid date. The report counts three affected records. Export JSON to retain a summary.

Choose **Reuse rules**, paste the corrected batch below, select **Profile CSV**, name the new report and save it. All five rules should pass. Reusing rules starts with a blank input and no pipeline link.

```csv
order_id,amount,status,ordered_on
A101,42,paid,2026-02-01
A102,5,paid,2026-02-02
A103,30,pending,2026-02-03
A104,12,pending,2026-02-28
A105,79,paid,2026-02-05
```

## Interpretation

| Rule           | Behavior                                                                                                                                                              |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Required       | Fails blank cells after trimming spaces.                                                                                                                              |
| Unique         | Flags all occurrences of a repeated nonblank string, including the first.                                                                                             |
| Numeric range  | Checks decimal syntax and inclusive optional bounds using JavaScript numbers. Without bounds it checks numeric input. Avoid use for exact high-precision comparisons. |
| Date           | Requires a valid calendar date in YYYY-MM-DD format.                                                                                                                  |
| Allowed values | Compares case-sensitive strings against 1–50 values. Enter one per line, up to 100 characters each.                                                                   |

Checks other than Required skip blanks. **Fail** takes priority when any record fails. **Incomplete** means no failures were found but at least one check had no values to evaluate. **Pass** means every rule evaluated some data and found no violations. Profile completeness is the percentage of nonblank records in a column. Distinct counts exclude blanks.

Input is UTF-8 comma-separated text with a header, standard CSV quoting, consistent field counts and no more than 1 MiB. Empty lines are skipped. Limits are 1–10,000 records, 1–100 unique trimmed headers of up to 100 characters, a CSV parser record size setting of 65,536 and 1–50 rules. Each column supports one rule of each kind. Record numbers count parsed data records from 1, even with quoted multiline fields. Reports show the first ten failures per rule.

## Storage and recovery

Profiling and saving both send CSV text to the server for in-memory worker processing. MongoDB stores the report name, column names, rule parameters including allowed values, counts, sample record numbers, metadata and any run reference. Keep sensitive information out of names and rule definitions. Raw rows are excluded from reports and exports. Keep the original file separately if you need to investigate a record.

A linked failed report offers **Create recovery plan** while the corresponding run is retained. The service verifies the report, project, pipeline, run ID and start time. Users are responsible for matching the file to the run. The plan uses current project dependencies. It leaves the original run state intact and never executes a retry. Deleting the report leaves any existing plan snapshot intact. Deleting the project removes both.

## API

Use the [workspace and request conventions](api.md) under `/api/v1`.

| Method | Route                   | Purpose                                                                                           |
| ------ | ----------------------- | ------------------------------------------------------------------------------------------------- |
| POST   | `/quality/profile`      | Send just the csv field for an unsaved profile. The preview has no checks and returns Incomplete. |
| POST   | `/quality`              | Create a report and receive its _id with HTTP 201.                                                |
| GET    | `/projects/:id/quality` | List summaries newest first.                                                                      |
| GET    | `/quality/:id`          | Retrieve the full report including checks and profiles.                                           |
| DELETE | `/quality/:id`          | Delete one report with HTTP 204.                                                                  |

Example request body for creating a report, substituting your project ID.

```json
{
  "projectId": "0123456789abcdef01234567",
  "name": "Order totals",
  "csv": "order_id,amount\nA101,42\nA102,-5",
  "rules": [
    { "kind": "unique", "column": "order_id" },
    { "kind": "required", "column": "amount" },
    { "kind": "range", "column": "amount", "min": 0 }
  ]
}
```

Optionally include a `link` object containing `pipelineId` and `runId`. To generate a quality recovery plan, include the failed report ID as `qualityId` alongside the corresponding projectId, pipelineId, runId and current dependency revision in [POST /plans](recovery-planner.md#api). Invalid CSV returns 422, oversized CSV returns 413 and unavailable links return 404.
