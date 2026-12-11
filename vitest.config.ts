import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 15_000,
    restoreMocks: true,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary", "html"],
      include: ["src/**/*.ts", "shared/**/*.ts", "web/**/*.ts", "web/**/*.tsx"],
      exclude: ["src/index.ts", "**/*.d.ts"],
      thresholds: {
        statements: 75,
        branches: 65,
        functions: 70,
        lines: 80,
      },
    },
  },
});
