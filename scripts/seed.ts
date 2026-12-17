import {
  bootstrap,
  DynamoRepository,
  dynamoClient,
  ensureLocalTable,
  sqliteRepository,
} from "../apps/api/src/repository";

const table = process.env.TABLE_NAME ?? "WarmWait";
const endpoint = process.env.DYNAMODB_ENDPOINT;
if (process.env.SEED_CLOUD === "1" && !process.env.TABLE_NAME)
  throw new Error("Set TABLE_NAME for cloud seeding");
const client = dynamoClient();
if (endpoint) await ensureLocalTable(client, table);
const repo =
  endpoint || process.env.SEED_CLOUD === "1"
    ? new DynamoRepository(table, client)
    : await sqliteRepository(process.env.LOCAL_DB ?? ".local/warmwait.sqlite");
await bootstrap(repo);
const state = await repo.load();
console.log(
  JSON.stringify({
    database: repo.kind,
    facility: state.facility.name,
    departments: state.departments.length,
    doctors: state.doctors.length,
    seats: state.seats.length,
  }),
);
