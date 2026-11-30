ALTER TYPE "DonationGroupKind" ADD VALUE 'COMPANY';

ALTER TABLE "DonationGroup" ALTER COLUMN "campaignId" DROP NOT NULL;

ALTER TABLE "DonationGroup"
  ADD CONSTRAINT "DonationGroup_campaign_scope"
  CHECK (("kind"::text = 'COMPANY') = ("campaignId" IS NULL));

ALTER TABLE "Donation" ADD COLUMN "allocatedAt" TIMESTAMP(3);

CREATE INDEX "Donation_groupId_allocatedAt_idx" ON "Donation"("groupId", "allocatedAt");
