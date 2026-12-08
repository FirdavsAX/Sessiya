-- School section (D119): a university row can be a school; school subjects are free.
-- Additive and backward compatible: existing rows stay universities with their prices.

CREATE TYPE "InstitutionKind" AS ENUM ('UNIVERSITY', 'SCHOOL');

ALTER TABLE "universities" ADD COLUMN "kind" "InstitutionKind" NOT NULL DEFAULT 'UNIVERSITY';

-- Price 0 is allowed only for school subjects; the backend checks the kind
-- (a CHECK cannot look at another table). University subjects stay >= 1.
ALTER TABLE "subjects" DROP CONSTRAINT "subjects_price_amount_check";
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_price_amount_check" CHECK ("price_amount" >= 0);
