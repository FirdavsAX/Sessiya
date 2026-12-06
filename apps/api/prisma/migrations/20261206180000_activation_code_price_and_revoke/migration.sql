-- Activation codes keep the subject's price from the moment they were made,
-- and an admin can revoke an unused code (docs/06, D102).

ALTER TYPE "AdminActionType" ADD VALUE 'REVOKE_CODES';
ALTER TYPE "AdminActionType" ADD VALUE 'EXTEND_CODE';

ALTER TABLE "activation_codes" ADD COLUMN "price_amount" INTEGER,
ADD COLUMN "revoke_reason" TEXT,
ADD COLUMN "revoked_at" TIMESTAMP(3),
ADD COLUMN "revoked_by_id" UUID;

-- Existing codes: a redeemed code keeps what was paid, an unused one takes
-- today's price (the amount it would have been sold for until now).
UPDATE "activation_codes" c
SET "price_amount" = COALESCE(
  (SELECT p."amount" FROM "purchases" p WHERE p."id" = c."purchase_id"),
  (SELECT s."price_amount" FROM "subjects" s WHERE s."id" = c."subject_id")
);

ALTER TABLE "activation_codes" ALTER COLUMN "price_amount" SET NOT NULL;

ALTER TABLE "activation_codes" ADD CONSTRAINT "activation_codes_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Checks the schema cannot express
ALTER TABLE "activation_codes" ADD CONSTRAINT "activation_codes_price_check" CHECK ("price_amount" >= 0);
ALTER TABLE "activation_codes" ADD CONSTRAINT "activation_codes_revoked_check" CHECK (
  ("revoked_at" IS NULL) = ("revoked_by_id" IS NULL)
  AND ("revoked_at" IS NULL OR "redeemed_at" IS NULL)
);
