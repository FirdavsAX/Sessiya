-- D52: one-time tickets for the Duel Socket.IO connection (issue #63).

-- CreateTable
CREATE TABLE "ws_tickets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "session_id" UUID NOT NULL,
    "ticket_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),

    CONSTRAINT "ws_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ws_tickets_ticket_hash_key" ON "ws_tickets"("ticket_hash");

-- CreateIndex
CREATE INDEX "ws_tickets_session_id_idx" ON "ws_tickets"("session_id");

-- AddForeignKey
ALTER TABLE "ws_tickets" ADD CONSTRAINT "ws_tickets_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
