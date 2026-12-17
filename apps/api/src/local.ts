import { createServer } from "node:http";
import { parseEnv } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { localAuth } from "./auth";
import { createApi, reconcile } from "./http";
import {
  bootstrap,
  DynamoRepository,
  dynamoClient,
  ensureLocalTable,
  sqliteRepository,
} from "./repository";

if (existsSync(".env")) {
  for (const [key, value] of Object.entries(
    parseEnv(readFileSync(".env", "utf8")),
  ))
    process.env[key] ??= value;
}
const port = Number(process.env.PORT ?? 8080);
const table = process.env.TABLE_NAME ?? "WarmWait";
const useDynamo = !!process.env.DYNAMODB_ENDPOINT;
const client = useDynamo ? dynamoClient() : undefined;
if (client) await ensureLocalTable(client, table);
const repo = client
  ? new DynamoRepository(table, client)
  : await sqliteRepository(process.env.LOCAL_DB ?? ".local/warmwait.sqlite");
await bootstrap(repo);
const handle = createApi(repo, localAuth());
const limiter = new Map<string, { until: number; count: number }>();
const ticker = setInterval(() => {
  reconcile(repo).catch((error) =>
    console.error(
      "Local reconciliation failed:",
      error instanceof Error ? error.name : "Unknown",
    ),
  );
  for (const [key, value] of limiter)
    if (value.until < Date.now()) limiter.delete(key);
}, 30_000);
ticker.unref();

createServer(async (request, response) => {
  const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length < 16_384) chunks.push(chunk);
  }
  const key =
    (request.socket.remoteAddress ?? "local") +
    ":" +
    (path === "/staff/login" ? "login" : "api");
  const now = Date.now();
  const window = limiter.get(key);
  const current =
    window && window.until > now ? window : { until: now + 60_000, count: 0 };
  limiter.set(key, current);
  if (++current.count > (path === "/staff/login" ? 18 : 1200)) {
    response.writeHead(429, {
      "content-type": "application/json",
      "cache-control": "no-store",
      "retry-after": "60",
    });
    response.end(
      JSON.stringify({
        error: {
          code: "rate_limited",
          message: "Please wait before trying again.",
        },
      }),
    );
    return;
  }
  const result = await handle({
    path,
    method: request.method ?? "GET",
    headers: Object.fromEntries(
      Object.entries(request.headers).map(([key, value]) => [
        key,
        Array.isArray(value) ? value[0] : value,
      ]),
    ),
    body:
      length < 16_384 ? Buffer.concat(chunks).toString() : " ".repeat(16_384),
  });
  response.writeHead(result.statusCode, result.headers);
  response.end(result.body);
}).listen(port, "127.0.0.1", () =>
  console.log(
    "WarmWait API on http://127.0.0.1:" + port + " (" + repo.kind + ")",
  ),
);
