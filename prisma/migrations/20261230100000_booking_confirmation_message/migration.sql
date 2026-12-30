-- AlterEnum
-- Adds no rows: only bookings confirmed by the new code get a BOOKING_CONFIRMATION message.
ALTER TYPE "BookingMessageKind" ADD VALUE 'BOOKING_CONFIRMATION';
