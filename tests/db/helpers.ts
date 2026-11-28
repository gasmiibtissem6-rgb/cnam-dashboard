import { randomUUID } from "node:crypto";
import { Client } from "pg";

export type Role =
  | "admin"
  | "agent"
  | "validator"
  | "user"
  | "prestataire"
  | "security_engineer"
  | "admin_superieur";

export async function connect(): Promise<Client> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL not set (globalSetup did not run)");
  const client = new Client({ connectionString: url });
  await client.connect();
  return client;
}

/** Creates an auth user (the handle_new_user trigger creates its profile) and assigns a role. */
export async function createUser(db: Client, role: Role, email = `${role}-${randomUUID()}@test.local`) {
  const id = randomUUID();
  await db.query(
    `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3)`,
    [id, email, { first_name: "Test", last_name: role }],
  );
  await db.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, $2)`, [id, role]);
  return { id, email };
}

/**
 * Runs `fn` exactly as the Supabase API would for a logged-in user:
 * role `authenticated`, auth.uid() = userId, Row Level Security enforced.
 * Always rolled back, so tests never leak data into each other.
 */
export async function asUser<T>(db: Client, userId: string, fn: () => Promise<T>): Promise<T> {
  await db.query("BEGIN");
  try {
    await db.query("SET LOCAL ROLE authenticated");
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    return await fn();
  } finally {
    await db.query("ROLLBACK");
  }
}

export function ref(prefix = "RMB") {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}
