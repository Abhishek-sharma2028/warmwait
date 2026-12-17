import { mkdirSync, writeFileSync } from "node:fs";
import { scenarios, simulate } from "../packages/simulation-engine/simulation";

const results = Object.entries(scenarios).map(([name, scenario]) => ({
  name,
  ...simulate(scenario, false),
}));
mkdirSync(".build/benchmarks", { recursive: true });
writeFileSync(
  ".build/benchmarks/results.json",
  JSON.stringify(results, null, 2),
);
const rows = results.flatMap((run) =>
  run.policies.map((policy) => ({
    scenario: run.name,
    seed: run.scenario.seed,
    ...policy,
  })),
);
writeFileSync(
  ".build/benchmarks/results.csv",
  [
    Object.keys(rows[0]).join(","),
    ...rows.map((row) => Object.values(row).join(",")),
  ].join("\n"),
);
console.table(
  results.map((run) => ({
    scenario: run.name,
    physical: run.policies[0].outdoorPersonMinutes,
    virtual: run.policies[1].outdoorPersonMinutes,
    warmWait: run.policies[2].outdoorPersonMinutes,
  })),
);
