import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { asUser, connect, createUser, ref } from "./helpers";

/**
 * Integration tests: application roles ↔ PostgreSQL (schema from supabase/migrations).
 * Every query runs as the `authenticated` role with auth.uid() set, exactly as the
 * Supabase REST API executes it, so Row Level Security policies are really enforced.
 */
describe("CNAM - Intégration remboursements ↔ base de données", () => {
  let db: Client;
  let agent: { id: string; email: string };
  let validator: { id: string; email: string };
  let alice: { id: string; email: string };
  let bob: { id: string; email: string };
  let aliceMemberId: string;
  let bobMemberId: string;
  let providerId: string;

  async function insertMember(email: string) {
    const { rows } = await db.query(
      `INSERT INTO public.insured_members (insurance_number, cin, first_name, last_name, date_of_birth, email)
       VALUES ($1, $2, 'Test', 'Assure', '1990-01-01', $3) RETURNING id`,
      [`INS-${randomUUID().slice(0, 8)}`, randomUUID().slice(0, 8), email],
    );
    return rows[0].id as string;
  }

  async function insertReimbursementAsAdmin(memberId: string, status = "pending") {
    const { rows } = await db.query(
      `INSERT INTO public.reimbursements (reference_number, insured_member_id, provider_id, service_type, amount_requested, status)
       VALUES ($1, $2, $3, 'consultation', 80, $4) RETURNING id`,
      [ref(), memberId, providerId, status],
    );
    return rows[0].id as string;
  }

  beforeAll(async () => {
    db = await connect();

    agent = await createUser(db, "agent");
    validator = await createUser(db, "validator");
    alice = await createUser(db, "user");
    bob = await createUser(db, "user");

    // Assurés liés aux comptes par email (règle utilisée par les policies RLS)
    aliceMemberId = await insertMember(alice.email);
    bobMemberId = await insertMember(bob.email);

    const { rows } = await db.query(
      `INSERT INTO public.health_providers (provider_code, name, type, address, status)
       VALUES ($1, 'Clinique Test', 'hospital', 'Tunis', 'approved') RETURNING id`,
      [`PRV-${randomUUID().slice(0, 8)}`],
    );
    providerId = rows[0].id;
  });

  afterAll(async () => {
    await db?.end();
  });

  it("Scénario 1 : un agent crée un remboursement → persisté → consultable, et les agents sont notifiés", async () => {
    await asUser(db, agent.id, async () => {
      const reference = ref();

      const created = await db.query(
        `INSERT INTO public.reimbursements (reference_number, insured_member_id, provider_id, service_type, amount_requested)
         VALUES ($1, $2, $3, 'consultation', 120.50) RETURNING id, status`,
        [reference, aliceMemberId, providerId],
      );
      expect(created.rows[0].status).toBe("pending");

      const read = await db.query(
        `SELECT reference_number, amount_requested FROM public.reimbursements WHERE id = $1`,
        [created.rows[0].id],
      );
      expect(read.rows).toHaveLength(1);
      expect(read.rows[0].reference_number).toBe(reference);
      expect(Number(read.rows[0].amount_requested)).toBe(120.5);

      // Trigger notify_new_reimbursement : notification créée pour l'agent
      const notif = await db.query(
        `SELECT message FROM public.notifications WHERE user_id = $1 AND message LIKE $2`,
        [agent.id, `%${reference}%`],
      );
      expect(notif.rows).toHaveLength(1);
    });
  });

  it("Scénario 2 : un assuré consulte ses remboursements mais jamais ceux d'un autre assuré (RLS)", async () => {
    const aliceReimbursement = await insertReimbursementAsAdmin(aliceMemberId);
    const bobReimbursement = await insertReimbursementAsAdmin(bobMemberId);

    await asUser(db, alice.id, async () => {
      const { rows } = await db.query(`SELECT id FROM public.reimbursements`);
      const ids = rows.map((r) => r.id);

      expect(ids).toContain(aliceReimbursement);
      expect(ids).not.toContain(bobReimbursement);
    });
  });

  it("Scénario 3 (échec contrôlé) : un assuré ne peut pas créer un remboursement au nom d'un autre assuré", async () => {
    await asUser(db, alice.id, async () => {
      await expect(
        db.query(
          `INSERT INTO public.reimbursements (reference_number, insured_member_id, provider_id, service_type, amount_requested)
           VALUES ($1, $2, $3, 'consultation', 999)`,
          [ref(), bobMemberId, providerId],
        ),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it("Scénario 4 (échec contrôlé) : une référence de remboursement en double est refusée par la base", async () => {
    const reference = ref();

    await asUser(db, agent.id, async () => {
      const insert = () =>
        db.query(
          `INSERT INTO public.reimbursements (reference_number, insured_member_id, provider_id, service_type, amount_requested)
           VALUES ($1, $2, $3, 'consultation', 50)`,
          [reference, aliceMemberId, providerId],
        );

      await insert();
      await expect(insert()).rejects.toThrow(/duplicate key value/);
    });
  });

  it("Scénario 5 : un validateur peut traiter une demande en attente mais pas modifier une demande déjà approuvée", async () => {
    const pendingId = await insertReimbursementAsAdmin(aliceMemberId, "pending");
    const approvedId = await insertReimbursementAsAdmin(aliceMemberId, "approved");

    await asUser(db, validator.id, async () => {
      const onPending = await db.query(
        `UPDATE public.reimbursements SET status = 'approved', amount_approved = 80, validator_id = $2
         WHERE id = $1`,
        [pendingId, validator.id],
      );
      expect(onPending.rowCount).toBe(1);

      const onApproved = await db.query(
        `UPDATE public.reimbursements SET status = 'rejected' WHERE id = $1`,
        [approvedId],
      );
      expect(onApproved.rowCount).toBe(0);
    });
  });

  it("Scénario 6 (sécurité) : un assuré ne peut pas s'attribuer le rôle admin", async () => {
    await asUser(db, alice.id, async () => {
      await expect(
        db.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'admin')`, [alice.id]),
      ).rejects.toThrow(/row-level security/);
    });
  });
});
