import { defineConfig } from "@playwright/test"
const baseURL = "http://localhost:5017"
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 45000,
  expect: { timeout: 5500 },
  use: { baseURL, viewport: { width: 1440, height: 900 } },
  webServer: {
    command: "npm start",
    url: baseURL + "/api/v1/health",
    env: {
      PORT: "5017",
      NODE_ENV: "production",
      MONGODB_URI: "mongodb://127.0.0.1:27017/datasentinel_e2e",
    },
  },
})
