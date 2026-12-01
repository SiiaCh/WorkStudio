import { liqpayAvailable } from "../payments/liqpay.js";
import { env } from "../config/env.js";
import type { Payment, Prisma, Booking, BookingSeries, Workspace, Tariff } from "../generated/prisma/client.js";
import { facility, localParts } from "../config/facility.js";

export function workspaceView(workspace: Workspace & {occupancies?: Array<{id:string;startsAt:Date;endsAt:Date}>}) {
  const { mapX, mapY, deletedAt, occupancies, ...rest } = workspace;
  const now=new Date();
  return { ...rest, status: rest.status !== "UNAVAILABLE" && occupancies?.some(o=>o.startsAt<=now&&o.endsAt>now) ? "OCCUPIED" : rest.status, mapPosition: mapX === null || mapY === null ? null : { x: mapX, y: mapY } };
}
export function tariffView(tariff: Tariff) {
  const { deletedAt, ...rest } = tariff;
  return { ...rest, price: tariff.price.toFixed(2), currency: facility.currency };
}
export const bookingInclude = {
  series: true,
  // Successful results take precedence over review/failed attempts; unresolved attempts stay visible.
  payments: { orderBy: [{ status: "asc" }, { createdAt: "desc" }, { id: "desc" }], take: 1 },
} satisfies Prisma.BookingInclude;

export function bookingView(booking: Booking & { series?: BookingSeries | null; payments?: Payment[] }) {
  const { payments, ...fields } = booking;
  const localStart = localParts(booking.startsAt);
  const localEnd = localParts(booking.endsAt);
  return {
    ...fields, reference: booking.id, amount: booking.amount.toFixed(2), currency: facility.currency,
    date: localStart.date, startTime: localStart.time, endTime: localEnd.time, timeZone: facility.timeZone,
    isRecurring: booking.seriesId !== null, paymentStatus: payments?.[0]?.status ?? null, paymentIntegrationAvailable: env.MOCK_PAYMENTS_ENABLED || liqpayAvailable(),
    paymentProvider: payments?.[0]?.provider ?? (liqpayAvailable() ? "LIQPAY_TEST" : env.MOCK_PAYMENTS_ENABLED ? "MOCK" : null),
  };
}

export const occupancyInclude = { occupancies: { where: { cancelledAt: null }, select: { id:true, startsAt:true, endsAt:true } } } as const;
