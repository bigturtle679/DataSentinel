# DataSentinel interview guide

## Problem and semantics

1. **What is schema evolution?** It is the change of tables, columns and constraints over time. Northstar replaces a customer name field while reporting queries still depend on the original.
2. **What is drift?** It is a discrepancy between actual and expected structure. Here a consumer contract represents expectations and a supplied snapshot represents declared structure. There is no live drift monitor.
3. **What is backward compatibility?** Existing consumers should continue working with the new schema. A new nullable column usually preserves named reads but changes the shape of SELECT *.
4. **What is a data contract?** A versioned declaration of what a consumer needs, such as a unique email field with capacity for 255 characters.
5. **What does a passing contract prove?** It confirms the requested declarations in a snapshot. It says nothing about actual values, freshness or historical duplicates.
6. **Why distinguish severity from compatibility?** Severity ranks review effort. Compatibility describes the kind of impact. Unknown conversions receive high priority even without a proven break.
7. **What does a score of 100 mean?** The prioritization heuristic reached its cap. It gives no estimate of failure probability.
8. **Can zero still require review?** Yes. An unsupported query can prevent complete dependency analysis without adding classified points.

## Engine

9. **Why use an AST?** The parser understands SQL grammar. It distinguishes a quoted semicolon from a statement boundary and a projected wildcard from an aggregate argument.
10. **How do identifiers work?** PostgreSQL folds unquoted identifiers. We retain quoted case and use public for unqualified tables. A qualified key separates identically named tables in different schemas.
11. **How does comparison work?** Index by table, then by column. Emit one event for each wholly added or removed table. Compare shared columns and constraints separately.
12. **What is the complexity?** Map matching is approximately linear in declarations. Foreign key pairing, rename candidate checks and reference resolution add work. The technical guide details the worst cases.
13. **How do you avoid noisy order changes?** Compare the relative sequence of shared names. A new column at the front should not generate a reorder for every old column.
14. **Why is a rename uncertain?** Two snapshots lack intent. A similar new field may store unrelated values. Suggestions retain the original add and remove events.
15. **How does the rename heuristic work?** Name edit distance, canonical type, nullability, default and ordinal proximity contribute to a percentage. Candidates within five points of the best above threshold remain visible.
16. **Why can increasing scale be dangerous?** NUMERIC(10,2) has eight integer digits. NUMERIC(10,4) has six. Large existing values could overflow.
17. **How are composite keys handled?** A key is an ordered list. Membership in a composite primary key makes a column non-nullable but does not make it individually unique.
18. **How are cycles handled?** Register all tables first, then resolve targets. No recursive table expansion is needed.
19. **Why keep SERIAL distinct?** Generation affects omitted values. Treating it as an ordinary integer could hide a writer dependency.
20. **How are SQL aliases resolved?** Register FROM and JOIN sources before traversing expressions. Resolve a qualified reference through its alias and an unqualified reference only when exactly one source owns it.
21. **How does wildcard analysis work?** SELECT t.* tracks output shape. COUNT(*) counts rows and does not depend on each column.
22. **What if a query already fails?** Missing original references are unresolved. We avoid attributing that condition to the proposed migration.
23. **How are contract regressions identified?** Evaluate both snapshots and compare failures by contract, column and rule. An existing failure is labeled separately and can still block review.
24. **What are static analysis limits?** Stored values, business meaning, execution plans and dynamic SQL are unavailable. Actual migration testing remains necessary.

## Architecture and verification

25. **Why MongoDB for a SQL tool?** Reports are nested documents read as a unit. PostgreSQL is the input language. MongoDB stores snapshots and metadata without executing them.
26. **Why a modular monolith?** One process and one database are sufficient. The engine stays independently testable without network boundaries.
27. **How is workspace isolation enforced?** A random cookie maps to a server-side digest. Every data operation includes that key. A second browser receives a 404 for unrelated records.
28. **How are unsafe inputs handled?** JSON validation, bounded SQL, parser allowlists, origin checks, rate limiting and terminable workers limit exposure. Secrets should still be removed before submission.
29. **Why use a worker instead of a promise timeout?** A timer on a blocked event loop cannot interrupt synchronous parsing. The parent can terminate a worker after 30 seconds.
30. **How do you preserve reproducibility?** Save inputs, project name, output, UTC time and engine and rule versions. Duplicate creates a new analysis using the installed version.
31. **What was tested?** Vitest covers engine behavior, React Testing Library exercises UI states, Supertest uses isolated MongoDB, and Playwright drives real browser workflows. A restart check verified persistence.
32. **What did Code0 contribute?** Architecture boundary advice, parser edge cases, compatibility caveats, a narrowing review and worker overloads. The initial key-removal interpretation was rejected after checking semantics. See the dated log.
33. **What defect did the browser reveal?** Searching for email initially matched the length reduction but missed the removed unique key. Searching the displayed definitions fixed that omission.
34. **How would the system scale?** Paginate summaries server-side, index common filters, bound output expansion and benchmark worker startup before adopting a pool. Introduce authenticated tenants and transactional deletion before shared hosting.
35. **How might Airflow integrate?** A future task could compare snapshots before a deployment and route blocked findings to review. No Airflow integration exists today.
36. **How might dbt integrate?** A future adapter could map manifest nodes to query names and compiled SQL. CTE handling and dialect differences need work first.
37. **How would CI gate a change?** A future CLI could call analyze, save JSON and exit nonzero on blocking findings. Current CI verifies DataSentinel itself.
38. **How would live extraction work?** Read catalog metadata with least privilege, translate it into the canonical table representation and call analyzeTables. That would require additional validation and credential management.
