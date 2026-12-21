import { expect, it } from "vitest"
import { topology } from "../src/topology.ts"
const ids = ["a", "b", "c", "d", "e"]
const link = (source: string, target: string) => ({ source, target })
it("orders joins by their longest affected path and includes external parents", () => {
  const { parents, stages } = topology(
    ids,
    [link("a", "d"), link("a", "b"), link("b", "c"), link("c", "d"), link("e", "d")],
    "a",
  )
  expect(Object.fromEntries(stages)).toEqual({ a: 0, b: 1, c: 2, d: 3 })
  expect(parents.get("d")).toEqual(new Set(["a", "c", "e"]))
})
it.each([
  [link("a", "a")],
  [link("a", "b"), link("b", "a")],
  [link("a", "x")],
  [link("a", "b"), link("a", "b")],
])("rejects invalid graph %j", (...edges) => expect(() => topology(ids, edges)).toThrow())
