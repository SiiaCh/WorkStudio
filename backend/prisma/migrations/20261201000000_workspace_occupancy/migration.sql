CREATE TABLE "WorkspaceOccupancy" (
 "id" UUID PRIMARY KEY, "workspaceId" UUID NOT NULL REFERENCES "Workspace"("id"),
 "startsAt" TIMESTAMPTZ(3) NOT NULL, "endsAt" TIMESTAMPTZ(3) NOT NULL,
 "cancelledAt" TIMESTAMPTZ(3), "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "Occupancy_positive_interval" CHECK ("endsAt" > "startsAt"),
 CONSTRAINT "Occupancy_no_overlap" EXCLUDE USING gist ("workspaceId" WITH =, tstzrange("startsAt","endsAt",'[)') WITH &&) WHERE ("cancelledAt" IS NULL)
);
CREATE INDEX "WorkspaceOccupancy_workspaceId_startsAt_endsAt_idx" ON "WorkspaceOccupancy"("workspaceId","startsAt","endsAt");

-- Serialize all reservation writes on their workspace, including direct database writes.
CREATE FUNCTION guard_booking_occupancy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM id FROM "Workspace" WHERE id=NEW."workspaceId" FOR UPDATE;
 IF NEW.status='CONFIRMED' OR (NEW.status='PENDING_PAYMENT' AND NEW."paymentDeadline">clock_timestamp()) THEN
  IF EXISTS(SELECT 1 FROM "WorkspaceOccupancy" o WHERE o."workspaceId"=NEW."workspaceId" AND o."cancelledAt" IS NULL AND tstzrange(o."startsAt",o."endsAt",'[)') && tstzrange(NEW."startsAt",NEW."endsAt",'[)')) THEN
   RAISE EXCEPTION 'Workspace occupancy conflict' USING ERRCODE='23P01';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "Booking_occupancy_guard" BEFORE INSERT OR UPDATE ON "Booking" FOR EACH ROW EXECUTE FUNCTION guard_booking_occupancy();
CREATE FUNCTION guard_occupancy_booking() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM id FROM "Workspace" WHERE id=NEW."workspaceId" FOR UPDATE;
 IF NEW."cancelledAt" IS NULL AND EXISTS(SELECT 1 FROM "Booking" b WHERE b."workspaceId"=NEW."workspaceId" AND (b.status='CONFIRMED' OR (b.status='PENDING_PAYMENT' AND b."paymentDeadline">clock_timestamp())) AND tstzrange(b."startsAt",b."endsAt",'[)') && tstzrange(NEW."startsAt",NEW."endsAt",'[)')) THEN
  RAISE EXCEPTION 'Workspace booking conflict' USING ERRCODE='23P01';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "Occupancy_booking_guard" BEFORE INSERT OR UPDATE ON "WorkspaceOccupancy" FOR EACH ROW EXECUTE FUNCTION guard_occupancy_booking();
