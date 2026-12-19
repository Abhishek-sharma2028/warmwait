import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
const api = process.env.API_URL;
const web = process.env.FRONTEND_URL;
assert(api && web, "Set API_URL and FRONTEND_URL");
async function get(url, options = {}, expected = 200) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, expected, url);
  return response;
}
const health = await (await get(api + "/health")).json();
assert.deepEqual(health, { status: "ok", database: "dynamodb" });
const facility = await (await get(api + "/facilities")).json();
assert.equal(facility.facilities[0].id, "pinebridge");
const preflight = await fetch(api + "/tokens", {
  method: "OPTIONS",
  headers: {
    origin: web,
    "access-control-request-method": "POST",
    "access-control-request-headers": "content-type,idempotency-key",
  },
  signal: AbortSignal.timeout(10_000),
});
assert(preflight.ok, "The browser check-in preflight must succeed");
assert.equal(preflight.headers.get("access-control-allow-origin"), web);
assert.match(
  preflight.headers.get("access-control-allow-headers") ?? "",
  /idempotency-key/i,
);
await get(api + "/staff/dashboard", {}, 401);
await get(api + "/tokens/" + randomUUID(), {}, 404);
const secret = randomBytes(32).toString("hex");
const key = randomUUID();
const body = JSON.stringify({
  facilityId: "pinebridge",
  departmentId: "general",
  alias: "Synthetic AWS Smoke",
  groupSize: 1,
  accessible: false,
  alternative: true,
  travelMinutes: 4,
  onSite: true,
  privateSession: secret,
});
const first = await (
  await get(
    api + "/tokens",
    {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": key },
      body,
    },
    201,
  )
).json();
const repeated = await (
  await get(
    api + "/tokens",
    {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": key },
      body,
    },
    201,
  )
).json();
assert.equal(first.id, repeated.id);
await get(api + "/tokens/" + first.id, {
  headers: { authorization: "Bearer " + secret },
});
await get(api + "/tokens/" + first.id + "/cancel", {
  method: "POST",
  headers: { authorization: "Bearer " + secret },
});
for (const path of ["/", "/patient/status", "/staff/login", "/simulation"]) {
  const response = await get(web + path);
  assert(
    (await response.text()).includes('id="root"'),
    path + " did not return the SPA shell",
  );
}
const hero = await get(web + "/images/winter-waiting.webp");
assert.match(hero.headers.get("content-type") ?? "", /^image\/webp\b/i);
const heroBytes = Buffer.from(await hero.arrayBuffer());
assert.equal(heroBytes.toString("ascii", 0, 4), "RIFF");
assert.equal(heroBytes.toString("ascii", 8, 12), "WEBP");
console.log(
  "Cloud smoke passed: DynamoDB health, persistent/idempotent patient token, authorization gates and SPA refresh.",
);
