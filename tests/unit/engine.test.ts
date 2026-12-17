import { describe, expect, it } from "vitest";
import {
  initialState,
  facilityId,
  minute,
  winterMode,
} from "../../packages/shared/model";
import {
  findSeats,
  schedule,
  serviceEstimate,
  seatingOrder,
} from "../../packages/optimization-engine/engine";
import {
  allocate,
  changeToken,
  checkIn,
  notice,
  recalculate,
} from "../../apps/api/src/operations";
import { fetchWeather } from "../../apps/api/src/weather";
import {
  defaultScenario,
  scenarios,
  simulate,
} from "../../packages/simulation-engine/simulation";

const now = Date.UTC(2026, 11, 17, 5, 0);
function add(
  state: ReturnType<typeof initialState>,
  sequence: number,
  overrides: Partial<Parameters<typeof checkIn>[1]> = {},
) {
  return checkIn(
    state,
    {
      alias: "Synthetic " + sequence,
      facilityId,
      departmentId: "general",
      groupSize: 1,
      accessible: false,
      alternative: false,
      onSite: true,
      travelMinutes: 5,
      privateSession: String(sequence).padStart(64, "0"),
      ...overrides,
    },
    now + sequence,
    "test-" + sequence,
  );
}
describe("deterministic scheduling", () => {
  it("preserves staff priority, FIFO, department compatibility and delay eligibility", () => {
    const state = initialState(now);
    const first = add(state, 1);
    const second = add(state, 2);
    const priority = add(state, 3);
    const delayed = add(state, 4);
    add(state, 5, { departmentId: "ortho" });
    priority.priority = 2;
    delayed.priority = 2;
    delayed.delayedUntil = now + 40 * minute;
    const predictions = schedule(state, now + 10);
    expect(predictions.get(priority.id)?.ahead).toBe(0);
    expect(predictions.get(first.id)?.ahead).toBe(1);
    expect(predictions.get(second.id)?.ahead).toBe(2);
    expect(predictions.get(delayed.id)?.window?.start).toBeGreaterThanOrEqual(
      now + 40 * minute,
    );
    expect(predictions.get(first.id)?.doctorId).not.toBe(
      predictions.get(priority.id)?.doctorId,
    );
  });
  it("pauses predictions with no compatible doctor and keeps the active doctor reserved", () => {
    const state = initialState(now);
    const first = add(state, 1),
      second = add(state, 2);
    changeToken(state, first, "call", now + 50);
    changeToken(state, first, "start", now + 100);
    state.doctors[1].available = false;
    expect(
      schedule(state, now + 100).get(second.id)?.window?.start,
    ).toBeGreaterThan(now + 100);
    state.doctors[0].available = false;
    expect(schedule(state, now + 100).get(second.id)?.window).toBeUndefined();
  });
  it("uses configured defaults then observed history", () => {
    const state = initialState(now);
    expect(serviceEstimate(state, state.doctors[0]).source).toBe(
      "configured fallback",
    );
    for (const n of [1, 2, 3]) {
      const token = add(state, n);
      Object.assign(token, {
        status: "completed",
        doctorId: "d1",
        started: now - n * minute * 20,
        completed: now - n * minute * 20 + 8 * minute,
      });
    }
    expect(serviceEstimate(state, state.doctors[0])).toMatchObject({
      mean: 8,
      source: "doctor history",
    });
    expect(serviceEstimate(state, state.doctors[1]).source).toBe(
      "department history",
    );
  });
  it("recommends a feasible return only with a sheltered alternative", () => {
    const state = initialState(now);
    state.doctors[1].available = false;
    for (let n = 1; n <= 4; n++) add(state, n);
    const remote = add(state, 5, { onSite: false, alternative: true });
    const vulnerable = add(state, 6);
    const summer = schedule(state, now + 10);
    state.facility.winter = "on";
    const winter = schedule(state, now + 10);
    expect(winter.get(remote.id)?.returnWindow?.end).toBeLessThan(
      summer.get(remote.id)!.returnWindow!.end,
    );
    expect(winter.get(vulnerable.id)?.returnWindow).toBeUndefined();
    remote.returnOverride = true;
    expect(
      schedule(state, now + 10).get(remote.id)?.returnWindow,
    ).toBeUndefined();
  });
});
describe("shelter and state invariants", () => {
  it("allocates a group in one zone, protects accessibility and prefers visits without shelter", () => {
    const state = initialState(now);
    const remoteAlternative = add(state, 1, { alternative: true });
    const group = add(state, 2, { groupSize: 3, accessible: true });
    const seats = findSeats(state.seats, group);
    expect(seats).toHaveLength(3);
    const chosen = state.seats.filter((s) => seats.includes(s.id));
    expect(new Set(chosen.map((s) => s.zoneId)).size).toBe(1);
    expect(chosen.filter((s) => s.accessible)).toHaveLength(1);
    expect(
      seatingOrder([remoteAlternative, group], true, now + minute)[0].id,
    ).toBe(group.id);
    expect(allocate(state, now + minute).id).toBe(group.id);
  });
  it("expires holds, releases cancelled groups, and rejects invalid transitions", () => {
    const state = initialState(now);
    const token = add(state, 1);
    expect(() => changeToken(state, token, "complete", now)).toThrow();
    allocate(state, now + minute, token.id);
    recalculate(state, now + 12 * minute, true);
    expect(token.seatIds).toHaveLength(0);
    expect(state.seats.some((s) => s.tokenId === token.id)).toBe(false);
    allocate(state, now + 12 * minute, token.id);
    changeToken(state, token, "cancel", now + 13 * minute);
    expect(token.status).toBe("cancelled");
    expect(state.seats.some((s) => s.tokenId === token.id)).toBe(false);
  });
  it("restores a missed turn safely and deduplicates notification events", () => {
    const state = initialState(now);
    const token = add(state, 1);
    changeToken(state, token, "call", now + 100);
    recalculate(state, now + 6 * minute, true);
    expect(token.status).toBe("delayed");
    expect(state.doctors[0].current).toBeUndefined();
    const expires = token.delayedUntil!;
    recalculate(state, expires + 1, true);
    expect(token.status).toBe("waiting");
    notice(token, "return", "Reminder", now, "same");
    notice(token, "return", "Reminder retry", now + 1, "same");
    expect(token.notices.filter((n) => n.type === "return")).toHaveLength(1);
  });
  it("retains manual winter operation when the provider fails", async () => {
    const state = initialState(now);
    state.facility.winter = "on";
    expect(
      await fetchWeather(state.facility, now, "open-meteo", async () => {
        throw Error("network down");
      }),
    ).toBeUndefined();
    expect(winterMode(state, now)).toBe(true);
    state.facility.winter = "auto";
    expect(winterMode(state, now)).toBe(false);
    state.weather = {
      source: "test",
      fetchedAt: now,
      observedAt: now,
      temperature: -4,
    };
    expect(winterMode(state, now)).toBe(true);
    expect(winterMode(state, now + 150 * minute)).toBe(false);
  });
});
describe("counterfactual simulation", () => {
  it("reproduces scenarios and keeps visits served equal across policies", () => {
    const result = simulate(defaultScenario);
    expect(simulate(defaultScenario)).toEqual(result);
    expect(
      new Set(result.policies.map((policy) => policy.throughput)).size,
    ).toBe(1);
    expect(result.policies[0].outdoorPersonMinutes).toBeGreaterThan(0);
    expect(
      result.frames.some((frame) => frame.rooms.includes("Unavailable")),
    ).toBe(true);
  });
  it("changes real metrics when seating constraints change", () => {
    const baseline = simulate(scenarios["Limited seating"], false);
    const noSeats = simulate(
      { ...scenarios["Limited seating"], seats: 0, accessible: 0 },
      false,
    );
    expect(noSeats.policies[2].seatUtilization).toBe(0);
    expect(noSeats.policies[2].outdoorPersonMinutes).toBeGreaterThan(
      baseline.policies[2].outdoorPersonMinutes,
    );
  });
});
