# How SchemaGuard works

## Parse and normalize

The parser probe exercised serial, composite keys, bounded numeric columns, quoted names, inline REFERENCES, comments, aggregate wildcards, GROUP BY and ORDER BY. pgsql-parser exposes the PostgreSQL parser through WebAssembly on Windows ARM64. CreateStmt, ColumnDef, Constraint and ColumnRef retain the distinctions the rules need. For instance COUNT(*) stores an aggregate flag while a projected wildcard uses A_Star. A semicolon in a default literal stays inside the expression. No SQL is executed.

Reject non-CREATE TABLE statements and declarations outside the supported AST shape. Fold bare identifiers through the parser, keep quoted case, prefix public by default and escape embedded dots in identity segments. Map INT and INT4 to INTEGER, DECIMAL to NUMERIC, BOOL to BOOLEAN, CHARACTER VARYING to VARCHAR and timestamp aliases to their timezone variants. SERIAL and BIGSERIAL keep generation semantics. Deparse default expressions for stable display. Resolve keys in a second pass so table order, cycles and self-references work.

## Match and evaluate

Maps match tables by qualified identity and columns by exact name. Compare common column sequences to avoid reorder noise from pure insertions and removals. Whole-table events carry definitions and suppress nested events. Composite key order matters. Remove exact foreign-key matches, then pair unmatched keys with identical local columns. Ambiguous pairings on the same local tuple follow declaration order. Hash the canonical change identity to obtain repeatable IDs.

Build aliases before traversing SELECT expressions. Resolve unqualified references only when one source owns the column. Check new ambiguity in proposed sources. Exclude recognized output aliases in sorting and grouping. Track wildcard shapes separately. Missing original references stay unresolved. Removed explicit targets break reads. Changes touching dependencies may affect consumers. Wildcard shape changes require review even if SQL still parses.

Version 1 contracts compare exact canonical types and declared capacities. Presence defaults to required. Absent optional columns pass. Composite unique membership never proves individual uniqueness. Match violations by column and rule within each contract to distinguish new, existing and resolved failures. All active violations count once as high and block review. Unsupported rules reject the configuration. Accepted declarations yield PASS or FAIL. Uncertainty in SQL is handled by rejection or query warnings.

## Rename suggestions and cost

Normalize Levenshtein distance by maximum name length. Weight name similarity 35, equal canonical type 30, equal nullability 10, equal default 10 and position 15 divided by one plus ordinal distance. Round to whole percent. Show candidates at least 70 and within five points of the best. At 85 mark strong. Compare at most 20,000 same-table pairs. Suggestions never replace findings or affect risk.

For N declarations the indexed exact pass needs roughly O(N) time and space with bounded key widths. Repeated same-column foreign-key pairing can be quadratic. With R references, T sources, C columns per source, Q queries and F changes, the simple resolver can cost O(RTC + QF). Contract checking scans constraints for each requested unique property. Rename filtering scans additions per removal, with O(L²) edit distance per evaluated pair and O(L) row storage for name length L. Output space includes dependency links and duplicate before/after fragments.
