import ts from "typescript-eslint"
export default [
  { ignores: ["**/dist/**", "coverage/**", "test-results/**", ".local/**"] },
  ...ts.configs.recommended,
  {
    files: ["packages/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: ["**/apps/**", "@ds/api", "@ds/web", "mongoose", "express", "react"] },
      ],
    },
  },
]
