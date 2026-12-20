# Compatibility rules v1

Severity sets priority. Compatibility describes the expected consumer effect. All inferences assume complete snapshots, named reads unless specified, and no knowledge of stored values.

| Change and example                                     | Severity and compatibility  | Review                                  |
| ------------------------------------------------------ | --------------------------- | --------------------------------------- |
| Remove table or column such as customers.age           | Critical breaking           | Migrate references before removal       |
| Add table or nullable column                           | Low compatible              | Check wildcard and positional consumers |
| Add mandatory field without usable default             | High breaking               | Backfill and update inserts             |
| Add mandatory field with generated or non-NULL default | Medium potentially breaking | Verify business meaning                 |
| Increase VARCHAR or CHAR capacity, remove bound        | Low compatible              | Check client buffers                    |
| Narrow a string, including TEXT to bounded VARCHAR     | High potentially breaking   | Measure maximum lengths                 |
| Widen SMALLINT, INTEGER, BIGINT                        | Low compatible              | Check client mappings                   |
| Narrow integer                                         | High potentially breaking   | Check extrema                           |
| Integer to character type                              | High breaking               | Migrate arithmetic consumers            |
| Other conversions including SERIAL to INTEGER          | High unknown                | Review casts and generation             |
| NUMERIC capacity preserved or expanded                 | Low compatible              | Confirm scale expectations              |
| NUMERIC capacity reduced or unbounded becomes bounded  | High potentially breaking   | Check extremes and rounding             |
| Nullable becomes mandatory                             | High potentially breaking   | Backfill nulls                          |
| Mandatory becomes nullable                             | Medium potentially breaking | Add reader null handling                |
| Add default                                            | Low compatible              | Confirm omitted-value behavior          |
| Change default                                         | Medium potentially breaking | Check writer assumptions                |
| Remove default                                         | High potentially breaking   | Set values in inserts                   |
| Reorder common columns                                 | Medium potentially breaking | Specify column lists                    |
| Drop or change primary key                             | Critical breaking           | Migrate identity references             |
| Add primary or unique key                              | High potentially breaking   | Check duplicates                        |
| Remove unique key                                      | Medium potentially breaking | Revisit deduplication                   |
| Add or retarget foreign key, change referential action | High potentially breaking   | Check orphan rows and joins             |
| Remove foreign key                                     | Medium potentially breaking | Check integrity assumptions             |

NUMERIC(p,s) has p−s integer and s fractional digits. Moving from (10,2) to (10,4) reduces integer capacity from eight to six. A move to (12,1) risks rounding. Precision and scale are separate findings when both change, each evaluated against both capacities. Redundant table and column removals are suppressed. Primary key membership can also change effective nullability.

## Review score

Start at the largest severity base of 80, 55, 25 or 5 respectively for critical, high, medium and low, or zero for none. Add 5 per critical beyond the first up to 10, 2 per extra high up to 8, 1 per extra medium up to 5 and 2 per distinct affected query up to 10. Clamp at 100. Bands start at 0, 1, 20, 50 and 80 for none detected, low, moderate, high and critical.

Critical, breaking, broken references and active mandatory violations block pending review. High, unknown or incomplete results require manual review. Other findings advise caution. Zero points with unresolved SQL still requires review. This heuristic estimates priority only.
