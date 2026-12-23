import MeetingDayDialog from "./MeetingDayDialog";
import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import {
  addDays,
  adminError,
  createRoom,
  createRoomBooking,
  editRoomBooking,
  getSchedule,
  listRooms,
  localParts,
  type MeetingRoom,
  type RoomBooking,
  type RoomSchedule,
} from "../../services/adminOps";
import { facilityNow } from "../../services/facility";

type Form = {
  id?: string;
  version?: number;
  date: string;
  startTime: string;
  endTime: string;
  organizer: string;
  topic: string;
};
const range = (a: string, b: string) =>
  localParts(a).time + "\u2013" + localParts(b).time;

export default function AdminMeetingRooms({
  notify,
}: {
  notify: (m: string) => void;
}) {
  const today = facilityNow().date;
  const [dayDate, setDayDate] = useState<string | null>(null);
  const closeDay = useCallback(() => setDayDate(null), []);
  const [rooms, setRooms] = useState<MeetingRoom[]>([]);
  const [roomId, setRoomId] = useState("");
  const [from, setFrom] = useState(today);
  const [schedule, setSchedule] = useState<RoomSchedule | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [newRoom, setNewRoom] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loadRooms = useCallback(async (select?: string) => {
    try {
      const r = await listRooms();
      setRooms(r.rooms);
      setRoomId(
        (cur) =>
          select ??
          (r.rooms.some((x) => x.id === cur) ? cur : (r.rooms[0]?.id ?? "")),
      );
    } catch (e) {
      setError(adminError(e));
    }
  }, []);
  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);
  const loadSchedule = useCallback(async () => {
    if (!roomId) {
      setSchedule(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      setSchedule(await getSchedule(roomId, from, addDays(from, 6)));
    } catch (e) {
      setError(adminError(e));
    } finally {
      setLoading(false);
    }
  }, [roomId, from]);
  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  async function submitRoom(e: React.FormEvent) {
    e.preventDefault();
    if (newRoom === null) return;
    setBusy(true);
    setError("");
    try {
      const r = await createRoom(newRoom.trim());
      notify("Room created.");
      setNewRoom(null);
      await loadRooms(r.room.id);
    } catch (err) {
      setError(
        (err as { code?: string }).code === "ROOM_NAME_TAKEN"
          ? "A room with this name already exists."
          : adminError(err),
      );
    } finally {
      setBusy(false);
    }
  }
  async function submitBooking(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    setError("");
    const body = {
      roomId,
      date: form.date,
      startTime: form.startTime,
      endTime: form.endTime,
      organizer: form.organizer.trim(),
      topic: form.topic.trim(),
    };
    try {
      if (form.id)
        await editRoomBooking(form.id, { ...body, version: form.version! });
      else await createRoomBooking(body);
      notify(form.id ? "Meeting updated." : "Meeting booked.");
      setForm(null);
      await loadSchedule();
    } catch (err) {
      setError(adminError(err));
      if ((err as { code?: string }).code === "VERSION_CONFLICT") {
        setForm(null);
        await loadSchedule();
      }
    } finally {
      setBusy(false);
    }
  }
  const openEdit = (b: RoomBooking) => {
    const s = localParts(b.startsAt),
      en = localParts(b.endsAt);
    setForm({
      id: b.id,
      version: b.version,
      date: s.date,
      startTime: s.time,
      endTime: en.time,
      organizer: b.organizer,
      topic: b.topic,
    });
  };
  const set = (patch: Partial<Form>) => setForm((f) => f && { ...f, ...patch });

  return (
    <>
      <div className="section-heading">
        <div className="form-actions" style={{ margin: 0 }}>
          <button className="button outline" onClick={() => setNewRoom("")}>
            <Plus size={16} />
            Add room
          </button>
          <button
            className="button primary"
            disabled={!roomId}
            onClick={() =>
              setForm({
                date: from,
                startTime: "10:00",
                endTime: "11:00",
                organizer: "",
                topic: "",
              })
            }
          >
            <Plus size={16} />
            Book meeting
          </button>
        </div>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {newRoom !== null && (
        <form className="edit-form" onSubmit={submitRoom}>
          <h3>New meeting room</h3>
          <label>
            Room name
            <input
              required
              maxLength={100}
              value={newRoom}
              onChange={(e) => setNewRoom(e.target.value)}
              autoFocus
            />
          </label>
          <div className="form-actions">
            <button
              className="button primary"
              type="submit"
              disabled={busy || !newRoom.trim()}
            >
              Create room
            </button>
            <button
              className="button outline"
              type="button"
              onClick={() => setNewRoom(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {!rooms.length ? (
        <div className="empty-state">
          <h3>No meeting rooms yet</h3>
          <p className="muted">Add the first room to start scheduling.</p>
        </div>
      ) : (
        <>
          <div className="toolbar meeting-toolbar">
            <label className="filter-box">
              <select
                aria-label="Meeting room"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="button outline"
              onClick={() => setFrom(addDays(from, -7))}
            >
              ← Week
            </button>
            <label className="meeting-date">
              <input
                type="date"
                aria-label="Week starting"
                value={from}
                onChange={(e) => e.target.value && setFrom(e.target.value)}
              />
            </label>
            <button
              className="button outline"
              onClick={() => setFrom(addDays(from, 7))}
            >
              Week →
            </button>
          </div>
          {form && (
            <form className="edit-form" onSubmit={submitBooking}>
              <h3>{form.id ? "Edit meeting" : "New meeting"}</h3>
              <div className="form-grid">
                <label>
                  Date
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => set({ date: e.target.value })}
                  />
                </label>
                <label>
                  Organizer
                  <input
                    required
                    maxLength={100}
                    value={form.organizer}
                    onChange={(e) => set({ organizer: e.target.value })}
                  />
                </label>
                <label>
                  From
                  <input
                    type="time"
                    required
                    value={form.startTime}
                    onChange={(e) => set({ startTime: e.target.value })}
                  />
                </label>
                <label>
                  To
                  <input
                    type="time"
                    required
                    value={form.endTime}
                    onChange={(e) => set({ endTime: e.target.value })}
                  />
                </label>
              </div>
              <label>
                Topic
                <input
                  required
                  maxLength={200}
                  value={form.topic}
                  onChange={(e) => set({ topic: e.target.value })}
                />
              </label>
              <div className="form-actions">
                <button
                  className="button primary"
                  type="submit"
                  disabled={busy}
                >
                  {form.id ? "Save changes" : "Book meeting"}
                </button>
                <button
                  className="button outline"
                  type="button"
                  onClick={() => setForm(null)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
          {loading && <p className="notice">Loading schedule…</p>}
          {schedule && (
            <div className="schedule">
              {schedule.days.map((d) => (
                <div
                  className={`schedule-day${d.date === today ? " is-today" : ""}`}
                  key={d.date}
                  role="button"
                  tabIndex={0}
                  aria-label={"View schedule for " + d.date}
                  onClick={() => setDayDate(d.date)}
                  onKeyDown={(e) => {
                    if (
                      e.target === e.currentTarget &&
                      (e.key === "Enter" || e.key === " ")
                    ) {
                      e.preventDefault();
                      setDayDate(d.date);
                    }
                  }}
                  aria-current={d.date === today ? "date" : undefined}
                >
                  <div className="schedule-day-heading">
                    <h4>
                      {new Intl.DateTimeFormat("en-GB", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        timeZone: "UTC",
                      }).format(new Date(d.date + "T00:00:00Z"))}
                    </h4>
                    {d.date === today && (
                      <span className="schedule-today">Today</span>
                    )}
                  </div>
                  {!d.openingInterval ? (
                    <p className="muted">Closed</p>
                  ) : (
                    <>
                      {[...d.bookings]
                        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
                        .slice(0, 2)
                        .map((b) => (
                          <div className="schedule-item" key={b.id}>
                            <div>
                              <strong>{range(b.startsAt, b.endsAt)}</strong>
                              <span className="meeting-topic">{b.topic}</span>
                              <p>{b.organizer}</p>
                            </div>
                            {Date.parse(b.startsAt) > Date.now() && (
                              <button
                                className="row-actions-btn"
                                aria-label="Edit meeting"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEdit(b);
                                }}
                              >
                                <Pencil size={14} />
                              </button>
                            )}
                          </div>
                        ))}
                      {d.bookings.length > 2 && (
                        <span className="meeting-more">
                          +{d.bookings.length - 2} more bookings
                        </span>
                      )}
                      <div className="meeting-free">
                        <span className="meeting-free-label">
                          {d.availableRanges.length
                            ? "Available"
                            : "Fully booked"}
                        </span>
                        {d.availableRanges.slice(0, 2).map((r) => (
                          <span className="meeting-free-range" key={r.startsAt}>
                            {range(r.startsAt, r.endsAt)}
                          </span>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {dayDate && schedule?.days.find((d) => d.date === dayDate) && (
        <MeetingDayDialog
          key={roomId + dayDate}
          day={schedule.days.find((d) => d.date === dayDate)!}
          onClose={closeDay}
          onEdit={(b) => {
            closeDay();
            openEdit(b);
          }}
        />
      )}
    </>
  );
}
