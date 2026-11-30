-- CreateEnum
CREATE TYPE "SosType" AS ENUM ('MEDICAL', 'STRANDED', 'LOST', 'DANGER');

-- CreateEnum
CREATE TYPE "SosState" AS ENUM ('OPEN', 'ACCEPTED', 'CLOSED');

-- CreateEnum
CREATE TYPE "SosNoticeKind" AS ENUM ('TRUSTED', 'VOLUNTEER');

-- CreateEnum
CREATE TYPE "SosAbuseReason" AS ENUM ('FALSE_ALERT', 'HARASSMENT', 'UNSAFE_RESPONSE');

-- CreateTable
CREATE TABLE "SosContactInvite" (
    "codeHash" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "alias" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SosContactInvite_pkey" PRIMARY KEY ("codeHash")
);

-- CreateTable
CREATE TABLE "SosTrustedContact" (
    "ownerId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "alias" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SosTrustedContact_pkey" PRIMARY KEY ("ownerId","contactId")
);

-- CreateTable
CREATE TABLE "SosAvailability" (
    "volunteerId" TEXT NOT NULL,
    "location" geography(Point,4326),
    "availableUntil" TIMESTAMP(3),
    "womenEligible" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "SosAvailability_pkey" PRIMARY KEY ("volunteerId")
);

-- CreateTable
CREATE TABLE "SosAlert" (
    "id" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "acceptedById" TEXT,
    "type" "SosType" NOT NULL,
    "state" "SosState" NOT NULL DEFAULT 'OPEN',
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "womenOnly" BOOLEAN NOT NULL DEFAULT false,
    "photoKey" TEXT,
    "photoReady" BOOLEAN NOT NULL DEFAULT false,
    "photoUploadExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "trustedDispatchedAt" TIMESTAMP(3),
    "volunteersDispatchedAt" TIMESTAMP(3),

    CONSTRAINT "SosAlert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SosNotice" (
    "alertId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "kind" "SosNoticeKind" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SosNotice_pkey" PRIMARY KEY ("alertId","recipientId","kind")
);

-- CreateTable
CREATE TABLE "SosAbuseReport" (
    "id" TEXT NOT NULL,
    "alertId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "reason" "SosAbuseReason" NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "confirmed" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SosAbuseReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SosBan" (
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reportId" TEXT NOT NULL,

    CONSTRAINT "SosBan_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "SosContactInvite_ownerId_expiresAt_idx" ON "SosContactInvite"("ownerId", "expiresAt");

-- CreateIndex
CREATE INDEX "SosContactInvite_expiresAt_idx" ON "SosContactInvite"("expiresAt");

-- CreateIndex
CREATE INDEX "SosTrustedContact_contactId_idx" ON "SosTrustedContact"("contactId");

-- CreateIndex
CREATE INDEX "SosAvailability_availableUntil_idx" ON "SosAvailability"("availableUntil");

-- CreateIndex
CREATE UNIQUE INDEX "SosAlert_photoKey_key" ON "SosAlert"("photoKey");

-- CreateIndex
CREATE INDEX "SosAlert_state_expiresAt_idx" ON "SosAlert"("state", "expiresAt");

-- CreateIndex
CREATE INDEX "SosAlert_requesterId_createdAt_idx" ON "SosAlert"("requesterId", "createdAt");

-- CreateIndex
CREATE INDEX "SosAlert_acceptedById_state_idx" ON "SosAlert"("acceptedById", "state");

-- CreateIndex
CREATE INDEX "SosNotice_recipientId_createdAt_idx" ON "SosNotice"("recipientId", "createdAt");

-- CreateIndex
CREATE INDEX "SosAbuseReport_resolvedAt_createdAt_idx" ON "SosAbuseReport"("resolvedAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SosAbuseReport_alertId_reporterId_targetId_key" ON "SosAbuseReport"("alertId", "reporterId", "targetId");

-- AddForeignKey
ALTER TABLE "SosContactInvite" ADD CONSTRAINT "SosContactInvite_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SosTrustedContact" ADD CONSTRAINT "SosTrustedContact_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SosTrustedContact" ADD CONSTRAINT "SosTrustedContact_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SosAvailability" ADD CONSTRAINT "SosAvailability_volunteerId_fkey" FOREIGN KEY ("volunteerId") REFERENCES "VolunteerProfile"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SosAlert" ADD CONSTRAINT "SosAlert_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SosAlert" ADD CONSTRAINT "SosAlert_acceptedById_fkey" FOREIGN KEY ("acceptedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SosNotice" ADD CONSTRAINT "SosNotice_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "SosAlert"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SosNotice" ADD CONSTRAINT "SosNotice_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SosAbuseReport" ADD CONSTRAINT "SosAbuseReport_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "SosAlert"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SosAbuseReport" ADD CONSTRAINT "SosAbuseReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SosAbuseReport" ADD CONSTRAINT "SosAbuseReport_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SosBan" ADD CONSTRAINT "SosBan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "SosAvailability_location_gix" ON "SosAvailability" USING GIST (location);
CREATE UNIQUE INDEX "SosAlert_one_open_per_requester" ON "SosAlert" ("requesterId") WHERE "state" <> 'CLOSED';
CREATE UNIQUE INDEX "SosAlert_one_active_per_responder" ON "SosAlert" ("acceptedById") WHERE "state" = 'ACCEPTED';

ALTER TABLE "SosTrustedContact" ADD CONSTRAINT "SosTrustedContact_distinct_people" CHECK ("ownerId" <> "contactId");
ALTER TABLE "SosAvailability" ADD CONSTRAINT "SosAvailability_expiring_location" CHECK ((location IS NULL) = ("availableUntil" IS NULL));
ALTER TABLE "SosAlert" ADD CONSTRAINT "SosAlert_location_state" CHECK (
    ("state" = 'CLOSED' AND "latitude" IS NULL AND "longitude" IS NULL AND "closedAt" IS NOT NULL)
    OR ("state" <> 'CLOSED' AND "latitude" IS NOT NULL AND "longitude" IS NOT NULL
        AND "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180 AND "closedAt" IS NULL)
);
ALTER TABLE "SosAlert" ADD CONSTRAINT "SosAlert_responder_state" CHECK (
    ("state" <> 'ACCEPTED' OR "acceptedById" IS NOT NULL)
    AND ("state" <> 'OPEN' OR "acceptedById" IS NULL)
    AND ("type" <> 'DANGER' OR ("acceptedById" IS NULL AND "photoKey" IS NULL))
    AND ("acceptedById" IS NULL OR "acceptedById" <> "requesterId")
    AND (NOT "photoReady" OR ("photoKey" IS NOT NULL AND "state" <> 'CLOSED'))
);
