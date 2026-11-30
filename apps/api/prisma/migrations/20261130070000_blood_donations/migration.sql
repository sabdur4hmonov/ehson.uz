-- CreateEnum
CREATE TYPE "BloodGroup" AS ENUM ('O_POS', 'O_NEG', 'A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG');

-- CreateTable
CREATE TABLE "BloodHospital" (
    "id" TEXT NOT NULL,
    "payeeId" TEXT NOT NULL,
    "locationName" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "verifiedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BloodHospital_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BloodRequest" (
    "id" TEXT NOT NULL,
    "hospitalId" TEXT NOT NULL,
    "bloodGroup" "BloodGroup" NOT NULL,
    "needed" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BloodRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BloodResponse" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "donorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "withdrawnAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "BloodResponse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BloodHospital_payeeId_key" ON "BloodHospital"("payeeId");

-- CreateIndex
CREATE INDEX "BloodRequest_bloodGroup_expiresAt_idx" ON "BloodRequest"("bloodGroup", "expiresAt");

-- CreateIndex
CREATE INDEX "BloodRequest_hospitalId_createdAt_idx" ON "BloodRequest"("hospitalId", "createdAt");

-- CreateIndex
CREATE INDEX "BloodResponse_donorId_completedAt_idx" ON "BloodResponse"("donorId", "completedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BloodResponse_requestId_donorId_key" ON "BloodResponse"("requestId", "donorId");

-- AddForeignKey
ALTER TABLE "BloodHospital" ADD CONSTRAINT "BloodHospital_payeeId_fkey" FOREIGN KEY ("payeeId") REFERENCES "Payee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BloodRequest" ADD CONSTRAINT "BloodRequest_hospitalId_fkey" FOREIGN KEY ("hospitalId") REFERENCES "BloodHospital"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BloodResponse" ADD CONSTRAINT "BloodResponse_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "BloodRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BloodResponse" ADD CONSTRAINT "BloodResponse_donorId_fkey" FOREIGN KEY ("donorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE INDEX "BloodHospital_point_gist" ON "BloodHospital"
  USING GIST ((ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography));

ALTER TABLE "BloodHospital" ADD CONSTRAINT "BloodHospital_valid_point"
  CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180);

ALTER TABLE "BloodRequest" ADD CONSTRAINT "BloodRequest_valid_window"
  CHECK (needed BETWEEN 1 AND 100 AND "expiresAt" > "createdAt");

ALTER TABLE "BloodResponse" ADD CONSTRAINT "BloodResponse_terminal_state"
  CHECK ("withdrawnAt" IS NULL OR "completedAt" IS NULL);
