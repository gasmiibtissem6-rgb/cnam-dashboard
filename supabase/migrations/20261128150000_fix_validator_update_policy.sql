-- Fix: validators could not approve or reject a reimbursement.
-- The previous policy had no WITH CHECK clause, so PostgreSQL re-applied the
-- USING clause (status IN pending/processing) to the NEW row: any update that
-- set status = 'approved' or 'rejected' was refused by Row Level Security.
-- Detected by tests/db/reimbursements.db.test.ts (scenario 5).

DROP POLICY IF EXISTS "Validators can update pending reimbursements" ON public.reimbursements;

CREATE POLICY "Validators can update pending reimbursements"
ON public.reimbursements
FOR UPDATE
USING (
  public.is_validator()
  AND status IN ('pending'::reimbursement_status, 'processing'::reimbursement_status)
)
WITH CHECK (
  public.is_validator()
  AND status IN (
    'processing'::reimbursement_status,
    'approved'::reimbursement_status,
    'rejected'::reimbursement_status
  )
);
