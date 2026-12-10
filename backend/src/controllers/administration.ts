import type { RequestHandler } from "express";
import { resourceId, operationKey } from "./catalog.js";
import * as clients from "../services/clients.js";
import * as rooms from "../services/meeting-rooms.js";
import { statistics } from "../services/statistics.js";
import * as schemas from "../validation/administration.js";
import { historySchema } from "../validation/bookings.js";
import { listBookings } from "../services/bookings.js";

export const directory: RequestHandler = async (req, res) => {
  res.json({
    data: await clients.listClients(schemas.directorySchema.parse(req.query)),
  });
};

export const client: RequestHandler = async (req, res) => {
  res.json({ data: await clients.clientDetails(resourceId(req)) });
};

export const clientBookings: RequestHandler = async (req, res) => {
  const id = resourceId(req);
  await clients.clientDetails(id);
  const filters = historySchema.parse(req.query);
  res.json({
    data: await listBookings({
      ...filters,
      fromDate: filters.fromDate ?? "2000-01-01",
      userId: id,
    }),
  });
};

export const clientPayments: RequestHandler = async (req, res) => {
  const p = schemas.paginationSchema.parse(req.query);
  res.json({
    data: await clients.clientPayments(resourceId(req), p.page, p.pageSize),
  });
};

export const clientStatus: RequestHandler = async (req, res) => {
  res.json({
    data: await clients.changeClientStatus(
      req.auth!.userId,
      operationKey(req),
      resourceId(req),
      schemas.clientStatusSchema.parse(req.body),
    ),
  });
};

export const metrics: RequestHandler = async (req, res) => {
  res.json({ data: await statistics(schemas.periodSchema.parse(req.query)) });
};

export const roomList: RequestHandler = async (_req, res) => {
  res.json({ data: await rooms.listRooms() });
};

export const roomCreate: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: await rooms.createRoom(
      req.auth!.userId,
      operationKey(req),
      schemas.roomSchema.parse(req.body),
    ),
  });
};

export const schedule: RequestHandler = async (req, res) => {
  res.json({
    data: await rooms.roomSchedule(
      resourceId(req),
      schemas.scheduleSchema.parse(req.query),
    ),
  });
};

export const meetingCreate: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: await rooms.saveRoomBooking(
      req.auth!.userId,
      operationKey(req),
      schemas.roomBookingSchema.parse(req.body),
    ),
  });
};

export const meetingEdit: RequestHandler = async (req, res) => {
  res.json({
    data: await rooms.saveRoomBooking(
      req.auth!.userId,
      operationKey(req),
      schemas.roomEditSchema.parse(req.body),
      resourceId(req),
    ),
  });
};