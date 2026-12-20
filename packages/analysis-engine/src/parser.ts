import { parse, deparse } from "pgsql-parser"
export class Invalid extends Error {
  field: string
  line?: number
  column?: number
  constructor(message: string, field = "", line?: number, column?: number) {
    super(message)
    this.field = field
    this.line = line
    this.column = column
  }
}
type Token = { String?: { sval: string }; A_Star?: object }
type Relation = {
  relname: string
  schemaname?: string
  catalogname?: string
  alias?: { aliasname: string; colnames?: Token[] }
  relpersistence: string
}
type Constraint = {
  contype: string
  keys?: Token[]
  fk_attrs?: Token[]
  pk_attrs?: Token[]
  pktable: Relation
  raw_expr: Parameters<typeof deparse>[0]
  fk_del_action: string
  fk_upd_action: string
  fk_matchtype: string
  conname?: string
}
type Element = {
  ColumnDef?: {
    colname: string
    typeName: {
      names: Token[]
      typmods?: { A_Const?: { ival?: { ival?: number } } }[]
      arrayBounds?: unknown
    }
    constraints?: Element[]
  }
  Constraint?: Constraint
}
type Create = { relation: Relation; tableElts?: Element[] }
export type Column = {
  name: string
  type: string
  length?: number
  precision?: number
  scale?: number
  nullable: boolean
  default?: string
  position: number
}
export type Foreign = {
  keys: string[]
  target: string
  refs: string[]
  onDelete: string
  onUpdate: string
  match: string
}
export type Table = {
  name: string
  columns: Column[]
  primary: string[]
  unique: string[][]
  foreign: Foreign[]
}
export const indexed = <T extends { name: string }>(items: T[]) =>
  new Map(items.map((x) => [x.name, x]))
const aliases = new Map(
  Object.entries({
    INT: "INTEGER",
    INT4: "INTEGER",
    INT2: "SMALLINT",
    INT8: "BIGINT",
    FLOAT4: "REAL",
    FLOAT8: "DOUBLE PRECISION",
    BOOL: "BOOLEAN",
    DECIMAL: "NUMERIC",
    BPCHAR: "CHAR",
    CHARACTER: "CHAR",
    "CHARACTER VARYING": "VARCHAR",
    "TIMESTAMP WITH TIME ZONE": "TIMESTAMPTZ",
    "TIMESTAMP WITHOUT TIME ZONE": "TIMESTAMP",
  }),
)
export function canonical(t: string) {
  const name = t.toUpperCase()
  const type = aliases.get(name) ?? name
  if (
    !"SMALLINT INTEGER BIGINT SERIAL BIGSERIAL REAL NUMERIC BOOLEAN CHAR VARCHAR TEXT DATE TIME TIMESTAMP TIMESTAMPTZ UUID JSON JSONB"
      .split(" ")
      .includes(type) &&
    type !== "DOUBLE PRECISION"
  )
    throw new Invalid("Unsupported type " + t)
  return type
}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Invalid(message)
}
const ident = (s: string) =>
  s.includes(".") || s.includes('"') ? '"' + s.replaceAll('"', '""') + '"' : s
export function identity(r: Relation) {
  check(!r.catalogname, "Cross-database references unsupported")
  return ident(r.schemaname ?? "public") + "." + ident(r.relname)
}
export const strings = (list: Token[] = []) => list.map((x) => x.String?.sval ?? "*")
function allow(node: object, keys: string) {
  const extra = Object.keys(node).filter((k) => !keys.split(" ").includes(k))
  check(!extra.length, "Unsupported declaration: " + extra.join(", "))
}
function column(d: NonNullable<Element["ColumnDef"]>, position: number): Column {
  allow(d, "colname typeName is_local constraints location")
  const t = d.typeName
  allow(t, "names typemod typmods location")
  const names = strings(t.names)
  check(
    names.length === 1 || (names.length === 2 && names[0] === "pg_catalog"),
    "Custom types unsupported",
  )
  const type = canonical(names.at(-1) ?? "")
  const mods = (t.typmods ?? []).map((m) => {
    const n = m.A_Const?.ival
    check(n, "Expected integer capacity")
    return n.ival ?? 0
  })
  const c: Column = { name: d.colname, type, nullable: !type.endsWith("SERIAL"), position }
  if (mods.length) {
    const [p, s = 0] = mods
    if (type === "NUMERIC") {
      check(
        mods.length <= 2 && p > 0 && p <= 1000 && s >= 0 && s <= p,
        "Unsupported NUMERIC capacity. Use 0 ≤ scale ≤ precision ≤ 1000",
      )
      c.precision = p
      c.scale = s
    } else {
      check(
        ["CHAR", "VARCHAR"].includes(type) && mods.length === 1 && p > 0 && p <= 10485760,
        "Invalid length or unsupported type modifier",
      )
      c.length = p
    }
  }
  return c
}
async function normalize(stmt: Create): Promise<Table> {
  allow(stmt, "relation tableElts oncommit")
  check(stmt.relation.relpersistence === "p", "Use permanent tables")
  const table: Table = {
    name: identity(stmt.relation),
    columns: [],
    primary: [],
    unique: [],
    foreign: [],
  }
  const constraints = new Set<string>()
  const explicitNull = new Set<string>()
  for (const el of stmt.tableElts ?? []) {
    const d = el.ColumnDef
    const c = d && column(d, table.columns.length + 1)
    if (c) table.columns.push(c)
    for (const item of d ? (d.constraints ?? []) : [el]) {
      const k = item.Constraint
      check(k, "Use columns and supported constraints only")
      allow(
        k,
        "contype location conname is_enforced initially_valid raw_expr keys fk_attrs pk_attrs pktable fk_del_action fk_upd_action fk_matchtype",
      )
      if (k.conname) {
        check(!constraints.has(k.conname), "Duplicate constraint " + k.conname)
        constraints.add(k.conname)
      }
      const keys = c ? [c.name] : strings(k.keys ?? k.fk_attrs)
      switch (k.contype) {
        case "CONSTR_PRIMARY":
          check(!table.primary.length, "Multiple primary keys")
          table.primary = keys
          break
        case "CONSTR_UNIQUE":
          table.unique.push(keys)
          break
        case "CONSTR_FOREIGN":
          table.foreign.push({
            keys,
            target: identity(k.pktable),
            refs: strings(k.pk_attrs),
            onDelete: k.fk_del_action,
            onUpdate: k.fk_upd_action,
            match: k.fk_matchtype,
          })
          break
        case "CONSTR_DEFAULT":
          check(
            c && c.default === undefined && !c.type.endsWith("SERIAL"),
            "Invalid or repeated default",
          )
          c.default = await deparse(k.raw_expr)
          break
        case "CONSTR_NULL":
          check(c, "Use inline NULL")
          explicitNull.add(c.name)
          break
        case "CONSTR_NOTNULL":
          check(c, "Use inline NOT NULL")
          c.nullable = false
          break
        default:
          throw new Invalid("Unsupported constraint " + k.contype)
      }
    }
  }
  const cols = indexed(table.columns)
  check(cols.size === table.columns.length, "Duplicate column in " + table.name)
  check(cols.size && cols.size <= 200, "Provide 1–200 columns per table")
  for (const key of [table.primary, ...table.unique, ...table.foreign.map((f) => f.keys)])
    check(
      key.every((x) => cols.has(x)) && new Set(key).size === key.length,
      "Missing or repeated key column in " + table.name,
    )
  for (const col of table.columns) {
    if (table.primary.includes(col.name)) col.nullable = false
    check(col.nullable || !explicitNull.has(col.name), "Conflicting NULL constraint")
  }
  return table
}
export async function snapshot(sql: string, field = "sql") {
  const source = sql.replace(/^\uFEFF/, "")
  try {
    const result = await parse(source)
    check(
      result.stmts?.length && result.stmts.length <= 200,
      "Provide 1–200 CREATE TABLE statements",
    )
    const tables: Table[] = []
    for (const { stmt } of result.stmts) {
      check(
        stmt && "CreateStmt" in stmt,
        "Unsupported " + Object.keys(stmt ?? {})[0] + ". Use CREATE TABLE snapshots",
      )
      tables.push(await normalize(stmt.CreateStmt as Create))
    }
    const map = indexed(tables)
    check(map.size === tables.length, "Duplicate table")
    check(tables.reduce((n, t) => n + t.columns.length, 0) <= 5000, "Maximum 5000 columns")
    for (const t of tables)
      for (const f of t.foreign) {
        const target = map.get(f.target)
        check(target, "Missing referenced table " + f.target)
        if (!f.refs.length) f.refs = target.primary
        check(
          f.refs.length === f.keys.length &&
            [target.primary, ...target.unique].some(
              (key) => key.length === f.refs.length && key.every((x) => f.refs.includes(x)),
            ),
          "Reference a primary or unique key in " + f.target,
        )
      }
    return tables
  } catch (e) {
    if (e instanceof Invalid) {
      e.field = field
      throw e
    }
    const pos = (e as { sqlDetails?: { cursorPosition?: number } }).sqlDetails?.cursorPosition
    const lines =
      pos && pos > 0
        ? Array.from(source)
            .slice(0, pos - 1)
            .join("")
            .split("\n")
        : undefined
    throw new Invalid(
      e instanceof Error ? e.message : "Invalid SQL",
      field,
      lines?.length,
      lines ? Array.from(lines.at(-1) ?? "").length + 1 : undefined,
    )
  }
}
