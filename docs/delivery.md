# Assessment and portfolio handoff

Local project at C:\Users\Asus\DataSentinel. Repository name DataSentinel. The npm package uses lowercase datasentinel. No external deployment, publication or submission has been performed.

## Frigga preparation checklist

- [x] MERN architecture and persistent project and analysis workflows
- [x] Practical schema compatibility problem, AST parsing and deterministic analysis
- [x] REST API, input validation, error handling and browser workspace isolation
- [x] Automated tests, independent debugging, screenshots and local build
- [x] Five genuine Code0 review prompts recorded in [the log](code0-usage.md). No extension screenshots were retained.
- [x] README, interview guide and technical documentation prepared
- [ ] Candidate walkthrough and independent explanation by Parth
- [ ] GitHub publication and assessment submission, only after explicit authorization
- [ ] Hosted CI and Docker Compose execution remain unverified

The implementation covers the mandatory application workflows. The contract editor uses JSON with an example. A structured builder is deferred. Accepted contract checks return pass or fail. Invalid configurations stop analysis instead of producing an unknown contract result. Print uses the browser dialog. The application includes themes, relationship and consumer graphs, side-by-side sources, column rename suggestions and filters. No table rename inference or advanced SQL scope engine is included. See [limitations](limitations.md).

## Suggested GitHub metadata

**Description** — Static PostgreSQL schema review for data teams. Compare snapshots, trace downstream SQL dependencies and validate versioned contracts with a TypeScript MERN application.

**Topics** — datasentinel, data-engineering, schema-evolution, data-contracts, sql-parser, postgresql, data-lineage, typescript, react, express, mongodb, vitest, playwright

## Resume bullets

- Developed a TypeScript MERN application that compares PostgreSQL schema snapshots and stores reproducible compatibility reports in MongoDB.
- Implemented AST-based dependency analysis and versioned contract validation, identifying six affected consumer queries and four contract violations in a fictional e-commerce migration.
- Verified schema analysis and workspace isolation with 84 Vitest tests and two Playwright workflows, achieving 95.27% engine branch coverage.

## Four-minute demonstration

**0:00–0:35** · Open Overview. “A migration can be valid SQL and still disrupt a dashboard. I want to know which consumers need attention before deployment. This review runs on supplied snapshots without database credentials.” Run the Northstar demo.

**0:35–1:15** · Expand the score. “Two critical findings set a base of 80 and add five points for the second critical. High findings contribute eight, medium one and affected queries ten. The raw 104 is capped at 100. This is review priority.” Point out the four breaking changes.

**1:15–2:00** · Search email in Schema Changes. Open the length and uniqueness findings. “The proposed schema allows fewer characters and stops guaranteeing uniqueness. I would measure existing lengths and check deduplication assumptions.” Show the name rename suggestion. Explain why the old reference remains broken.

**2:00–2:45** · Open Dependencies. Follow customers to Segmentation and orders to Monthly revenue. Contrast a missing field with lower numeric capacity. Show Product performance as an unchanged query. Open Data Contracts and compare the failing customer requirements with passing inventory checks.

**2:45–3:20** · Open Schema Explorer. Select shipments and switch snapshots. Point out its changed foreign key and the new refunds table. Zoom in on the composite order_items key. Explain why neither member alone is unique.

**3:20–4:00** · Download JSON and reopen the report through history. Duplicate it, show the editors and validate. Explain that a rerun preserves the prior snapshot, and that saved SQL should be scrubbed before sharing. Close with the static analysis limits and one verified Code0 suggestion.

## Roadmap

1. Extend alias scopes, CTE lineage and PostgreSQL semantic checks with new fixtures.
2. Improve large-history pagination, crash recovery, authenticated access and retention before considering shared hosting.
3. Expose the pure engine through a CLI and evaluate read-only catalog, dbt and Airflow adapters separately.
