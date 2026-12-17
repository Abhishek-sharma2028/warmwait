import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Armchair,
  ArrowRight,
  ChartNoAxesCombined,
  ClipboardList,
  CloudSnow,
  LayoutDashboard,
  LogOut,
  Settings2,
  ShieldCheck,
  Stethoscope,
  UserPlus,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  Actor,
  Audit,
  Department,
  Doctor,
  Facility,
  Seat,
  TokenView,
  Zone,
} from "../../../packages/shared/model";
import type { dashboard } from "../../api/src/http";
import {
  api,
  cognitoDomain,
  cognitoFinish,
  cognitoStart,
  logout,
  poll,
  readStaff,
  RequestError,
  saveStaff,
} from "./api";
import {
  Busy,
  Empty,
  Metric,
  Problem,
  SectionHead,
  Status,
  formatTime,
  formatWindow,
  useOnline,
} from "./ui";

type Dashboard = ReturnType<typeof dashboard>;
type Queue = {
  tokens: TokenView[];
  departments: Department[];
  updated: number;
};
type Doctors = {
  doctors: (Doctor & {
    estimate: { mean: number; source: string };
    currentToken?: string;
  })[];
  departments: Department[];
};
type Seats = { seats: (Seat & { displayToken?: string })[]; zones: Zone[] };
type Analytics = Dashboard & {
  byDepartment: { name: string; waiting: number; completed: number }[];
  recentCompletions: { token: string; wait: number; service: number }[];
};
type Admin = { facility: Facility; departments: Department[]; zones: Zone[] };
type Mutation = { path: string; method?: "PATCH" | "POST"; body?: unknown };
const nav = [
  { path: "/staff/dashboard", label: "Overview", Icon: LayoutDashboard },
  { path: "/staff/queue", label: "Queue", Icon: ClipboardList },
  { path: "/staff/doctors", label: "Doctors", Icon: Stethoscope },
  { path: "/staff/seating", label: "Seating", Icon: Armchair },
  { path: "/staff/analytics", label: "Analytics", Icon: ChartNoAxesCombined },
];
const adminNav = [
  { path: "/admin/settings", label: "Settings", Icon: Settings2 },
  { path: "/admin/audit", label: "Audit log", Icon: ShieldCheck },
];
const pageInfo: Record<string, { title: string; description: string }> = {
  dashboard: {
    title: "Operations overview",
    description:
      "Live queue, doctor availability and sheltered waiting at Pinebridge.",
  },
  queue: {
    title: "Outpatient queue",
    description:
      "Manage arrivals, staff-assigned priorities and consultations.",
  },
  doctors: {
    title: "Doctor availability",
    description:
      "Update room availability and see the estimate used for each doctor.",
  },
  seating: {
    title: "Sheltered seating",
    description:
      "Reserve seats together, manage capacity, and see who is waiting for shelter.",
  },
  analytics: {
    title: "Operational analytics",
    description: "Measurements from retained queue and consultation records.",
  },
  settings: {
    title: "Facility settings",
    description:
      "Configure winter thresholds, timing, reception hours, and waiting spaces.",
  },
  audit: {
    title: "Audit log",
    description: "Recent authenticated staff changes across this facility.",
  },
};
function useStaffQuery<T>(path: string, enabled = true) {
  return useQuery({
    queryKey: ["staff", path],
    queryFn: ({ signal }) => api<T>(path, { token: readStaff(), signal }),
    enabled: enabled && !!readStaff(),
    refetchInterval: poll,
  });
}
export function StaffLogin() {
  const online = useOnline();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [error, setError] = useState<unknown>(null);
  const [working, setWorking] = useState(false);
  const processing = useRef(false);
  useEffect(() => {
    if (processing.current) return;
    const params = new URLSearchParams(location.search);
    const code = params.get("code");
    if (params.has("error")) {
      setError(new Error("Cognito sign-in was interrupted. Please try again."));
      history.replaceState(null, "", "/staff/login");
      return;
    }
    if (!code) return;
    processing.current = true;
    setWorking(true);
    history.replaceState(null, "", "/staff/login");
    cognitoFinish(code, params.get("state") ?? "")
      .then(() => {
        client.removeQueries({ queryKey: ["staff"] });
        navigate("/staff/dashboard", { replace: true });
      })
      .catch(setError)
      .finally(() => setWorking(false));
  }, [navigate, client]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setWorking(true);
    const data = new FormData(event.currentTarget);
    try {
      const result = await api<{ token: string }>("/staff/login", {
        method: "POST",
        body: {
          username: data.get("username"),
          password: data.get("password"),
        },
      });
      saveStaff(result.token);
      client.removeQueries({ queryKey: ["staff"] });
      navigate("/staff/dashboard", { replace: true });
    } catch (failure) {
      setError(failure);
    } finally {
      setWorking(false);
    }
  }
  return (
    <div className="wrap page narrow">
      <SectionHead eyebrow="HOSPITAL OPERATIONS" title="Staff sign-in">
        Use your authorized account to manage Pinebridge’s outpatient queues.
      </SectionHead>
      <div className="panel form">
        <Problem error={error} />
        {readStaff() && (
          <Link className="button secondary align-start" to="/staff/dashboard">
            Continue to dashboard <ArrowRight size={16} />
          </Link>
        )}
        {cognitoDomain ? (
          <button
            className="button primary align-start"
            disabled={!online || working}
            onClick={() => {
              setWorking(true);
              cognitoStart().catch((failure) => {
                setError(failure);
                setWorking(false);
              });
            }}
          >
            Continue with Cognito <ArrowRight size={16} />
          </button>
        ) : (
          <form className="form" onSubmit={submit}>
            <label>
              Username
              <input name="username" autoComplete="username" required />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <button
              className="button primary align-start"
              disabled={!online || working}
            >
              Sign in <ArrowRight size={16} />
            </button>
            <small className="muted">Local development accounts only.</small>
          </form>
        )}
      </div>
    </div>
  );
}
export function StaffShell() {
  const navigate = useNavigate();
  const client = useQueryClient();
  const session = useStaffQuery<{ actor: Actor }>("/staff/session");
  if (!readStaff()) return <Navigate to="/staff/login" replace />;
  if (session.isLoading)
    return (
      <div className="wrap page">
        <Busy text="Verifying staff access…" />
      </div>
    );
  if (session.error) {
    return (
      <div className="wrap page">
        <Problem error={session.error} />
        <button
          className="button secondary"
          onClick={() => {
            saveStaff(null);
            client.removeQueries({ queryKey: ["staff"] });
            navigate("/staff/login", { replace: true });
          }}
        >
          Sign in again
        </button>
      </div>
    );
  }
  const role = session.data?.actor.role;
  if (location.pathname.startsWith("/admin") && role !== "admin")
    return (
      <div className="wrap page">
        <SectionHead title="Administrator access required" />
        <Link className="button secondary" to="/staff/dashboard">
          Back to operations
        </Link>
      </div>
    );
  return (
    <div className="staff-shell wrap">
      <aside className="staff-nav" aria-label="Staff navigation">
        <div className="staff-nav-title">
          <div className="feature-icon">
            <Stethoscope size={21} />
          </div>
          <div>
            <strong>Operations</strong>
            <small>
              {role === "admin" ? "Administrator" : "Reception staff"}
            </small>
          </div>
        </div>
        <nav>
          {[...nav, ...(role === "admin" ? adminNav : [])].map(
            ({ path, label, Icon }) => (
              <NavLink key={path} to={path}>
                <Icon size={18} />
                {label}
              </NavLink>
            ),
          )}
        </nav>
        <button
          className="button secondary small-signout"
          onClick={() => {
            logout();
            client.removeQueries({ queryKey: ["staff"] });
            if (!cognitoDomain) navigate("/staff/login", { replace: true });
          }}
        >
          <LogOut size={15} /> Sign out
        </button>
      </aside>
      <div className="staff-content">
        <Outlet />
      </div>
    </div>
  );
}
const statusOrder = ["waiting", "ready", "delayed", "called", "serving"];
function QueueTable({
  data,
  doctors,
  mutate,
  busy,
}: {
  data: Queue;
  doctors: Doctors | undefined;
  mutate: (value: Mutation) => void;
  busy: boolean;
}) {
  const [filter, setFilter] = useState("");
  const [department, setDepartment] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [doctor, setDoctor] = useState("");
  const [reason, setReason] = useState("");
  const [cancel, setCancel] = useState(false);
  const tokens = data.tokens.filter(
    (t) =>
      (!filter ||
        [t.displayToken, t.alias].some((value) =>
          value.toLowerCase().includes(filter.toLowerCase()),
        )) &&
      (!department || t.departmentId === department),
  );
  const token = data.tokens.find((t) => t.id === selected);
  const onAction = (action: string, body?: unknown) => {
    if (token)
      mutate({ path: "/staff/tokens/" + token.id + "/" + action, body });
  };
  return (
    <>
      <div className="panel">
        <div className="subtoolbar">
          <div className="inline-filters">
            <label>
              Search tokens
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Token or alias"
              />
            </label>
            <label>
              Department
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              >
                <option value="">All departments</option>
                {data.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <Link className="button primary" to="/staff/walk-in">
            <UserPlus size={17} /> Register walk-in
          </Link>
        </div>
        <div className="actions queue-toggles">
          {data.departments.map((d) => (
            <button
              className="button secondary compact"
              key={d.id}
              disabled={busy}
              onClick={() =>
                mutate({
                  path: "/staff/queue/" + (d.open ? "close" : "open"),
                  body: { departmentId: d.id },
                })
              }
            >
              {d.open ? "Pause" : "Open"} {d.name}
            </button>
          ))}
        </div>
        {tokens.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Token</th>
                  <th>Department</th>
                  <th>Status</th>
                  <th>Estimate · IST</th>
                  <th>Shelter</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {tokens.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <strong>{t.displayToken}</strong>
                      <small>
                        {t.alias} · group of {t.groupSize}
                      </small>
                    </td>
                    <td>
                      {
                        data.departments.find((d) => d.id === t.departmentId)
                          ?.name
                      }
                    </td>
                    <td>
                      <Status value={t.status} />
                    </td>
                    <td>{formatWindow(t.prediction.window)}</td>
                    <td>
                      {t.seatIds.join(", ") ||
                        t.presence.replace("unreported", "Location unreported")}
                    </td>
                    <td>
                      <button
                        className="button secondary compact"
                        onClick={() => {
                          setSelected(t.id);
                          setCancel(false);
                          setReason("");
                          setDoctor("");
                        }}
                        aria-label={"Manage " + t.displayToken}
                      >
                        Manage <ArrowRight size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No active tokens match this view.</Empty>
        )}
      </div>
      {token && (
        <div className="panel management">
          <div className="subtoolbar">
            <div>
              <span className="eyebrow">MANAGE TOKEN</span>
              <h2>
                {token.displayToken} · {token.alias}
              </h2>
            </div>
            <button
              className="button secondary compact"
              onClick={() => setSelected(null)}
            >
              Close controls
            </button>
          </div>
          {statusOrder.slice(0, 3).includes(token.status) && (
            <>
              <div className="form-grid">
                <label>
                  Doctor for call
                  <select
                    value={doctor}
                    onChange={(e) => setDoctor(e.target.value)}
                  >
                    <option value="">Next available</option>
                    {doctors?.doctors
                      .filter(
                        (d) =>
                          d.available &&
                          !d.current &&
                          d.departmentId === token.departmentId,
                      )
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Override reason, if needed
                  <input
                    value={reason}
                    maxLength={120}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Reason for overriding queue order"
                  />
                </label>
                <label>
                  Staff-assigned priority
                  <select
                    disabled={busy}
                    value={token.priority}
                    onChange={(e) =>
                      onAction("priority", { priority: Number(e.target.value) })
                    }
                  >
                    <option value={0}>Standard</option>
                    <option value={1}>Elevated</option>
                    <option value={2}>High priority</option>
                  </select>
                </label>
                <label>
                  Waiting location
                  <select
                    disabled={busy}
                    value={token.presence}
                    onChange={(e) =>
                      onAction("presence", { presence: e.target.value })
                    }
                  >
                    <option value="unreported">Unreported</option>
                    <option value="outdoor">Outdoors</option>
                    {token.alternative && (
                      <option value="remote">Sheltered alternative</option>
                    )}
                    {token.seatConfirmed && (
                      <option value="indoor">Confirmed indoor seat</option>
                    )}
                  </select>
                </label>
              </div>
              <div className="actions">
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() =>
                    onAction("call", {
                      ...(doctor ? { doctorId: doctor } : {}),
                      ...(reason.trim()
                        ? { overrideReason: reason.trim() }
                        : {}),
                    })
                  }
                >
                  Call patient
                </button>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => onAction("arrive")}
                >
                  Confirm arrival
                </button>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => onAction("ready")}
                >
                  Mark ready
                </button>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => onAction("delay", { minutes: 5 })}
                >
                  Delay 5 minutes
                </button>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() =>
                    onAction("return-override", {
                      enabled: !token.returnOverride,
                    })
                  }
                >
                  {token.returnOverride
                    ? "Restore return guidance"
                    : "Pause return guidance"}
                </button>
              </div>
            </>
          )}
          <div className="actions">
            {token.status === "called" && (
              <>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() => onAction("start")}
                >
                  Start consultation
                </button>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => onAction("reschedule")}
                >
                  Reschedule missed turn
                </button>
              </>
            )}
            {token.status === "serving" && (
              <button
                className="button primary"
                disabled={busy}
                onClick={() => onAction("complete")}
              >
                Complete consultation
              </button>
            )}
            {token.status !== "serving" && (
              <button
                className="button danger"
                disabled={busy}
                onClick={() => setCancel(true)}
              >
                Cancel token
              </button>
            )}
          </div>
          {cancel && (
            <div className="confirm-box">
              <p>Cancel {token.displayToken} and release any reserved seats?</p>
              <div className="actions">
                <button
                  className="button danger"
                  disabled={busy}
                  onClick={() => onAction("cancel")}
                >
                  Confirm cancellation
                </button>
                <button
                  className="button secondary"
                  onClick={() => setCancel(false)}
                >
                  Keep token
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
function Overview({
  data,
  mutate,
  busy,
}: {
  data: Dashboard;
  mutate: (value: Mutation) => void;
  busy: boolean;
}) {
  const s = data.summary;
  return (
    <>
      <div className="grid-three dashboard-metrics">
        <Metric
          label="Active queue"
          value={s.active}
          detail={s.checkedIn + " on site · " + s.ready + " ready"}
        />
        <Metric
          label="Available seats"
          value={s.available}
          detail={s.occupied + " reserved or occupied"}
        />
        <Metric label="Available doctors" value={s.doctors} />
        <Metric
          label="Indoor waiting"
          value={s.indoor}
          detail={s.remote + " waiting remotely"}
        />
        <Metric
          label="Shelter overflow"
          value={s.overflow}
          detail={s.outdoor + " groups reported outdoors"}
        />
        <Metric
          label="Mean total wait"
          value={s.averageWait === null ? "—" : s.averageWait + " min"}
          detail={s.completed + " completed consultations"}
        />
      </div>
      <div className="grid-two">
        <article className="panel">
          <div className="panel-title">
            <CloudSnow size={22} />
            <h2>Winter operations</h2>
          </div>
          <p>
            <Status value={data.winter ? "active" : "paused"}>
              {data.winter ? "Winter mode active" : "Winter mode inactive"}
            </Status>
          </p>
          <p>
            {data.weather ? (
              <>
                <strong>{data.weather.temperature}°C</strong> ·{" "}
                {data.weather.source} · {data.weatherStatus}
                <br />
                <small>
                  Observed {formatTime(data.weather.observedAt)} · fetched{" "}
                  {formatTime(data.weather.fetchedAt)} IST
                </small>
              </>
            ) : (
              <>Weather observations unavailable.</>
            )}
          </p>
          <label>
            Winter mode
            <select
              disabled={busy}
              value={data.facility.winter}
              onChange={(e) =>
                mutate({
                  path: "/staff/settings",
                  method: "PATCH",
                  body: { winter: e.target.value },
                })
              }
            >
              <option value="auto">Automatic from weather</option>
              <option value="on">Force on</option>
              <option value="off">Force off</option>
            </select>
          </label>
        </article>
        <article className="panel">
          <h2>Operational alerts</h2>
          {data.alerts.length ? (
            <ul className="plain-list">
              {data.alerts.map((a) => (
                <li key={a.text}>
                  <Status value={a.level}>{a.level}</Status>
                  {a.text}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No active operational alerts.</Empty>
          )}
          <h3>Recent changes</h3>
          {data.recent.length ? (
            <ul className="plain-list">
              {data.recent.slice(0, 4).map((item, i) => (
                <li key={i}>
                  <small>{formatTime(item.at)}</small>
                  {item.action}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Staff actions appear here.</p>
          )}
        </article>
      </div>
    </>
  );
}
function Seating({
  data,
  queue,
  mutate,
  busy,
}: {
  data: Seats;
  queue: Queue | undefined;
  mutate: (value: Mutation) => void;
  busy: boolean;
}) {
  const [selected, setSelected] = useState("");
  const waiting =
    queue?.tokens.filter(
      (t) =>
        ["waiting", "ready", "delayed"].includes(t.status) &&
        t.onSite &&
        !t.seatIds.length,
    ) ?? [];
  const seated = queue?.tokens.filter((t) => t.seatIds.length) ?? [];
  return (
    <>
      <div className="panel">
        <div className="subtoolbar">
          <div>
            <h2>Assign sheltered seats</h2>
            <p className="muted">
              {waiting.filter((t) => !t.alternative).length} waiting groups
              without seats or a sheltered alternative
            </p>
          </div>
          <button
            className="button primary"
            disabled={busy || !waiting.length}
            onClick={() => mutate({ path: "/staff/seats/allocate", body: {} })}
          >
            Allocate next group
          </button>
        </div>
        <div className="actions">
          <label>
            Choose a waiting group
            <select
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">Select token</option>
              {waiting.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.displayToken} · {t.alias} · {t.groupSize}
                  {t.accessible ? " · accessible" : ""}
                </option>
              ))}
            </select>
          </label>
          <button
            className="button secondary"
            disabled={busy || !waiting.some((t) => t.id === selected)}
            onClick={() =>
              mutate({
                path: "/staff/seats/allocate",
                body: { tokenId: selected },
              })
            }
          >
            Allocate selected
          </button>
        </div>
        {seated.length > 0 && (
          <ul className="plain-list">
            <li>
              <strong>Reserved groups</strong>
            </li>
            {seated.map((t) => (
              <li key={t.id}>
                <strong>{t.displayToken}</strong>
                <span>{t.seatIds.join(", ")}</span>
                <button
                  className="button secondary compact"
                  disabled={busy}
                  onClick={() =>
                    mutate({
                      path: "/staff/seats/release",
                      body: { tokenId: t.id },
                    })
                  }
                >
                  Release seats
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {data.zones.map((zone) => (
        <section className="panel" key={zone.id}>
          <h2>{zone.name}</h2>
          <p className="muted">{zone.location}</p>
          <div className="seat-grid">
            {data.seats
              .filter((s) => s.zoneId === zone.id)
              .map((seat) => (
                <article
                  className={
                    "seat-card " +
                    (seat.tokenId ? "taken" : seat.blocked ? "blocked" : "")
                  }
                  key={seat.id}
                >
                  <Armchair size={22} />
                  <strong>{seat.id}</strong>
                  <small>
                    {seat.blocked
                      ? "Blocked"
                      : (seat.displayToken ?? "Available")}
                    {seat.accessible ? " · accessible" : ""}
                  </small>
                  <button
                    className="button secondary compact"
                    disabled={busy || !!seat.tokenId}
                    onClick={() =>
                      mutate({
                        path: "/staff/seats/" + seat.id,
                        method: "PATCH",
                        body: { blocked: !seat.blocked },
                      })
                    }
                  >
                    {seat.blocked ? "Unblock" : "Block"}
                  </button>
                  <button
                    className="button secondary compact"
                    disabled={busy || !!seat.tokenId}
                    onClick={() =>
                      mutate({
                        path: "/staff/seats/" + seat.id,
                        method: "PATCH",
                        body: { accessible: !seat.accessible },
                      })
                    }
                  >
                    {seat.accessible ? "Set standard" : "Set accessible"}
                  </button>
                </article>
              ))}
          </div>
        </section>
      ))}
    </>
  );
}
function AdminSettings({
  data,
  mutate,
  busy,
}: {
  data: Admin;
  mutate: (value: Mutation) => void;
  busy: boolean;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    mutate({
      path: "/admin/settings",
      method: "PATCH",
      body: {
        name: f.get("name"),
        threshold: Number(f.get("threshold")),
        buffer: Number(f.get("buffer")),
        winterBuffer: Number(f.get("winterBuffer")),
        reservationMinutes: Number(f.get("reservationMinutes")),
        recallMinutes: Number(f.get("recallMinutes")),
        retentionDays: Number(f.get("retentionDays")),
        hours: { start: f.get("start"), end: f.get("end") },
        reminders: f.has("reminders"),
      },
    });
  }
  return (
    <>
      <form className="panel form" onSubmit={submit}>
        <h2>Operations policy</h2>
        <div className="form-grid">
          <label>
            Facility name
            <input name="name" required defaultValue={data.facility.name} />
          </label>
          <label>
            Winter threshold (°C)
            <input
              name="threshold"
              type="number"
              min={-20}
              max={30}
              defaultValue={data.facility.threshold}
              required
            />
          </label>
          {[
            ["buffer", "Standard return buffer", data.facility.buffer],
            [
              "winterBuffer",
              "Winter return buffer",
              data.facility.winterBuffer,
            ],
            [
              "reservationMinutes",
              "Unconfirmed seat expiry",
              data.facility.reservationMinutes,
            ],
            [
              "recallMinutes",
              "Missed call timeout",
              data.facility.recallMinutes,
            ],
            ["retentionDays", "Retention in days", data.facility.retentionDays],
          ].map(([key, label, value]) => (
            <label key={key}>
              {label}
              {key === "retentionDays" ? "" : " (minutes)"}
              <input
                name={String(key)}
                type="number"
                min={1}
                max={30}
                required
                defaultValue={value}
              />
            </label>
          ))}
          <label>
            Opens (local time)
            <input
              name="start"
              type="time"
              required
              defaultValue={data.facility.hours.start}
            />
          </label>
          <label>
            Closes (local time)
            <input
              name="end"
              type="time"
              required
              defaultValue={data.facility.hours.end}
            />
          </label>
        </div>
        <label className="check">
          <input
            name="reminders"
            type="checkbox"
            defaultChecked={data.facility.reminders}
          />{" "}
          Enable in-app return reminders
        </label>
        <button className="button primary align-start" disabled={busy}>
          Save policy
        </button>
      </form>
      <div className="grid-two">
        <form
          className="panel form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            mutate({
              path: "/admin/settings",
              method: "PATCH",
              body: {
                department: {
                  id: f.get("id"),
                  defaultMinutes: Number(f.get("duration")),
                },
              },
            });
          }}
        >
          <h2>Department service estimate</h2>
          <label>
            Department
            <select name="id">
              {data.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {d.defaultMinutes} min
                </option>
              ))}
            </select>
          </label>
          <label>
            New fallback duration
            <input name="duration" type="number" min={2} max={90} required />
          </label>
          <button className="button secondary align-start" disabled={busy}>
            Update duration
          </button>
        </form>
        <form
          className="panel form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            mutate({
              path: "/admin/settings",
              method: "PATCH",
              body: {
                zone: {
                  id: f.get("id"),
                  name: f.get("name"),
                  location: f.get("location"),
                },
              },
            });
          }}
        >
          <h2>Add or edit waiting zone</h2>
          <label>
            Zone ID
            <input
              name="id"
              required
              list="zone-ids"
              pattern="[a-z0-9-]{1,20}"
            />
            <datalist id="zone-ids">
              {data.zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </datalist>
          </label>
          <label>
            Zone name
            <input name="name" required maxLength={45} />
          </label>
          <label>
            Location label
            <input name="location" required maxLength={60} />
          </label>
          <button className="button secondary align-start" disabled={busy}>
            Save zone
          </button>
        </form>
        <form
          className="panel form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            mutate({
              path: "/admin/settings",
              method: "PATCH",
              body: {
                newSeat: {
                  id: f.get("id"),
                  zoneId: f.get("zone"),
                  accessible: f.has("accessible"),
                },
              },
            });
          }}
        >
          <h2>Add seat</h2>
          <label>
            Seat ID
            <input name="id" required pattern="[A-Z0-9-]{1,12}" />
          </label>
          <label>
            Zone
            <select name="zone">
              {data.zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input name="accessible" type="checkbox" /> Accessible seat
          </label>
          <button className="button secondary align-start" disabled={busy}>
            Add seat
          </button>
        </form>
        <article className="panel">
          <h2>Staff accounts</h2>
          <p>
            Account invitations, staff and admin groups, and facility
            assignments are managed in the Cognito user pool by an authorized
            AWS administrator.
          </p>
        </article>
      </div>
    </>
  );
}
export function StaffPage({ page }: { page: string }) {
  const client = useQueryClient();
  const online = useOnline();
  const [notice, setNotice] = useState("");
  const mutation = useMutation({
    mutationFn: (value: Mutation) =>
      api(value.path, {
        token: readStaff(),
        method: value.method ?? "POST",
        body: value.body,
      }),
    onMutate: () => setNotice(""),
    onSuccess: async () => {
      setNotice("Change saved.");
      await client.invalidateQueries({ queryKey: ["staff"] });
    },
  });
  const overview = useStaffQuery<Dashboard>(
    "/staff/dashboard",
    page === "dashboard",
  );
  const queue = useStaffQuery<Queue>(
    "/staff/queue",
    ["queue", "seating"].includes(page),
  );
  const doctors = useStaffQuery<Doctors>(
    "/staff/doctors",
    ["queue", "doctors"].includes(page),
  );
  const seating = useStaffQuery<Seats>("/staff/seats", page === "seating");
  const analytics = useStaffQuery<Analytics>(
    "/staff/analytics",
    page === "analytics",
  );
  const admin = useStaffQuery<Admin>("/admin/settings", page === "settings");
  const audit = useStaffQuery<{ audit: Audit[] }>(
    "/admin/audit",
    page === "audit",
  );
  const primary = {
    dashboard: overview,
    queue,
    doctors,
    seating,
    analytics,
    settings: admin,
    audit,
  }[page]!;
  const info = pageInfo[page];
  const busy = !online || mutation.isPending || primary.isError;
  useEffect(() => {
    mutation.reset();
    setNotice("");
  }, [page]);
  if (primary.error instanceof RequestError && primary.error.status === 401) {
    saveStaff(null);
    return <Navigate replace to="/staff/login" />;
  }
  return (
    <div className="staff-page">
      <SectionHead eyebrow="PINEBRIDGE COMMUNITY HOSPITAL" title={info.title}>
        {info.description}
      </SectionHead>
      <Problem error={primary.error ?? mutation.error} />
      {notice && (
        <div className="success" role="status">
          {notice}
        </div>
      )}
      {primary.isLoading && <Busy />}
      {page === "dashboard" && overview.data && (
        <Overview data={overview.data} mutate={mutation.mutate} busy={busy} />
      )}
      {page === "queue" && queue.data && (
        <QueueTable
          data={queue.data}
          doctors={doctors.data}
          mutate={mutation.mutate}
          busy={busy}
        />
      )}
      {page === "doctors" && doctors.data && (
        <div className="grid-two">
          {doctors.data.doctors.map((d) => (
            <article className="panel doctor-card" key={d.id}>
              <div className="subtoolbar">
                <Stethoscope size={21} />
                <Status value={d.available ? "available" : "unavailable"} />
              </div>
              <h2>{d.name}</h2>
              <label>
                Department
                <select
                  value={d.departmentId}
                  disabled={busy || !!d.current}
                  onChange={(e) =>
                    mutation.mutate({
                      path: "/staff/doctors/" + d.id,
                      method: "PATCH",
                      body: { departmentId: e.target.value },
                    })
                  }
                >
                  {doctors.data?.departments.map((dep) => (
                    <option key={dep.id} value={dep.id}>
                      {dep.name}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                {Math.round(d.estimate.mean)} min · {d.estimate.source}
                <br />
                {d.currentToken
                  ? "In progress or called: " + d.currentToken
                  : "No active assignment"}
              </p>
              <button
                className="button secondary"
                disabled={busy}
                onClick={() =>
                  mutation.mutate({
                    path: "/staff/doctors/" + d.id,
                    method: "PATCH",
                    body: { available: !d.available },
                  })
                }
              >
                {d.available ? "Mark unavailable" : "Restore availability"}
              </button>
            </article>
          ))}
        </div>
      )}
      {page === "seating" && seating.data && (
        <Seating
          data={seating.data}
          queue={queue.data}
          mutate={mutation.mutate}
          busy={busy}
        />
      )}
      {page === "analytics" && analytics.data && (
        <>
          <div className="grid-three">
            <Metric
              label="Completed"
              value={analytics.data.summary.completed}
            />
            <Metric
              label="Mean consultation"
              value={
                analytics.data.summary.averageService === null
                  ? "—"
                  : analytics.data.summary.averageService + " min"
              }
            />
            <Metric
              label="Reported outdoor person-minutes"
              value={analytics.data.summary.outdoorPersonMinutes}
            />
          </div>
          <div className="panel">
            <h2>Department activity</h2>
            <div className="chart">
              <ResponsiveContainer>
                <BarChart data={analytics.data.byDepartment}>
                  <CartesianGrid vertical={false} stroke="#dee7ec" />
                  <XAxis dataKey="name" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="waiting" fill="#365c76" radius={[5, 5, 0, 0]} />
                  <Bar
                    dataKey="completed"
                    fill="#cb7c30"
                    radius={[5, 5, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="panel">
            <h2>Recent completed consultations</h2>
            {analytics.data.recentCompletions.length ? (
              <ul className="plain-list">
                {analytics.data.recentCompletions.map((t) => (
                  <li key={t.token}>
                    {t.token}
                    <span>
                      {t.wait} min wait · {t.service} min service
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No completed consultations yet.</Empty>
            )}
          </div>
        </>
      )}
      {page === "settings" && admin.data && (
        <AdminSettings data={admin.data} mutate={mutation.mutate} busy={busy} />
      )}
      {page === "audit" && audit.data && (
        <div className="panel">
          {audit.data.audit.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Action</th>
                    <th>Target</th>
                    <th>Actor</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.data.audit.map((item) => (
                    <tr key={item.id}>
                      <td>
                        {new Date(item.at).toLocaleString("en-IN", {
                          timeZone: "Asia/Kolkata",
                        })}
                      </td>
                      <td>{item.action}</td>
                      <td>{item.target}</td>
                      <td>{item.actor}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>No staff actions have been recorded.</Empty>
          )}
        </div>
      )}
      {primary.dataUpdatedAt > 0 && (
        <p className="muted sync-line">
          {online && !primary.isError ? "Last checked" : "Last known data"} ·{" "}
          {formatTime(primary.dataUpdatedAt)} IST
        </p>
      )}
    </div>
  );
}
