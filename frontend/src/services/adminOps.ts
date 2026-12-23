import { apiRequest, idempotencyHeaders } from "./api";

const TZ = "Europe/Kyiv";

export type BookingStatus =
  | "PENDING_PAYMENT"
  | "CONFIRMED"
  | "COMPLETED"
  | "CANCELLED";
export interface ClientProfile {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  emailVerifiedAt: string | null;
  createdAt: string;
  accountStatus: "ACTIVE" | "BLOCKED";
  accountVersion: number;
}
export interface AdminBooking {
  id: string;
  workspaceId: string;
  workspaceName: string;
  tariffName: string;
  date: string;
  startTime: string;
  endTime: string;
  amount: string;
  currency: string;
  status: BookingStatus;
  version: number;
  paymentStatus: string | null;
  client?: { id: string; name: string; email: string };
}
export interface BookingList {
  bookings: AdminBooking[];
  total: number;
  page: number;
  pageSize: number;
}
export interface Statistics {
  fromDate: string;
  toDate: string;
  totalBookings: number;
  bookingCountsByStatus: Record<BookingStatus, number>;
  bookedMinutes: number;
  capacityMinutes: number;
  occupancyRate: number;
  peakOccupancyRate: number;
  peakHours: { hour: string; count: number }[];
  revenue: string;
  currency: string;
  activeClients: number;
  message?: string;
  historicalSchedule?: string;
}
export interface MeetingRoom {
  id: string;
  name: string;
}
export interface RoomBooking {
  id: string;
  roomId: string;
  organizer: string;
  topic: string;
  startsAt: string;
  endsAt: string;
  version: number;
}
export interface ScheduleDay {
  date: string;
  openingInterval: unknown;
  bookings: RoomBooking[];
  availableRanges: { startsAt: string; endsAt: string }[];
}
export interface RoomSchedule {
  room: MeetingRoom;
  fromDate: string;
  toDate: string;
  timeZone: string;
  days: ScheduleDay[];
}

export const money = (amount: string | number, currency = "UAH") =>
  `${Number(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  PENDING_PAYMENT: "Pending payment",
  CONFIRMED: "Confirmed",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

/** Facility-local date (YYYY-MM-DD) and time (HH:mm) of a UTC instant */
export function localParts(iso: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
  };
}
export const addDays = (date: string, n: number) =>
  new Date(Date.parse(date + "T00:00:00Z") + n * 86400000)
    .toISOString()
    .slice(0, 10);

const qs = (params: Record<string, string | number | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? "?" + s : "";
};
const post = <T>(path: string, body: unknown, method = "POST") =>
  apiRequest<T>(path, {
    method,
    headers: idempotencyHeaders(),
    body: JSON.stringify(body),
  });

// Bookings
export const listAdminBookings = (f: {
  fromDate?: string;
  toDate?: string;
  status?: string;
  userId?: string;
  workspaceId?: string;
  page?: number;
  pageSize?: number;
}) => apiRequest<BookingList>("/admin/bookings" + qs(f));
export const createAdminBooking = (b: {
  userId: string;
  workspaceId: string;
  tariffId: string;
  date: string;
  startTime: string;
  endTime: string;
}) =>
  post<{ booking: AdminBooking }>("/admin/bookings", { ...b, confirm: true });
export const editAdminBooking = (
  id: string,
  b: {
    workspaceId: string;
    date: string;
    startTime: string;
    endTime: string;
    version: number;
  },
) =>
  post<{ booking: AdminBooking }>(
    `/admin/bookings/${id}`,
    { ...b, confirm: true },
    "PATCH",
  );
export const cancelAdminBooking = (id: string, version: number) =>
  post<{ booking: AdminBooking }>(`/admin/bookings/${id}/cancel`, {
    version,
    confirm: true,
  });

// Clients and statistics
export const listClients = (f: {
  search?: string;
  accountStatus?: string;
  page?: number;
  pageSize?: number;
}) =>
  apiRequest<{
    clients: ClientProfile[];
    total: number;
    page: number;
    pageSize: number;
  }>("/admin/clients" + qs(f));
export const getClient = (id: string) =>
  apiRequest<{
    client: ClientProfile;
    totalSuccessfullyPaid: string;
    currency: string;
  }>(`/admin/clients/${id}`);
export const listClientBookings = (id: string, page = 1) =>
  apiRequest<BookingList>(
    `/admin/clients/${id}/bookings` + qs({ page, pageSize: 10 }),
  );
export const setClientStatus = (
  c: ClientProfile,
  accountStatus: "ACTIVE" | "BLOCKED",
  confirm: boolean,
) =>
  post<{ client: ClientProfile }>(
    `/admin/clients/${c.id}/status`,
    { accountStatus, version: c.accountVersion, confirm },
    "PATCH",
  );
export const getStatistics = (fromDate: string, toDate: string) =>
  apiRequest<Statistics>("/admin/statistics" + qs({ fromDate, toDate }));

// Meeting rooms
export const listRooms = () =>
  apiRequest<{ rooms: MeetingRoom[] }>("/admin/meeting-rooms");
export const createRoom = (name: string) =>
  post<{ room: MeetingRoom }>("/admin/meeting-rooms", { name });
export const getSchedule = (roomId: string, fromDate: string, toDate: string) =>
  apiRequest<RoomSchedule>(
    `/admin/meeting-rooms/${roomId}/schedule` + qs({ fromDate, toDate }),
  );
export type RoomBookingInput = {
  roomId: string;
  date: string;
  startTime: string;
  endTime: string;
  organizer: string;
  topic: string;
};
export const createRoomBooking = (b: RoomBookingInput) =>
  post<{ booking: RoomBooking }>("/admin/meeting-room-bookings", {
    ...b,
    confirm: true,
  });
export const editRoomBooking = (
  id: string,
  b: RoomBookingInput & { version: number },
) =>
  post<{ booking: RoomBooking }>(
    `/admin/meeting-room-bookings/${id}`,
    { ...b, confirm: true },
    "PATCH",
  );

/** Human-readable message for backend error codes the admin screens can hit */
export function adminError(e: unknown): string {
  const code = (e as { code?: string })?.code;
  const raw = e instanceof Error ? e.message : "Request failed.";
  const map: Record<string, string> = {
    VERSION_CONFLICT:
      "This record was changed by someone else. Data was reloaded — review it and try again.",
    BOOKING_CONFLICT:
      "That time is already taken. Pick another interval or workspace.",
    ROOM_BOOKING_CONFLICT: "The meeting room is already booked for that time.",
    CLIENT_HAS_ACTIVE_BOOKINGS:
      "This client has active bookings. Confirm to block anyway.",
    RESOURCE_BUSY: "The server is busy. Please try again.",
  };
  return (code && map[code]) || raw;
}
