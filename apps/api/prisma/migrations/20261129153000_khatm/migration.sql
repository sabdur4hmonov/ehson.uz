CREATE TYPE "KhatmVisibility" AS ENUM ('PUBLIC', 'INVITE');
CREATE TYPE "KhatmPartStatus" AS ENUM ('FREE', 'TAKEN', 'DONE');

CREATE TABLE "Khatm" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "intention" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "deadline" TIMESTAMP(3) NOT NULL,
    "visibility" "KhatmVisibility" NOT NULL,
    "inviteCode" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3),
    "previousId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Khatm_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Khatm_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Khatm_previousId_fkey" FOREIGN KEY ("previousId") REFERENCES "Khatm"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Khatm_inviteCode_key" ON "Khatm"("inviteCode");
CREATE UNIQUE INDEX "Khatm_previousId_key" ON "Khatm"("previousId");
CREATE INDEX "Khatm_visibility_deadline_idx" ON "Khatm"("visibility", "deadline");

CREATE TABLE "KhatmPart" (
    "khatmId" TEXT NOT NULL,
    "juz" INTEGER NOT NULL,
    "assigneeId" TEXT,
    "status" "KhatmPartStatus" NOT NULL DEFAULT 'FREE',
    "takenAt" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),
    CONSTRAINT "KhatmPart_pkey" PRIMARY KEY ("khatmId", "juz"),
    CONSTRAINT "KhatmPart_juz_check" CHECK ("juz" BETWEEN 1 AND 30),
    CONSTRAINT "KhatmPart_status_check" CHECK (
      ("status" = 'FREE' AND "assigneeId" IS NULL AND "takenAt" IS NULL AND "doneAt" IS NULL)
      OR ("status" = 'TAKEN' AND "assigneeId" IS NOT NULL AND "takenAt" IS NOT NULL AND "doneAt" IS NULL)
      OR ("status" = 'DONE' AND "assigneeId" IS NOT NULL AND "takenAt" IS NOT NULL AND "doneAt" IS NOT NULL)
    ),
    CONSTRAINT "KhatmPart_khatmId_fkey" FOREIGN KEY ("khatmId") REFERENCES "Khatm"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KhatmPart_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "KhatmPart_status_takenAt_idx" ON "KhatmPart"("status", "takenAt");

CREATE TABLE "KhatmNotice" (
    "khatmId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),
    CONSTRAINT "KhatmNotice_pkey" PRIMARY KEY ("khatmId", "userId"),
    CONSTRAINT "KhatmNotice_khatmId_fkey" FOREIGN KEY ("khatmId") REFERENCES "Khatm"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KhatmNotice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "KhatmNotice_userId_readAt_createdAt_idx" ON "KhatmNotice"("userId", "readAt", "createdAt");
