-- The Teacher role (D126). Its own migration: Postgres cannot use a new enum
-- value in the transaction that adds it. Placed before ADMIN so the role order
-- (used to sort the users list) stays student < agent < teacher < admin < super admin.
ALTER TYPE "UserRole" ADD VALUE 'TEACHER' BEFORE 'ADMIN';
