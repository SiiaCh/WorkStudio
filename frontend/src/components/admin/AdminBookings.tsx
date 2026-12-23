import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, XCircle } from "lucide-react";
import type { Tariff, Workspace } from "../../types";
import {
  BOOKING_STATUS_LABEL,
  adminError,
  cancelAdminBooking,
  createAdminBooking,
  editAdminBooking,
  listAdminBookings,
  listClients,
  money,
  type AdminBooking,
  type BookingStatus,
  type ClientProfile,
} from "../../services/adminOps";
import { facilityNow } from "../../services/facility";

type Form = {
  id?: string;
  version?: number;
  userId: string;
  workspaceId: string;
  tariffId: string;
  date: string;
  startTime: string;
  endTime: string;
};
const PAGE_SIZE = 15;

export default function AdminBookings({
  workspaces,
  tariffs,
  notify,
}: {
  workspaces: Workspace[];
  tariffs: Tariff[];
  notify: (m: string) => void;
}) {
  const [list, setList] = useState<AdminBooking[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<BookingStatus | "">("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const r = await listAdminBookings({
        page,
        pageSize: PAGE_SIZE,
        status: status || undefined,
        workspaceId: workspaceId || undefined,
        fromDate: fromDate || undefined,
      });
      setList(r.bookings);
      setTotal(r.total);
    } catch (e) {
      setError(adminError(e));
    } finally {
      setLoading(false);
    }
  }, [page, status, workspaceId, fromDate]);
  
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    listClients({ pageSize: 100, accountStatus: "ACTIVE" })
      .then((r) => setClients(r.clients))
      .catch(() => {});
  }, []);

  const openNew = () =>
    setForm({
      userId: clients[0]?.id ?? "",
      workspaceId: workspaces[0]?.id ?? "",
      tariffId: tariffs[0]?.id ?? "",
      date: facilityNow().date,
      startTime: "10:00",
      endTime: "11:00",
    });

  const openEdit = (b: AdminBooking) =>
    setForm({
      id: b.id,
      version: b.version,
      userId: b.client?.id ?? "",
      workspaceId: b.workspaceId,
      tariffId: "",
      date: b.date,
      startTime: b.startTime,
      endTime: b.endTime,
    });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    setError("");
    try {
      if (form.id)
        await editAdminBooking(form.id, {
          workspaceId: form.workspaceId,
          date: form.date,
          startTime: form.startTime,
          endTime: form.endTime,
          version: form.version!,
        });
      else await createAdminBooking(form);
      notify(form.id ? "Booking updated." : "Booking created.");
      setForm(null);
      await load();
    } catch (err) {
      setError(adminError(err));
      if ((err as { code?: string }).code === "VERSION_CONFLICT") {
        setForm(null);
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  async function cancel(b: AdminBooking) {
    if (
      !confirm(
        `Cancel booking for ${b.client?.name ?? "client"} (${b.workspaceName}, ${b.date} ${b.startTime}–${b.endTime})?`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await cancelAdminBooking(b.id, b.version);
      notify("Booking cancelled.");
      await load();
    } catch (err) {
      setError(adminError(err));
      await load();
    } finally {
      setBusy(false);
    }
  }
  const set = (patch: Partial<Form>) => setForm((f) => f && { ...f, ...patch });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const editable = (b: AdminBooking) =>
    b.status === "PENDING_PAYMENT" || b.status === "CONFIRMED";

  return (
    <>
      <div className="section-heading">
        <span className="muted">{total} bookings</span>
        <button
          className="button primary"
          onClick={openNew}
          disabled={!clients.length}
        >
          <Plus size={16} />
          Create booking
        </button>
      </div>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <div className="toolbar admin-filters">
        <label className="filter-box">
          <select
            aria-label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as BookingStatus | "");
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {Object.entries(BOOKING_STATUS_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="filter-box">
          <select
            aria-label="Workspace"
            value={workspaceId}
            onChange={(e) => {
              setWorkspaceId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All workspaces</option>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <label className="filter-box">
          From{" "}
          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>

      {form && (
        <form className="edit-form" onSubmit={submit}>
          <h3>{form.id ? "Edit booking" : "New booking"}</h3>
          <div className="form-grid">
            {!form.id && (
              <label>
                Client
                <select
                  required
                  value={form.userId}
                  onChange={(e) => set({ userId: e.target.value })}
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.email}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Workspace
              <select
                required
                value={form.workspaceId}
                onChange={(e) => set({ workspaceId: e.target.value })}
              >
                {workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            {!form.id && (
              <label>
                Tariff
                <select
                  required
                  value={form.tariffId}
                  onChange={(e) => set({ tariffId: e.target.value })}
                >
                  {tariffs.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · ₴{t.price}/h
                    </option>
                  ))}
                </select>
              </label>
            )}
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
              From
              <input
                type="time"
                required
                step={900}
                value={form.startTime}
                onChange={(e) => set({ startTime: e.target.value })}
              />
            </label>
            <label>
              To
              <input
                type="time"
                required
                step={900}
                value={form.endTime}
                onChange={(e) => set({ endTime: e.target.value })}
              />
            </label>
          </div>
          <p className="notice">
            Duration must be a whole number of hours. Price is calculated by the
            server from the tariff.
          </p>
          <div className="form-actions">
            <button className="button primary" type="submit" disabled={busy}>
              {form.id ? "Save changes" : "Create booking"}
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

      {loading ? (
        <p className="notice">Loading bookings…</p>
      ) : !list.length ? (
        <div className="empty-state">
          <h3>No bookings found</h3>
          <p className="muted">Try changing the filters.</p>
        </div>
      ) : (
        <div className="admin-list">
          {list.map((b) => (
            <div className="admin-row" key={b.id}>
              <div>
                <strong>{b.workspaceName}</strong>
                <p>
                  {b.date} · {b.startTime}–{b.endTime} ·{" "}
                  {b.client ? `${b.client.name} (${b.client.email})` : "—"}
                </p>
                <p>
                  {money(b.amount, b.currency)} · {b.tariffName}
                  {b.paymentStatus
                    ? ` · payment ${b.paymentStatus.toLowerCase()}`
                    : ""}
                </p>
              </div>
              <span className={`status booking-${b.status.toLowerCase()}`}>
                {BOOKING_STATUS_LABEL[b.status]}
              </span>
              <div className="row-actions">
                <button
                  aria-label="Edit booking"
                  disabled={!editable(b) || busy}
                  onClick={() => openEdit(b)}
                >
                  <Pencil size={16} />
                </button>
                <button
                  aria-label="Cancel booking"
                  disabled={!editable(b) || busy}
                  onClick={() => void cancel(b)}
                >
                  <XCircle size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {pages > 1 && (
        <div className="pager">
          <button
            className="button outline"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </button>
          <span>
            Page {page} of {pages}
          </span>
          <button
            className="button outline"
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}
