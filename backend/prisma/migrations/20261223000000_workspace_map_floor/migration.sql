ALTER TABLE "Workspace" ADD COLUMN "mapFloor" TEXT;
ALTER TABLE "Workspace" ADD CONSTRAINT "Workspace_mapFloor_valid" CHECK ("mapFloor" IS NULL OR "mapFloor" IN ('1','2'));
