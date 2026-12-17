export const facilityId = "pinebridge";
export const minute = 60_000;
export const tokenStates = [
  "waiting",
  "ready",
  "delayed",
  "called",
  "serving",
  "completed",
  "cancelled",
] as const;
export type TokenState = (typeof tokenStates)[number];
export type ZoneState = "unreported" | "outdoor" | "indoor" | "remote";
export interface Department {
  id: string;
  name: string;
  hindi: string;
  code: string;
  open: boolean;
  defaultMinutes: number;
}
export interface Doctor {
  id: string;
  name: string;
  departmentId: string;
  available: boolean;
  current?: string;
}
export interface Zone {
  id: string;
  name: string;
  location: string;
}
export interface Seat {
  id: string;
  zoneId: string;
  accessible: boolean;
  blocked: boolean;
  tokenId?: string;
}
export interface Notice {
  id: string;
  type: string;
  message: string;
  at: number;
  ack?: number;
}
export interface Window {
  start: number;
  end: number;
}
export interface Prediction {
  ahead: number;
  window?: Window;
  returnWindow?: Window;
  source?: "doctor history" | "department history" | "configured fallback";
  doctorId?: string;
}
export interface CheckIn {
  alias: string;
  facilityId: string;
  departmentId: string;
  groupSize: number;
  accessible: boolean;
  alternative: boolean;
  travelMinutes: number;
  onSite: boolean;
}
export interface Token extends CheckIn {
  id: string;
  displayToken: string;
  secretHash: string;
  fingerprint: string;
  status: TokenState;
  priority: number;
  created: number;
  readyAt?: number;
  delayedUntil?: number;
  calledAt?: number;
  started?: number;
  completed?: number;
  closedAt?: number;
  doctorId?: string;
  seatIds: string[];
  reservedUntil?: number;
  seatConfirmed: boolean;
  prediction: Prediction;
  returnOverride?: boolean;
  notices: Notice[];
  presence: ZoneState;
  presenceAt: number;
  outdoorMs: number;
  unshelteredAt?: number;
}
export type TokenView = Omit<Token, "secretHash" | "fingerprint">;
export interface Weather {
  source: string;
  temperature: number;
  observedAt: number;
  fetchedAt: number;
}
export interface Facility {
  id: string;
  name: string;
  timezone: string;
  winter: "auto" | "on" | "off";
  threshold: number;
  buffer: number;
  winterBuffer: number;
  reservationMinutes: number;
  recallMinutes: number;
  retentionDays: number;
  reminders: boolean;
  latitude: number;
  longitude: number;
  hours: { start: string; end: string };
}
export interface Audit {
  id: string;
  at: number;
  actor: string;
  action: string;
  target: string;
}
export interface State {
  version: number;
  seq: number;
  updated: number;
  facility: Facility;
  departments: Department[];
  doctors: Doctor[];
  zones: Zone[];
  seats: Seat[];
  tokens: Token[];
  audit: Audit[];
  weather?: Weather;
  weatherAttempt?: number;
}
export type Role = "staff" | "admin";
export interface Actor {
  id: string;
  role: Role;
  facilityId: string;
}
export const active = (token: Token) =>
  token.status !== "cancelled" && token.status !== "completed";
export const queued = (token: Token) =>
  ["waiting", "ready", "delayed"].includes(token.status);
export const weatherFresh = (weather: Weather | undefined, now: number) =>
  !!weather &&
  now - weather.observedAt < 90 * minute &&
  now - weather.fetchedAt < 45 * minute;
export const winterMode = (state: State, now: number) =>
  state.facility.winter === "on" ||
  (state.facility.winter === "auto" &&
    weatherFresh(state.weather, now) &&
    state.weather!.temperature <= state.facility.threshold);
export const publicToken = ({
  secretHash: _secret,
  fingerprint: _fingerprint,
  ...token
}: Token): TokenView => token;
export const publicFacility = ({ id, name, timezone }: Facility) => ({
  id,
  name,
  timezone,
});
export function initialState(now = Date.now()): State {
  return {
    version: 0,
    seq: 0,
    updated: now,
    facility: {
      id: facilityId,
      name: "Pinebridge Community Hospital",
      timezone: "Asia/Kolkata",
      winter: "auto",
      threshold: 12,
      buffer: 4,
      winterBuffer: 8,
      reservationMinutes: 10,
      recallMinutes: 5,
      retentionDays: 7,
      reminders: true,
      latitude: 28.61,
      longitude: 77.21,
      hours: { start: "00:00", end: "23:59" },
    },
    departments: [
      {
        id: "general",
        name: "General Medicine",
        hindi: "सामान्य चिकित्सा",
        code: "A",
        open: true,
        defaultMinutes: 12,
      },
      {
        id: "ortho",
        name: "Orthopaedics",
        hindi: "अस्थि रोग",
        code: "B",
        open: true,
        defaultMinutes: 16,
      },
    ],
    doctors: [
      {
        id: "d1",
        name: "Dr. Meera Kapoor",
        departmentId: "general",
        available: true,
      },
      {
        id: "d2",
        name: "Dr. Vikram Rao",
        departmentId: "general",
        available: true,
      },
      {
        id: "d3",
        name: "Dr. Isha Sen",
        departmentId: "ortho",
        available: true,
      },
    ],
    zones: [
      {
        id: "atrium",
        name: "Heated atrium",
        location: "Ground floor · beside reception",
      },
      {
        id: "east",
        name: "East lounge",
        location: "Ground floor · corridor B",
      },
    ],
    seats: Array.from({ length: 12 }, (_, i) => ({
      id: "S" + String(i + 1).padStart(2, "0"),
      zoneId: i < 7 ? "atrium" : "east",
      accessible: [0, 1, 7].includes(i),
      blocked: false,
    })),
    tokens: [],
    audit: [],
  };
}
export function withinHours(facility: Facility, now: number) {
  if (facility.hours.start === facility.hours.end) return true;
  const local = new Intl.DateTimeFormat("en-GB", {
    timeZone: facility.timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
  const { start, end } = facility.hours;
  return start < end
    ? local >= start && local <= end
    : local >= start || local <= end;
}
