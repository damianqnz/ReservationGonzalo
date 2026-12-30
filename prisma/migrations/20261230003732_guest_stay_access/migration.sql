-- CreateEnum
CREATE TYPE "BookingMessageKind" AS ENUM ('ACCESS_DETAILS', 'CHECK_IN_REMINDER', 'REVIEW_INVITATION', 'ACCESS_MISSING_ALERT');

-- CreateEnum
CREATE TYPE "BookingMessageTrigger" AS ENUM ('AUTO', 'MANUAL');

-- CreateEnum
CREATE TYPE "BookingMessageStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "guestLocale" TEXT;

-- AlterTable
ALTER TABLE "properties" ADD COLUMN     "accessAutoSend" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "accessSendHoursBefore" INTEGER NOT NULL DEFAULT 24;

-- CreateTable
CREATE TABLE "booking_messages" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "kind" "BookingMessageKind" NOT NULL,
    "trigger" "BookingMessageTrigger" NOT NULL,
    "status" "BookingMessageStatus" NOT NULL DEFAULT 'PENDING',
    "dedupeKey" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "booking_messages_bookingId_dedupeKey_key" ON "booking_messages"("bookingId", "dedupeKey");

-- AddForeignKey
ALTER TABLE "booking_messages" ADD CONSTRAINT "booking_messages_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
