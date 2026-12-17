import { randomBytes, createHmac } from "node:crypto";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { facilityId, type Actor } from "../../../packages/shared/model";
import { enforce } from "./errors";
import { hash, safeEqual } from "./operations";

export interface Auth {
  staff(bearer: string): Promise<Actor>;
  login?(input: { username: string; password: string }): string;
}
export function cognitoAuth(userPoolId: string, clientId: string): Auth {
  const verify = CognitoJwtVerifier.create({
    userPoolId,
    clientId,
    tokenUse: "id",
  });
  return {
    async staff(bearer) {
      const claims = await verify.verify(bearer).catch(() => null);
      enforce(claims, 401, "unauthorized", "Sign in to continue.");
      const groups = claims["cognito:groups"] ?? [];
      const role = groups.includes("admin")
        ? "admin"
        : groups.includes("staff")
          ? "staff"
          : undefined;
      enforce(
        role && claims["custom:facility_id"] === facilityId,
        403,
        "facility_scope",
        "This account has no access to this demo facility.",
      );
      return { id: claims.sub, role, facilityId };
    },
  };
}
export function localAuth(secret = randomBytes(32).toString("hex")): Auth {
  const sign = (message: string) =>
    createHmac("sha256", secret).update(message).digest("hex");
  return {
    login({ username, password }) {
      const localPassword =
        process.env.LOCAL_STAFF_PASSWORD ?? "WarmWait-local-only!";
      enforce(
        ["staff", "admin"].includes(username) &&
          safeEqual(hash(password), hash(localPassword)),
        401,
        "unauthorized",
        "Invalid local staff credentials.",
      );
      const message = username + "." + (Date.now() + 3600_000);
      return message + "." + sign(message);
    },
    async staff(bearer) {
      const [role, expires, signature, extra] = bearer.split(".");
      enforce(
        !extra &&
          (role === "staff" || role === "admin") &&
          Number(expires) > Date.now() &&
          signature &&
          safeEqual(signature, sign(role + "." + expires)),
        401,
        "unauthorized",
        "Sign in to continue.",
      );
      return { id: "local-" + role, role, facilityId };
    },
  };
}
