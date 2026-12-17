import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyResultV2,
} from "aws-lambda";

const s3 = new S3Client({});
const stableFiles = new Set([
  "index.html",
  "manifest.webmanifest",
  "sw.js",
  "offline.html",
]);
const assets = /^(assets|icons|images)\/[\w.-]+\.(css|js|png|svg|webp)$/;
const spaPath = /^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]*$/;
const types: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
  webmanifest: "application/manifest+json",
};

export async function handler(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyResultV2> {
  const method = event.requestContext.http.method;
  if (method !== "GET" && method !== "HEAD") {
    return {
      statusCode: 405,
      headers: { allow: "GET, HEAD" },
      body: "Method not allowed",
    };
  }
  const relative = event.rawPath.slice(1);
  const key =
    stableFiles.has(relative) || assets.test(relative)
      ? relative
      : spaPath.test(event.rawPath)
        ? "index.html"
        : undefined;
  if (!key) return { statusCode: 404, body: "Not found" };

  try {
    const asset = await s3.send(
      new GetObjectCommand({
        Bucket: process.env.FRONTEND_BUCKET,
        Key: key,
      }),
    );
    if (!asset.Body || (asset.ContentLength ?? 0) > 3_000_000) {
      return { statusCode: 502, body: "Frontend asset unavailable" };
    }
    const extension = key.slice(key.lastIndexOf(".") + 1);
    return {
      statusCode: 200,
      headers: {
        "content-type": types[extension],
        "cache-control": key.startsWith("assets/")
          ? "public, max-age=31536000, immutable"
          : "no-cache",
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "referrer-policy": "strict-origin-when-cross-origin",
      },
      body:
        method === "HEAD" ? "" : await asset.Body.transformToString("base64"),
      isBase64Encoded: method === "GET",
    };
  } catch (error) {
    if (["NoSuchKey", "AccessDenied"].includes((error as Error).name)) {
      return {
        statusCode: key === "index.html" ? 503 : 404,
        body: "Frontend asset unavailable",
      };
    }
    console.error(
      "Unable to load WarmWait frontend asset",
      (error as Error).name,
    );
    return { statusCode: 502, body: "Frontend asset unavailable" };
  }
}
