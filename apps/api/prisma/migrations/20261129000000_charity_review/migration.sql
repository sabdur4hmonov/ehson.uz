ALTER TYPE "DonationStatus" ADD VALUE 'PAID_UNALLOCATED';
CREATE TYPE "DonationResolutionAction" AS ENUM ('REFUND', 'REALLOCATE');

ALTER TABLE "Payee" ADD COLUMN "contactUserId" TEXT;
ALTER TABLE "Payee" ADD CONSTRAINT "Payee_contactUserId_fkey" FOREIGN KEY ("contactUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Donation" ALTER COLUMN "providerTxId" DROP NOT NULL;
ALTER TABLE "Donation" ADD COLUMN "paymentUrl" TEXT;
CREATE INDEX "Donation_status_createdAt_idx" ON "Donation"("status", "createdAt");

CREATE TABLE "DonationResolution" (
    "donationId" TEXT NOT NULL,
    "action" "DonationResolutionAction" NOT NULL,
    "targetCampaignId" TEXT,
    "firstAdminId" TEXT NOT NULL,
    "secondAdminId" TEXT,
    CONSTRAINT "DonationResolution_pkey" PRIMARY KEY ("donationId"),
    CONSTRAINT "DonationResolution_donationId_fkey" FOREIGN KEY ("donationId") REFERENCES "Donation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DonationResolution_distinct_admins" CHECK ("secondAdminId" IS NULL OR "secondAdminId" <> "firstAdminId"),
    CONSTRAINT "DonationResolution_action_target" CHECK (("action" = 'REFUND' AND "targetCampaignId" IS NULL) OR ("action" = 'REALLOCATE' AND "targetCampaignId" IS NOT NULL))
);
