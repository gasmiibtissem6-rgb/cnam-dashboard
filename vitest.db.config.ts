import { defineConfig } from "vitest/config";

// Database integration tests: real PostgreSQL, schema built from supabase/migrations.
// Requires DATABASE_URL (admin connection), e.g.
//   postgres://postgres:test@localhost:5432/postgres
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/db/**/*.test.ts"],
    globalSetup: ["./tests/db/globalSetup.ts"],
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 120000,
  },
});
