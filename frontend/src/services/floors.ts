/**
 * Floor assignment of workspaces.
 * The backend has no "floor" field yet, so the assignment is kept in this browser's localStorage
 * (workspace id -> floor id). Everything goes through these helpers, so switching to a backend
 * field later only means changing this file.
 */
export interface Floor { id: string; label: string; short: string }
export const FLOORS: Floor[] = [
  { id: "1", label: "Floor 1", short: "1" },
  { id: "2", label: "Floor 2", short: "2" },
];
export const DEFAULT_FLOOR = FLOORS[0].id;
const KEY = "ws-floor-assignments";
export type FloorMap = Record<string, string>;
type Store = Pick<Storage, "getItem" | "setItem">;

export function loadFloors(storage: Store = localStorage): FloorMap {
  try {
    const raw = JSON.parse(storage.getItem(KEY) ?? "{}");
    if (!raw || typeof raw !== "object") return {};
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => FLOORS.some(f => f.id === v))) as FloorMap;
  } catch { return {}; }
}
export function saveFloors(map: FloorMap, storage: Store = localStorage) { try { storage.setItem(KEY, JSON.stringify(map)); } catch { /* storage unavailable */ } }
export const floorOf = (map: FloorMap, workspaceId: string) => map[workspaceId] ?? DEFAULT_FLOOR;
export function assignFloor(map: FloorMap, workspaceId: string, floor: string | null): FloorMap {
  const next = { ...map };
  if (floor === null || floor === DEFAULT_FLOOR) delete next[workspaceId]; else next[workspaceId] = floor;
  return next;
}
