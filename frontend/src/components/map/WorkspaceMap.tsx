import { placementIssue } from "../../services/placement";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Workspace } from "../../types";
import {
  placedWorkspaces,
  pointToPosition,
  statusLabel,
} from "../../services/workspaces";
import FloorPlanBackdrop from "./FloorPlanBackdrop";
type Props = {
  workspaces: Workspace[];
  collisionWorkspaces?: Workspace[];
  selectedId: string | null;
  /** When set, the next click on the plan places this workspace. */
  placingId: string | null;
  onSelect: (id: string) => void;
  onPlace: (id: string, position: { x: number; y: number }) => void;
  disabled?: boolean;
  floor?: string;
};

/**
 * Schematic floor plan. Positions are normalized (0..1), so the plan scales with its container.
 * Rendered footprints and restricted areas follow the normalized placement geometry.
 */
function placementRect(element: HTMLDivElement) {
  const bounds = element.getBoundingClientRect();
  return {
    left: bounds.left + element.clientLeft,
    top: bounds.top + element.clientTop,
    width: element.clientWidth,
    height: element.clientHeight,
  };
}

export default function WorkspaceMap({
  workspaces,
  selectedId,
  placingId,
  onSelect,
  onPlace,
  disabled,
  floor,
  collisionWorkspaces = workspaces,
}: Props) {
  const planRef = useRef<HTMLDivElement>(null);
  const placed = useMemo(() => placedWorkspaces(workspaces), [workspaces]);
  const [preview, setPreview] = useState<{
    x: number;
    y: number;
    issue: string | null;
  } | null>(null);
  const placing = placingId
    ? collisionWorkspaces.find((w) => w.id === placingId)
    : undefined;

  function place(clientX: number, clientY: number) {
    if (!placingId || disabled || !planRef.current) return;
    const pos = pointToPosition(
      clientX,
      clientY,
      placementRect(planRef.current),
    );
    if (pos) onPlace(placingId, pos);
  }

  // A dragged marker may hover anywhere; onPlace rejects a forbidden spot and nothing is saved.
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const grab = useRef<{ id: string; fromX: number; fromY: number; dx: number; dy: number; moved: boolean } | null>(null);
  const skipClick = useRef(false);
  // The dropped marker stays where it was released until saving finishes.
  useEffect(() => { if (!disabled) { setDrag(null); } }, [disabled]);

  function spot(clientX: number, clientY: number) {
    const g = grab.current!;
    return pointToPosition(clientX + g.dx, clientY + g.dy, placementRect(planRef.current!));
  }
  function dragStart(e: React.PointerEvent<HTMLButtonElement>, id: string) {
    skipClick.current = false;
    if (disabled || placingId || e.button !== 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    grab.current = { id, fromX: e.clientX, fromY: e.clientY, dx: r.left + r.width / 2 - e.clientX, dy: r.top + r.height / 2 - e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function dragMove(e: React.PointerEvent) {
    const g = grab.current;
    if (!g || (!g.moved && Math.hypot(e.clientX - g.fromX, e.clientY - g.fromY) < 5)) return;
    if (!g.moved) { g.moved = true; onSelect(g.id); }
    const pos = spot(e.clientX, e.clientY);
    if (!pos) return;
    setDrag({ id: g.id, ...pos });
    setPreview({ ...pos, issue: placementIssue(pos, floor ?? "1", collisionWorkspaces, g.id) });
  }
  function dragEnd(e: React.PointerEvent) {
    const g = grab.current;
    if (!g?.moved) { grab.current = null; return; }
    const pos = spot(e.clientX, e.clientY);
    grab.current = null;
    skipClick.current = true;
    setPreview(null);
    if (!pos || placementIssue(pos, floor ?? "1", collisionWorkspaces, g.id)) setDrag(null);
    else setDrag({ id: g.id, ...pos });
    if (pos) onPlace(g.id, pos);
  }
  function dragCancel() {
    grab.current = null;
    setDrag(null);
    setPreview(null);
  }

  return (
    <div className="ws-map-wrap">
      {placing && (
        <p className="notice ws-map-hint" role="status">
          Click on the plan to place “{placing.name}”.
        </p>
      )}
      <div
        ref={planRef}
        onMouseMove={(e) => {
          if (!placingId || !planRef.current) return;
          const pos = pointToPosition(
            e.clientX,
            e.clientY,
            planRef.current.getBoundingClientRect(),
          );
          if (pos)
            setPreview({
              ...pos,
              issue: placementIssue(
                pos,
                floor ?? "1",
                collisionWorkspaces,
                placingId,
              ),
            });
        }}
        onMouseLeave={() => setPreview(null)}
        className={`ws-map ${placing ? "ws-map-placing" : ""}`}
        role="group"
        aria-label="Workspace map"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest(".ws-marker")) return;
          place(e.clientX, e.clientY);
        }}
      >
        <FloorPlanBackdrop floor={floor} />
        {preview && (placingId || drag) && (
          <div
            className={
              "ws-placement-preview" + (preview.issue ? " invalid" : "")
            }
            style={{ left: `${preview.x * 100}%`, top: `${preview.y * 100}%` }}
            aria-hidden="true"
          />
        )}
        {placed.length === 0 && !placing && (
          <p className="ws-map-empty">
            No workspaces are placed on this floor yet. Pick one from “Not on
            the map” and place it here.
          </p>
        )}
        {placed.map((w) => {
          const p = drag?.id === w.id ? drag : w.mapPosition!;
          return (
            <button
              key={w.id}
              type="button"
              className={`ws-marker ws-marker-${w.status.toLowerCase()} ${w.id === selectedId ? "selected" : ""} ${drag?.id === w.id ? "dragging" : ""}`}
              style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
              aria-pressed={w.id === selectedId}
              aria-label={`${w.name}, ${statusLabel(w.status)}`}
              title={`${w.name} — ${statusLabel(w.status)}`}
              onPointerDown={(e) => dragStart(e, w.id)}
              onPointerMove={dragMove}
              onPointerUp={dragEnd}
              onPointerCancel={dragCancel}
              onClick={(e) => {
                e.stopPropagation();
                if (skipClick.current) { skipClick.current = false; return; }
                if (placingId) place(e.clientX, e.clientY);
                else onSelect(w.id);
              }}
            >
              <span className="ws-marker-label">{w.name}</span>
            </button>
          );
        })}
      </div>
      {(placingId || drag) && preview?.issue && (
        <p className="form-error" role="status">
          {preview.issue}
        </p>
      )}
      <ul className="ws-legend" aria-label="Legend">
        <li>
          <span className="dot dot-available" />
          Free
        </li>
        <li>
          <span className="dot dot-occupied" />
          Occupied
        </li>
        <li>
          <span className="dot dot-unavailable" />
          Unavailable
        </li>
      </ul>
    </div>
  );
}
