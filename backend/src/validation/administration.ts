import { z } from "zod";
import { dateSchema, intervalShape, listShape } from "./bookings.js";
import { idSchema, versionSchema } from "./catalog.js";
import { localParts } from "../config/facility.js";

export const periodSchema = z
  .strictObject({ fromDate: dateSchema, toDate: dateSchema })
  .refine(
    (v) =>
      v.fromDate <= v.toDate &&
      new Date(v.toDate).getTime() - new Date(v.fromDate).getTime() <=
        365 * 86400000,
    "Choose an ordered inclusive period of at most 366 days.",
  );

export const directorySchema = z.strictObject({
  page: listShape.page,
  pageSize: listShape.pageSize,
  search: z.string().trim().max(100).optional(),
  accountStatus: z.enum(["ACTIVE", "BLOCKED"]).optional(),
});

export const clientStatusSchema = z.strictObject({
  accountStatus: z.enum(["ACTIVE", "BLOCKED"]),
  version: versionSchema,
  confirm: z.boolean().default(false),
});

export const roomSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
});

export const roomBookingSchema = z.strictObject({
  roomId: idSchema,
  ...intervalShape,
  startUtcOffset: z
    .string()
    .regex(/^[+-](?:0[0-9]|1[0-4]):[0-5][0-9]$/)
    .optional(),
  endUtcOffset: z
    .string()
    .regex(/^[+-](?:0[0-9]|1[0-4]):[0-5][0-9]$/)
    .optional(),
  organizer: z.string().trim().min(1).max(100),
  topic: z.string().trim().min(1).max(200),
  confirm: z.literal(true),
});

export const roomEditSchema = roomBookingSchema.extend({
  version: versionSchema,
});

export const scheduleSchema = z
  .strictObject({
    date: dateSchema.optional(),
    fromDate: dateSchema.optional(),
    toDate: dateSchema.optional(),
  })
  .refine(
    (v) => !v.date || (!v.fromDate && !v.toDate),
    "Use date or fromDate/toDate.",
  )
  .transform((v) => {
    const fromDate = v.date ?? v.fromDate ?? localParts(new Date()).date;
    return { fromDate, toDate: v.date ?? v.toDate ?? fromDate };
  })
  .pipe(periodSchema);

export const paginationSchema = z.strictObject({
  page: listShape.page,
  pageSize: listShape.pageSize,
});