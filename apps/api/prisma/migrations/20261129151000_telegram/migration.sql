CREATE TABLE "TelegramAccount" (
    "telegramId" TEXT NOT NULL,
    "userId" TEXT,
    "locale" "Locale" NOT NULL DEFAULT 'uz_Latn',
    CONSTRAINT "TelegramAccount_pkey" PRIMARY KEY ("telegramId"),
    CONSTRAINT "TelegramAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TelegramAccount_userId_key" ON "TelegramAccount"("userId");

CREATE TABLE "TelegramPublication" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "part" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "availableAt" TIMESTAMP(3) NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'READY',
    "claimedAt" TIMESTAMP(3),
    "attemptId" TEXT,
    CONSTRAINT "TelegramPublication_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TelegramPublication_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "TelegramPublication_state_check" CHECK ("state" IN ('READY','SENDING','SENT','REJECTED','UNKNOWN'))
);
CREATE UNIQUE INDEX "TelegramPublication_campaignId_kind_part_key" ON "TelegramPublication"("campaignId", "kind", "part");
CREATE INDEX "TelegramPublication_state_availableAt_idx" ON "TelegramPublication"("state", "availableAt");
CREATE INDEX "TelegramPublication_claimedAt_idx" ON "TelegramPublication"("claimedAt");
