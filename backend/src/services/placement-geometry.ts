export type Placement = { x: number; y: number };
type Neighbour = {
  id: string;
  mapPosition?: Placement | null;
  mapFloor?: string | null;
};
type Rectangle = { left: number; top: number; right: number; bottom: number };
export const DEFAULT_MAP_FLOOR = "1";
export const effectiveFloor = (floor?: string | null) =>
  floor ?? DEFAULT_MAP_FLOOR;

export const FOOTPRINT = { width: 0.16, height: 0.16 };
// Coordinates refer to the inner canvas; the rendered outer wall is excluded.
const OUTER_WALL_CLEARANCE = 0.015;
const USABLE_BOUNDS = {
  left: OUTER_WALL_CLEARANCE,
  right: 1 - OUTER_WALL_CLEARANCE,
  top: OUTER_WALL_CLEARANCE,
  bottom: 1 - OUTER_WALL_CLEARANCE,
};
const GEOMETRY_TOLERANCE = 1e-9;

export const RESTRICTED: Record<string, number[][]> = {
  "1": [
    [0.72, 0.56, 1, 1],
    [0, 0.8, 0.18, 1],
  ],
  "2": [
    [0.84, 0, 1, 0.22],
    [0, 0.8, 0.18, 1],
  ],
};

function footprintBounds(position: Placement): Rectangle {
  const halfWidth = FOOTPRINT.width / 2;
  const halfHeight = FOOTPRINT.height / 2;
  return {
    left: position.x - halfWidth,
    right: position.x + halfWidth,
    top: position.y - halfHeight,
    bottom: position.y + halfHeight,
  };
}

function outsideUsableBounds(bounds: Rectangle) {
  return (
    bounds.left < USABLE_BOUNDS.left - GEOMETRY_TOLERANCE ||
    bounds.right > USABLE_BOUNDS.right + GEOMETRY_TOLERANCE ||
    bounds.top < USABLE_BOUNDS.top - GEOMETRY_TOLERANCE ||
    bounds.bottom > USABLE_BOUNDS.bottom + GEOMETRY_TOLERANCE
  );
}

function overlapsRestrictedArea(bounds: Rectangle, floor: string) {
  return RESTRICTED[floor]!.some(
    ([left, top, right, bottom]) =>
      bounds.right > left! &&
      bounds.left < right! &&
      bounds.bottom > top! &&
      bounds.top < bottom!,
  );
}

function overlapsNeighbour(
  position: Placement,
  floor: string,
  neighbour: Neighbour,
  id?: string,
) {
  // Unknown legacy floors conservatively block both floors until explicitly confirmed
  return (
    neighbour.id !== id &&
    neighbour.mapPosition &&
    effectiveFloor(neighbour.mapFloor) === floor &&
    Math.abs(neighbour.mapPosition.x - position.x) <
      FOOTPRINT.width - GEOMETRY_TOLERANCE &&
    Math.abs(neighbour.mapPosition.y - position.y) <
      FOOTPRINT.height - GEOMETRY_TOLERANCE
  );
}

export function placementIssue(
  position: Placement,
  floor: string,
  others: Neighbour[],
  id?: string,
): string | null {
  if (
    !Number.isFinite(position.x) ||
    !Number.isFinite(position.y) ||
    !RESTRICTED[floor]
  )
    return "Select a valid floor and position.";
  const bounds = footprintBounds(position);
  if (outsideUsableBounds(bounds))
    return "The entire workspace must stay inside the usable floor boundary.";
  if (overlapsRestrictedArea(bounds, floor))
    return "This position overlaps a room, stairs, service area or wall.";
  if (
    others.some((neighbour) =>
      overlapsNeighbour(position, floor, neighbour, id),
    )
  )
    return "This position overlaps another workspace.";
  return null;
}
