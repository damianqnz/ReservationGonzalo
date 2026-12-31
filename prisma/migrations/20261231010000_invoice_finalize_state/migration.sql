-- AlterEnum
ALTER TYPE "InvoiceAttemptStep" ADD VALUE 'UPDATE_DRAFT';

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "finalizeRequestedAt" TIMESTAMP(3);
