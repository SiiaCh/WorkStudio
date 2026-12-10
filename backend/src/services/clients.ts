import { prisma } from "../db/prisma.js";
import { publicUserSelect } from "./users.js";
import { adminMutation, checkVersion, databaseNow } from "./transactions.js";
import { activeWhere } from "./booking-rules.js";
import { AppError } from "../utils/errors.js";
import type { Prisma } from "../generated/prisma/client.js";
export const clientSelect = {
  ...publicUserSelect,
  accountStatus: true,
  accountVersion: true,
} as const;
export async function listClients(input: {
  page: number;
  pageSize: number;
  search?: string;
  accountStatus?: "ACTIVE" | "BLOCKED";
}) {
  const where: Prisma.UserWhereInput = {
    role: "CLIENT",
    accountStatus: input.accountStatus,
    ...(input.search
      ? {
          OR: [
            { name: { contains: input.search, mode: "insensitive" } },
            { email: { contains: input.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  return prisma.$transaction(
    async (tx) => {
      const total = await tx.user.count({ where });
      const clients = await tx.user.findMany({
        where,
        select: clientSelect,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      });
      return { clients, total, page: input.page, pageSize: input.pageSize };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
export async function clientDetails(id: string) {
  return prisma.$transaction(
    async (tx) => {
      const client = await tx.user.findFirst({
        where: { id, role: "CLIENT" },
        select: clientSelect,
      });
      if (!client)
        throw new AppError(404, "CLIENT_NOT_FOUND", "Client not found.");
      const paid = await tx.payment.aggregate({
        where: {
          userId: id,
          status: "SUCCEEDED",
          callbacks: { none: { disposition: "REQUIRES_REVIEW" } },
        },
        _sum: { amount: true },
      });
      return {
        client,
        totalSuccessfullyPaid: paid._sum.amount?.toFixed(2) ?? "0.00",
        currency: "UAH",
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
export async function clientPayments(
  id: string,
  page: number,
  pageSize: number,
) {
  await clientDetails(id);
  return prisma.$transaction(
    async (tx) => {
      const where = { userId: id };
      const total = await tx.payment.count({ where });
      const payments = await tx.payment.findMany({
        where,
        select: {
          id: true,
          bookingId: true,
          amount: true,
          currency: true,
          status: true,
          provider: true,
          createdAt: true,
          completedAt: true,
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return {
        payments: payments.map((p) => ({ ...p, amount: p.amount.toFixed(2) })),
        total,
        page,
        pageSize,
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
export function changeClientStatus(
  actorId: string,
  key: string,
  id: string,
  input: {
    accountStatus: "ACTIVE" | "BLOCKED";
    version: number;
    confirm: boolean;
  },
) {
  return adminMutation(
    actorId,
    key,
    { operation: "client.status", id, input },
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.user.findFirst({
        where: { id, role: "CLIENT" },
        select: clientSelect,
      });
      if (!before)
        throw new AppError(404, "CLIENT_NOT_FOUND", "Client not found.");
      checkVersion(before.accountVersion, input.version);
      const now = await databaseNow(tx);
      const affected = await tx.booking.findMany({
        where: {
          userId: id,
          ...activeWhere(now),
          endsAt: { gt: now },
        },
        select: { id: true, startsAt: true, endsAt: true, status: true },
        orderBy: { startsAt: "asc" },
      });
      if (
        input.accountStatus === "BLOCKED" &&
        before.accountStatus !== "BLOCKED" &&
        affected.length &&
        !input.confirm
      )
        throw new AppError(
          409,
          "CLIENT_HAS_ACTIVE_BOOKINGS",
          "Confirm blocking; existing bookings and payments remain valid.",
          { bookings: affected },
        );
      const client =
        before.accountStatus === input.accountStatus
          ? before
          : await tx.user.update({
              where: { id },
              data: {
                accountStatus: input.accountStatus,
                accountVersion: { increment: 1 },
              },
              select: clientSelect,
            });
      return {
        result: { client },
        action: "CLIENT_STATUS_CHANGED",
        resourceType: "User",
        resourceId: id,
        details: { before, after: client },
      };
    },
  );
}
