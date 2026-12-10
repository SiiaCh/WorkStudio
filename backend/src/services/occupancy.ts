import { prisma } from "../db/prisma.js";
import { bookingInterval } from "../config/facility.js";
import { AppError } from "../utils/errors.js";
import { adminMutation, lockWorkspaces, databaseNow } from "./transactions.js";
import { checkWorkspace } from "./booking-rules.js";

export async function listOccupancy(workspaceId: string) {
  const workspace = await prisma.workspace.findFirst({
    where: { id: workspaceId, deletedAt: null },
    select: { id: true },
  });
  if (!workspace)
    throw new AppError(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
  return {
    occupancies: await prisma.workspaceOccupancy.findMany({
      where: { workspaceId, cancelledAt: null, endsAt: { gt: new Date() } },
      orderBy: { startsAt: "asc" },
    }),
  };
}
export function createOccupancy(
  actorId: string,
  key: string,
  workspaceId: string,
  input: { date: string; startTime: string; endTime: string },
) {
  return adminMutation(
    actorId,
    key,
    { operation: "occupancy.create", workspaceId, input },
    async (tx) => {
      const interval = bookingInterval(input, true);
      if (![input.startTime, input.endTime].every((t) => /:00$|:30$/.test(t)))
        throw new AppError(
          400,
          "INVALID_OCCUPANCY_INTERVAL",
          "Occupancy times must use 30-minute increments.",
        );
      await lockWorkspaces(tx, [workspaceId]);
      const now = await databaseNow(tx);
      if (interval.startsAt < now)
        throw new AppError(
          400,
          "BOOKING_IN_PAST",
          "Choose a future occupancy interval.",
        );
      await checkWorkspace(tx, workspaceId, interval, now);
      const occupancy = await tx.workspaceOccupancy.create({
        data: { workspaceId, ...interval },
      });
      await tx.workspace.update({
        where: { id: workspaceId },
        data: { status: "FREE", version: { increment: 1 } },
      });
      return {
        result: { occupancy },
        action: "OCCUPANCY_CREATED",
        resourceType: "Workspace",
        resourceId: workspaceId,
        details: { occupancy },
      };
    },
  );
}
export function cancelOccupancy(
  actorId: string,
  key: string,
  workspaceId: string,
  id: string,
) {
  return adminMutation(
    actorId,
    key,
    { operation: "occupancy.cancel", workspaceId, id },
    async (tx) => {
      await lockWorkspaces(tx, [workspaceId]);
      const now = await databaseNow(tx);
      const before = await tx.workspaceOccupancy.findFirst({
        where: { id, workspaceId },
      });
      if (!before)
        throw new AppError(404, "OCCUPANCY_NOT_FOUND", "Occupancy not found.");
      const occupancy = before.cancelledAt
        ? before
        : await tx.workspaceOccupancy.update({
            where: { id },
            data: { cancelledAt: now },
          });
      await tx.workspace.update({
        where: { id: workspaceId },
        data: { version: { increment: 1 } },
      });
      return {
        result: { occupancy },
        action: "OCCUPANCY_CANCELLED",
        resourceType: "Workspace",
        resourceId: workspaceId,
        details: { before, occupancy },
      };
    },
  );
}
