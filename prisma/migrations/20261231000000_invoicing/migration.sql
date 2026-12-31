-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('PENDING', 'PROCESSING', 'DRAFT_CREATED', 'RETRYING', 'ISSUED', 'FAILED', 'CREDIT_NOTE_REQUIRED');

-- CreateEnum
CREATE TYPE "InvoicePdfStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "InvoiceEmailStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "InvoiceAttemptStep" AS ENUM ('PRECHECK', 'CREATE_DRAFT', 'READ_DOCUMENT', 'FINALIZE', 'FETCH_PDF', 'SEND_EMAIL');

-- CreateEnum
CREATE TYPE "InvoiceAttemptOutcome" AS ENUM ('SUCCESS', 'RETRYABLE_ERROR', 'PERMANENT_ERROR');

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "fiscalAddress" TEXT,
ADD COLUMN     "fiscalCity" TEXT,
ADD COLUMN     "fiscalCountry" TEXT,
ADD COLUMN     "fiscalName" TEXT,
ADD COLUMN     "fiscalPostalCode" TEXT,
ADD COLUMN     "fiscalTaxNumber" TEXT;

-- CreateTable
CREATE TABLE "invoices" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "lastErrorCode" TEXT,
    "lastErrorMessage" TEXT,
    "customerName" TEXT NOT NULL,
    "customerEmail" TEXT NOT NULL,
    "customerTaxNumber" TEXT,
    "customerAddress" TEXT,
    "customerPostalCode" TEXT,
    "customerCity" TEXT,
    "customerCountry" TEXT,
    "accommodationCents" INTEGER NOT NULL,
    "cleaningFeeCents" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "vatRate" DECIMAL(5,2),
    "exemptionCode" TEXT,
    "seriesId" TEXT,
    "seriesName" TEXT,
    "providerDocumentId" TEXT,
    "providerDocumentType" TEXT,
    "documentNumber" TEXT,
    "atcud" TEXT,
    "permalink" TEXT,
    "issuedAt" TIMESTAMP(3),
    "pdfStatus" "InvoicePdfStatus" NOT NULL DEFAULT 'PENDING',
    "pdfAttempts" INTEGER NOT NULL DEFAULT 0,
    "emailStatus" "InvoiceEmailStatus" NOT NULL DEFAULT 'PENDING',
    "emailAttempts" INTEGER NOT NULL DEFAULT 0,
    "emailSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_attempts" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "step" "InvoiceAttemptStep" NOT NULL,
    "outcome" "InvoiceAttemptOutcome" NOT NULL,
    "httpStatus" INTEGER,
    "errorCode" TEXT,
    "message" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoicing_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "ownerId" TEXT NOT NULL,
    "autoIssue" BOOLEAN NOT NULL DEFAULT false,
    "vatRate" DECIMAL(5,2),
    "exemptionCode" TEXT,
    "seriesId" TEXT,
    "seriesName" TEXT,
    "lastConnectionCheckAt" TIMESTAMP(3),
    "lastConnectionCheckOk" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invoicing_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "invoices_bookingId_key" ON "invoices"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_idempotencyKey_key" ON "invoices"("idempotencyKey");

-- CreateIndex
CREATE INDEX "invoices_status_nextAttemptAt_idx" ON "invoices"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "invoices_issuedAt_idx" ON "invoices"("issuedAt");

-- CreateIndex
CREATE INDEX "invoices_seriesId_idx" ON "invoices"("seriesId");

-- CreateIndex
CREATE INDEX "invoice_attempts_invoiceId_createdAt_idx" ON "invoice_attempts"("invoiceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "invoicing_settings_ownerId_key" ON "invoicing_settings"("ownerId");

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_attempts" ADD CONSTRAINT "invoice_attempts_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoicing_settings" ADD CONSTRAINT "invoicing_settings_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One InvoiceXpress account per deployment: a single settings row (Prisma cannot express CHECK)
ALTER TABLE "invoicing_settings" ADD CONSTRAINT "invoicing_settings_singleton_check" CHECK ("id" = 1);
