import { NavLink } from "react-router-dom";
import {
  Armchair,
  CalendarDays,
  Users,
  DoorOpen,
  Map,
  WalletCards,
  LogOut,
} from "lucide-react";
import Brand from "./Brand";

import { ADMIN_SECTIONS } from "../services/adminAccess";

const icons = {
  workspaces: Armchair,
  bookings: CalendarDays,
  clients: Users,
  rooms: DoorOpen,
  map: Map,
  tariffs: WalletCards,
};

export default function Sidebar({ onLogout }: { onLogout: () => void }) {
  return (
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Administrator navigation">
        {ADMIN_SECTIONS.map((section) => {
          const Icon = icons[section.id];
          return (
            <NavLink key={section.path} to={section.path}>
              <Icon size={18} />
              {section.title}
            </NavLink>
          );
        })}
      </nav>
      <div className="sidebar-bottom">
        <button type="button" className="sidebar-logout" onClick={onLogout}>
          <LogOut size={18} />
          Sign out
        </button>
      </div>
    </aside>
  );
}
