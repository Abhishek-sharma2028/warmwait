import {
  active,
  minute,
  queued,
  winterMode,
  withinHours,
  type Doctor,
  type Prediction,
  type Seat,
  type State,
  type Token,
} from "../shared/model";

export const compareQueue = (a: Token, b: Token) =>
  b.priority - a.priority ||
  a.created - b.created ||
  a.displayToken.localeCompare(b.displayToken);
export const canCall = (token: Token, now: number) =>
  queued(token) &&
  (token.status !== "delayed" || (token.delayedUntil ?? 0) <= now) &&
  token.onSite &&
  token.presence !== "remote";

export function serviceEstimate(state: State, doctor: Doctor) {
  const durations = (match: (token: Token) => boolean) =>
    state.tokens
      .filter((t) => t.started != null && t.completed != null && match(t))
      .sort((a, b) => b.completed! - a.completed!)
      .slice(0, 20)
      .map((t) =>
        Math.min(120, Math.max(1, (t.completed! - t.started!) / minute)),
      );
  const personal = durations((t) => t.doctorId === doctor.id);
  const departmental = durations((t) => t.departmentId === doctor.departmentId);
  const values = personal.length >= 3 ? personal : departmental;
  const fallback =
    state.departments.find((d) => d.id === doctor.departmentId)
      ?.defaultMinutes ?? 12;
  if (values.length < 3)
    return {
      mean: fallback,
      deviation: fallback * 0.35,
      source: "configured fallback" as const,
    };
  let weight = 0;
  let weighted = 0;
  for (const [index, duration] of values.entries()) {
    const sampleWeight = 0.8 ** index;
    weight += sampleWeight;
    weighted += duration * sampleWeight;
  }
  const mean = weighted / weight;
  const deviation = Math.sqrt(
    values.reduce((sum, v, i) => sum + 0.8 ** i * (v - mean) ** 2, 0) / weight,
  );
  return {
    mean,
    deviation: Math.max(2, deviation),
    source:
      personal.length >= 3
        ? ("doctor history" as const)
        : ("department history" as const),
  };
}

interface Lane {
  doctor: Doctor;
  free: number;
  estimate: ReturnType<typeof serviceEstimate>;
  variation: number;
  jobs: number;
}
class LaneHeap {
  private items: Lane[] = [];
  private before(a: Lane, b: Lane) {
    return a.free < b.free || (a.free === b.free && a.doctor.id < b.doctor.id);
  }
  get size() {
    return this.items.length;
  }
  push(lane: Lane) {
    let index = this.items.push(lane) - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!this.before(lane, this.items[parent])) break;
      this.items[index] = this.items[parent];
      index = parent;
    }
    this.items[index] = lane;
  }
  pop() {
    const root = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length === 0) return root;
    let index = 0;
    while (index * 2 + 1 < this.items.length) {
      let child = index * 2 + 1;
      if (
        child + 1 < this.items.length &&
        this.before(this.items[child + 1], this.items[child])
      )
        child++;
      if (!this.before(this.items[child], last)) break;
      this.items[index] = this.items[child];
      index = child;
    }
    this.items[index] = last;
    return root;
  }
}

export function schedule(state: State, now: number): Map<string, Prediction> {
  const results = new Map<string, Prediction>();
  const tokens = new Map(state.tokens.map((token) => [token.id, token]));
  const winter = winterMode(state, now);
  const facilityOpen = withinHours(state.facility, now);
  for (const department of state.departments) {
    const queue = state.tokens
      .filter((t) => t.departmentId === department.id && queued(t))
      .sort(compareQueue);
    const lanes = new LaneHeap();
    if (department.open && facilityOpen) {
      for (const doctor of state.doctors.filter(
        (d) => d.available && d.departmentId === department.id,
      )) {
        const estimate = serviceEstimate(state, doctor);
        const current = doctor.current ? tokens.get(doctor.current) : undefined;
        const remaining = current
          ? Math.max(
              2,
              estimate.mean - (now - (current.started ?? now)) / minute,
            )
          : 0;
        lanes.push({
          doctor,
          estimate,
          free: now + remaining * minute,
          variation: current ? estimate.deviation ** 2 : 0,
          jobs: 0,
        });
      }
    }
    // Future-eligible patients begin at their release time. Once eligible, strict staff priority and FIFO apply.
    const release = (token: Token) => Math.max(now, token.delayedUntil ?? now);
    let ahead = 0;
    const remaining = [...queue];
    while (lanes.size && remaining.length) {
      const lane = lanes.pop();
      const eligible = remaining.findIndex((t) => release(t) <= lane.free);
      const index =
        eligible < 0
          ? remaining.reduce(
              (best, t, i) =>
                release(t) < release(remaining[best]) ? i : best,
              0,
            )
          : eligible;
      const [token] = remaining.splice(index, 1);
      const center = Math.max(lane.free, release(token));
      const spread =
        Math.min(
          25,
          Math.max(2, Math.sqrt(lane.variation), lane.estimate.deviation * 0.5),
        ) * minute;
      const window = {
        start: Math.max(release(token), center - spread),
        end: center + spread,
      };
      const buffer =
        (winter ? state.facility.winterBuffer : state.facility.buffer) * minute;
      const accessibleCapacity = state.seats.some(
        (s) => !s.blocked && !s.tokenId && (!token.accessible || s.accessible),
      );
      const extra = (!accessibleCapacity && winter ? 2 : 0) * minute;
      const returnAt =
        window.start - (token.travelMinutes * minute + buffer + extra);
      const previouslyAcknowledged = token.notices.some(
        (n) => n.type === "return" && n.ack && now - n.ack < 15 * minute,
      );
      const allowReturn =
        token.alternative &&
        !token.returnOverride &&
        !token.seatIds.length &&
        token.status !== "ready" &&
        token.presence !== "indoor" &&
        (!previouslyAcknowledged || token.presence === "remote");
      results.set(token.id, {
        ahead,
        window,
        doctorId: lane.doctor.id,
        source: lane.estimate.source,
        ...(allowReturn && returnAt > now + 2 * minute
          ? {
              returnWindow: {
                start: Math.max(now, returnAt - 2 * minute),
                end: returnAt,
              },
            }
          : {}),
      });
      lane.free = center + lane.estimate.mean * minute;
      lane.jobs++;
      lane.variation += lane.estimate.deviation ** 2;
      lanes.push(lane);
      ahead++;
    }
    for (const token of remaining) results.set(token.id, { ahead: ahead++ });
  }
  return results;
}

export function findSeats(
  seats: Seat[],
  token: Pick<Token, "groupSize" | "accessible">,
) {
  const free = seats.filter((s) => !s.blocked && !s.tokenId);
  const choices: string[][] = [];
  for (const zoneId of [...new Set(free.map((s) => s.zoneId))].sort()) {
    const zone = free
      .filter((s) => s.zoneId === zoneId)
      .sort(
        (a, b) =>
          Number(a.accessible) - Number(b.accessible) ||
          a.id.localeCompare(b.id),
      );
    const accessible = token.accessible
      ? zone.find((s) => s.accessible)
      : undefined;
    if (token.accessible && !accessible) continue;
    const selection = [
      ...(accessible ? [accessible] : []),
      ...zone.filter((s) => s !== accessible),
    ].slice(0, token.groupSize);
    if (selection.length === token.groupSize)
      choices.push(selection.map((s) => s.id));
  }
  const accessibleIds = new Set(
    free.filter((s) => s.accessible).map((s) => s.id),
  );
  return (
    choices.sort(
      (a, b) =>
        a.filter((s) => accessibleIds.has(s)).length -
          b.filter((s) => accessibleIds.has(s)).length ||
        a[0].localeCompare(b[0]),
    )[0] ?? []
  );
}

export function seatingOrder(tokens: Token[], winter: boolean, now: number) {
  const score = (t: Token) =>
    (t.alternative ? 0 : winter ? 45 : 25) +
    (t.accessible ? 15 : 0) +
    Math.min(120, (now - (t.unshelteredAt ?? t.created)) / minute);
  return tokens
    .filter(
      (t) =>
        active(t) &&
        queued(t) &&
        !t.seatIds.length &&
        t.onSite &&
        t.presence !== "remote",
    )
    .sort(
      (a, b) =>
        score(b) - score(a) ||
        a.created - b.created ||
        a.displayToken.localeCompare(b.displayToken),
    );
}
