import type { Prisma } from "../generated/prisma/client.js";
import { AppError } from "../utils/errors.js";
export function bookingHours(interval: { startsAt: Date; endsAt: Date }) {
  const hours =
    (interval.endsAt.getTime() - interval.startsAt.getTime()) / 3600000;
  if (!Number.isInteger(hours) || hours < 1)
    throw new AppError(
      400,
      "INVALID_BOOKING_DURATION",
      "Bookings require a positive whole-hour duration.",
    );
  return hours;
}

export function hourlyAmount(
  price: Prisma.Decimal,
  interval: { startsAt: Date; endsAt: Date },
) {
  const amount = price.mul(bookingHours(interval));
  if (amount.gt("9999999999.99"))
    throw new AppError(
      400,
      "BOOKING_AMOUNT_OUT_OF_RANGE",
      "The booking amount exceeds the supported limit.",
    );
  return amount;
}
