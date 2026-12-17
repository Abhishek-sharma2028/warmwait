import type { APIGatewayProxyEventV2, ScheduledEvent } from "aws-lambda";
import { cognitoAuth } from "./auth";
import { createApi, reconcile } from "./http";
import { DynamoRepository } from "./repository";

const repo = new DynamoRepository(process.env.TABLE_NAME!);
const handle = createApi(
  repo,
  cognitoAuth(process.env.USER_POOL_ID!, process.env.USER_POOL_CLIENT_ID!),
  true,
);
export async function handler(event: APIGatewayProxyEventV2 | ScheduledEvent) {
  if ("source" in event) {
    await reconcile(repo);
    console.log(JSON.stringify({ event: "reconciliation", status: "ok" }));
    return;
  }
  return handle({
    path: event.rawPath,
    method: event.requestContext.http.method,
    headers: event.headers,
    body:
      event.isBase64Encoded && event.body
        ? Buffer.from(event.body, "base64").toString()
        : event.body,
  });
}
