import { app } from "./app.ts"
import { connect } from "./store.ts"
import { config, log, hostedOrigin } from "./config.ts"
try {
  await connect(config.MONGODB_URI)
  app
    .listen(config.PORT, hostedOrigin ? "0.0.0.0" : "127.0.0.1", () =>
      log.info({ port: config.PORT }, "DataSentinel ready"),
    )
    .on("error", () => {
      log.error("Cannot bind. Choose another PORT.")
      process.exit(1)
    })
} catch {
  log.error("MongoDB unavailable. Verify MONGODB_URI and start MongoDB.")
  process.exit(1)
}
