-- DropForeignKey
ALTER TABLE "ComplaintOwner" DROP CONSTRAINT "ComplaintOwner_studentId_fkey";

-- DropForeignKey
ALTER TABLE "ComplaintAssignment" DROP CONSTRAINT "ComplaintAssignment_wardenId_fkey";

-- DropForeignKey
ALTER TABLE "ComplaintAssignment" DROP CONSTRAINT "ComplaintAssignment_assignedByAdminId_fkey";

-- DropForeignKey
ALTER TABLE "ComplaintStatusHistory" DROP CONSTRAINT "ComplaintStatusHistory_changedByUserId_fkey";

-- DropForeignKey
ALTER TABLE "OtpChallenge" DROP CONSTRAINT "OtpChallenge_userId_fkey";

-- DropForeignKey
ALTER TABLE "Session" DROP CONSTRAINT "Session_userId_fkey";

-- DropForeignKey
ALTER TABLE "PasswordResetToken" DROP CONSTRAINT "PasswordResetToken_userId_fkey";

-- AlterTable
ALTER TABLE "ComplaintAssignment" ALTER COLUMN "wardenId" DROP NOT NULL,
ALTER COLUMN "assignedByAdminId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "ComplaintStatusHistory" ALTER COLUMN "changedByUserId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "ComplaintOwner" ADD CONSTRAINT "ComplaintOwner_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplaintAssignment" ADD CONSTRAINT "ComplaintAssignment_wardenId_fkey" FOREIGN KEY ("wardenId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplaintAssignment" ADD CONSTRAINT "ComplaintAssignment_assignedByAdminId_fkey" FOREIGN KEY ("assignedByAdminId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplaintStatusHistory" ADD CONSTRAINT "ComplaintStatusHistory_changedByUserId_fkey" FOREIGN KEY ("changedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OtpChallenge" ADD CONSTRAINT "OtpChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
