-- CreateEnum
CREATE TYPE "HasharStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HasharAttendanceStatus" AS ENUM ('RSVP', 'WITHDRAWN', 'CHECKED_IN', 'COMPLETED');

-- CreateTable
CREATE TABLE "HasharEvent" (
    "id" TEXT NOT NULL,
    "organizerId" TEXT NOT NULL,
    "organizerName" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "locationName" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "slots" INTEGER NOT NULL,
    "requiredSkills" "VolunteerSkill"[],
    "status" "HasharStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HasharEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HasharAttendance" (
    "eventId" TEXT NOT NULL,
    "volunteerId" TEXT NOT NULL,
    "status" "HasharAttendanceStatus" NOT NULL DEFAULT 'RSVP',
    "checkedInAt" TIMESTAMP(3),
    "checkedOutAt" TIMESTAMP(3),
    "serviceMinutes" INTEGER,

    CONSTRAINT "HasharAttendance_pkey" PRIMARY KEY ("eventId","volunteerId")
);

-- CreateIndex
CREATE INDEX "HasharEvent_status_startsAt_idx" ON "HasharEvent"("status", "startsAt");

-- CreateIndex
CREATE INDEX "HasharAttendance_eventId_status_idx" ON "HasharAttendance"("eventId", "status");

-- CreateIndex
CREATE INDEX "HasharAttendance_volunteerId_status_idx" ON "HasharAttendance"("volunteerId", "status");

-- AddForeignKey
ALTER TABLE "HasharEvent" ADD CONSTRAINT "HasharEvent_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HasharAttendance" ADD CONSTRAINT "HasharAttendance_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "HasharEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HasharAttendance" ADD CONSTRAINT "HasharAttendance_volunteerId_fkey" FOREIGN KEY ("volunteerId") REFERENCES "VolunteerProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "HasharEvent" ADD CONSTRAINT "HasharEvent_capacity_location_check" CHECK (
    "slots" BETWEEN 1 AND 500 AND "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180
    AND "endsAt" - "startsAt" BETWEEN INTERVAL '30 minutes' AND INTERVAL '1 day'
);
ALTER TABLE "HasharAttendance" ADD CONSTRAINT "HasharAttendance_evidence_check" CHECK (
    ("status" IN ('RSVP', 'WITHDRAWN') AND "checkedInAt" IS NULL AND "checkedOutAt" IS NULL AND "serviceMinutes" IS NULL)
    OR ("status" = 'CHECKED_IN' AND "checkedInAt" IS NOT NULL AND "checkedOutAt" IS NULL AND "serviceMinutes" IS NULL)
    OR ("status" = 'COMPLETED' AND "checkedInAt" IS NOT NULL AND "checkedOutAt" >= "checkedInAt"
        AND "checkedOutAt" IS NOT NULL AND "serviceMinutes" IS NOT NULL AND "serviceMinutes" BETWEEN 1 AND 1440)
);
