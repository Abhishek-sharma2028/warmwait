import { createServer, type Server } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DeleteTableCommand } from "@aws-sdk/client-dynamodb";
import {
  bootstrap,
  DynamoRepository,
  dynamoClient,
  ensureLocalTable,
  sqliteRepository,
  type Repository,
} from "../../apps/api/src/repository";
import { createApi } from "../../apps/api/src/http";
import { localAuth, type Auth } from "../../apps/api/src/auth";

const endpoint = process.env.DYNAMODB_ENDPOINT;
const backend = endpoint ? "DynamoDB Local" : "SQLite";
let server: Server;
let base: string;
let tmp: string | undefined;
let repo: Repository;
const table = "WarmWaitTest-" + randomUUID();
const creds = localAuth();
let staff: string, admin: string;
const withWrongScope: Auth = {
  ...creds,
  staff: (token) =>
    token === "wrong-facility"
      ? Promise.resolve({ id: "test", role: "staff", facilityId: "other" })
      : creds.staff(token),
};
async function request(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    key?: string;
  } = {},
) {
  const headers = new Headers({ "content-type": "application/json" });
  if (options.token) headers.set("authorization", "Bearer " + options.token);
  if (options.key) headers.set("idempotency-key", options.key);
  const response = await fetch(base + path, {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  return {
    code: response.status,
    data: await response.json(),
    headers: response.headers,
  };
}
const post = (path: string, token?: string, body?: unknown) =>
  request(path, { method: "POST", token, body });
function newPatient(
  alias = "Synthetic patient",
  groupSize = 1,
  departmentId = "general",
) {
  const secret = randomBytes(32).toString("hex");
  const key = randomUUID();
  const body = {
    facilityId: "pinebridge",
    departmentId,
    alias,
    groupSize,
    accessible: false,
    alternative: false,
    travelMinutes: 4,
    onSite: true,
    privateSession: secret,
  };
  return {
    body,
    secret,
    key,
    send: () => request("/tokens", { method: "POST", key, body }),
  };
}
beforeAll(async () => {
  if (endpoint) {
    const client = dynamoClient(endpoint);
    await ensureLocalTable(client, table);
    repo = new DynamoRepository(table, client);
  } else {
    tmp = await mkdtemp(join(tmpdir(), "warmwait-integration-"));
    repo = await sqliteRepository(join(tmp, "operations.sqlite"));
  }
  await bootstrap(repo);
  const handle = createApi(repo, withWrongScope);
  server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const reply = await handle({
      method: req.method!,
      path: req.url!,
      headers: {
        authorization: req.headers.authorization,
        "idempotency-key": String(req.headers["idempotency-key"] ?? ""),
      },
      body: Buffer.concat(chunks).toString(),
    });
    res.writeHead(reply.statusCode, reply.headers).end(reply.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw Error("HTTP server did not bind");
  base = "http://127.0.0.1:" + address.port;
  staff = (
    await post("/staff/login", undefined, {
      username: "staff",
      password: process.env.LOCAL_STAFF_PASSWORD ?? "WarmWait-local-only!",
    })
  ).data.token;
  admin = (
    await post("/staff/login", undefined, {
      username: "admin",
      password: process.env.LOCAL_STAFF_PASSWORD ?? "WarmWait-local-only!",
    })
  ).data.token;
}, 30_000);
afterAll(async () => {
  if (server)
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  if (endpoint)
    await dynamoClient(endpoint).send(
      new DeleteTableCommand({ TableName: table }),
    );
  if (tmp)
    await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
}, 30_000);
describe("HTTP operations with " + backend, () => {
  it("validates, gives correlation IDs, and enforces patient and staff scopes", async () => {
    expect((await request("/health")).data.database).toBe(
      endpoint ? "dynamodb" : "sqlite",
    );
    expect((await request("/staff/dashboard")).code).toBe(401);
    expect(
      (await request("/staff/dashboard", { token: "wrong-facility" })).code,
    ).toBe(403);
    expect((await request("/admin/settings", { token: staff })).code).toBe(403);
    expect((await request("/admin/settings", { token: admin })).code).toBe(200);
    const invalid = await post("/tokens", undefined, { alias: "x" });
    expect(invalid.code).toBe(400);
    expect(invalid.headers.get("x-request-id")).toBe(
      invalid.data.error.requestId,
    );
    const patient = newPatient();
    const joined = await patient.send();
    expect(joined.code).toBe(201);
    expect(joined.data.token).not.toHaveProperty("secretHash");
    expect(
      (
        await request("/tokens/" + joined.data.id, {
          token: randomBytes(32).toString("hex"),
        })
      ).code,
    ).toBe(404);
    expect(
      (await request("/tokens/" + joined.data.id, { token: patient.secret }))
        .code,
    ).toBe(200);
    await post("/tokens/" + joined.data.id + "/cancel", patient.secret);
  });
  it("creates stable idempotent tokens and unique numbers under concurrent writes", async () => {
    const same = newPatient("Retry fixture");
    const runs = await Promise.all(
      Array.from({ length: 6 }, () => same.send()),
    );
    expect(runs.every((result) => result.code === 201)).toBe(true);
    expect(new Set(runs.map((result) => result.data.id)).size).toBe(1);
    const different = await request("/tokens", {
      method: "POST",
      key: same.key,
      body: { ...same.body, alias: "Different" },
    });
    expect(different.code).toBe(409);
    const clients = Array.from({ length: 10 }, (_, i) =>
      newPatient("Unique " + i),
    );
    const results = await Promise.all(clients.map((patient) => patient.send()));
    expect(results.every((result) => result.code === 201)).toBe(true);
    expect(
      new Set(results.map((result) => result.data.token.displayToken)).size,
    ).toBe(10);
    expect(
      (await repo.load()).tokens.filter((t) => t.alias.startsWith("Unique"))
        .length,
    ).toBe(10);
    for (const [index, result] of results.entries())
      await post(
        "/tokens/" + result.data.id + "/cancel",
        clients[index].secret,
      );
    await post("/tokens/" + runs[0].data.id + "/cancel", same.secret);
  }, 40_000);
  it("prevents double booking, recalculates disruptions, and releases seats through consultation", async () => {
    const left = newPatient("Group Alpha", 5, "ortho"),
      right = newPatient("Group Bravo", 5, "ortho");
    expect(
      (
        await request("/staff/seats/S12", {
          method: "PATCH",
          token: staff,
          body: { blocked: true },
        })
      ).code,
    ).toBe(200);
    const [one, two] = await Promise.all([left.send(), right.send()]);
    expect([one.code, two.code]).toEqual([201, 201]);
    const ids = [one.data.id, two.data.id] as string[];
    const seats = await Promise.all(
      ids.map((tokenId) => post("/staff/seats/allocate", staff, { tokenId })),
    );
    expect(seats.map((result) => result.code).sort()).toEqual([200, 409]);
    const winner = seats.findIndex((r) => r.code === 200);
    const [winnerId, loserId] = [ids[winner], ids[1 - winner]];
    const secret = winner === 0 ? left.secret : right.secret;
    const winnerSeats = (
      await request("/tokens/" + winnerId, { token: secret })
    ).data.token.seatIds as string[];
    expect(winnerSeats).toHaveLength(5);
    expect(
      (await post("/tokens/" + winnerId + "/seat/confirm", secret)).data.token
        .presence,
    ).toBe("indoor");
    expect(
      (
        await request("/staff/doctors/d3", {
          method: "PATCH",
          token: staff,
          body: { available: false },
        })
      ).code,
    ).toBe(200);
    const disrupted = await request("/tokens/" + winnerId, { token: secret });
    expect(disrupted.data.token.prediction.window).toBeUndefined();
    expect(
      disrupted.data.token.notices.some(
        (n: { type: string }) => n.type === "doctor-unavailable",
      ),
    ).toBe(true);
    const notice = disrupted.data.token.notices[0].id;
    expect(
      (
        await post(
          "/tokens/" + winnerId + "/notifications/" + notice + "/ack",
          secret,
        )
      ).data.token.notices[0].ack,
    ).toBeTruthy();
    await request("/staff/doctors/d3", {
      method: "PATCH",
      token: staff,
      body: { available: true },
    });
    const calls = await Promise.all(
      ids.map((id) =>
        post("/staff/tokens/" + id + "/call", staff, {
          doctorId: "d3",
          overrideReason: "Concurrent test request",
        }),
      ),
    );
    expect(calls.map((r) => r.code).sort()).toEqual([200, 409]);
    const calledId = ids[calls.findIndex((r) => r.code === 200)];
    if (calledId === loserId)
      await post("/staff/tokens/" + loserId + "/reschedule", staff);
    if (calledId !== winnerId)
      expect(
        (
          await post("/staff/tokens/" + winnerId + "/call", staff, {
            doctorId: "d3",
          })
        ).code,
      ).toBe(200);
    expect(
      (await post("/staff/tokens/" + winnerId + "/start", staff)).code,
    ).toBe(200);
    expect(
      (await post("/staff/tokens/" + winnerId + "/complete", staff)).code,
    ).toBe(200);
    const final = await request("/tokens/" + winnerId, { token: secret });
    expect(final.data.token.status).toBe("completed");
    expect(final.data.token.seatIds).toEqual([]);
    const reused = await post("/staff/seats/allocate", staff, {
      tokenId: loserId,
    });
    expect(reused.code).toBe(200);
    expect(reused.data.token.seatIds).toEqual(winnerSeats);
    const detachment = (await repo.load()).doctors.find((d) => d.id === "d3");
    expect(detachment?.current).toBeUndefined();
  }, 40_000);
});
