-- CreateEnum
CREATE TYPE "ScheduledStatus" AS ENUM ('PENDING', 'READY', 'ACTIVE', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "ScheduledInterview" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "resumeText" TEXT NOT NULL,
    "resumeFileName" TEXT NOT NULL,
    "resumeFileSize" INTEGER NOT NULL,
    "yearsOfExperience" INTEGER NOT NULL,
    "targetDesignation" TEXT NOT NULL,
    "candidateProfile" JSONB,
    "questionBank" JSONB,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "status" "ScheduledStatus" NOT NULL DEFAULT 'PENDING',
    "linkedInterviewId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduledInterview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ScheduledInterview_userId_idx" ON "ScheduledInterview"("userId");

-- CreateIndex
CREATE INDEX "ScheduledInterview_status_scheduledAt_idx" ON "ScheduledInterview"("status", "scheduledAt");

-- AddForeignKey
ALTER TABLE "ScheduledInterview" ADD CONSTRAINT "ScheduledInterview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
