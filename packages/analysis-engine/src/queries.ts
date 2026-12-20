import { parse } from "pgsql-parser"
import { identity, indexed, strings, type Table } from "./parser.ts"
import type { Change } from "./compare.ts"
import type { Inputs } from "../../shared/src/input.ts"
type Source = {
  RangeVar?: Parameters<typeof identity>[0]
  JoinExpr?: {
    larg: Source
    rarg: Source
    usingClause?: unknown
    isNatural?: boolean
    alias?: unknown
  }
}
type Select = {
  fromClause?: Source[]
  targetList?: { ResTarget: { name?: string } }[]
  withClause?: unknown
  op: string
  intoClause?: unknown
}
type Ref = { fields: Parameters<typeof strings>[0] }
export async function impacts(
  queries: Inputs["queries"],
  old: Table[],
  next: Table[],
  changes: Change[],
) {
  const before = indexed(old),
    after = indexed(next)
  return Promise.all(
    queries.map(async ({ name, sql }, i) => {
      const id = "q" + (i + 1)
      const aliases = new Map<string, Table>(),
        wild = new Set<string>(),
        unresolved = new Set<string>(),
        dependencies = new Map<string, Set<string>>()
      const ambiguousAfter = new Set<string>()
      function source(s: Source) {
        const r = s.RangeVar,
          j = s.JoinExpr
        if (j && !j.alias && !j.usingClause && !j.isNatural) {
          source(j.larg)
          source(j.rarg)
          return
        }
        if (!r || r.alias?.colnames) throw Error("Use simple tables and JOIN ON")
        const alias = r.alias?.aliasname ?? r.relname
        const t = before.get(identity(r))
        if (!t) throw Error("Missing table " + identity(r))
        if (aliases.has(alias)) throw Error("Duplicate alias " + alias)
        aliases.set(alias, t)
        dependencies.set(t.name, new Set())
      }
      try {
        const { stmts } = await parse(sql)
        const s = (stmts?.[0]?.stmt as { SelectStmt?: Select })?.SelectStmt
        if (!s || stmts?.length !== 1 || s.withClause || s.intoClause || s.op !== "SETOP_NONE")
          throw Error("Provide one simple SELECT")
        s.fromClause?.forEach(source)
        const outputs = new Set(s.targetList?.map((x) => x.ResTarget.name))
        const tables = [...aliases.values()]
        const has = (t: Table | undefined, n: string) => t?.columns.some((c) => c.name === n)
        function reference(ref: Ref, context: string) {
          const parts = strings(ref.fields),
            n = parts.pop() ?? ""
          const matches = parts.length
            ? [aliases.get(parts.at(-1) ?? "")].filter(
                (t): t is Table => !!t && (parts.length === 1 || t.name === parts.join(".")),
              )
            : tables
          if (ref.fields?.at(-1)?.A_Star) {
            if (!matches.length) unresolved.add("Unknown wildcard source")
            for (const t of matches) wild.add(t.name)
            return
          }
          const owners = matches.filter((t) => has(t, n))
          if (
            !parts.length &&
            outputs.has(n) &&
            (context === "sortClause" || (context === "groupClause" && !owners.length))
          )
            return
          if (owners.length !== 1) {
            unresolved.add((owners.length ? "Ambiguous " : "Missing ") + [...parts, n].join("."))
            return
          }
          dependencies.get(owners[0].name)?.add(n)
          if (!parts.length && tables.filter((t) => has(after.get(t.name), n)).length > 1)
            ambiguousAfter.add(n)
        }
        function walk(node: unknown, context = "") {
          if (!node || typeof node !== "object") return
          for (const [key, value] of Object.entries(node)) {
            if (["SelectStmt", "SubLink", "WindowDef"].includes(key))
              throw Error("Nested or window query unsupported")
            if (key === "ColumnRef") reference(value, context)
            else walk(value, context || key)
          }
        }
        walk(s)
      } catch (e) {
        unresolved.add(e instanceof Error ? e.message : "Invalid SELECT")
      }
      const relevant = changes.filter((c) => {
        const cols = dependencies.get(c.table)
        if (!cols) return false
        if (c.type === "TABLE_REMOVED" || (wild.has(c.table) && c.type.startsWith("COLUMN")))
          return true
        if (c.column) return cols.has(c.column) || ambiguousAfter.has(c.column)
        if (c.type === "COLUMN_ORDER_CHANGED") return false
        return [c.before, c.after].some((k) =>
          (Array.isArray(k) ? k : k && typeof k === "object" && "keys" in k ? k.keys : []).some(
            (n) => cols.has(n),
          ),
        )
      })
      const broken =
        relevant.some(
          (c) =>
            c.type === "TABLE_REMOVED" ||
            (c.type === "COLUMN_REMOVED" && dependencies.get(c.table)?.has(c.column ?? "")),
        ) || ambiguousAfter.size > 0
      for (const c of relevant) c.affectedQueryIds.push(id)
      const status = unresolved.size
        ? "UNRESOLVED"
        : broken
          ? "BROKEN_REFERENCE"
          : relevant.length
            ? "POTENTIAL_IMPACT"
            : "UNCHANGED"
      return {
        id,
        name,
        status,
        unresolved: [...unresolved],
        tables: [...dependencies.keys()],
        columns: [...dependencies].flatMap(([t, cols]) => [...cols].map((n) => t + "." + n)),
        wildcards: [...wild],
        reasons: [
          ...[...ambiguousAfter].map((n) => "New ambiguity: " + n),
          ...relevant.map(
            (c) =>
              c.type +
              " " +
              c.table +
              (c.column ? "." + c.column : "") +
              (wild.has(c.table) ? " · check wildcard shape" : ""),
          ),
        ],
      }
    }),
  )
}
