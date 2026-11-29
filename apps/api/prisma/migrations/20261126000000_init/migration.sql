CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TYPE "Role" AS ENUM ('DONOR', 'BENEFICIARY', 'VOLUNTEER', 'COMMISSION', 'RELIGIOUS_ADVISOR', 'ADMIN');
CREATE TYPE "Locale" AS ENUM ('uz_Latn', 'uz_Cyrl', 'ru');
CREATE TYPE "CampaignState" AS ENUM ('DRAFT', 'SUBMITTED', 'AUTO_CHECKED', 'REGISTRY_CHECKED', 'DOCS_VERIFIED', 'FIELD_VERIFIED', 'APPROVED', 'ANNOUNCED', 'COLLECTING', 'FUNDED', 'EXPIRED', 'CLOSED', 'REPORTED', 'REJECTED', 'SUSPENDED');
CREATE TYPE "RegistryStatus" AS ENUM ('FOUND', 'NOT_FOUND', 'SKIPPED');
CREATE TYPE "RiskLevel" AS ENUM ('LIFE_THREATENING', 'HEALTH', 'LIVING_CONDITIONS', 'OTHER');
CREATE TYPE "Category" AS ENUM ('MEDICAL', 'HOUSING', 'FOOD', 'EDUCATION', 'DEBT', 'OTHER');
CREATE TYPE "DonationType" AS ENUM ('SADAQA', 'ZAKAT', 'FITR', 'FIDYA', 'VAQF');
CREATE TYPE "DonationStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'REFUNDED');
CREATE TYPE "PayeeType" AS ENUM ('CLINIC', 'VENDOR', 'BENEFICIARY');
CREATE TYPE "PayoutStatus" AS ENUM ('PENDING', 'APPROVED', 'SENT');
CREATE TYPE "ReportType" AS ENUM ('RECEIPT', 'OUTCOME', 'PHOTO');

CREATE TABLE "User" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "phone" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "roles" "Role"[] DEFAULT ARRAY['DONOR']::"Role"[],
  "locale" "Locale" NOT NULL DEFAULT 'uz_Latn',
  "region" TEXT,
  "district" TEXT,
  "myidVerified" BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE "Fund" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "legalId" TEXT NOT NULL,
  "bankAccount" TEXT NOT NULL,
  "contacts" TEXT NOT NULL
);

CREATE TABLE "Payee" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "type" "PayeeType" NOT NULL,
  "name" TEXT NOT NULL,
  "bankAccount" TEXT NOT NULL
);

CREATE TABLE "Campaign" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "beneficiaryId" TEXT NOT NULL,
  "fundId" TEXT NOT NULL,
  "payeeId" TEXT,
  "state" "CampaignState" NOT NULL DEFAULT 'DRAFT',
  "registryStatus" "RegistryStatus",
  "suspendedFrom" "CampaignState",
  "reason" TEXT,
  "title" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "displayName" TEXT,
  "faceBlurred" BOOLEAN NOT NULL DEFAULT true,
  "region" TEXT NOT NULL,
  "district" TEXT,
  "category" "Category" NOT NULL,
  "riskLevel" "RiskLevel" NOT NULL,
  "zakatEligible" BOOLEAN NOT NULL DEFAULT false,
  "targetTiyin" BIGINT NOT NULL,
  "collectedTiyin" BIGINT NOT NULL DEFAULT 0,
  "zakatCollectedTiyin" BIGINT NOT NULL DEFAULT 0,
  "deadline" TIMESTAMP(3) NOT NULL,
  "announcedAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "summaryPublishDueAt" TIMESTAMP(3),
  "summaryPublishedAt" TIMESTAMP(3),
  "closingTotalTiyin" BIGINT,
  "closingZakatTiyin" BIGINT,
  "closingDonorCount" INTEGER,
  "priority" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "CampaignDocument" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "campaignId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "verified" BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE "VerificationStep" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "campaignId" TEXT NOT NULL,
  "step" INTEGER NOT NULL,
  "verifierId" TEXT NOT NULL,
  "result" BOOLEAN NOT NULL,
  "note" TEXT,
  "gps" geography(Point,4326),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "CommissionVote" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "campaignId" TEXT NOT NULL,
  "voterId" TEXT NOT NULL,
  "roles" "Role"[],
  "approved" BOOLEAN NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Donation" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "campaignId" TEXT NOT NULL,
  "donorId" TEXT,
  "type" "DonationType" NOT NULL,
  "amountTiyin" BIGINT NOT NULL,
  "anonymous" BOOLEAN NOT NULL DEFAULT true,
  "provider" TEXT NOT NULL,
  "providerTxId" TEXT NOT NULL,
  "status" "DonationStatus" NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Payout" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "campaignId" TEXT NOT NULL,
  "payeeId" TEXT NOT NULL,
  "amountTiyin" BIGINT NOT NULL,
  "zakatTiyin" BIGINT NOT NULL DEFAULT 0,
  "status" "PayoutStatus" NOT NULL DEFAULT 'PENDING',
  "firstAdminId" TEXT,
  "secondAdminId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sentAt" TIMESTAMP(3)
);

CREATE TABLE "Report" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "campaignId" TEXT NOT NULL,
  "type" "ReportType" NOT NULL,
  "text" TEXT NOT NULL,
  "storageKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "publishedAt" TIMESTAMP(3)
);

CREATE TABLE "Mosque" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "location" geography(Point,4326),
  "address" TEXT NOT NULL,
  "region" TEXT NOT NULL,
  "district" TEXT NOT NULL,
  "jumaTime" TEXT,
  "imam" TEXT,
  "womenSection" BOOLEAN NOT NULL DEFAULT false,
  "wudu" BOOLEAN NOT NULL DEFAULT false,
  "parking" BOOLEAN NOT NULL DEFAULT false,
  "accessible" BOOLEAN NOT NULL DEFAULT false,
  "source" TEXT NOT NULL
);

CREATE TABLE "AuditLog" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "actorId" TEXT,
  "action" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");
CREATE UNIQUE INDEX "Fund_legalId_key" ON "Fund"("legalId");
CREATE INDEX "Campaign_state_deadline_idx" ON "Campaign"("state", "deadline");
CREATE INDEX "Campaign_announcedAt_idx" ON "Campaign"("announcedAt");
CREATE UNIQUE INDEX "CampaignDocument_storageKey_key" ON "CampaignDocument"("storageKey");
CREATE INDEX "CampaignDocument_campaignId_idx" ON "CampaignDocument"("campaignId");
CREATE UNIQUE INDEX "VerificationStep_campaignId_step_key" ON "VerificationStep"("campaignId", "step");
CREATE UNIQUE INDEX "CommissionVote_campaignId_voterId_key" ON "CommissionVote"("campaignId", "voterId");
CREATE UNIQUE INDEX "Donation_provider_providerTxId_key" ON "Donation"("provider", "providerTxId");
CREATE INDEX "Donation_campaignId_status_idx" ON "Donation"("campaignId", "status");
CREATE INDEX "Payout_campaignId_idx" ON "Payout"("campaignId");
CREATE UNIQUE INDEX "Report_storageKey_key" ON "Report"("storageKey");
CREATE INDEX "Report_campaignId_publishedAt_idx" ON "Report"("campaignId", "publishedAt");
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
CREATE INDEX "AuditLog_entityId_idx" ON "AuditLog"("entityId");

ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_beneficiaryId_fkey" FOREIGN KEY ("beneficiaryId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_fundId_fkey" FOREIGN KEY ("fundId") REFERENCES "Fund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_payeeId_fkey" FOREIGN KEY ("payeeId") REFERENCES "Payee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CampaignDocument" ADD CONSTRAINT "CampaignDocument_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VerificationStep" ADD CONSTRAINT "VerificationStep_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CommissionVote" ADD CONSTRAINT "CommissionVote_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Donation" ADD CONSTRAINT "Donation_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Donation" ADD CONSTRAINT "Donation_donorId_fkey" FOREIGN KEY ("donorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_payeeId_fkey" FOREIGN KEY ("payeeId") REFERENCES "Payee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Report" ADD CONSTRAINT "Report_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Mosque_location_gist" ON "Mosque" USING GIST ("location");
ALTER TABLE "Campaign" ADD CHECK ("targetTiyin" > 0 AND "collectedTiyin" >= "zakatCollectedTiyin" AND "zakatCollectedTiyin" >= 0);
ALTER TABLE "Donation" ADD CHECK ("amountTiyin" >= 100000);
ALTER TABLE "Payout" ADD CHECK ("amountTiyin" > 0 AND "zakatTiyin" >= 0 AND "zakatTiyin" <= "amountTiyin");
ALTER TABLE "Payout" ADD CHECK ("secondAdminId" IS NULL OR ("firstAdminId" IS NOT NULL AND "secondAdminId" <> "firstAdminId"));
ALTER TABLE "Payout" ADD CHECK ("status" = 'PENDING' OR ("firstAdminId" IS NOT NULL AND "secondAdminId" IS NOT NULL));
ALTER TABLE "VerificationStep" ADD CHECK ("step" BETWEEN 1 AND 5);
