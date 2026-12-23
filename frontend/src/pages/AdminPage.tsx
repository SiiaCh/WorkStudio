import type { AdminSection } from "../services/adminAccess";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Tariff, Workspace } from "../types";
import WorkspaceMapManager from "../components/map/WorkspaceMapManager";
import AdminBookings from "../components/admin/AdminBookings";
import AdminClients from "../components/admin/AdminClients";
import AdminMeetingRooms from "../components/admin/AdminMeetingRooms";

export default function AdminPage({
  section: tab,
  title,
  workspaces,
  tariffs,
  onSaveWorkspace,
  onDeleteWorkspace,
  onSaveTariff,
  onDeleteTariff,
  tariffsLoading,
  tariffError,
  onReloadWorkspaces,
  notify,
}: {
  section: AdminSection;
  title: string;
  notify: (m: string) => void;
  onReloadWorkspaces: () => Promise<void>;
  tariffsLoading: boolean;
  tariffError: string;
  workspaces: Workspace[];
  tariffs: Tariff[];
  onSaveWorkspace: (w: Workspace) => Promise<void>;
  onDeleteWorkspace: (w: Workspace) => Promise<void>;
  onSaveTariff: (t: Tariff) => Promise<void>;
  onDeleteTariff: (t: Tariff) => Promise<void>;
}) {
  const [editingWorkspace, setEditingWorkspace] = useState<Workspace | null>(
    null,
  );

  const [editingTariff, setEditingTariff] = useState<Tariff | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const newWorkspace = (): Workspace => ({
    id: "",
    version: 1,
    name: "",
    type: "Desk",
    zone: "",
    seats: 1,
    description: "",
    status: "Available",
    features: [],
  });

  const newTariff = (): Tariff => ({ id: "", version: 1, name: "", price: 0 });
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save changes.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="page-header">
        <div>
          <h1>{title}</h1>
        </div>
      </header>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {tariffsLoading && (tab === "tariffs" || tab === "bookings") && (
        <p className="notice" role="status">
          Loading tariffs...
        </p>
      )}
      {tariffError && (tab === "tariffs" || tab === "bookings") && (
        <p className="form-error" role="alert">
          Tariffs could not be loaded: {tariffError}
        </p>
      )}
      {tab === "bookings" ? (
        <AdminBookings
          workspaces={workspaces}
          tariffs={tariffs}
          notify={notify}
        />
      ) : tab === "clients" ? (
        <AdminClients notify={notify} />
      ) : tab === "rooms" ? (
        <AdminMeetingRooms notify={notify} />
      ) : tab === "map" ? (
        <WorkspaceMapManager
          workspaces={workspaces}
          onReload={onReloadWorkspaces}
        />
      ) : tab === "workspaces" ? (
        <>
          <div className="section-heading">
            <button
              className="button primary"
              onClick={() => setEditingWorkspace(newWorkspace())}
            >
              <Plus size={16} />
              Add workspace
            </button>
          </div>
          {editingWorkspace && (
            <form
              className="edit-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await onSaveWorkspace(editingWorkspace);
                  setEditingWorkspace(null);
                });
              }}
            >
              <h3>
                {editingWorkspace.id ? "Edit workspace" : "New workspace"}
              </h3>
              <div className="form-grid">
                <label>
                  Workspace name
                  <input
                    required
                    maxLength={100}
                    value={editingWorkspace.name}
                    onChange={(e) =>
                      setEditingWorkspace({
                        ...editingWorkspace,
                        name: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Type
                  <input
                    required
                    maxLength={100}
                    value={editingWorkspace.type}
                    onChange={(e) =>
                      setEditingWorkspace({
                        ...editingWorkspace,
                        type: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Location
                  <input
                    required
                    maxLength={200}
                    value={editingWorkspace.zone}
                    onChange={(e) =>
                      setEditingWorkspace({
                        ...editingWorkspace,
                        zone: e.target.value,
                      })
                    }
                  />
                </label>
              </div>
              <label>
                Description
                <textarea
                  required
                  maxLength={2000}
                  value={editingWorkspace.description}
                  onChange={(e) =>
                    setEditingWorkspace({
                      ...editingWorkspace,
                      description: e.target.value,
                    })
                  }
                />
              </label>
              <div className="form-actions">
                <button
                  className="button primary"
                  type="submit"
                  disabled={busy}
                >
                  Save workspace
                </button>
                <button
                  className="button outline"
                  type="button"
                  onClick={() => setEditingWorkspace(null)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
          <div className="admin-list">
            {workspaces.map((w) => (
              <div className="admin-row" key={w.id}>
                <div>
                  <strong>{w.name}</strong>
                  <p>
                    {w.type} · {w.zone}
                  </p>
                </div>
                <span className={`status status-${w.status.toLowerCase()}`}>
                  {w.status}
                </span>
                <div className="row-actions">
                  <button
                    aria-label={`Edit ${w.name}`}
                    onClick={() => setEditingWorkspace({ ...w })}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    aria-label={`Delete ${w.name}`}
                    onClick={() => {
                      if (confirm(`Delete ${w.name}?`))
                        void run(() => onDeleteWorkspace(w));
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="section-heading">
            <button
              className="button primary"
              onClick={() => setEditingTariff(newTariff())}
            >
              <Plus size={16} />
              Add tariff
            </button>
          </div>
          {editingTariff && (
            <form
              className="edit-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await onSaveTariff(editingTariff);
                  setEditingTariff(null);
                });
              }}
            >
              <h3>{editingTariff.id ? "Edit tariff" : "New tariff"}</h3>
              <div className="form-grid">
                <label>
                  Tariff name
                  <input
                    required
                    maxLength={100}
                    value={editingTariff.name}
                    onChange={(e) =>
                      setEditingTariff({
                        ...editingTariff,
                        name: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Price (₴)
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={editingTariff.price}
                    onChange={(e) =>
                      setEditingTariff({
                        ...editingTariff,
                        price: Number(e.target.value),
                      })
                    }
                  />
                </label>
              </div>
              <div className="form-actions">
                <button
                  className="button primary"
                  type="submit"
                  disabled={busy}
                >
                  Save tariff
                </button>
                <button
                  className="button outline"
                  type="button"
                  onClick={() => setEditingTariff(null)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
          <div className="admin-list">
            {tariffs.map((t) => (
              <div className="admin-row" key={t.id}>
                <div>
                  <strong>{t.name}</strong>
                  <p>
                    ₴{t.price.toLocaleString("en-US")} UAH per hour · Fixed
                    price per hour
                  </p>
                </div>
                <div className="row-actions">
                  <button
                    aria-label={`Edit ${t.name}`}
                    onClick={() => setEditingTariff({ ...t })}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    aria-label={`Delete ${t.name}`}
                    onClick={() => {
                      if (confirm(`Delete ${t.name}?`))
                        void run(() => onDeleteTariff(t));
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
