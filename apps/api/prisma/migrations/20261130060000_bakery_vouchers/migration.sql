-- CreateTable
CREATE TABLE "BakeryOffer" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "payeeId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "unitPriceTiyin" BIGINT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BakeryOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BakeryVoucher" (
    "id" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "claimantId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "redeemedAt" TIMESTAMP(3),

    CONSTRAINT "BakeryVoucher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BakerySettlement" (
    "offerId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "redeemedCount" INTEGER NOT NULL,
    "payoutId" TEXT NOT NULL,

    CONSTRAINT "BakerySettlement_pkey" PRIMARY KEY ("offerId","month")
);

-- CreateIndex
CREATE UNIQUE INDEX "BakeryOffer_campaignId_key" ON "BakeryOffer"("campaignId");

-- CreateIndex
CREATE INDEX "BakeryOffer_payeeId_active_idx" ON "BakeryOffer"("payeeId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "BakeryVoucher_codeHash_key" ON "BakeryVoucher"("codeHash");

-- CreateIndex
CREATE INDEX "BakeryVoucher_offerId_redeemedAt_idx" ON "BakeryVoucher"("offerId", "redeemedAt");

-- CreateIndex
CREATE INDEX "BakeryVoucher_offerId_expiresAt_idx" ON "BakeryVoucher"("offerId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "BakeryVoucher_offerId_claimantId_key" ON "BakeryVoucher"("offerId", "claimantId");

-- CreateIndex
CREATE UNIQUE INDEX "BakerySettlement_payoutId_key" ON "BakerySettlement"("payoutId");

-- AddForeignKey
ALTER TABLE "BakeryOffer" ADD CONSTRAINT "BakeryOffer_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BakeryOffer" ADD CONSTRAINT "BakeryOffer_payeeId_fkey" FOREIGN KEY ("payeeId") REFERENCES "Payee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BakeryVoucher" ADD CONSTRAINT "BakeryVoucher_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "BakeryOffer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BakeryVoucher" ADD CONSTRAINT "BakeryVoucher_claimantId_fkey" FOREIGN KEY ("claimantId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BakerySettlement" ADD CONSTRAINT "BakerySettlement_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "BakeryOffer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BakerySettlement" ADD CONSTRAINT "BakerySettlement_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "Payout"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "BakeryOffer" ADD CONSTRAINT "BakeryOffer_positive_unit_price"
  CHECK ("unitPriceTiyin" > 0);

ALTER TABLE "BakerySettlement" ADD CONSTRAINT "BakerySettlement_positive_count"
  CHECK ("redeemedCount" > 0);
