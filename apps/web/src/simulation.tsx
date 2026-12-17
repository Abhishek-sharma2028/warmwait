import { useEffect, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Armchair,
  BarChart3,
  CloudSnow,
  Download,
  FlaskConical,
  Pause,
  Play,
  Stethoscope,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  defaultScenario,
  scenarios,
  type Scenario,
  type simulate,
} from "../../../packages/simulation-engine/simulation";
import { api } from "./api";
import { Busy, Metric, Problem, SectionHead, Status, useOnline } from "./ui";

type Results = ReturnType<typeof simulate>;
const palette = ["#647a8b", "#5e8d9d", "#c77123"];
const metricNames = {
  outdoorPersonMinutes: "Outdoor person-minutes",
  averageOutdoorMinutes: "Mean outdoor wait (min/person)",
  averageWait: "Mean total wait (min)",
  maxWait: "Maximum total wait (min)",
  throughput: "Consultations completed",
  throughputPerHour: "Consultations per hour",
  doctorIdle: "Doctor idle minutes",
  seatUtilization: "Seat utilization (%)",
  unsheltered: "Groups without sheltered placement",
  missedTurns: "Missed turns or no-shows",
  predictionError: "Mean prediction error (min)",
  predictionSamples: "Assessed predictions",
  fairnessInversions: "Arrival-order inversions (%)",
} as const;
function download(results: Results, format: "json" | "csv") {
  const rows = results.policies.map((policy) => ({
    seed: results.scenario.seed,
    ...policy,
  }));
  const content =
    format === "json"
      ? JSON.stringify(results, null, 2)
      : [
          Object.keys(rows[0]).join(","),
          ...rows.map((row) => Object.values(row).join(",")),
        ].join("\n");
  const url = URL.createObjectURL(
    new Blob([content], {
      type: format === "json" ? "application/json" : "text/csv",
    }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "warmwait-seed-" + results.scenario.seed + "." + format;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}
export function Simulation() {
  const online = useOnline();
  const [scenario, setScenario] = useState(defaultScenario);
  const [preset, setPreset] = useState("Winter surge");
  const [tick, setTick] = useState(0);
  const [playing, setPlaying] = useState(false);
  const mutation = useMutation({
    mutationFn: (body: Scenario) =>
      api<Results>("/simulation/run", { method: "POST", body }),
    onSuccess: () => {
      setTick(0);
      setPlaying(false);
    },
  });
  const result = mutation.data;
  const frames = result?.frames ?? [];
  const frame = frames[tick];
  const finalFrame = Math.max(0, frames.length - 1);
  useEffect(() => {
    if (!playing || !finalFrame) return;
    const id = window.setInterval(
      () =>
        setTick((time) => {
          if (time >= finalFrame) return time;
          return time + 1;
        }),
      240,
    );
    return () => window.clearInterval(id);
  }, [playing, finalFrame]);
  const numbers: [
    keyof Pick<
      Scenario,
      | "seed"
      | "patients"
      | "doctors"
      | "seats"
      | "accessible"
      | "service"
      | "alternatives"
      | "delays"
      | "noShows"
    >,
    string,
    number,
    number,
  ][] = [
    ["seed", "Random seed", 1, 2 ** 31 - 1],
    ["patients", "Patients", 6, 160],
    ["doctors", "Doctors", 1, 6],
    ["seats", "Indoor seats", 0, 60],
    ["accessible", "Accessible seats", 0, scenario.seats],
    ["service", "Service length (min)", 4, 25],
    ["alternatives", "Sheltered alternatives (%)", 0, 100],
    ["delays", "Late return rate (%)", 0, 100],
    ["noShows", "No-show rate (%)", 0, 60],
  ];
  function submit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate(scenario);
  }
  return (
    <div className="wrap page sim-page">
      <SectionHead
        eyebrow="WARMWAIT SIMULATION LAB"
        title="Explore a winter waiting room."
      >
        Run the physical queue, the virtual queue and WarmWait with the same
        synthetic arrivals, doctors and seats. All measurements below come from
        the simulation.
      </SectionHead>
      <div className="sim-layout">
        <form className="panel form sim-controls" onSubmit={submit}>
          <div className="panel-title">
            <FlaskConical size={21} />
            <h2>Scenario setup</h2>
          </div>
          <label>
            Preset
            <select
              value={preset}
              onChange={(e) => {
                setPreset(e.target.value);
                if (scenarios[e.target.value])
                  setScenario({ ...scenarios[e.target.value] });
              }}
            >
              <option value="">Custom</option>
              {Object.keys(scenarios).map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <div className="form-grid">
            {numbers.map(([key, label, min, max]) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  required
                  min={min}
                  max={max}
                  value={scenario[key]}
                  onChange={(e) => {
                    const value = Number(e.target.value);
                    setPreset("");
                    setScenario((previous) => ({
                      ...previous,
                      [key]: value,
                      ...(key === "seats"
                        ? { accessible: Math.min(previous.accessible, value) }
                        : {}),
                    }));
                  }}
                />
              </label>
            ))}
          </div>
          <label>
            Arrival pattern
            <select
              value={scenario.arrival}
              onChange={(e) => {
                setPreset("");
                setScenario({
                  ...scenario,
                  arrival: e.target.value as Scenario["arrival"],
                });
              }}
            >
              <option value="steady">Steady</option>
              <option value="surge">Initial surge</option>
            </select>
          </label>
          {(
            [
              ["interruption", "Interrupt one doctor"],
              ["winter", "Winter operating mode"],
              ["weatherFailure", "Weather provider unavailable"],
            ] as const
          ).map(([key, label]) => (
            <label className="check" key={key}>
              <input
                type="checkbox"
                checked={scenario[key]}
                onChange={(e) => {
                  setPreset("");
                  setScenario({ ...scenario, [key]: e.target.checked });
                }}
              />
              {label}
            </label>
          ))}
          <button
            className="button primary"
            disabled={!online || mutation.isPending}
          >
            <Play size={17} /> Run comparison
          </button>
        </form>
        <div className="sim-results">
          <Problem error={mutation.error} />
          {mutation.isPending && (
            <Busy text="Running the three queue policies…" />
          )}
          {!result && !mutation.isPending && (
            <article className="panel sim-ready">
              <div className="feature-icon">
                <BarChart3 size={27} />
              </div>
              <h2>Set the conditions and run an experiment</h2>
              <p>
                Compare waiting time and seat use, then move through the
                WarmWait timeline to see when doctors, seats, and patient groups
                change state.
              </p>
            </article>
          )}
          {result && (
            <>
              <article className="panel">
                <div className="subtoolbar">
                  <div>
                    <span className="eyebrow">SIMULATED MEASUREMENTS</span>
                    <h2>Outdoor person-minutes</h2>
                  </div>
                  <Status value="active">Seed {result.scenario.seed}</Status>
                </div>
                <div
                  className="chart"
                  aria-label="Bar chart of outdoor person-minutes"
                >
                  <ResponsiveContainer>
                    <BarChart
                      data={result.policies}
                      margin={{ top: 12, right: 12, left: 0, bottom: 3 }}
                    >
                      <CartesianGrid vertical={false} stroke="#e6edf1" />
                      <XAxis dataKey="policy" tick={{ fontSize: 12 }} />
                      <YAxis width={52} />
                      <Tooltip />
                      <Bar dataKey="outdoorPersonMinutes" radius={[6, 6, 0, 0]}>
                        {result.policies.map((p, i) => (
                          <Cell key={p.policy} fill={palette[i]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid-three compact-metrics">
                  {result.policies.map((p) => (
                    <Metric
                      key={p.policy}
                      label={p.policy}
                      value={p.outdoorPersonMinutes}
                    />
                  ))}
                </div>
              </article>
              {frame && (
                <article className="panel twin">
                  <div className="subtoolbar">
                    <div>
                      <span className="eyebrow">WARMWAIT DIGITAL TWIN</span>
                      <h2>Minute {frame.minute}</h2>
                    </div>
                    <button
                      className="button secondary compact"
                      onClick={() => {
                        if (tick === finalFrame) setTick(0);
                        setPlaying(!playing || tick === finalFrame);
                      }}
                    >
                      {playing && tick < finalFrame ? (
                        <>
                          <Pause size={15} /> Pause
                        </>
                      ) : (
                        <>
                          <Play size={15} /> Play
                        </>
                      )}
                    </button>
                  </div>
                  <label>
                    Experiment timeline
                    <input
                      type="range"
                      min={0}
                      max={finalFrame}
                      value={tick}
                      onChange={(e) => {
                        setPlaying(false);
                        setTick(Number(e.target.value));
                      }}
                    />
                  </label>
                  <div className="room-grid">
                    {frame.rooms.map((room, i) => (
                      <div className="room" key={i}>
                        <Stethoscope size={19} />
                        <strong>Room {i + 1}</strong>
                        <Status value={room} />
                      </div>
                    ))}
                  </div>
                  <div className="grid-three compact-metrics">
                    <Metric label="Indoors" value={frame.indoor} />
                    <Metric label="Remote" value={frame.remote} />
                    <Metric label="Outdoors" value={frame.outdoor} />
                  </div>
                  <p className="twin-label">
                    <Armchair size={19} /> Sheltered seats ·{" "}
                    {frame.seats.filter((s) => s.occupied).length}/
                    {frame.seats.length} occupied
                  </p>
                  <div className="sim-seats">
                    {frame.seats.map((s) => (
                      <span
                        key={s.id}
                        className={s.occupied ? "occupied" : ""}
                        aria-label={
                          s.id +
                          (s.accessible ? " accessible" : "") +
                          (s.occupied ? " occupied" : " available")
                        }
                      >
                        {s.id}
                        {s.accessible ? "*" : ""}
                      </span>
                    ))}
                  </div>
                  <div className="twin-events">
                    <p>
                      <Users size={17} /> {frame.waiting} on-site groups in
                      queue
                    </p>
                    {frame.events.length ? (
                      <ul>
                        {frame.events.map((event, i) => (
                          <li key={i}>{event}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted">No transitions at this minute.</p>
                    )}
                  </div>
                </article>
              )}
            </>
          )}
        </div>
      </div>
      {result && (
        <article className="panel sim-metrics">
          <div className="subtoolbar">
            <div>
              <h2>Compare all metrics</h2>
              <p>
                <CloudSnow size={16} /> {result.assumptions.weather} ·{" "}
                {result.assumptions.timeStep} time step
              </p>
            </div>
            <div className="actions">
              <button
                className="button secondary compact"
                onClick={() => download(result, "csv")}
              >
                <Download size={16} /> CSV
              </button>
              <button
                className="button secondary compact"
                onClick={() => download(result, "json")}
              >
                <Download size={16} /> JSON
              </button>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Metric</th>
                  {result.policies.map((p) => (
                    <th key={p.policy}>{p.policy}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(metricNames).map(([key, label]) => (
                  <tr key={key}>
                    <th scope="row">{label}</th>
                    {result.policies.map((p) => (
                      <td key={p.policy}>
                        {p[key as keyof typeof metricNames]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details>
            <summary>Experiment assumptions</summary>
            <ul>
              <li>
                All policies receive the same patients, service durations,
                interruptions, seating inventory and sheltered alternatives.
              </li>
              <li>
                {result.assumptions.interruption}. Existing consultations
                continue.
              </li>
              <li>
                {result.assumptions.physical}; {result.assumptions.virtual};{" "}
                {result.assumptions.warmWait}.
              </li>
              <li>
                Prediction error uses the estimate at check-in. Outdoor waiting
                is weighted by group size. A virtual return can trade outdoor
                time against a missed turn.
              </li>
            </ul>
          </details>
        </article>
      )}
    </div>
  );
}
