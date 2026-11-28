import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";

export const TEST_DB = "cnam_it";

/**
 * Builds an isolated, reproducible test database before the suite runs:
 * drop + create `cnam_it`, apply the Supabase platform stub, then every
 * migration in supabase/migrations in chronological order.
 */
export default async function setup() {
  const adminUrl = process.env.DATABASE_URL;
  if (!adminUrl) {
    throw new Error("DATABASE_URL is required for database integration tests");
  }

  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();

  const url = new URL(adminUrl);
  url.pathname = `/${TEST_DB}`;
  process.env.TEST_DATABASE_URL = url.toString();

  const db = new Client({ connectionString: url.toString() });
  await db.connect();

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const files = [
    path.join(root, "supabase/test/00_supabase_stub.sql"),
    ...readdirSync(path.join(root, "supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => path.join(root, "supabase/migrations", f)),
  ];

  for (const file of files) {
    try {
      await db.query(readFileSync(file, "utf8"));
    } catch (error) {
      await db.end();
      throw new Error(`Migration failed: ${path.basename(file)}: ${(error as Error).message}`);
    }
  }

  await db.end();
  console.log(`[db-setup] ${files.length} SQL files applied to ${TEST_DB}`);
}
