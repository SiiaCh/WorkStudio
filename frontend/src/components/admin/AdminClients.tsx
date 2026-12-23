import { useCallback, useEffect, useState } from "react";
import { Search } from "lucide-react";
import {
  adminError,
  getClient,
  getStatistics,
  listClientBookings,
  listClients,
  money,
  setClientStatus,
  addDays,
  BOOKING_STATUS_LABEL,
  type AdminBooking,
  type ClientProfile,
  type Statistics,
} from "../../services/adminOps";
import { facilityNow } from "../../services/facility";

const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Kyiv",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));

function StatsPanel() {
  const today = facilityNow().date;
  const [from, setFrom] = useState(addDays(today, -29));
  const [to, setTo] = useState(today);
  const [stats, setStats] = useState<Statistics | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    if (!from || !to) return;
    setLoading(true);
    setError("");
    try {
      setStats(await getStatistics(from, to));
    } catch (e) {
      setStats(null);
      setError(adminError(e));
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const tile = (label: string, value: string, hint?: string) => (
    <div className="stat-tile" key={label}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </div>
  );
  
  return (
    <section className="edit-form stats-panel">
      <div className="section-heading">
        <h3>Coworking usage statistics</h3>
        <div className="stats-period">
          <label>
            From
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            To
            <input
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
        </div>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {loading && <p className="notice">Loading statistics…</p>}
      {stats && !loading && (
        <>
          <div className="stat-grid">
            {tile("Occupancy", `${stats.occupancyRate}%`)}
            {tile("Revenue", money(stats.revenue, stats.currency))}
            {tile(
              "Bookings",
              String(stats.totalBookings),
              "confirmed + completed",
            )}
            {tile("Active clients", String(stats.activeClients))}
            {tile("Booked hours", (stats.bookedMinutes / 60).toFixed(1))}
            {tile(
              "Peak hours",
              stats.peakHours.length
                ? stats.peakHours.map((h) => h.hour).join(", ")
                : "—",
            )}
          </div>
          <p className="muted stat-status">
            {(
              Object.keys(
                stats.bookingCountsByStatus,
              ) as (keyof typeof stats.bookingCountsByStatus)[]
            )
              .map(
                (k) =>
                  `${BOOKING_STATUS_LABEL[k]}: ${stats.bookingCountsByStatus[k]}`,
              )
              .join(" · ")}
          </p>
          {stats.message && <p className="notice">{stats.message}</p>}
        </>
      )}
    </section>
  );
}

function ClientDetails({
  id,
  notify,
  onChanged,
}: {
  id: string;
  notify: (m: string) => void;
  onChanged: () => void;
}) {
  const [data, setData] = useState<{
    client: ClientProfile;
    totalSuccessfullyPaid: string;
    currency: string;
  } | null>(null);

  const [bookings, setBookings] = useState<AdminBooking[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setError("");
    try {
      const [d, b] = await Promise.all([getClient(id), listClientBookings(id)]);
      setData(d);
      setBookings(b.bookings);
    } catch (e) {
      setError(adminError(e));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle() {
    if (!data) return;
    const c = data.client;
    const next = c.accountStatus === "ACTIVE" ? "BLOCKED" : "ACTIVE";
    if (!confirm(`${next === "BLOCKED" ? "Block" : "Unblock"} ${c.name}?`))
      return;
    setBusy(true);
    setError("");

    try {
      try {
        await setClientStatus(c, next, false);
      } catch (e) {
        if (
          (e as { code?: string }).code === "CLIENT_HAS_ACTIVE_BOOKINGS" &&
          confirm(
            "This client has active bookings. They stay valid, but no new bookings can be made. Block anyway?",
          )
        )
          await setClientStatus(c, next, true);
        else throw e;
      }
      notify(next === "BLOCKED" ? "Client blocked." : "Client unblocked.");
      await load();
      onChanged();
    } catch (e) {
      setError(adminError(e));
      await load();
    } finally {
      setBusy(false);
    }
  }
  if (error && !data)
    return (
      <p className="form-error" role="alert">
        {error}
      </p>
    );
  if (!data) return <p className="notice">Loading client…</p>;
  const c = data.client;

  return (
    <div className="client-details">
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="client-facts">
        <span>
          Phone<b>{c.phone || "—"}</b>
        </span>
        <span>
          Registered<b>{fmtDate(c.createdAt)}</b>
        </span>
        <span>
          Email<b>{c.emailVerifiedAt ? "verified" : "not verified"}</b>
        </span>
        <span>
          Total paid<b>{money(data.totalSuccessfullyPaid, data.currency)}</b>
        </span>
      </div>
      <h4>Recent bookings</h4>
      {bookings.length ? (
        <div className="client-history-scroll">
          <table className="client-history-table">
            <thead>
              <tr>
                {["Date", "Time", "Workspace", "Price", "Status"].map(
                  (label) => (
                    <th scope="col" key={label}>
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {bookings.map((b) => (
                <tr key={b.id}>
                  <td>{fmtDate(b.date + "T12:00:00Z")}</td>
                  <td className="history-time">
                    {b.startTime}
                    {"\u2013"}
                    {b.endTime}
                  </td>
                  <td>{b.workspaceName}</td>
                  <td className="history-price">
                    {money(b.amount, b.currency)}
                  </td>
                  <td>
                    <span
                      className={`status booking-${b.status.toLowerCase()}`}
                    >
                      {BOOKING_STATUS_LABEL[b.status]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">No bookings yet.</p>
      )}
      <button
        className={`button ${c.accountStatus === "ACTIVE" ? "outline" : "primary"}`}
        disabled={busy}
        onClick={() => void toggle()}
      >
        {c.accountStatus === "ACTIVE" ? "Block client" : "Unblock client"}
      </button>
    </div>
  );
}

export default function AdminClients({
  notify,
}: {
  notify: (m: string) => void;
}) {
  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [accountStatus, setAccountStatus] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const r = await listClients({
        search: query,
        accountStatus: accountStatus || undefined,
        page,
        pageSize: 15,
      });
      setClients(r.clients);
      setTotal(r.total);
    } catch (e) {
      setError(adminError(e));
    } finally {
      setLoading(false);
    }
  }, [query, accountStatus, page]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const pages = Math.max(1, Math.ceil(total / 15));
  return (
    <>
      <StatsPanel />
      <p className="muted">{total} clients</p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="toolbar">
        <label className="search-box">
          <Search size={16} />
          <input
            placeholder="Search by name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label className="filter-box">
          <select
            aria-label="Account status"
            value={accountStatus}
            onChange={(e) => {
              setAccountStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All accounts</option>
            <option value="ACTIVE">Active</option>
            <option value="BLOCKED">Blocked</option>
          </select>
        </label>
      </div>
      {loading ? (
        <p className="notice">Loading clients…</p>
      ) : !clients.length ? (
        <div className="empty-state">
          <h3>No clients found</h3>
        </div>
      ) : (
        <div className="admin-list">
          {clients.map((c) => (
            <div key={c.id}>
              <button
                className="admin-row client-row"
                onClick={() => setOpen(open === c.id ? null : c.id)}
                aria-expanded={open === c.id}
              >
                <div>
                  <strong>{c.name}</strong>
                  <p>{c.email}</p>
                </div>
                <span
                  className={`status ${c.accountStatus === "ACTIVE" ? "status-available" : "status-unavailable"}`}
                >
                  {c.accountStatus === "ACTIVE" ? "Active" : "Blocked"}
                </span>
              </button>
              {open === c.id && (
                <ClientDetails
                  id={c.id}
                  notify={notify}
                  onChanged={() => void load()}
                />
              )}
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
