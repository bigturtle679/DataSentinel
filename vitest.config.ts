import { defineConfig } from "vitest/config"
export default defineConfig({
  test: {
    include: ["{apps,packages}/**/*.test.ts*"],
    coverage: {
      include: ["packages/analysis-engine/src/*.ts"],
      reporter: ["text", "json-summary"],
    },
  },
})
