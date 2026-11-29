-- AlterTable
ALTER TABLE "ReadingRevision" ADD COLUMN     "missing" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "newQuestions" JSONB NOT NULL DEFAULT '[]';

-- CreateIndex
CREATE UNIQUE INDEX "ReadingRevision_triggerEventId_key" ON "ReadingRevision"("triggerEventId");

