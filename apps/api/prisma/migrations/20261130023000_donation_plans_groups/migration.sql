-- CreateEnum
CREATE TYPE "DonationGroupKind" AS ENUM ('FAMILY', 'TEAM');

-- AlterTable
ALTER TABLE "Donation" ADD COLUMN     "billingMonth" TEXT,
ADD COLUMN     "groupId" TEXT,
ADD COLUMN     "planId" TEXT;

-- CreateTable
CREATE TABLE "DonationPlan" (
    "userId" TEXT NOT NULL,
    "amountTiyin" BIGINT NOT NULL,
    "billingDay" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "nextDueAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DonationPlan_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "DonationGroup" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "DonationGroupKind" NOT NULL,
    "inviteCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DonationGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DonationGroupMember" (
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DonationGroupMember_pkey" PRIMARY KEY ("groupId","userId")
);

-- CreateIndex
CREATE INDEX "DonationPlan_active_nextDueAt_idx" ON "DonationPlan"("active", "nextDueAt");

-- CreateIndex
CREATE UNIQUE INDEX "DonationGroup_inviteCode_key" ON "DonationGroup"("inviteCode");

-- CreateIndex
CREATE INDEX "DonationGroupMember_userId_idx" ON "DonationGroupMember"("userId");

-- CreateIndex
CREATE INDEX "Donation_groupId_status_idx" ON "Donation"("groupId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Donation_planId_billingMonth_key" ON "Donation"("planId", "billingMonth");

-- AddForeignKey
ALTER TABLE "Donation" ADD CONSTRAINT "Donation_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "DonationGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Donation" ADD CONSTRAINT "Donation_planId_fkey" FOREIGN KEY ("planId") REFERENCES "DonationPlan"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationPlan" ADD CONSTRAINT "DonationPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationGroup" ADD CONSTRAINT "DonationGroup_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationGroup" ADD CONSTRAINT "DonationGroup_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationGroupMember" ADD CONSTRAINT "DonationGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "DonationGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationGroupMember" ADD CONSTRAINT "DonationGroupMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DonationPlan" ADD CONSTRAINT "DonationPlan_billing_check" CHECK (
    "amountTiyin" >= 100000 AND "billingDay" BETWEEN 1 AND 31
);
ALTER TABLE "Donation" ADD CONSTRAINT "Donation_plan_month_check" CHECK (
    ("planId" IS NULL AND "billingMonth" IS NULL)
    OR ("planId" IS NOT NULL AND "billingMonth" IS NOT NULL AND "billingMonth" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
        AND "donorId" IS NOT NULL AND "donorId" = "planId" AND "groupId" IS NULL AND "type" = 'SADAQA' AND "anonymous")
);
