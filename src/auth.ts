import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { Env } from "./types.ts";

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);
const keySets = new Map<string, JWTVerifyGetKey>();

/** True only for the owner. Anything missing or misconfigured means no. */
export async function isOwner(req: Request, env: Env, keys?: JWTVerifyGetKey): Promise<boolean> {
  if (env.DEV_MODE === "1" && LOCAL.has(new URL(req.url).hostname)) return true;

  const { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: audience } = env;
  const token = req.headers.get("Cf-Access-Jwt-Assertion");
  if (!team || !audience || !token) return false;
  const issuer = `https://${team}`;
  if (!keys) {
    keys = keySets.get(issuer) ?? createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    keySets.set(issuer, keys);
  }
  try {
    await jwtVerify(token, keys, { issuer, audience, algorithms: ["RS256"] });
    return true;
  } catch {
    return false;
  }
}
