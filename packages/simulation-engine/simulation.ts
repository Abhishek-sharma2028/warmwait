import { z } from "zod";
import {
  compareQueue,
  findSeats,
  schedule,
  seatingOrder,
} from "../optimization-engine/engine";
import { initialState, minute, type Seat, type Token } from "../shared/model";

export const scenarioSchema = z
  .object({
    seed: z
      .number()
      .int()
      .min(1)
      .max(2 ** 31 - 1),
    patients: z.number().int().min(6).max(160),
    doctors: z.number().int().min(1).max(6),
    seats: z.number().int().min(0).max(60),
    accessible: z.number().int().min(0).max(60),
    arrival: z.enum(["steady", "surge"]),
    interruption: z.boolean(),
    winter: z.boolean(),
    weatherFailure: z.boolean(),
    alternatives: z.number().min(0).max(100),
    service: z.number().int().min(4).max(25),
    delays: z.number().min(0).max(100),
    noShows: z.number().min(0).max(60),
  })
  .strict()
  .refine((s) => s.accessible <= s.seats, {
    message: "Accessible seats cannot exceed total seats.",
  });
export type Scenario = z.infer<typeof scenarioSchema>;
export const defaultScenario: Scenario = {
  seed: 26017,
  patients: 48,
  doctors: 3,
  seats: 14,
  accessible: 3,
  arrival: "surge",
  interruption: true,
  winter: true,
  weatherFailure: false,
  alternatives: 42,
  service: 10,
  delays: 12,
  noShows: 5,
};
export const scenarios: Record<string, Scenario> = {
  "Ordinary day": {
    ...defaultScenario,
    arrival: "steady",
    interruption: false,
  },
  "Winter surge": defaultScenario,
  "Limited seating": { ...defaultScenario, seats: 5, accessible: 1 },
  "Doctor interruption": {
    ...defaultScenario,
    arrival: "steady",
    doctors: 2,
    interruption: true,
  },
  "Late arrivals": { ...defaultScenario, delays: 45 },
  "Seat contention": {
    ...defaultScenario,
    patients: 65,
    seats: 3,
    accessible: 1,
  },
  "Weather unavailable": { ...defaultScenario, weatherFailure: true },
  "Few alternatives": { ...defaultScenario, alternatives: 8 },
};
type Policy = "Physical queue" | "Virtual queue" | "WarmWait";
interface Visit {
  token: Token;
  arrival: number;
  service: number;
  travel: number;
  delay: number;
  noShow: boolean;
  remote: boolean;
  awayUntil: number;
  missed: boolean;
  outside: number;
  neverSheltered: boolean;
  start?: number;
  estimate?: number;
}
export interface Frame {
  minute: number;
  rooms: ("Serving" | "Available" | "Unavailable")[];
  seats: { id: string; occupied: boolean; accessible: boolean }[];
  waiting: number;
  indoor: number;
  remote: number;
  outdoor: number;
  events: string[];
}
function generator(seed: number) {
  let value = seed;
  return () => {
    value = (Math.imul(1664525, value) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}
function generate(s: Scenario): Visit[] {
  const random = generator(s.seed);
  return Array.from({ length: s.patients }, (_, i) => {
    const arrival =
      s.arrival === "surge"
        ? Math.floor(i < s.patients * 0.65 ? random() * 35 : 35 + random() * 75)
        : Math.floor(random() * 110);
    const token: Token = {
      id: String(i),
      displayToken: "SIM-" + String(i).padStart(3, "0"),
      alias: "Synthetic",
      facilityId: "pinebridge",
      departmentId: "general",
      created: arrival * minute,
      groupSize: random() < 0.23 ? 2 : 1,
      accessible: random() < 0.16,
      alternative: random() < s.alternatives / 100,
      travelMinutes: 3 + Math.floor(random() * 12),
      onSite: true,
      priority: 0,
      status: "waiting",
      fingerprint: "",
      secretHash: "",
      seatIds: [],
      seatConfirmed: false,
      prediction: { ahead: 0 },
      notices: [],
      presence: "outdoor",
      presenceAt: arrival * minute,
      unshelteredAt: arrival * minute,
      outdoorMs: 0,
    };
    return {
      token,
      arrival,
      service: Math.max(3, Math.round(s.service * (0.6 + random() * 0.8))),
      travel: token.travelMinutes,
      delay: random() < s.delays / 100 ? 3 + Math.floor(random() * 12) : 0,
      noShow: random() < s.noShows / 100,
      remote: false,
      awayUntil: 0,
      missed: false,
      outside: 0,
      neverSheltered: true,
    };
  });
}
function execute(s: Scenario, input: Visit[], policy: Policy) {
  const visits = structuredClone(input);
  const state = initialState(0);
  state.departments = [{ ...state.departments[0], defaultMinutes: s.service }];
  state.facility.winter = s.winter ? "on" : "off";
  state.doctors = Array.from({ length: s.doctors }, (_, i) => ({
    id: "R" + (i + 1),
    name: "Room " + (i + 1),
    departmentId: "general",
    available: true,
  }));
  const seats: Seat[] = Array.from({ length: s.seats }, (_, i) => ({
    id: "S" + (i + 1),
    zoneId: "atrium",
    accessible: i < s.accessible,
    blocked: false,
  }));
  state.seats = seats;
  const free = Array<number>(s.doctors).fill(0);
  const roomPatient: (Visit | undefined)[] = Array(s.doctors).fill(undefined);
  const frames: Frame[] = [];
  let outside = 0,
    idle = 0,
    used = 0,
    capacity = 0,
    horizon = 0,
    missed = 0;
  const firstArrival = Math.min(...visits.map((v) => v.arrival));
  const compare = (a: Visit, b: Visit) => compareQueue(a.token, b.token);
  for (let time = firstArrival; time < 4800; time++) {
    horizon = time;
    const now = time * minute;
    const events: string[] = [];
    const pending = visits.filter(
      (v) =>
        v.arrival <= time &&
        v.start === undefined &&
        v.token.status !== "cancelled",
    );
    state.doctors.forEach((doctor, i) => {
      const available = !(s.interruption && i === 0 && time >= 38 && time < 75);
      if (doctor.available !== available)
        events.push(doctor.id + (available ? " reopened" : " unavailable"));
      doctor.available = available;
      if (roomPatient[i] && free[i] <= time) {
        const finished = roomPatient[i]!;
        finished.token.status = "completed";
        finished.token.completed = now;
        roomPatient[i] = undefined;
        delete doctor.current;
      }
    });
    if (
      visits.every(
        (v) => v.start !== undefined || v.token.status === "cancelled",
      ) &&
      roomPatient.every((v) => !v)
    )
      break;
    state.tokens = visits.filter((v) => v.arrival <= time).map((v) => v.token);
    const predictions = schedule(state, now);
    for (const visit of pending) {
      const prediction = predictions.get(visit.token.id);
      if (visit.arrival === time) {
        const estimate = prediction?.window;
        visit.estimate = estimate
          ? (estimate.start + estimate.end) / 2 / minute
          : undefined;
        if (policy === "Virtual queue" && visit.token.alternative) {
          const staticReturn =
            visit.arrival +
            Math.ceil((prediction?.ahead ?? 0) / s.doctors) * s.service -
            visit.travel -
            4;
          if (staticReturn > time + 2) {
            visit.remote = true;
            visit.awayUntil = staticReturn + visit.travel + visit.delay;
          }
        }
        if (policy === "WarmWait" && prediction?.returnWindow) {
          visit.remote = true;
          visit.awayUntil =
            Math.floor(prediction.returnWindow.start / minute) +
            visit.travel +
            visit.delay;
        }
        if (visit.remote) {
          visit.neverSheltered = false;
          visit.token.presence = "remote";
        }
        events.push(visit.token.displayToken + " checked in");
      }
      if (
        policy === "WarmWait" &&
        visit.remote &&
        time + visit.travel + visit.delay < visit.awayUntil &&
        prediction?.returnWindow
      ) {
        visit.awayUntil = Math.min(
          visit.awayUntil,
          Math.floor(prediction.returnWindow.start / minute) +
            visit.travel +
            visit.delay,
        );
      }
      if (visit.remote && time >= visit.awayUntil) {
        visit.remote = false;
        visit.token.presence = "outdoor";
        visit.token.unshelteredAt = now;
        events.push(visit.token.displayToken + " returned");
      }
    }
    const onsite = pending.filter((v) => !v.remote).sort(compare);
    for (const [index, doctor] of state.doctors.entries()) {
      if (!doctor.available || free[index] > time) continue;
      const displaced = pending
        .filter((v) => v.remote && !v.missed)
        .sort(compare)[0];
      if (displaced && (!onsite[0] || compare(displaced, onsite[0]) < 0)) {
        displaced.missed = true;
        missed++;
        events.push(displaced.token.displayToken + " missed a turn while away");
      }
      while (onsite[0]?.noShow) {
        const visit = onsite.shift()!;
        visit.token.status = "cancelled";
        if (!visit.missed) {
          visit.missed = true;
          missed++;
        }
        events.push(visit.token.displayToken + " did not report");
      }
      const patient = onsite.shift();
      if (!patient) {
        idle++;
        continue;
      }
      patient.start = time;
      patient.token.started = now;
      patient.token.status = "serving";
      patient.token.doctorId = doctor.id;
      doctor.current = patient.token.id;
      free[index] = time + patient.service;
      roomPatient[index] = patient;
      events.push(patient.token.displayToken + " entered " + doctor.id);
    }
    const occupants = new Set(onsite.map((v) => v.token.id));
    for (const seat of seats)
      if (seat.tokenId && !occupants.has(seat.tokenId)) delete seat.tokenId;
    for (const v of pending)
      v.token.seatIds = seats
        .filter((seat) => seat.tokenId === v.token.id)
        .map((seat) => seat.id);
    const order =
      policy === "WarmWait"
        ? seatingOrder(
            onsite.map((v) => v.token),
            s.winter,
            now,
          )
        : onsite.map((v) => v.token);
    for (const token of order) {
      if (token.seatIds.length) continue;
      const assigned = findSeats(seats, token);
      for (const seat of seats)
        if (assigned.includes(seat.id)) seat.tokenId = token.id;
      token.seatIds = assigned;
      if (assigned.length) events.push(token.displayToken + " seated");
    }
    let outdoor = 0,
      indoor = 0;
    for (const v of onsite) {
      if (v.noShow) continue;
      if (v.token.seatIds.length) {
        v.neverSheltered = false;
        indoor += v.token.groupSize;
        continue;
      }
      v.outside++;
      outside += v.token.groupSize;
      outdoor += v.token.groupSize;
    }
    capacity += seats.length;
    used += seats.filter((seat) => seat.tokenId).length;
    if (policy === "WarmWait")
      frames.push({
        minute: time,
        rooms: state.doctors.map((d, i) =>
          roomPatient[i]
            ? "Serving"
            : d.available
              ? "Available"
              : "Unavailable",
        ),
        seats: seats.map((seat) => ({
          id: seat.id,
          occupied: !!seat.tokenId,
          accessible: seat.accessible,
        })),
        waiting: onsite.length,
        indoor,
        remote: pending
          .filter((v) => v.remote && !v.noShow)
          .reduce((sum, v) => sum + v.token.groupSize, 0),
        outdoor,
        events,
      });
  }
  const served = visits.filter((v) => v.start !== undefined);
  const errors = served.filter((v) => v.estimate !== undefined);
  const mean = (n: number, count: number) =>
    count ? Math.round((n / count) * 10) / 10 : 0;
  let inversions = 0;
  let comparable = 0;
  for (const v of served)
    for (const other of served) {
      if (
        compare(v, other) >= 0 ||
        v.arrival === other.arrival ||
        v.token.priority !== other.token.priority
      )
        continue;
      comparable++;
      if (v.start! > other.start!) inversions++;
    }
  return {
    frames,
    metrics: {
      policy,
      outdoorPersonMinutes: outside,
      averageOutdoorMinutes: mean(
        outside,
        visits
          .filter((v) => !v.noShow)
          .reduce((sum, v) => sum + v.token.groupSize, 0),
      ),
      averageWait: mean(
        served.reduce((sum, v) => sum + v.start! - v.arrival, 0),
        served.length,
      ),
      maxWait: Math.max(0, ...served.map((v) => v.start! - v.arrival)),
      throughput: served.length,
      throughputPerHour: mean(served.length * 60, horizon - firstArrival),
      doctorIdle: idle,
      seatUtilization: mean(100 * used, capacity),
      unsheltered: visits.filter(
        (v) => !v.noShow && v.neverSheltered && v.outside > 0,
      ).length,
      missedTurns: missed,
      predictionError: mean(
        errors.reduce((sum, v) => sum + Math.abs(v.start! - v.estimate!), 0),
        errors.length,
      ),
      predictionSamples: errors.length,
      fairnessInversions: mean(100 * inversions, comparable),
    },
  };
}
export function simulate(scenario: Scenario, visual = true) {
  const inputs = generate(scenario);
  const physical = execute(scenario, inputs, "Physical queue");
  const virtual = execute(scenario, inputs, "Virtual queue");
  const warm = execute(scenario, inputs, "WarmWait");
  const stride = Math.max(1, Math.ceil(warm.frames.length / 300));
  const frames = warm.frames.filter(
    (_, index) => index % stride === 0 || index === warm.frames.length - 1,
  );
  return {
    scenario,
    policies: [physical.metrics, virtual.metrics, warm.metrics],
    frames: visual ? frames : [],
    assumptions: {
      weather: scenario.weatherFailure
        ? "Provider unavailable · manual fallback"
        : "Configured winter operation",
      timeStep: "1 minute",
      interruption: "Room 1 pauses new service during minutes 38–74",
      physical: "On-site FIFO with shared shelter",
      virtual:
        "One-time return estimate with on-site FIFO and the same shelter",
      warmWait: "Shared engine with adaptive returns and shelter allocation",
    },
  };
}
