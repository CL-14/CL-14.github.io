// Decides whether a request comes from the owner of the site.
//
// Cloudflare Access already asks for a login before anyone reaches /desk. This file checks again, because
// Access only guards the addresses it was told about, and the site can have others (such as *.workers.dev).
// Access attaches a signed token to every request it lets through. No valid token means no entry.

let cachedKeys = []; // Cloudflare's public signing keys, kept between requests
let cachedAt = 0;
let cachedFor = "";
const ONE_HOUR = 60 * 60 * 1000;

export async function isOwner(request, env) {
  // Local development has no Access in front of it. Both conditions are needed: DEV_LOGIN is only set in
  // .dev.vars (which is never committed), and the live site is never reached as "localhost".
  if (env.DEV_LOGIN === "yes" && new URL(request.url).hostname === "localhost") return true;

  // Without the settings there is nothing to check against, so nobody gets in.
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD || !env.OWNER_EMAIL) return false;

  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return false;

  try {
    return await isValidToken(token, env);
  } catch {
    return false; // a malformed token, or the keys could not be fetched
  }
}

// A token is three base64url parts: header.payload.signature
async function isValidToken(token, env) {
  const [header, payload, signature] = token.split(".");
  const { alg, kid } = decodeJson(header);
  if (alg !== "RS256") return false;

  const issuer = `https://${env.ACCESS_TEAM}.cloudflareaccess.com`;
  const jwk = await findKey(issuer, kid);
  if (!jwk) return false;

  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", jwk, algorithm, false, ["verify"]);
  const signed = new TextEncoder().encode(`${header}.${payload}`);
  if (!(await crypto.subtle.verify(algorithm, key, decodeBytes(signature), signed))) return false;

  // The signature is real. Now check the token is for this site, still in date, and belongs to the owner.
  const claims = decodeJson(payload);
  const now = Date.now() / 1000;
  return (
    claims.iss === issuer &&
    [claims.aud].flat().includes(env.ACCESS_AUD) &&
    claims.exp > now &&
    (claims.nbf === undefined || claims.nbf <= now) &&
    typeof claims.email === "string" &&
    claims.email.toLowerCase() === env.OWNER_EMAIL.trim().toLowerCase()
  );
}

// Cloudflare changes its keys now and then, so an unknown key id triggers a fresh download.
async function findKey(issuer, kid) {
  const fresh = cachedFor === issuer && Date.now() - cachedAt < ONE_HOUR;
  const known = fresh && cachedKeys.find((key) => key.kid === kid);
  if (known) return known;

  const response = await fetch(`${issuer}/cdn-cgi/access/certs`);
  if (!response.ok) return undefined;
  cachedKeys = (await response.json()).keys;
  cachedAt = Date.now();
  cachedFor = issuer;
  return cachedKeys.find((key) => key.kid === kid);
}

function decodeBytes(base64url) {
  const binary = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function decodeJson(base64url) {
  return JSON.parse(new TextDecoder().decode(decodeBytes(base64url)));
}
