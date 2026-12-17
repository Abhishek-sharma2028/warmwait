import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  active,
  facilityId,
  minute,
  publicFacility,
  publicToken,
  queued,
  weatherFresh,
  winterMode,
  withinHours,
  type Actor,
  type State,
} from "../../../packages/shared/model";
import {
  compareQueue,
  serviceEstimate,
} from "../../../packages/optimization-engine/engine";
import {
  scenarioSchema,
  simulate,
} from "../../../packages/simulation-engine/simulation";
import type { Auth } from "./auth";
import { ApiError, conflict, enforce } from "./errors";
import {
  allocate,
  changeToken,
  checkIn,
  notice,
  patient,
  release,
  tokenById,
  transact,
} from "./operations";
import type { Repository } from "./repository";
import * as schema from "./validation";
import { fetchWeather } from "./weather";

interface Request {
  method: string;
  path: string;
  headers: Record<string, string | undefined>;
  body?: string;
}
export interface Response {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}
const loginSchema = z
  .object({ username: z.string().max(100), password: z.string().max(200) })
  .strict();
const reasonSchema = z.object({ enabled: z.boolean() }).strict();
const requestKey = z.string().regex(/^[A-Za-z0-9_-]{16,80}$/);
const counter = (values: number[]) =>
  values.length
    ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10
    : null;

export function dashboard(state: State, now = Date.now()) {
  const live = state.tokens.filter(active);
  const completed = state.tokens.filter((t) => t.completed !== undefined);
  const occupied = state.seats.filter((s) => !s.blocked && s.tokenId).length;
  const available = state.seats.filter((s) => !s.blocked && !s.tokenId).length;
  const overflow = live.filter(
    (t) => t.onSite && queued(t) && !t.alternative && !t.seatIds.length,
  ).length;
  const cold = winterMode(state, now);
  const weatherStatus = weatherFresh(state.weather, now)
    ? "fresh"
    : state.weather
      ? "stale"
      : "unavailable";
  const alerts = [
    ...(overflow > 0 && cold
      ? [
          {
            text: overflow + " waiting group(s) without a shelter assignment",
            level: "warning",
          },
        ]
      : []),
    ...state.departments
      .filter(
        (d) =>
          d.open &&
          !state.doctors.some(
            (doctor) => doctor.departmentId === d.id && doctor.available,
          ),
      )
      .map((d) => ({
        text: "No available doctor · " + d.name,
        level: "warning",
      })),
    ...(weatherStatus !== "fresh"
      ? [
          {
            text:
              "Weather " + weatherStatus + " · manual winter mode is available",
            level: "info",
          },
        ]
      : []),
  ];
  return {
    facility: state.facility,
    updated: state.updated,
    serverTime: now,
    departments: state.departments,
    weather: state.weather,
    weatherStatus,
    winter: cold,
    alerts,
    summary: {
      active: live.length,
      checkedIn: live.filter((t) => t.onSite).length,
      ready: live.filter((t) => t.status === "ready").length,
      remote: live.filter((t) => t.presence === "remote").length,
      indoor: live.filter((t) => t.presence === "indoor").length,
      outdoor: live.filter((t) => t.presence === "outdoor").length,
      overflow,
      available,
      occupied,
      doctors: state.doctors.filter((d) => d.available).length,
      completed: completed.length,
      averageService: counter(
        completed.map((t) => (t.completed! - t.started!) / minute),
      ),
      averageWait: counter(
        completed.map((t) => (t.started! - t.created) / minute),
      ),
      outdoorPersonMinutes: Math.round(
        state.tokens.reduce(
          (sum, t) =>
            sum +
            (t.groupSize *
              (t.outdoorMs +
                (queued(t) && t.presence === "outdoor"
                  ? Math.max(0, now - t.presenceAt)
                  : 0))) /
              minute,
          0,
        ),
      ),
    },
    recent: state.audit.slice(0, 8).map(({ action, at }) => ({ action, at })),
  };
}
export function patientView(state: State, id: string) {
  const token = tokenById(state, id);
  const department = state.departments.find(
    (d) => d.id === token.departmentId,
  )!;
  return {
    token: publicToken(token),
    department,
    facility: publicFacility(state.facility),
    updated: state.updated,
    serverTime: Date.now(),
    winter: winterMode(state, Date.now()),
    doctors: state.doctors
      .filter((d) => d.departmentId === department.id)
      .map(({ id, name, available }) => ({ id, name, available })),
    zone: state.zones.find((z) =>
      state.seats.some(
        (s) => s.zoneId === z.id && token.seatIds.includes(s.id),
      ),
    ),
    queueOpen: department.open && withinHours(state.facility, Date.now()),
  };
}
export function createApi(repo: Repository, auth: Auth, log = false) {
  async function route(request: Request) {
    const { method, path, headers } = request;
    const parts = path.split("/").filter(Boolean);
    const [scope, entity, identity, action, extra] = parts;
    const bearer = headers.authorization?.match(/^Bearer ([^ ]+)$/i)?.[1] ?? "";
    const get = method === "GET";
    const post = method === "POST";
    const patch = method === "PATCH";
    const exact = (...items: string[]) =>
      parts.length === items.length &&
      items.every((item, i) => item === parts[i]);
    const read = () => repo.load();
    const parse = <T>(validator: z.ZodType<T>): T => {
      let value: unknown;
      try {
        value = JSON.parse(request.body || "{}");
      } catch {
        throw new ApiError(400, "invalid_json", "Send a valid JSON request.");
      }
      const result = validator.safeParse(value);
      if (!result.success)
        throw new ApiError(
          400,
          "validation",
          result.error.issues
            .map(
              (issue) =>
                (issue.path.join(".") || "request") + " " + issue.message,
            )
            .join("; "),
        );
      return result.data;
    };
    if (get && exact("health")) {
      await read();
      return { status: "ok", database: repo.kind };
    }
    if (get && exact("facilities")) {
      const state = await read();
      return { facilities: [publicFacility(state.facility)] };
    }
    if (get && exact("facilities", facilityId, "departments")) {
      const state = await read();
      return {
        departments: state.departments.map((d) => ({
          ...d,
          open: d.open && withinHours(state.facility, Date.now()),
        })),
      };
    }
    if (post && exact("simulation", "run"))
      return simulate(parse(scenarioSchema));
    if (post && exact("staff", "login") && auth.login)
      return { token: auth.login(parse(loginSchema)) };
    if (scope === "tokens" && entity) {
      if (
        get &&
        (parts.length === 2 || exact("tokens", entity, "notifications"))
      ) {
        const state = await read();
        const token = patient(state, entity, bearer);
        return identity === "notifications"
          ? { notices: token.notices }
          : patientView(state, entity);
      }
      if (
        post &&
        (parts.length === 3 || parts.length === 4 || parts.length === 5)
      ) {
        const operation = exact(
          "tokens",
          entity,
          "notifications",
          action,
          "ack",
        )
          ? "ack"
          : exact("tokens", entity, "seat", action)
            ? action
            : identity;
        enforce(
          (parts.length === 3 &&
            ["arrive", "ready", "delay", "cancel", "presence"].includes(
              operation,
            )) ||
            (identity === "seat" &&
              parts.length === 4 &&
              ["confirm", "decline", "release"].includes(operation)) ||
            (operation === "ack" && extra === "ack"),
          404,
          "not_found",
          "This operation was not found.",
        );
        const options =
          operation === "delay"
            ? parse(schema.delay)
            : operation === "presence"
              ? parse(schema.presence)
              : {};
        const { state } = await transact(repo, (working, now) => {
          const token = patient(working, entity, bearer);
          if (operation === "ack") {
            const found = token.notices.find((n) => n.id === action);
            enforce(found, 404, "not_found", "Notification was not found.");
            found.ack ??= now;
          } else changeToken(working, token, operation, now, options);
        });
        return patientView(state, entity);
      }
    }

    let actor: Actor | undefined;
    if (scope === "staff" || scope === "admin") {
      actor = await auth.staff(bearer);
      enforce(
        actor.facilityId === facilityId,
        403,
        "facility_scope",
        "This account has no access to this facility.",
      );
      if (scope === "admin")
        enforce(
          actor.role === "admin",
          403,
          "role_scope",
          "Administrator access is required.",
        );
      if (get && exact("staff", "session")) return { actor };
    }
    if (post && (exact("tokens") || exact("staff", "tokens"))) {
      const fields = parse(schema.checkIn);
      const key = requestKey.safeParse(headers["idempotency-key"]);
      enforce(
        key.success,
        400,
        "idempotency_required",
        "Include a valid Idempotency-Key header.",
      );
      const { result, state } = await transact(
        repo,
        (working, now) => checkIn(working, fields, now, key.data),
        actor
          ? { actor, action: "walk-in check-in", target: fields.departmentId }
          : undefined,
      );
      return { id: result.id, ...patientView(state, result.id) };
    }
    if (actor) {
      const staff = actor;
      const mutate = <T>(
        name: string,
        target: string,
        run: (state: State, now: number) => T,
      ) => transact(repo, run, { actor: staff, action: name, target });
      if (get && exact("staff", "dashboard")) return dashboard(await read());
      if (get && exact("staff", "analytics")) {
        const state = await read();
        return {
          ...dashboard(state),
          byDepartment: state.departments.map((d) => ({
            name: d.name,
            waiting: state.tokens.filter(
              (t) => t.departmentId === d.id && queued(t),
            ).length,
            completed: state.tokens.filter(
              (t) => t.departmentId === d.id && t.status === "completed",
            ).length,
          })),
          recentCompletions: state.tokens
            .filter((t) => t.completed != null)
            .sort((a, b) => b.completed! - a.completed!)
            .slice(0, 10)
            .map((t) => ({
              token: t.displayToken,
              wait: Math.round((t.started! - t.created) / minute),
              service: Math.round((t.completed! - t.started!) / minute),
            })),
        };
      }
      if (get && exact("staff", "queue")) {
        const state = await read();
        return {
          tokens: state.tokens
            .filter(active)
            .sort(compareQueue)
            .map(publicToken),
          departments: state.departments,
          updated: state.updated,
        };
      }
      if (get && exact("staff", "doctors")) {
        const state = await read();
        return {
          departments: state.departments,
          doctors: state.doctors.map((d) => ({
            ...d,
            estimate: serviceEstimate(state, d),
            currentToken: state.tokens.find((t) => t.id === d.current)
              ?.displayToken,
          })),
        };
      }
      if (get && exact("staff", "seats")) {
        const state = await read();
        return {
          zones: state.zones,
          seats: state.seats.map((s) => ({
            ...s,
            displayToken: state.tokens.find((t) => t.id === s.tokenId)
              ?.displayToken,
          })),
          updated: state.updated,
        };
      }
      if (get && exact("admin", "settings")) {
        const state = await read();
        return {
          facility: state.facility,
          departments: state.departments,
          zones: state.zones,
        };
      }
      if (get && exact("admin", "audit"))
        return { audit: (await read()).audit };
      if (
        post &&
        scope === "staff" &&
        entity === "queue" &&
        parts.length === 3 &&
        ["open", "close"].includes(identity)
      ) {
        const { departmentId } = parse(schema.departmentId);
        const { state } = await mutate(
          "queue " + identity,
          departmentId,
          (working, now) => {
            const d = working.departments.find(
              (item) => item.id === departmentId,
            );
            enforce(d, 404, "not_found", "Department is unavailable.");
            const next = identity === "open";
            if (d.open === next) return;
            d.open = next;
            for (const t of working.tokens.filter(
              (t) => active(t) && t.departmentId === d.id,
            ))
              notice(
                t,
                "queue-" + identity,
                "The " + d.name + " queue is " + (next ? "open." : "paused."),
                now,
              );
          },
        );
        return { departments: state.departments };
      }
      if (
        post &&
        scope === "staff" &&
        entity === "tokens" &&
        parts.length === 4
      ) {
        enforce(
          [
            "call",
            "start",
            "complete",
            "cancel",
            "priority",
            "reschedule",
            "delay",
            "arrive",
            "ready",
            "presence",
            "return-override",
          ].includes(action),
          404,
          "not_found",
          "This operation was not found.",
        );
        const options =
          action === "call"
            ? parse(schema.call)
            : action === "priority"
              ? parse(schema.priority)
              : action === "delay"
                ? parse(schema.delay)
                : action === "presence"
                  ? parse(schema.presence)
                  : action === "return-override"
                    ? parse(reasonSchema)
                    : {};
        const name =
          action === "call" &&
          "overrideReason" in options &&
          options.overrideReason
            ? "call override: " + options.overrideReason
            : action;
        const { state } = await mutate(name, identity, (working, now) =>
          changeToken(
            working,
            tokenById(working, identity),
            action,
            now,
            options,
          ),
        );
        return patientView(state, identity);
      }
      if (
        patch &&
        scope === "staff" &&
        entity === "doctors" &&
        parts.length === 3
      ) {
        const input = parse(schema.doctor);
        const { result } = await mutate(
          "doctor update",
          identity,
          (working, now) => {
            const doctor = working.doctors.find((d) => d.id === identity);
            enforce(doctor, 404, "not_found", "Doctor was not found.");
            if (
              input.departmentId &&
              input.departmentId !== doctor.departmentId
            ) {
              conflict(
                !doctor.current,
                "Resolve the current consultation before reassigning this doctor.",
              );
              enforce(
                working.departments.some((d) => d.id === input.departmentId),
                404,
                "not_found",
                "Department is unavailable.",
              );
            }
            if (input.available === false && doctor.available) {
              if (doctor.current) {
                const t = tokenById(working, doctor.current);
                if (t.status === "called")
                  changeToken(working, t, "reschedule", now, { minutes: 1 });
              }
              for (const t of working.tokens.filter(
                (t) => queued(t) && t.departmentId === doctor.departmentId,
              ))
                notice(
                  t,
                  "doctor-unavailable",
                  doctor.name +
                    " is temporarily unavailable. Check your updated estimate.",
                  now,
                );
            }
            Object.assign(doctor, input);
            return doctor;
          },
        );
        return { doctor: result };
      }
      if (
        post &&
        scope === "staff" &&
        entity === "seats" &&
        parts.length === 3 &&
        ["allocate", "release"].includes(identity)
      ) {
        const input = parse(schema.seating);
        const { result } = await mutate(
          "seat " + identity,
          input.tokenId ?? "automatic",
          (working, now) => {
            if (identity === "allocate")
              return allocate(working, now, input.tokenId);
            enforce(
              input.tokenId,
              400,
              "validation",
              "Choose a token to release.",
            );
            const token = tokenById(working, input.tokenId);
            release(working, token, now);
            return publicToken(token);
          },
        );
        return { token: result };
      }
      if (
        patch &&
        scope === "staff" &&
        entity === "seats" &&
        parts.length === 3
      ) {
        const input = parse(schema.seat);
        const { result } = await mutate("seat update", identity, (working) => {
          const seat = working.seats.find((s) => s.id === identity);
          enforce(seat, 404, "not_found", "Seat was not found.");
          conflict(
            !seat.tokenId,
            "Release the group before changing this seat.",
          );
          Object.assign(seat, input);
          return seat;
        });
        return { seat: result };
      }
      if (patch && (exact("staff", "settings") || exact("admin", "settings"))) {
        const input: z.infer<typeof schema.admin> =
          scope === "admin" ? parse(schema.admin) : parse(schema.winter);
        const { state } = await mutate(
          "settings update",
          facilityId,
          (working) => {
            if ("department" in input && input.department) {
              const item = working.departments.find(
                (d) => d.id === input.department!.id,
              );
              enforce(item, 404, "not_found", "Department is unavailable.");
              item.defaultMinutes = input.department.defaultMinutes;
            }
            if ("zone" in input && input.zone) {
              const index = working.zones.findIndex(
                (z) => z.id === input.zone!.id,
              );
              enforce(
                index >= 0 || working.zones.length < 20,
                400,
                "validation",
                "The demo supports up to 20 zones.",
              );
              if (index < 0) working.zones.push(input.zone);
              else working.zones[index] = input.zone;
            }
            if ("newSeat" in input && input.newSeat) {
              const seat = input.newSeat;
              enforce(
                working.seats.length < 60 &&
                  working.zones.some((z) => z.id === seat.zoneId),
                400,
                "validation",
                "Choose a valid zone with remaining inventory.",
              );
              conflict(
                !working.seats.some((s) => s.id === seat.id),
                "That seat already exists.",
              );
              working.seats.push({ ...seat, blocked: false });
            }
            const facilityUpdates = Object.fromEntries(
              Object.entries(input).filter(
                ([key]) => !["department", "zone", "newSeat"].includes(key),
              ),
            );
            Object.assign(working.facility, facilityUpdates);
          },
        );
        return dashboard(state);
      }
    }
    throw new ApiError(404, "not_found", "This route was not found.");
  }

  return async function handle(request: Request): Promise<Response> {
    const started = Date.now();
    const requestId = randomUUID();
    let statusCode = 200;
    let body: unknown;
    try {
      enforce(
        (request.body?.length ?? 0) < 16_384,
        413,
        "body_limit",
        "The request is too large.",
      );
      body = await route(request);
      if (
        request.method === "POST" &&
        ["/tokens", "/staff/tokens"].includes(request.path)
      )
        statusCode = 201;
    } catch (error) {
      if (error instanceof ApiError) {
        statusCode = error.status;
        body = {
          error: { code: error.code, message: error.message, requestId },
        };
      } else {
        statusCode = 500;
        body = {
          error: {
            code: "internal_error",
            message: "WarmWait could not complete the request. Try again.",
            requestId,
          },
        };
        if (log)
          console.error(
            JSON.stringify({
              event: "request_failure",
              requestId,
              error: error instanceof Error ? error.name : "Unknown",
            }),
          );
      }
    }
    if (log)
      console.log(
        JSON.stringify({
          event: "request",
          requestId,
          method: request.method,
          route:
            request.path.split("/").filter(Boolean).slice(0, 1)[0] ?? "root",
          statusCode,
          durationMs: Date.now() - started,
        }),
      );
    return {
      statusCode,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "x-request-id": requestId,
      },
      body: JSON.stringify(body),
    };
  };
}

export async function reconcile(repo: Repository) {
  const snapshot = await repo.load();
  const now = Date.now();
  const weatherDue = now - (snapshot.weatherAttempt ?? 0) >= 15 * minute;
  const weather = weatherDue
    ? await fetchWeather(snapshot.facility, now)
    : undefined;
  if (!weatherDue && !snapshot.tokens.some(active) && !snapshot.audit.length)
    return;
  await transact(
    repo,
    (state, at) => {
      if (weatherDue && at - (state.weatherAttempt ?? 0) >= 15 * minute) {
        state.weatherAttempt = at;
        if (weather) state.weather = weather;
      }
    },
    undefined,
    true,
  );
}
