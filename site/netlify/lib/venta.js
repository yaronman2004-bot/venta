// Shared helpers for the VENTA API (Netlify Functions)
//
// Environment variables (Netlify → Site configuration → Environment variables):
//   FIREBASE_SERVICE_ACCOUNT  the whole JSON of a Firebase service-account key
//   PADDLE_API_KEY            Paddle → Developer tools → Authentication → API key
//   PADDLE_WEBHOOK_SECRET     Paddle → Developer tools → Notifications → your destination's secret key
//   PADDLE_PRICE_ID           pri_... (the $33 price of FIVE O'CLOCK in Paddle → Catalog)
//   PADDLE_ENV                "sandbox" while testing, "live" for real money
//   RESEND_API_KEY            re_...     (welcome emails)
//   EMAIL_FROM                e.g. "VENTA <hello@your-domain.com>"
//   SITE_URL                  e.g. https://venta.netlify.app
const admin = require("firebase-admin");

const PRODUCTS = {
  "five-oclock": { name: "FIVE O'CLOCK", priceEnv: "PADDLE_PRICE_ID" } // $33.00 price set in Paddle
};

function firebase() {
  if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
  }
  return admin;
}

// Reads "Authorization: Bearer <Firebase ID token>" and returns the verified user
async function requireUser(event) {
  const h = event.headers.authorization || event.headers.Authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!token) throw Object.assign(new Error("Not signed in"), { status: 401 });
  try {
    return await firebase().auth().verifyIdToken(token);
  } catch {
    throw Object.assign(new Error("Session expired, sign in again"), { status: 401 });
  }
}

const json = (status, body) => ({
  statusCode: status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  body: JSON.stringify(body)
});

const fail = (err) => json(err.status || 500, { error: err.status ? err.message : "Server error" });

const paddleApi = () => (process.env.PADDLE_ENV === "live" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com");

const siteUrl = () => (process.env.SITE_URL || process.env.URL || "").replace(/\/$/, "");

module.exports = { firebase, requireUser, json, fail, PRODUCTS, siteUrl, paddleApi };
