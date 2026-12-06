-- The Agent role (D104). Its own migration: Postgres cannot use a new enum
-- value in the transaction that adds it. Placed before ADMIN so the role order
-- (used to sort the users list) stays student < agent < admin < super admin.
ALTER TYPE "UserRole" ADD VALUE 'AGENT' BEFORE 'ADMIN';
