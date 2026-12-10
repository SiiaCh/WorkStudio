import { prisma } from "../db/prisma.js";
import { Prisma } from "../generated/prisma/client.js";
import { adminMutation, checkVersion, databaseNow } from "./transactions.js";
import {
  bookingInterval,
  addDays,
  openingBounds,
  localInstant,
  localParts,
  facility,
} from "../config/facility.js";
import { subtractBookings } from "./available-slots.js";
import { AppError } from "../utils/errors.js";
type Input = {
  roomId: string;
  date: string;
  startTime: string;
  endTime: string;
  organizer: string;
  topic: string;
  confirm: true;
  startUtcOffset?: string;
  endUtcOffset?: string;
};
export const listRooms = async () => ({
  rooms: await prisma.meetingRoom.findMany({
    orderBy: [{ name: "asc" }, { id: "asc" }],
  }),
});
export function createRoom(
  actorId: string,
  key: string,
  input: { name: string },
) {
  return adminMutation(
    actorId,
    key,
    { operation: "room.create", input },
    async (tx) => {
      const room = await tx.meetingRoom.create({ data: input });
      return {
        result: { room },
        action: "ROOM_CREATED",
        resourceType: "MeetingRoom",
        resourceId: room.id,
        details: { room },
      };
    },
  );
}
export async function roomSchedule(
  id: string,
  period: { fromDate: string; toDate: string },
) {
  return prisma.$transaction(
    async (tx) => {
      const room = await tx.meetingRoom.findUnique({ where: { id } });
      if (!room)
        throw new AppError(404, "ROOM_NOT_FOUND", "Meeting room not found.");
      const bookings = await tx.meetingRoomBooking.findMany({
        where: {
          roomId: id,
          startsAt: { lt: localInstant(addDays(period.toDate, 1), "00:00") },
          endsAt: { gt: localInstant(period.fromDate, "00:00") },
        },
        orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      });
      const days = [];
      for (
        let date = period.fromDate;
        date <= period.toDate;
        date = addDays(date, 1)
      ) {
        const bounds = openingBounds(date);
        const from = localInstant(date, "00:00"),
          to = localInstant(addDays(date, 1), "00:00");
        const occupied = bookings.filter(
          (b) => b.startsAt < to && b.endsAt > from,
        );
        days.push({
          date,
          openingInterval: bounds,
          bookings: occupied,
          availableRanges: bounds ? subtractBookings(bounds, occupied) : [],
        });
      }
      return { room, ...period, timeZone: facility.timeZone, days };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
export function saveRoomBooking(
  actorId: string,
  key: string,
  input: Input & { version?: number },
  id?: string,
) {
  return adminMutation(
    actorId,
    key,
    { operation: id ? "roomBooking.edit" : "roomBooking.create", id, input },
    async (tx) => {
      const initial = id
        ? await tx.meetingRoomBooking.findUnique({ where: { id } })
        : null;
      if (id && !initial)
        throw new AppError(
          404,
          "ROOM_BOOKING_NOT_FOUND",
          "Meeting booking not found.",
        );
      const ids = [
        ...new Set([input.roomId, ...(initial ? [initial.roomId] : [])]),
      ].sort();
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "MeetingRoom" WHERE id IN (${Prisma.join(ids.map((x) => Prisma.sql`${x}::uuid`))}) ORDER BY id FOR UPDATE`,
      );
      const room = await tx.meetingRoom.findUnique({
        where: { id: input.roomId },
      });
      if (!room)
        throw new AppError(404, "ROOM_NOT_FOUND", "Meeting room not found.");
      if (id) {
        const current = await tx.meetingRoomBooking.findUniqueOrThrow({
          where: { id },
        });
        checkVersion(current.version, input.version!);
        if (current.roomId !== initial!.roomId)
          throw new AppError(
            409,
            "BOOKING_CHANGED",
            "Refresh the meeting booking.",
          );
      }
      const interval = bookingInterval(input);
      if (interval.startsAt < (await databaseNow(tx)))
        throw new AppError(
          400,
          "BOOKING_IN_PAST",
          "Choose a future meeting interval.",
        );
      if (
        await tx.meetingRoomBooking.findFirst({
          where: {
            roomId: input.roomId,
            ...(id ? { id: { not: id } } : {}),
            startsAt: { lt: interval.endsAt },
            endsAt: { gt: interval.startsAt },
          },
        })
      )
        throw new AppError(
          409,
          "ROOM_BOOKING_CONFLICT",
          "Meeting room busy at selected time.",
        );
      const data = {
        roomId: input.roomId,
        organizer: input.organizer,
        topic: input.topic,
        ...interval,
      };
      const booking = id
        ? await tx.meetingRoomBooking.update({
            where: { id },
            data: { ...data, version: { increment: 1 } },
          })
        : await tx.meetingRoomBooking.create({ data });
      return {
        result: { booking },
        action: id ? "ROOM_BOOKING_UPDATED" : "ROOM_BOOKING_CREATED",
        resourceType: "MeetingRoomBooking",
        resourceId: booking.id,
        details: { before: initial, after: booking },
      };
    },
  );
}
