import { useEffect, useRef } from "react";
import { X, Pencil } from "lucide-react";
import {
  localParts,
  type ScheduleDay,
  type RoomBooking,
} from "../../services/adminOps";

const time = (a: string, b: string) =>
  localParts(a).time + "\u2013" + localParts(b).time;

export default function MeetingDayDialog({
  day,
  onClose,
  onEdit,
}: {
  day: ScheduleDay;
  onClose: () => void;
  onEdit: (booking: RoomBooking) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
      if (e.key === "Tab") {
        const items = ref.current?.querySelectorAll<HTMLElement>(
          'button,[href],input,select,[tabindex="0"]',
        );
        if (!items?.length) return;
        const first = items[0],
          last = items[items.length - 1];
        if (
          e.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === ref.current)
        ) {
          e.preventDefault();
          last.focus();
        } else if (
          !e.shiftKey &&
          (document.activeElement === last ||
            document.activeElement === ref.current)
        ) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handle);
    return () => {
      document.removeEventListener("keydown", handle);
      previous?.focus();
    };
  }, [onClose]);

  return (
    <div
      className="ws-dialog-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="ws-dialog meeting-day-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="meeting-day-title"
        tabIndex={-1}
        ref={ref}
      >
        <div className="section-heading">
          <h2 id="meeting-day-title">
            {new Intl.DateTimeFormat("en-GB", {
              dateStyle: "full",
              timeZone: "UTC",
            }).format(new Date(day.date + "T12:00:00Z"))}
          </h2>
          <button
            className="button outline"
            aria-label="Close day details"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
        <h3>Reservations</h3>
        {[...day.bookings]
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
          .map((b) => (
            <article className="schedule-item" key={b.id}>
              <div>
                <strong>{time(b.startsAt, b.endsAt)}</strong>
                <span className="meeting-topic">{b.topic}</span>
                <p>{b.organizer}</p>
              </div>
              {Date.parse(b.startsAt) > Date.now() && (
                <button
                  className="button outline"
                  aria-label={"Edit " + b.topic}
                  onClick={() => onEdit(b)}
                >
                  <Pencil size={14} />
                </button>
              )}
            </article>
          ))}
        {!day.bookings.length && <p className="muted">No reservations.</p>}
        <h3>Available intervals</h3>
        <div className="meeting-free">
          {!day.openingInterval ? (
            <p className="muted">Closed</p>
          ) : day.availableRanges.length ? (
            day.availableRanges.map((r) => (
              <span className="meeting-free-range" key={r.startsAt}>
                {time(r.startsAt, r.endsAt)}
              </span>
            ))
          ) : (
            <p className="muted">Fully booked</p>
          )}
        </div>
      </div>
    </div>
  );
}
