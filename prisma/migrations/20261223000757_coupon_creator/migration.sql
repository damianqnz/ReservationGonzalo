-- AlterTable
ALTER TABLE "coupons" ADD COLUMN     "createdById" TEXT;

-- CreateIndex
CREATE INDEX "coupons_createdById_idx" ON "coupons"("createdById");

-- AddForeignKey
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: coupons created before this migration belong to the oldest OWNER user
-- (no OWNER exists -> they stay NULL and are visible to ADMIN only).
UPDATE "coupons"
SET "createdById" = (
    SELECT "id" FROM "users" WHERE "role" = 'OWNER' ORDER BY "createdAt" ASC, "id" ASC LIMIT 1
)
WHERE "createdById" IS NULL;
