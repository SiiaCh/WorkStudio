export const ADMIN_SECTIONS = [
  { id: "workspaces", path: "/workspaces", title: "Workspaces" },
  { id: "bookings", path: "/bookings", title: "Bookings" },
  { id: "clients", path: "/clients", title: "Clients" },
  { id: "rooms", path: "/meeting-rooms", title: "Meeting rooms" },
  { id: "map", path: "/map", title: "Map" },
  { id: "tariffs", path: "/tariffs", title: "Tariffs" },
] as const;

export type AdminSection = (typeof ADMIN_SECTIONS)[number]["id"];

export function requireAdministrator(user: { role: string }) {
  if (user.role !== "ADMINISTRATOR")
    throw new Error(
      "Access denied. This web application is for administrators only. Please use the Android application for client services.",
    );
}
