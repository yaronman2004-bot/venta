// Shared helpers for the VENTA API (Netlify Functions)
//
// Accounts: Firebase Authentication. The server checks a player's sign-in token itself
// against Google's public certificates, so no secret Firebase key is needed.
// Data (owned games, purchases): Netlify Blobs — built into Netlify, no setup or keys.
//
// Environment variables (Netlify → Project configuration → Environment variables):
//   RESEND_API_KEY            re_...  (welcome emails)
//   EMAIL_FROM                e.g. "VENTA <onboarding@resend.dev>"
//   PADDLE_API_KEY            Paddle → Developer tools → Authentication → API key
//   PADDLE_WEBHOOK_SECRET     Paddle → Developer tools → Notifications → destination secret
//   PADDLE_PRICE_ID           pri_... (the $33 price of FIVE O'CLOCK)
//   PADDLE_ENV                "sandbox" while testing, "live" for real money
//   SITE_URL                  https://venta-games.netlify.app (optional)
const crypto = require("crypto");
const { connectLambda, getStore } = require("@netlify/blobs");

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "venta-games-4db17";

const PRODUCTS = {
  "five-oclock": { name: "FIVE O'CLOCK", priceEnv: "PADDLE_PRICE_ID" } // $33.00 price set in Paddle
};

/* ---------- sign-in token check (Firebase ID token, RS256) ---------- */
const CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let certCache = { certs: null, until: 0 };
async function googleCerts() {
  if (certCache.certs && Date.now() < certCache.until) return certCache.certs;
  const r = await fetch(CERTS_URL);
  if (!r.ok) throw new Error("cert fetch failed");
  const maxAge = Number((/max-age=(\d+)/.exec(r.headers.get("cache-control") || "") || [])[1] || 3600);
  certCache = { certs: await r.json(), until: Date.now() + maxAge * 1000 };
  return certCache.certs;
}
const b64url = (s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

async function verifyIdToken(token) {
  const parts = String(token).split(".");
  if (parts.length !== 3) throw new Error("bad token");
  const header = JSON.parse(b64url(parts[0]).toString("utf8"));
  const p = JSON.parse(b64url(parts[1]).toString("utf8"));
  if (header.alg !== "RS256" || !header.kid) throw new Error("bad alg");
  const certs = await googleCerts();
  const cert = certs[header.kid];
  if (!cert) throw new Error("unknown key");
  const ok = crypto.verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), cert, b64url(parts[2]));
  if (!ok) throw new Error("bad signature");
  const now = Math.floor(Date.now() / 1000);
  if (p.aud !== FIREBASE_PROJECT_ID) throw new Error("wrong project");
  if (p.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) throw new Error("wrong issuer");
  if (!p.sub || p.exp < now - 30 || p.iat > now + 300) throw new Error("expired");
  return { uid: p.sub, email: p.email || "", name: p.name || "" };
}

async function requireUser(event) {
  const h = event.headers.authorization || event.headers.Authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!token) throw Object.assign(new Error("Not signed in"), { status: 401 });
  try {
    return await verifyIdToken(token);
  } catch {
    throw Object.assign(new Error("Session expired, sign in again"), { status: 401 });
  }
}

/* ---------- storage (Netlify Blobs) ---------- */
function stores(event) {
  if (event && event.blobs) connectLambda(event);
  return { users: getStore("users"), purchases: getStore("purchases") };
}
async function getUser(s, uid) {
  return (await s.users.get(uid, { type: "json" })) || {};
}
async function updateUser(s, uid, patch) {
  const cur = await getUser(s, uid);
  const next = { ...cur, ...patch, owned: { ...(cur.owned || {}), ...(patch.owned || {}) } };
  await s.users.setJSON(uid, next);
  return next;
}

/* ---------- responses ---------- */
const json = (status, body) => ({
  statusCode: status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  body: JSON.stringify(body)
});
const fail = (err) => json(err.status || 500, { error: err.status ? err.message : "Server error" });
const siteUrl = () => (process.env.SITE_URL || process.env.URL || "").replace(/\/$/, "");
const paddleApi = () => (process.env.PADDLE_ENV === "live" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com");

module.exports = { verifyIdToken, requireUser, stores, getUser, updateUser, json, fail, PRODUCTS, siteUrl, paddleApi };
