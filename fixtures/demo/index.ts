import { readFileSync } from "node:fs"
import { inputs } from "../../packages/shared/src/input.ts"
export const demo = inputs.parse({
  existingSchemaSql: readFileSync("fixtures/demo/existing.sql", "utf8"),
  proposedSchemaSql: readFileSync("fixtures/demo/proposed.sql", "utf8"),
  queries: [
    ["Segmentation", "SELECT name,age FROM customers WHERE age >= 18"],
    [
      "Monthly revenue",
      "SELECT date_trunc('month',ordered_at) AS month, SUM(total_amount) FROM orders GROUP BY month",
    ],
    [
      "High-value customers",
      "SELECT c.id, SUM(o.total_amount) AS spend FROM customers c JOIN orders o ON o.customer_id=c.id GROUP BY c.id HAVING SUM(o.total_amount)>1000 ORDER BY spend",
    ],
    [
      "Product performance",
      "SELECT product_id, SUM(quantity) FROM order_items GROUP BY product_id",
    ],
    ["Inventory health", "SELECT * FROM inventory"],
    [
      "Payment reconciliation",
      "SELECT p.id FROM payments p JOIN orders o ON p.order_id=o.id WHERE p.amount<>o.total_amount",
    ],
    ["Shipment tracking", "SELECT s.* FROM shipments s"],
    [
      "Supplier performance",
      "SELECT s.company,COUNT(*) FROM suppliers s LEFT JOIN products p ON p.supplier_id=s.id GROUP BY s.company",
    ],
  ].map(([name, sql]) => ({ name, sql })),
  contracts: [
    {
      version: 1,
      name: "Customer analytics",
      table: "public.customers",
      columns: [{ name: "name" }, { name: "email", unique: true, minLengthCapacity: 255 }],
    },
    {
      version: 1,
      name: "Revenue reporting",
      table: "orders",
      columns: [{ name: "total_amount", type: "NUMERIC", minPrecision: 12, minScale: 2 }],
    },
    {
      version: 1,
      name: "Product inventory",
      table: "inventory",
      columns: [
        { name: "product_id", primaryKey: true },
        { name: "stock", nullable: false },
      ],
    },
  ],
})
