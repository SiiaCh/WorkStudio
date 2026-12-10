import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import * as c from "../controllers/administration.js";

export const administrationRouter = Router();

administrationRouter.use(authenticate, requireRole("ADMINISTRATOR"));
administrationRouter.get("/clients", c.directory);
administrationRouter.get("/clients/:id", c.client);
administrationRouter.get("/clients/:id/bookings", c.clientBookings);
administrationRouter.get("/clients/:id/payments", c.clientPayments);
administrationRouter.patch("/clients/:id/status", c.clientStatus);
administrationRouter.get("/statistics", c.metrics);
administrationRouter.get("/meeting-rooms", c.roomList);
administrationRouter.post("/meeting-rooms", c.roomCreate);
administrationRouter.get("/meeting-rooms/:id/schedule", c.schedule);
administrationRouter.post("/meeting-room-bookings", c.meetingCreate);
administrationRouter.patch("/meeting-room-bookings/:id", c.meetingEdit);