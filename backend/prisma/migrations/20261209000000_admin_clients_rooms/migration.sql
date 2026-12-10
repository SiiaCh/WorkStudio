CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE','BLOCKED');
ALTER TABLE "User" ADD COLUMN "accountStatus" "AccountStatus" NOT NULL DEFAULT 'ACTIVE', ADD COLUMN "accountVersion" INTEGER NOT NULL DEFAULT 1;
CREATE TABLE "MeetingRoom" (id UUID PRIMARY KEY, name VARCHAR(100) NOT NULL UNIQUE, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX "MeetingRoom_name_ci" ON "MeetingRoom"(lower(name));
CREATE TABLE "MeetingRoomBooking" (id UUID PRIMARY KEY, "roomId" UUID NOT NULL REFERENCES "MeetingRoom"(id), organizer VARCHAR(100) NOT NULL, topic VARCHAR(200) NOT NULL, "startsAt" TIMESTAMPTZ(3) NOT NULL, "endsAt" TIMESTAMPTZ(3) NOT NULL, version INTEGER NOT NULL DEFAULT 1, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "MeetingRoomBooking_positive" CHECK ("endsAt">"startsAt"),
 CONSTRAINT "MeetingRoomBooking_no_overlap" EXCLUDE USING gist ("roomId" WITH =, tstzrange("startsAt","endsAt",'[)') WITH &&));
CREATE INDEX "MeetingRoomBooking_roomId_startsAt_endsAt_idx" ON "MeetingRoomBooking"("roomId","startsAt","endsAt");
