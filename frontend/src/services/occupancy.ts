export type Occupancy = {
  id: string;
  startsAt: string;
  endsAt: string;
  cancelledAt?: string | null;
};
export function occupancyState(o: Occupancy, now = Date.now()) {
  return o.cancelledAt || Date.parse(o.endsAt) <= now
    ? "ended"
    : Date.parse(o.startsAt) <= now
      ? "active"
      : "scheduled";
}
export function occupancyLabel(o: Occupancy) {
  const start = new Date(o.startsAt),
    end = new Date(o.endsAt);
  const date = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Kyiv",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(start);
  const clock = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Kyiv",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const minutes = (end.getTime() - start.getTime()) / 60000;
  return {
    date,
    time: clock.format(start) + " - " + clock.format(end),
    duration:
      (minutes >= 60 ? Math.floor(minutes / 60) + "h " : "") +
      (minutes % 60 ? (minutes % 60) + "m" : ""),
  };
}
