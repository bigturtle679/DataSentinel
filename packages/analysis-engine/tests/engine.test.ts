import { it, expect } from "vitest"
import { snapshot } from "../src/parser.ts"
import { analyze, score } from "../src/analysis.ts"
import { inputs } from "../../shared/src/input.ts"
import { demo } from "../../../fixtures/demo/index.ts"
const ddl = (x: string) => "CREATE TABLE t(" + x + ")"
const run = (a: string, b: string, sql?: string, contracts: unknown[] = []) =>
  analyze(
    inputs.parse({
      existingSchemaSql: ddl(a),
      proposedSchemaSql: ddl(b),
      queries: sql ? [{ name: "q", sql }] : [],
      contracts,
    }),
  )
it.each([
  "",
  "  ",
  "-- comment",
  "create table a(",
  "alter table a drop b",
  "drop table t",
  ddl("a"),
  ddl("a int,a int"),
  ddl("x custom"),
  ddl("x int[]"),
  ddl("x numeric(2,3)"),
  ddl("x varchar(0)"),
  ddl("x int check(x>0)"),
  ddl("x int primary key,y int primary key"),
  ddl("x int references a"),
  ddl("x int references t(y)"),
  ddl("x int,unique(y)"),
  ddl("x int null primary key"),
  ddl("a int") + ";" + ddl("b int"),
  "create table a..b(x int)",
  ddl("a int default 1 default 2"),
])("rejects %s", async (sql) => {
  await expect(snapshot(sql)).rejects.toThrow()
})
it("keeps quoted identities and removes BOM", async () => {
  const t = await snapshot(
    '\uFEFFCREATE TABLE "A.b"."T" ("X" INT, x INT);\r\ncreate table t (x int)',
  )
  expect(t.map((x) => x.name)).toEqual(['"A.b".T', "public.t"])
  expect(t[0].columns.map((x) => x.name)).toEqual(["X", "x"])
})
it("resolves forward and circular composite references", async () => {
  const t = await snapshot(
    "create table x (a int primary key,b int, foreign key(a,b) references y);create table y(c int references x,d int, primary key(c,d))",
  )
  expect(t[0].foreign[0].refs).toEqual(["c", "d"])
  expect(t[1].columns.every((c) => !c.nullable)).toBe(true)
})
it("supports required types", async () => {
  const types =
    "smallint,int,bigint,serial,bigserial,real,double precision,numeric,decimal,boolean,char,varchar,text,date,time,timestamp,timestamptz,uuid,json,jsonb".split(
      ",",
    )
  expect(
    (await snapshot(ddl(types.map((t, i) => "a" + i + " " + t).join(","))))[0].columns,
  ).toHaveLength(types.length)
})
it("ignores comments, alias spelling and names", async () => {
  const r = await run(
    "A int constraint p primary key, b character varying(8) default ';', c decimal(4), d timestamp with time zone",
    "a integer primary key, /* ; */ b varchar(8) DEFAULT ';', c numeric(4,0), d timestamptz",
  )
  expect(r.summary.risk).toBe(0)
})
it.each([
  ["int", "bigint", "LOW"],
  ["smallint", "integer", "LOW"],
  ["bigint", "int", "HIGH"],
  ["int", "varchar", "HIGH"],
  ["text", "varchar(8)", "HIGH"],
  ["json", "uuid", "HIGH"],
  ["varchar(8)", "varchar", "LOW"],
  ["varchar", "varchar(1)", "HIGH"],
  ["numeric(10,2)", "numeric(10,4)", "HIGH"],
  ["numeric(10,3)", "numeric(12,2)", "HIGH"],
  ["numeric(9,2)", "numeric(10,3)", "LOW"],
  ["numeric", "numeric(8,1)", "HIGH"],
  ["numeric(4,1)", "numeric", "LOW"],
  ["int", "int not null", "HIGH"],
  ["int not null", "int", "MEDIUM"],
  ["int default 1", "int", "HIGH"],
  ["int", "int default 0", "LOW"],
  ["int default 1", "int default 2", "MEDIUM"],
  ["int unique", "int", "MEDIUM"],
  ["int", "int unique", "HIGH"],
  ["int primary key", "int", "CRITICAL"],
  ["int", "int primary key", "HIGH"],
  ["int", "int,b int", "LOW"],
  ["int", "int,b int not null", "HIGH"],
  ["int", "int,b int not null default 0", "MEDIUM"],
  ["int,b int", "int", "CRITICAL"],
])("%s to %s", async (a, b, severity) => {
  expect(
    (await run("a " + a, "a " + b)).summary.counts[
      severity as keyof ReturnType<typeof score>["counts"]
    ],
  ).toBeGreaterThan(0)
})
it("suppresses nested differences", async () => {
  const r = await analyze({
    ...demo,
    existingSchemaSql: ddl("a int,b int"),
    proposedSchemaSql: "create table u(a int)",
    contracts: [],
    queries: [],
  })
  expect(r.changes.map((x) => x.type)).toEqual(["TABLE_REMOVED", "TABLE_ADDED"])
})
it("distinguishes order and key changes", async () => {
  expect(
    (await run("a int,b int,primary key(a,b)", "b int,a int,primary key(b,a)")).changes.map(
      (c) => c.type,
    ),
  ).toEqual(["COLUMN_ORDER_CHANGED", "PRIMARY_KEY_CHANGED"])
})
it("detects fk addition and removal", async () => {
  const a = "a int primary key,b int",
    b = a + " references t"
  expect((await run(a, b)).changes[0].type).toBe("FOREIGN_KEY_ADDED")
  expect((await run(b, a)).changes[0].type).toBe("FOREIGN_KEY_REMOVED")
})
it.each([
  ["select count(*) from t", "UNCHANGED"],
  ["select t.* from t", "POTENTIAL_IMPACT"],
  ["select a from t", "BROKEN_REFERENCE"],
  ["select a from t x join t y on x.b=y.b", "UNRESOLVED"],
  ["select x.a from t x join t y on x.b=y.b", "BROKEN_REFERENCE"],
  ["select b as a from t order by a", "UNCHANGED"],
  ["select c from t", "UNRESOLVED"],
  ["select a from missing", "UNRESOLVED"],
  ["select * from t,t", "UNRESOLVED"],
  ["select (select b from t) from t", "UNRESOLVED"],
  ["with z as (select b from t) select * from z", "UNRESOLVED"],
  ["bad sql", "UNRESOLVED"],
])("%s", async (sql, status) => {
  const r = await run("a int,b int", "b int", sql)
  expect(r.queryImpacts[0].status).toBe(status)
})
it("warns even at zero", async () =>
  expect((await run("x int", "x int", "select z from t")).summary.verdict).toBe(
    "Manual review required",
  ))
const contract = {
  version: 1,
  name: "test",
  table: "t",
  columns: [
    { name: "a", unique: true, type: "int" },
    { name: "b", required: false },
  ],
  allowAdditionalColumns: false,
}
it("distinguishes composite uniqueness and lifecycle", async () => {
  const r = await run("a int,b int,c int,unique(a,b)", "a bigint unique,c int", undefined, [
    contract,
  ])
  expect(r.contractResults[0].violations.map((v) => v.state).sort()).toEqual([
    "Existing",
    "New",
    "Resolved",
  ])
})
it.each([
  { ...contract, version: 2 },
  { ...contract, bad: true },
  { ...contract, columns: [{ name: "x", nullable: true, primaryKey: true }] },
])("rejects bad contracts", (c) =>
  expect(() => inputs.parse({ ...demo, contracts: [c] })).toThrow(),
)
it("reproduces demo", async () => {
  const r = await analyze(demo)
  expect(r).toEqual(await analyze(demo))
  expect(r.renames[0].to).toBe("full_name")
  expect(r.summary).toMatchObject({ risk: 100, affected: 6, violations: 4 })
  expect(r.contractResults.map((c) => c.status)).toEqual(["FAIL", "FAIL", "PASS"])
})

it("enforces the table limit", async () => {
  const sql = Array.from({ length: 200 }, (_, i) => "create table t" + i + "(x int);").join("")
  expect(await snapshot(sql)).toHaveLength(200)
  await expect(snapshot(sql + ddl("a int"))).rejects.toThrow("200")
})

it("caps contributions independently", () => {
  const findings = (["CRITICAL", "HIGH", "MEDIUM"] as const).flatMap((severity) =>
    Array.from({ length: 12 }, () => ({ severity })),
  )
  expect(score(findings, 20).points).toEqual({
    highest: 80,
    critical: 10,
    high: 8,
    medium: 5,
    queries: 10,
  })
})
it("detects new ambiguity", async () => {
  const r = await analyze(
    inputs.parse({
      existingSchemaSql: ddl("a int") + "; create table u(b int)",
      proposedSchemaSql: ddl("a int") + ";create table u(b int,a int)",
      queries: [{ name: "join", sql: "select a from t join u on t.a=u.b" }],
    }),
  )
  expect(r.queryImpacts[0].status).toBe("BROKEN_REFERENCE")
  expect(r.summary.verdict).toBe("Block pending review")
})
it("rejects contradictory capacities", async () => {
  await expect(
    run("a int", "a int", undefined, [
      { ...contract, columns: [{ name: "a", type: "int", minLengthCapacity: 8 }] },
    ]),
  ).rejects.toThrow("conflicts")
})
it("reports absent tables and skips absent optional fields", async () => {
  const r = await run("a int unique", "a int unique", undefined, [
    contract,
    { ...contract, table: "absent", name: "second" },
  ])
  expect(r.contractResults.map((c) => c.status)).toEqual(["PASS", "FAIL"])
})
it("labels unsupported contract types", async () => {
  await expect(
    run("a int", "a int", undefined, [{ ...contract, columns: [{ name: "a", type: "CUSTOM" }] }]),
  ).rejects.toMatchObject({ field: "contracts" })
})
