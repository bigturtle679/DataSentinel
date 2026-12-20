# Code0 review log

20 December 2026, IST. VS Code 1.151.1 ARM64, installed extension frigga.code0 2.3.5 verified with code --list-extensions --show-versions. The CodeZero panel in the DataSentinel window showed OpenRouter Auto (free). The five prompts below were sent through that panel during development. Reviews used descriptions of design or observed behavior. Code0 did not independently inspect the repository, edit it, or execute the tests. Times are approximate to the minute. The conversation title began “Coupling safeguards for npm…”. No Code0 screenshots were saved.

## 22:58 · Architecture

> Review this architecture: npm workspaces apps/api Express, apps/web React, packages/shared Zod, packages/analysis-engine pure PostgreSQL AST diff. Suggest two coupling safeguards in 50 words. No tools or edits.

Code0 recommended one-way dependencies and CI enforcement. Accepted both in eslint.config.js and .github/workflows/ci.yml. Packages cannot import the apps, React, Mongoose or Express under the configured patterns. A full whitelist of every package import was unnecessary. Verified with npm run lint and inspected the engine imports.

## 22:59 · Identifier handling

> Parser review: libpg-query folds bare names, preserves quoted case. We key tables as schema+'.'+name, default public, quoting parts containing dots or quotes. Identify two remaining edge cases to test. 50 words, no tools or edits.

Code0 raised consecutive dots and quoted schemas containing dots. Added both to packages/analysis-engine/tests/engine.test.ts. Rejected interpreting an empty qualifier as an implicit table segment. PostgreSQL parsing rejects a..b. Verified distinct quoted case and schema identity against parser.ts.

## 23:00 · Compatibility

> Compatibility review: NUMERIC(p,s) changes emit separate precision and scale events. Each uses loss of p-s or s as High, otherwise Low. PK removal Critical, nullable to mandatory High. What caveats should I explain? 50 words, no tools or edits.

Sent while the parser review was finishing. Code0 flagged rounding and multiple alerts. Documented both in compatibility-rules.md. Rejected its claims that PostgreSQL itself logs two events and that dropping a primary key imposes mandatory values. The events are produced by compare.ts. Tests cover increasing scale at fixed precision, simultaneous precision and scale changes, primary key removal and nullability in both directions.

## 23:02 · Debugging

> Debug a real TS18048 from parser.ts: result.stmts possibly undefined when checking result.stmts.length and then iterating. I used check(result.stmts?.length && result.stmts.length<=200, msg) with asserts ok. Evaluate that fix and suggest regression tests. 40 words. No tools or edits.

The initial strict build flagged three accesses in parser.ts. Code0 confirmed short-circuiting and suggested empty, missing, over-limit and malformed arrays. Kept the existing narrowing guard without a redundant second optional chain. Added real SQL at 200 and 201 tables alongside empty and malformed cases. Did not mock impossible parser internals. npm run typecheck and the parser tests verified the fix.

## 23:04 · Refactoring

> Refactoring review: runJob(input:Inputs|string) returns Promise<Report> but worker actually returns validation counts for string and Report for Inputs. API endpoints share route wrapper. Recommend smallest type-safe fix, and one duplication to avoid. 50 words, no tools or edits.

Code0 proposed overloads and one dispatch helper. Applied overloads in apps/api/src/jobs.ts with ValidationCounts in shared/src/input.ts. Kept the existing single dispatch in worker.ts because no endpoint repeated that logic. Supertest verifies validation counts and saved reports. Strict type checking verifies callers.
