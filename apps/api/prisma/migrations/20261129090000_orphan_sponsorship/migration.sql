-- CreateEnum
CREATE TYPE "OrphanAgeRange" AS ENUM ('AGE_0_5', 'AGE_6_12', 'AGE_13_17');

-- CreateEnum
CREATE TYPE "OrphanNeed" AS ENUM ('FOOD', 'CLOTHING', 'EDUCATION', 'HEALTH', 'SHELTER');

-- CreateEnum
CREATE TYPE "OrphanDocumentKind" AS ENUM ('GUARDIAN_CONSENT', 'PRIVATE_PROFILE');

-- CreateEnum
CREATE TYPE "SponsorshipStatus" AS ENUM ('PENDING', 'ACTIVE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SponsorshipMessageTopic" AS ENUM ('QUARTERLY_REPORT', 'SUPPORT', 'ACCOUNT');

-- CreateEnum
CREATE TYPE "SponsorshipMessageResponse" AS ENUM ('ACKNOWLEDGED', 'SEE_REPORT', 'CONTACT_FUND');

-- AlterEnum
ALTER TYPE "Category" ADD VALUE 'STUDENT_CONTRACT';

-- AlterEnum
ALTER TYPE "PayeeType" ADD VALUE 'UNIVERSITY';

-- CreateTable
CREATE TABLE "FundStaff" (
    "fundId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "FundStaff_pkey" PRIMARY KEY ("fundId","userId")
);

-- CreateTable
CREATE TABLE "OrphanProfile" (
    "id" TEXT NOT NULL,
    "fundId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "ageRange" "OrphanAgeRange" NOT NULL,
    "region" TEXT NOT NULL,
    "needs" "OrphanNeed"[],
    "verificationLevel" INTEGER NOT NULL DEFAULT 0,
    "registryStatus" "RegistryStatus",
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrphanProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrphanDocument" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "kind" "OrphanDocumentKind" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3),

    CONSTRAINT "OrphanDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrphanVote" (
    "profileId" TEXT NOT NULL,
    "voterId" TEXT NOT NULL,
    "roles" "Role"[],
    "approved" BOOLEAN NOT NULL,

    CONSTRAINT "OrphanVote_pkey" PRIMARY KEY ("profileId","voterId")
);

-- CreateTable
CREATE TABLE "Sponsorship" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "sponsorId" TEXT NOT NULL,
    "activeSponsorId" TEXT,
    "monthlyTiyin" BIGINT NOT NULL,
    "fundBankAccount" TEXT NOT NULL,
    "status" "SponsorshipStatus" NOT NULL DEFAULT 'PENDING',
    "providerSubscriptionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "Sponsorship_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SponsorshipReport" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "quarter" INTEGER NOT NULL,
    "spentTiyin" BIGINT NOT NULL,
    "needsCovered" "OrphanNeed"[],
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SponsorshipReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SponsorshipMessage" (
    "id" TEXT NOT NULL,
    "sponsorshipId" TEXT NOT NULL,
    "topic" "SponsorshipMessageTopic" NOT NULL,
    "response" "SponsorshipMessageResponse",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "SponsorshipMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrphanProfile_publishedAt_idx" ON "OrphanProfile"("publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrphanDocument_storageKey_key" ON "OrphanDocument"("storageKey");

-- CreateIndex
CREATE INDEX "OrphanDocument_profileId_kind_idx" ON "OrphanDocument"("profileId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "Sponsorship_providerSubscriptionId_key" ON "Sponsorship"("providerSubscriptionId");

-- CreateIndex
CREATE INDEX "Sponsorship_sponsorId_createdAt_idx" ON "Sponsorship"("sponsorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Sponsorship_profileId_activeSponsorId_key" ON "Sponsorship"("profileId", "activeSponsorId");

-- CreateIndex
CREATE UNIQUE INDEX "SponsorshipReport_profileId_year_quarter_key" ON "SponsorshipReport"("profileId", "year", "quarter");

-- CreateIndex
CREATE INDEX "SponsorshipMessage_sponsorshipId_createdAt_idx" ON "SponsorshipMessage"("sponsorshipId", "createdAt");

-- AddForeignKey
ALTER TABLE "FundStaff" ADD CONSTRAINT "FundStaff_fundId_fkey" FOREIGN KEY ("fundId") REFERENCES "Fund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundStaff" ADD CONSTRAINT "FundStaff_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrphanProfile" ADD CONSTRAINT "OrphanProfile_fundId_fkey" FOREIGN KEY ("fundId") REFERENCES "Fund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrphanDocument" ADD CONSTRAINT "OrphanDocument_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "OrphanProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrphanVote" ADD CONSTRAINT "OrphanVote_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "OrphanProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sponsorship" ADD CONSTRAINT "Sponsorship_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "OrphanProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sponsorship" ADD CONSTRAINT "Sponsorship_sponsorId_fkey" FOREIGN KEY ("sponsorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsorshipReport" ADD CONSTRAINT "SponsorshipReport_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "OrphanProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsorshipMessage" ADD CONSTRAINT "SponsorshipMessage_sponsorshipId_fkey" FOREIGN KEY ("sponsorshipId") REFERENCES "Sponsorship"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OrphanProfile" ADD CONSTRAINT "OrphanProfile_publication_check" CHECK (
    "verificationLevel" BETWEEN 0 AND 5 AND (("publishedAt" IS NOT NULL) = ("verificationLevel" = 5))
);
ALTER TABLE "Sponsorship" ADD CONSTRAINT "Sponsorship_amount_check" CHECK ("monthlyTiyin" >= 100000);
ALTER TABLE "Sponsorship" ADD CONSTRAINT "Sponsorship_active_sponsor_check" CHECK (
    ("status" = 'CANCELLED' AND "activeSponsorId" IS NULL AND "cancelledAt" IS NOT NULL)
    OR ("status" IN ('PENDING', 'ACTIVE') AND "activeSponsorId" IS NOT NULL
        AND "activeSponsorId" = "sponsorId" AND "cancelledAt" IS NULL)
);
ALTER TABLE "SponsorshipReport" ADD CONSTRAINT "SponsorshipReport_period_amount_check" CHECK (
    "quarter" BETWEEN 1 AND 4 AND "year" BETWEEN 2025 AND 9999 AND "spentTiyin" >= 0
);
ALTER TABLE "SponsorshipMessage" ADD CONSTRAINT "SponsorshipMessage_response_check" CHECK (
    ("response" IS NULL) = ("respondedAt" IS NULL)
);

