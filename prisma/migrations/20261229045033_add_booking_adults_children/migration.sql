-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "adults" INTEGER,
ADD COLUMN     "children" INTEGER NOT NULL DEFAULT 0;
