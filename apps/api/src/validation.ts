import { z } from "zod";
import { facilityId } from "../../../packages/shared/model";

export const checkIn = z
  .object({
    alias: z.string().trim().min(2).max(40),
    facilityId: z.literal(facilityId),
    departmentId: z.string().min(1).max(24),
    groupSize: z.number().int().min(1).max(5),
    accessible: z.boolean(),
    alternative: z.boolean(),
    travelMinutes: z.number().int().min(0).max(45),
    onSite: z.boolean(),
    privateSession: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export const departmentId = z
  .object({ departmentId: z.string().min(1).max(24) })
  .strict();
export const delay = z
  .object({ minutes: z.number().int().min(1).max(45) })
  .strict();
export const priority = z
  .object({ priority: z.number().int().min(0).max(2) })
  .strict();
export const call = z
  .object({
    doctorId: z.string().max(30).optional(),
    overrideReason: z.string().trim().min(4).max(120).optional(),
  })
  .strict();
export const seating = z.object({ tokenId: z.uuid().optional() }).strict();
export const doctor = z
  .object({
    available: z.boolean().optional(),
    departmentId: z.string().max(24).optional(),
  })
  .strict();
export const seat = z
  .object({
    blocked: z.boolean().optional(),
    accessible: z.boolean().optional(),
  })
  .strict();
export const presence = z
  .object({ presence: z.enum(["outdoor", "indoor", "remote", "unreported"]) })
  .strict();
const hours = z
  .object({
    start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  })
  .strict();
export const winter = z
  .object({
    winter: z.enum(["auto", "on", "off"]).optional(),
    threshold: z.number().min(-20).max(30).optional(),
    buffer: z.number().int().min(1).max(30).optional(),
    winterBuffer: z.number().int().min(1).max(30).optional(),
  })
  .strict();
export const admin = winter
  .extend({
    name: z.string().trim().min(3).max(80).optional(),
    hours: hours.optional(),
    retentionDays: z.number().int().min(1).max(30).optional(),
    reservationMinutes: z.number().int().min(1).max(30).optional(),
    recallMinutes: z.number().int().min(1).max(30).optional(),
    reminders: z.boolean().optional(),
    department: z
      .object({
        id: z.string(),
        defaultMinutes: z.number().int().min(2).max(90),
      })
      .strict()
      .optional(),
    zone: z
      .object({
        id: z.string().regex(/^[a-z0-9-]{1,20}$/),
        name: z.string().trim().min(2).max(45),
        location: z.string().trim().min(2).max(60),
      })
      .strict()
      .optional(),
    newSeat: z
      .object({
        id: z.string().regex(/^[A-Z0-9-]{1,12}$/),
        zoneId: z.string(),
        accessible: z.boolean(),
      })
      .strict()
      .optional(),
  })
  .strict();
