import type { CheckIn } from "../../../packages/shared/model";

const base = import.meta.env.VITE_API_URL?.replace(/\/$/, "") || "/api";
export const poll = Math.max(
  1500,
  Number(import.meta.env.VITE_POLL_MS) || 4000,
);
export const cognitoDomain = import.meta.env.VITE_COGNITO_DOMAIN as
  string | undefined;
const cognitoClient = import.meta.env.VITE_COGNITO_CLIENT_ID as
  string | undefined;
export interface PatientSession {
  id: string;
  secret: string;
}
const patientKey = "warmwait.patient";
const staffKey = "warmwait.staff";
export function readPatient(): PatientSession | null {
  try {
    return JSON.parse(
      localStorage.getItem(patientKey) ?? "null",
    ) as PatientSession | null;
  } catch {
    return null;
  }
}
export function savePatient(session: PatientSession | null) {
  if (session) localStorage.setItem(patientKey, JSON.stringify(session));
  else localStorage.removeItem(patientKey);
}
export const readStaff = () => sessionStorage.getItem(staffKey);
export function saveStaff(token: string | null) {
  if (token) sessionStorage.setItem(staffKey, token);
  else sessionStorage.removeItem(staffKey);
}
export class RequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public requestId?: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  options: {
    token?: string | null;
    method?: string;
    body?: unknown;
    key?: string;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const headers = new Headers();
  if (options.body !== undefined)
    headers.set("content-type", "application/json");
  if (options.token) headers.set("authorization", "Bearer " + options.token);
  if (options.key) headers.set("idempotency-key", options.key);
  const response = await fetch(base + path, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: "no-store",
    signal: options.signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new RequestError(
      response.status,
      data?.error?.code ?? "http_error",
      data?.error?.message ?? "WarmWait is temporarily unavailable.",
      data?.error?.requestId,
    );
  return data as T;
}
export function newSecret() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
}
export async function joinQueue(
  fields: CheckIn,
  key: string,
  secret: string,
  staffToken?: string,
) {
  return api<{ id: string }>(staffToken ? "/staff/tokens" : "/tokens", {
    method: "POST",
    body: { ...fields, privateSession: secret },
    key,
    token: staffToken,
  });
}
const callback = () => location.origin + "/staff/login";
const base64url = (value: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(value)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export async function cognitoStart() {
  if (!cognitoDomain || !cognitoClient)
    throw new Error("Cognito is missing its application configuration.");
  const verifier = newSecret();
  const state = newSecret();
  sessionStorage.setItem("warmwait.pkce", JSON.stringify({ verifier, state }));
  const challenge = base64url(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
  );
  const params = new URLSearchParams({
    response_type: "code",
    client_id: cognitoClient,
    redirect_uri: callback(),
    scope: "openid",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  location.assign(cognitoDomain + "/oauth2/authorize?" + params);
}
export async function cognitoFinish(code: string, state: string) {
  if (!cognitoDomain || !cognitoClient)
    throw new Error("Cognito is missing its application configuration.");
  const stored = JSON.parse(
    sessionStorage.getItem("warmwait.pkce") ?? "null",
  ) as { state: string; verifier: string } | null;
  sessionStorage.removeItem("warmwait.pkce");
  if (!stored || stored.state !== state)
    throw new Error("The sign-in session expired. Please start again.");
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: cognitoClient,
    code,
    redirect_uri: callback(),
    code_verifier: stored.verifier,
  });
  const response = await fetch(cognitoDomain + "/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok)
    throw new Error("Cognito could not complete sign-in. Please try again.");
  const data = (await response.json()) as { id_token?: string };
  if (!data.id_token)
    throw new Error("Cognito did not return a staff session.");
  saveStaff(data.id_token);
}
export function logout() {
  saveStaff(null);
  if (cognitoDomain && cognitoClient)
    location.assign(
      cognitoDomain +
        "/logout?" +
        new URLSearchParams({
          client_id: cognitoClient,
          logout_uri: callback(),
        }),
    );
}
