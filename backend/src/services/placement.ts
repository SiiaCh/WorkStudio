import type { Tx } from "./transactions.js";
import { AppError } from "../utils/errors.js";
import {
  placementIssue,
  effectiveFloor,
  DEFAULT_MAP_FLOOR,
  type Placement,
} from "./placement-geometry.js";
export const lockMap = (tx: Tx) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('workstudio:map-placement',0))`;

export async function validatePlacement(
  tx: Tx,
  position: Placement | null | undefined,
  floor: string | null | undefined,
  id?: string,
) {
  if (!position) return;

  const selectedFloor = effectiveFloor(floor);
  const workspaces = await tx.workspace.findMany({
    where: {
      deletedAt: null,
      OR: [
        { mapFloor: selectedFloor },
        ...(selectedFloor === DEFAULT_MAP_FLOOR ? [{ mapFloor: null }] : []),
      ],
    },
    select: { id: true, mapX: true, mapY: true, mapFloor: true },
  });

  const others = workspaces.map((workspace) => ({
    id: workspace.id,
    mapFloor: workspace.mapFloor,
    mapPosition:
      workspace.mapX === null || workspace.mapY === null
        ? null
        : { x: workspace.mapX, y: workspace.mapY },
  }));

  const issue = placementIssue(position, selectedFloor, others, id);
  if (issue) throw new AppError(409, "INVALID_MAP_PLACEMENT", issue);
}
