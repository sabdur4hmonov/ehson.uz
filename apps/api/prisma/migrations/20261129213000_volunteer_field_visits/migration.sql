-- CreateEnum
CREATE TYPE "VolunteerSkill" AS ENUM ('FIELD_VISIT', 'FIRST_AID', 'LOGISTICS', 'EVENT_SUPPORT');

-- CreateEnum
CREATE TYPE "VolunteerStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "FieldVisitStatus" AS ENUM ('ASSIGNED', 'SUBMITTED', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "VolunteerProfile" (
    "userId" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "skills" "VolunteerSkill"[],
    "status" "VolunteerStatus" NOT NULL DEFAULT 'PENDING',
    "serviceMinutes" INTEGER NOT NULL DEFAULT 0,
    "ratingTotal" INTEGER NOT NULL DEFAULT 0,
    "ratingCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VolunteerProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "FieldVisit" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "volunteerId" TEXT NOT NULL,
    "status" "FieldVisitStatus" NOT NULL DEFAULT 'ASSIGNED',
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "note" TEXT,
    "serviceMinutes" INTEGER,
    "rating" INTEGER,

    CONSTRAINT "FieldVisit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VolunteerProfile_status_region_idx" ON "VolunteerProfile"("status", "region");

-- CreateIndex
CREATE INDEX "FieldVisit_campaignId_status_idx" ON "FieldVisit"("campaignId", "status");

-- CreateIndex
CREATE INDEX "FieldVisit_volunteerId_status_idx" ON "FieldVisit"("volunteerId", "status");

-- AddForeignKey
ALTER TABLE "VolunteerProfile" ADD CONSTRAINT "VolunteerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldVisit" ADD CONSTRAINT "FieldVisit_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldVisit" ADD CONSTRAINT "FieldVisit_volunteerId_fkey" FOREIGN KEY ("volunteerId") REFERENCES "VolunteerProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "FieldVisit_open_campaign_key" ON "FieldVisit"("campaignId")
WHERE "status" IN ('ASSIGNED', 'SUBMITTED', 'APPROVED');

ALTER TABLE "VolunteerProfile" ADD CONSTRAINT "VolunteerProfile_service_totals_check" CHECK (
    "serviceMinutes" >= 0 AND "ratingCount" >= 0 AND "ratingTotal" BETWEEN "ratingCount" AND 5 * "ratingCount"
);
ALTER TABLE "FieldVisit" ADD CONSTRAINT "FieldVisit_evidence_check" CHECK (
    ("latitude" IS NULL) = ("longitude" IS NULL)
    AND ("submittedAt" IS NULL OR ("latitude" IS NOT NULL AND "serviceMinutes" IS NOT NULL))
    AND ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90)
    AND ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180)
    AND ("serviceMinutes" IS NULL OR "serviceMinutes" BETWEEN 1 AND 480)
    AND ("rating" IS NULL OR "rating" BETWEEN 1 AND 5)
);
