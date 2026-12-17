import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import {
  active,
  minute,
  publicToken,
  queued,
  winterMode,
  withinHours,
  type Actor,
  type CheckIn,
  type State,
  type Token,
  type ZoneState,
} from "../../../packages/shared/model";
import {
  canCall,
  compareQueue,
  findSeats,
  schedule,
  seatingOrder,
} from "../../../packages/optimization-engine/engine";
import { ApiError, conflict, enforce } from "./errors";
import type { Repository } from "./repository";

export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const safeEqual = (one: string, two: string) =>
  one.length === two.length &&
  timingSafeEqual(Buffer.from(one), Buffer.from(two));
export function patient(state: State, id: string, secret?: string) {
  const token = state.tokens.find((t) => t.id === id);
  enforce(
    token && secret && safeEqual(token.secretHash, hash(secret)),
    404,
    "patient_session",
    "Patient session was not found.",
  );
  return token;
}
export function tokenById(state: State, id: string) {
  const token = state.tokens.find((t) => t.id === id);
  enforce(token, 404, "not_found", "Token was not found.");
  return token;
}
export function notice(
  token: Token,
  type: string,
  message: string,
  now: number,
  key = String(now),
) {
  const id = hash(token.id + ":" + type + ":" + key).slice(0, 24);
  if (token.notices.some((n) => n.id === id)) return;
  token.notices.unshift({ id, type, message, at: now });
  token.notices = token.notices.slice(0, 35);
}
export function presence(token: Token, next: ZoneState, now: number) {
  if (token.presence === next) return;
  if (token.presence === "outdoor")
    token.outdoorMs += Math.max(0, now - token.presenceAt);
  token.presence = next;
  token.presenceAt = now;
}
export function release(
  state: State,
  token: Token,
  now: number,
  message = "Your sheltered seating was released.",
) {
  if (!token.seatIds.length) return;
  state.seats
    .filter((s) => s.tokenId === token.id)
    .forEach((s) => delete s.tokenId);
  token.seatIds = [];
  token.seatConfirmed = false;
  delete token.reservedUntil;
  if (token.presence === "indoor") presence(token, "unreported", now);
  token.unshelteredAt = now;
  notice(token, "seat-released", message, now);
}
export function allocate(state: State, now: number, id?: string) {
  if (id) tokenById(state, id);
  const candidates = seatingOrder(
    state.tokens,
    winterMode(state, now),
    now,
  ).filter((t) => !id || t.id === id);
  for (const token of candidates) {
    const ids = findSeats(state.seats, token);
    if (!ids.length) continue;
    state.seats
      .filter((s) => ids.includes(s.id))
      .forEach((s) => {
        s.tokenId = token.id;
      });
    token.seatIds = ids;
    token.reservedUntil = now + state.facility.reservationMinutes * minute;
    notice(
      token,
      "seat-assigned",
      "Sheltered seats " +
        ids.join(", ") +
        " are reserved. Confirm before the reservation expires.",
      now,
    );
    return publicToken(token);
  }
  throw new ApiError(
    409,
    "capacity",
    "No matching seats are available for an eligible group.",
  );
}
export function checkIn(
  state: State,
  request: CheckIn & { privateSession: string },
  now: number,
  idempotency: string,
) {
  const { privateSession, ...fields } = request;
  const id = hash(
    "warmwait:checkin:" +
      state.facility.id +
      ":" +
      idempotency +
      ":" +
      privateSession,
  );
  const tokenId = [
    id.slice(0, 8),
    id.slice(8, 12),
    "4" + id.slice(13, 16),
    "a" + id.slice(17, 20),
    id.slice(20, 32),
  ].join("-");
  const fingerprint = hash(JSON.stringify(fields));
  const existing = state.tokens.find((t) => t.id === tokenId);
  if (existing) {
    conflict(
      existing.fingerprint === fingerprint,
      "This check-in key was already used with different details.",
    );
    return existing;
  }
  const department = state.departments.find(
    (d) => d.id === fields.departmentId,
  );
  enforce(department, 404, "not_found", "Department is unavailable.");
  conflict(
    department.open && withinHours(state.facility, now),
    "This department queue is closed.",
  );
  enforce(
    state.tokens.length < 250 && state.tokens.filter(active).length < 48,
    503,
    "demo_capacity",
    "The demo facility is at capacity. Try again after a consultation completes or old records expire.",
  );
  state.seq++;
  const token: Token = {
    ...fields,
    id: tokenId,
    displayToken:
      "OPD-" + department.code + "-" + String(state.seq).padStart(3, "0"),
    secretHash: hash(privateSession),
    fingerprint,
    status: "waiting",
    priority: 0,
    created: now,
    seatIds: [],
    seatConfirmed: false,
    prediction: { ahead: 0 },
    notices: [],
    presence: !fields.onSite && fields.alternative ? "remote" : "unreported",
    presenceAt: now,
    outdoorMs: 0,
    ...(fields.onSite ? { unshelteredAt: now } : {}),
  };
  state.tokens.push(token);
  notice(
    token,
    "created",
    "You joined the " + department.name + " queue.",
    now,
    "initial",
  );
  return token;
}
export function changeToken(
  state: State,
  token: Token,
  action: string,
  now: number,
  options: {
    minutes?: number;
    doctorId?: string;
    priority?: number;
    overrideReason?: string;
    presence?: ZoneState;
    enabled?: boolean;
  } = {},
) {
  const status = token.status;
  const doctor = () => state.doctors.find((d) => d.id === token.doctorId);
  switch (action) {
    case "arrive":
    case "ready":
      conflict(queued(token), "Arrival and readiness apply to waiting tokens.");
      token.onSite = true;
      if (token.presence === "remote") presence(token, "unreported", now);
      token.unshelteredAt ??= now;
      if (action === "ready") {
        token.status = "ready";
        token.readyAt ??= now;
        delete token.delayedUntil;
      } else if (token.status === "delayed") {
        token.status = "waiting";
        delete token.delayedUntil;
      }
      break;
    case "delay":
    case "reschedule": {
      conflict(
        queued(token) || status === "called",
        "This token cannot be delayed or rescheduled.",
      );
      const current = doctor();
      if (current?.current === token.id) delete current.current;
      delete token.doctorId;
      delete token.calledAt;
      token.status = "delayed";
      token.delayedUntil = now + (options.minutes ?? 5) * minute;
      notice(
        token,
        "delayed",
        "Your consultation queue will resume after the reported delay.",
        now,
      );
      break;
    }
    case "call": {
      conflict(
        canCall(token, now) || (queued(token) && options.overrideReason),
        "Patient must have arrived or staff must record an operational override.",
      );
      const department = state.departments.find(
        (d) => d.id === token.departmentId,
      );
      conflict(
        department?.open && withinHours(state.facility, now),
        "This department queue is closed.",
      );
      const next = state.tokens
        .filter((t) => t.departmentId === token.departmentId && canCall(t, now))
        .sort(compareQueue)[0];
      conflict(
        !next || next.id === token.id || !!options.overrideReason,
        "Call the next eligible patient or record the reason for an override.",
      );
      const available = state.doctors.find(
        (d) =>
          d.departmentId === token.departmentId &&
          d.available &&
          !d.current &&
          (!options.doctorId || d.id === options.doctorId),
      );
      enforce(available, 409, "doctor_busy", "No compatible doctor is free.");
      token.status = "called";
      token.calledAt = now;
      token.doctorId = available.id;
      available.current = token.id;
      notice(
        token,
        "called",
        "Please report to reception. " + available.name + " is ready for you.",
        now,
      );
      break;
    }
    case "start":
      conflict(
        status === "called" &&
          doctor()?.current === token.id &&
          doctor()?.available,
        "Call the patient with an available doctor before starting.",
      );
      token.status = "serving";
      token.started = now;
      release(state, token, now);
      presence(token, "unreported", now);
      notice(token, "started", "Your consultation has started.", now);
      break;
    case "complete":
      conflict(
        status === "serving" && doctor()?.current === token.id,
        "Start the consultation before completing it.",
      );
      delete doctor()!.current;
      token.status = "completed";
      token.completed = now;
      token.closedAt = now;
      release(state, token, now);
      presence(token, "unreported", now);
      notice(token, "completed", "Your consultation is complete.", now);
      break;
    case "cancel":
      conflict(
        active(token) && status !== "serving",
        "An active consultation cannot be cancelled.",
      );
      if (doctor()?.current === token.id) delete doctor()!.current;
      token.status = "cancelled";
      token.closedAt = now;
      release(state, token, now);
      presence(token, "unreported", now);
      notice(token, "cancelled", "Your queue token was cancelled.", now);
      break;
    case "confirm":
      conflict(
        queued(token) &&
          token.seatIds.length &&
          (token.seatConfirmed || (token.reservedUntil ?? 0) > now),
        "The seat reservation has expired or is unavailable.",
      );
      if (!token.seatConfirmed) {
        token.seatConfirmed = true;
        token.onSite = true;
        delete token.reservedUntil;
        delete token.unshelteredAt;
        presence(token, "indoor", now);
        notice(
          token,
          "seat-confirmed",
          "Your group is checked into the waiting area.",
          now,
        );
      }
      break;
    case "decline":
    case "release":
      release(state, token, now);
      break;
    case "priority":
      conflict(queued(token), "Priority changes apply to waiting tokens.");
      token.priority = options.priority ?? 0;
      break;
    case "return-override":
      conflict(queued(token), "Return guidance applies to waiting tokens.");
      token.returnOverride = options.enabled;
      break;
    case "presence":
      conflict(queued(token), "Waiting location applies to waiting tokens.");
      conflict(
        options.presence !== "indoor" || token.seatConfirmed,
        "Indoor occupancy requires a confirmed sheltered assignment.",
      );
      conflict(
        options.presence !== "remote" || token.alternative,
        "Remote waiting requires a confirmed sheltered alternative.",
      );
      if (options.presence !== "indoor") release(state, token, now);
      token.onSite =
        options.presence === "outdoor" || options.presence === "indoor";
      if (token.onSite && !token.seatConfirmed) token.unshelteredAt ??= now;
      presence(token, options.presence ?? "unreported", now);
      break;
    default:
      throw new ApiError(404, "not_found", "This operation was not found.");
  }
  return token;
}

export function recalculate(state: State, now: number, reminders = false) {
  for (const token of state.tokens.filter(active)) {
    if (token.reservedUntil && token.reservedUntil <= now)
      release(state, token, now, "Your unconfirmed seat reservation expired.");
    if (
      token.status === "called" &&
      token.calledAt &&
      now - token.calledAt >= state.facility.recallMinutes * minute
    ) {
      changeToken(state, token, "reschedule", now, { minutes: 2 });
      notice(
        token,
        "missed",
        "Your turn was missed. Your queue entry was retained and will become eligible again shortly.",
        now,
      );
    }
    if (token.status === "delayed" && (token.delayedUntil ?? Infinity) <= now) {
      token.status = "waiting";
      delete token.delayedUntil;
    }
  }
  const predictions = schedule(state, now);
  for (const token of state.tokens.filter(active)) {
    const previous = token.prediction;
    const next = predictions.get(token.id) ?? { ahead: 0 };
    token.prediction = next;
    if (token.status === "called" || token.status === "serving") continue;
    const oldStart = previous.window?.start;
    const newStart = next.window?.start;
    if (
      (oldStart && !newStart) ||
      (oldStart && newStart && Math.abs(oldStart - newStart) >= 4 * minute)
    )
      notice(
        token,
        "estimate",
        newStart
          ? "Your estimated consultation window changed. Check queue status for the latest timing."
          : "Your consultation estimate is paused until capacity returns.",
        now,
      );
    const advisedReturn = next.returnWindow ?? previous.returnWindow;
    if (
      reminders &&
      state.facility.reminders &&
      token.alternative &&
      !token.returnOverride &&
      !token.seatIds.length &&
      queued(token) &&
      token.presence === "remote" &&
      next.window &&
      advisedReturn &&
      advisedReturn.start <= now + 3 * minute &&
      advisedReturn.end >= now - 3 * minute
    ) {
      const recentlySent = token.notices.some(
        (n) => n.type === "return" && now - n.at < 10 * minute,
      );
      if (!recentlySent)
        notice(
          token,
          "return",
          "Your suggested return window is approaching. Check the latest timing and head to reception.",
          now,
          String(Math.round(advisedReturn.end / (5 * minute))),
        );
    }
  }
}
export function prune(state: State, now: number) {
  const cutoff = now - state.facility.retentionDays * 1440 * minute;
  const tokens = new Set(
    state.tokens
      .filter((t) => (t.closedAt ?? Infinity) < cutoff)
      .slice(0, 20)
      .map((t) => t.id),
  );
  state.tokens = state.tokens.filter((t) => !tokens.has(t.id));
  const audits = new Set(
    state.audit
      .filter((a) => a.at < cutoff)
      .slice(-10)
      .map((a) => a.id),
  );
  state.audit = state.audit.filter((a) => !audits.has(a.id));
}

export async function transact<T>(
  repo: Repository,
  operation: (state: State, now: number) => T,
  metadata?: { actor: Actor; action: string; target: string },
  tick = false,
) {
  for (let attempt = 0; attempt < 25; attempt++) {
    const before = await repo.load();
    const after = structuredClone(before);
    const now = Date.now();
    const result = operation(after, now);
    recalculate(after, now, tick);
    if (tick) prune(after, now);
    if (metadata) {
      const { actor, action, target } = metadata;
      after.audit.unshift({
        id: randomUUID(),
        actor: actor.id,
        action,
        target,
        at: now,
      });
      after.audit = after.audit.slice(0, 150);
    }
    after.version++;
    after.updated = now;
    if (await repo.commit(before, after)) return { result, state: after };
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(90, 4 * (attempt + 1)) + Math.random() * 18),
    );
  }
  throw new ApiError(
    409,
    "write_conflict",
    "Another operation changed this facility. Please retry.",
  );
}
