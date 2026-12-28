-- random id for links and the api; the default also covers a server still running the old code
ALTER TABLE "Room" ADD COLUMN "publicId" UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX "Room_publicId_key" ON "Room"("publicId");
