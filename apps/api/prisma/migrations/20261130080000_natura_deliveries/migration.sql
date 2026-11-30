-- CreateEnum
CREATE TYPE "InKindDirection" AS ENUM ('OFFER', 'REQUEST');

-- CreateEnum
CREATE TYPE "InKindCategory" AS ENUM ('CLOTHING', 'FOOD', 'APPLIANCES', 'BOOKS', 'HOUSEHOLD');

-- CreateEnum
CREATE TYPE "InKindUnit" AS ENUM ('ITEM', 'PACK', 'KILOGRAM');

-- CreateEnum
CREATE TYPE "InKindListingStatus" AS ENUM ('SUBMITTED', 'PUBLISHED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "InKindDeliveryStatus" AS ENUM ('ASSIGNED', 'PICKED_UP', 'DELIVERED', 'CANCELLED');

-- CreateTable
CREATE TABLE "InKindListing" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "fundId" TEXT NOT NULL,
    "direction" "InKindDirection" NOT NULL,
    "category" "InKindCategory" NOT NULL,
    "unit" "InKindUnit" NOT NULL,
    "itemName" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reservedQuantity" INTEGER NOT NULL DEFAULT 0,
    "state" "InKindListingStatus" NOT NULL DEFAULT 'SUBMITTED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InKindListing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InKindDelivery" (
    "id" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "volunteerId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "state" "InKindDeliveryStatus" NOT NULL DEFAULT 'ASSIGNED',
    "pickupSite" TEXT NOT NULL,
    "deliverySite" TEXT NOT NULL,
    "pickupCode" TEXT,
    "deliveryCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pickedUpAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),

    CONSTRAINT "InKindDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InKindListing_fundId_state_direction_idx" ON "InKindListing"("fundId", "state", "direction");

-- CreateIndex
CREATE INDEX "InKindListing_ownerId_createdAt_idx" ON "InKindListing"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "InKindListing_state_category_region_idx" ON "InKindListing"("state", "category", "region");

-- CreateIndex
CREATE INDEX "InKindDelivery_offerId_createdAt_idx" ON "InKindDelivery"("offerId", "createdAt");

-- CreateIndex
CREATE INDEX "InKindDelivery_requestId_createdAt_idx" ON "InKindDelivery"("requestId", "createdAt");

-- CreateIndex
CREATE INDEX "InKindDelivery_volunteerId_state_idx" ON "InKindDelivery"("volunteerId", "state");

-- AddForeignKey
ALTER TABLE "InKindListing" ADD CONSTRAINT "InKindListing_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InKindListing" ADD CONSTRAINT "InKindListing_fundId_fkey" FOREIGN KEY ("fundId") REFERENCES "Fund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InKindDelivery" ADD CONSTRAINT "InKindDelivery_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "InKindListing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InKindDelivery" ADD CONSTRAINT "InKindDelivery_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "InKindListing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InKindDelivery" ADD CONSTRAINT "InKindDelivery_volunteerId_fkey" FOREIGN KEY ("volunteerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "InKindListing" ADD CONSTRAINT "InKindListing_inventory"
  CHECK (quantity BETWEEN 1 AND 100000 AND "reservedQuantity" BETWEEN 0 AND quantity);

ALTER TABLE "InKindDelivery" ADD CONSTRAINT "InKindDelivery_inventory"
  CHECK (quantity BETWEEN 1 AND 100000 AND "offerId" <> "requestId");

ALTER TABLE "InKindDelivery" ADD CONSTRAINT "InKindDelivery_handover_state"
  CHECK (
    (state = 'ASSIGNED' AND "pickupCode" IS NOT NULL AND "deliveryCode" IS NOT NULL AND "pickedUpAt" IS NULL AND "deliveredAt" IS NULL)
    OR (state = 'PICKED_UP' AND "pickupCode" IS NULL AND "deliveryCode" IS NOT NULL AND "pickedUpAt" IS NOT NULL AND "deliveredAt" IS NULL)
    OR (state = 'DELIVERED' AND "pickupCode" IS NULL AND "deliveryCode" IS NULL AND "pickedUpAt" IS NOT NULL AND "deliveredAt" IS NOT NULL)
    OR (state = 'CANCELLED' AND "pickupCode" IS NULL AND "deliveryCode" IS NULL AND "pickedUpAt" IS NULL AND "deliveredAt" IS NULL)
  );
