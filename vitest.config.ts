import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    globals: false,
    globalSetup: "./tests/disposable-database.setup.ts",
    include: ["tests/**/*.test.ts"],
    // Stabilize local runs on Windows where high parallelism has produced
    // intermittent import/test timeouts unrelated to assertions.
    maxWorkers: Number(process.env.VITEST_MAX_WORKERS ?? 1),
    testTimeout: Number(process.env.VITEST_TEST_TIMEOUT_MS ?? 20000),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
});
