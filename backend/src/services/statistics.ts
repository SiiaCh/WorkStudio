import { prisma } from "../db/prisma.js";
import {
  addDays,
  openingBounds,
  localInstant,
  localParts,
  facility,
} from "../config/facility.js";
import { refreshLifecycle } from "./lifecycle.js";
export async function statistics(period: { fromDate: string; toDate: string }) {
  await refreshLifecycle();
  const from = localInstant(period.fromDate, "00:00"),
    to = localInstant(addDays(period.toDate, 1), "00:00");
  return prisma.$transaction(
    async (tx) => {
      const [all, workspaces, revenue] = await Promise.all([
        tx.booking.findMany({
          where: { startsAt: { gte: from, lt: to } },
          select: {
            id: true,
            userId: true,
            workspaceId: true,
            status: true,
            startsAt: true,
            endsAt: true,
          },
        }),
        tx.workspace.findMany({
          select: { id: true, createdAt: true, deletedAt: true },
        }),
        tx.payment.aggregate({
          where: {
            status: "SUCCEEDED",
            completedAt: { gte: from, lt: to },
            callbacks: { none: { disposition: "REQUIRES_REVIEW" } },
          },
          _sum: { amount: true },
        }),
      ]);
      const qualifying = all.filter(
        (b) => b.status === "CONFIRMED" || b.status === "COMPLETED",
      );
      const statusCounts = {
        PENDING_PAYMENT: 0,
        CONFIRMED: 0,
        COMPLETED: 0,
        CANCELLED: 0,
      };
      for (const b of all) statusCounts[b.status]++;
      let capacityMinutes = 0,
        bookedMinutes = 0;
      const hours = Array.from({ length: 24 }, (_, hour) => ({
        hour: String(hour).padStart(2, "0") + ":00",
        count: 0,
      }));
      // Peak concurrency spans the complete reporting period, even if today's
      // opening schedule differs from the schedule used for old bookings.
      const points = new Set(
        qualifying.flatMap((b) => [b.startsAt.getTime(), b.endsAt.getTime()]),
      );
      for (const workspace of workspaces) {
        for (const instant of [workspace.createdAt, workspace.deletedAt]) {
          if (instant && instant >= from && instant < to)
            points.add(instant.getTime());
        }
      }
      const hourlyBookings = Array.from(
        { length: 24 },
        () => new Set<string>(),
      );
      for (
        let date = period.fromDate;
        date <= period.toDate;
        date = addDays(date, 1)
      ) {
        const bounds = openingBounds(date);
        if (!bounds) continue;
        for (const workspace of workspaces) {
          const start = Math.max(
            bounds.startsAt.getTime(),
            workspace.createdAt.getTime(),
          );
          const end = Math.min(
            bounds.endsAt.getTime(),
            workspace.deletedAt?.getTime() ?? Infinity,
          );
          capacityMinutes += Math.max(0, end - start) / 60000;
        }
        const bookings = qualifying.filter(
          (b) => b.startsAt < bounds.endsAt && b.endsAt > bounds.startsAt,
        );
        for (const b of bookings) {
          const start = Math.max(
              b.startsAt.getTime(),
              bounds.startsAt.getTime(),
            ),
            end = Math.min(b.endsAt.getTime(), bounds.endsAt.getTime());
          bookedMinutes += Math.max(0, end - start) / 60000;
        }
        // Iterate UTC hours to handle DST, grouping by facility-local clock hour.
        for (
          let time = bounds.startsAt.getTime();
          time < bounds.endsAt.getTime();
        ) {
          const local = localParts(new Date(time));
          const minute = Number(local.time.slice(3));
          const end = Math.min(
            time + (60 - minute) * 60000,
            bounds.endsAt.getTime(),
          );
          for (const b of bookings.filter(
            (b) => b.startsAt.getTime() < end && b.endsAt.getTime() > time,
          ))
            hourlyBookings[Number(local.time.slice(0, 2))]!.add(b.id);
          time = end;
        }
      }
      let peakOccupancyRate = 0;
      for (const time of points) {
        if (time < from.getTime() || time >= to.getTime()) continue;
        const count = qualifying.filter(
          (b) => b.startsAt.getTime() <= time && b.endsAt.getTime() > time,
        ).length;
        const capacity = workspaces.filter(
          (w) =>
            w.createdAt.getTime() <= time &&
            (!w.deletedAt || w.deletedAt.getTime() > time),
        ).length;
        if (capacity)
          peakOccupancyRate = Math.max(
            peakOccupancyRate,
            (count / capacity) * 100,
          );
      }
      for (let h = 0; h < 24; h++) hours[h]!.count = hourlyBookings[h]!.size;
      const peak = Math.max(0, ...hours.map((h) => h.count));
      return {
        ...period,
        timeZone: facility.timeZone,
        totalBookings: qualifying.length,
        bookingCountsByStatus: statusCounts,
        bookedMinutes,
        capacityMinutes,
        occupancyRate: capacityMinutes
          ? Number(((bookedMinutes / capacityMinutes) * 100).toFixed(2))
          : 0,
        peakOccupancyRate: Number(peakOccupancyRate.toFixed(2)),
        peakHours: peak ? hours.filter((h) => h.count === peak) : [],
        revenue: revenue._sum.amount?.toFixed(2) ?? "0.00",
        currency: "UAH",
        activeClients: new Set(qualifying.map((b) => b.userId)).size,
        message: capacityMinutes
          ? qualifying.length
            ? null
            : "No bookings"
          : "Closed period",
        historicalSchedule: "CURRENT_CONFIGURED_SCHEDULE",
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
