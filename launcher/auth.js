// VENTA accounts + store (main process)
// Sign-in uses Firebase Authentication (email/password + Google).
// Payments go to Paddle through the VENTA API on your website.
const { app, ipcMain, shell, safeStorage } = require("electron");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

let cfg = {};
let session = null;          // { uid, email, name, refreshToken, idToken, expiresAt }
let pendingState = "";       // for the Google browser sign-in
let notify = () => {};

const sessionFile = () => path.join(app.getPath("userData"), "session.dat");
const ready = () => cfg.firebaseApiKey && !cfg.firebaseApiKey.startsWith("YOUR_") && cfg.apiBase && !cfg.apiBase.includes("YOUR-SITE");

/* ---------- session storage (encrypted with the OS keychain when available) ---------- */
function saveSession() {
  try {
    if (!session) { fs.rmSync(sessionFile(), { force: true }); return; }
    const data = JSON.stringify(session);
    const buf = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(data) : Buffer.from("plain:" + data);
    fs.mkdirSync(path.dirname(sessionFile()), { recursive: true });
    fs.writeFileSync(sessionFile(), buf);
  } catch (e) { console.error("saveSession", e); }
}
function loadSession() {
  try {
    const buf = fs.readFileSync(sessionFile());
    const txt = buf.subarray(0, 6).toString() === "plain:" ? buf.subarray(6).toString() : safeStorage.decryptString(buf);
    session = JSON.parse(txt);
  } catch { session = null; }
}

/* ---------- Firebase Auth REST API ---------- */
const MESSAGES = {
  EMAIL_EXISTS: "An account with this email already exists. Sign in instead.",
  EMAIL_NOT_FOUND: "No account with this email.",
  INVALID_PASSWORD: "Wrong email or password.",
  INVALID_LOGIN_CREDENTIALS: "Wrong email or password.",
  INVALID_EMAIL: "That email address doesn't look right.",
  MISSING_PASSWORD: "Enter a password.",
  WEAK_PASSWORD: "Password must be at least 6 characters.",
  USER_DISABLED: "This account has been disabled.",
  TOO_MANY_ATTEMPTS_TRY_LATER: "Too many attempts. Try again in a few minutes.",
  OPERATION_NOT_ALLOWED: "This sign-in method isn't turned on in Firebase yet."
};
async function idt(method, body) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${method}?key=${cfg.firebaseApiKey}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const code = String((j.error && j.error.message) || "ERROR").split(" ")[0].split(":")[0];
    throw new Error(MESSAGES[code] || `Sign-in error (${code})`);
  }
  return j;
}
async function refresh(refreshToken) {
  const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${cfg.firebaseApiKey}`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Session expired, sign in again");
  return j; // { id_token, refresh_token, expires_in, user_id }
}
async function setSessionFromTokens(idToken, refreshToken, expiresIn) {
  const look = await idt("lookup", { idToken });
  const u = (look.users || [])[0] || {};
  session = {
    uid: u.localId, email: u.email || "", name: u.displayName || "",
    idToken, refreshToken, expiresAt: Date.now() + (Number(expiresIn) || 3600) * 1000
  };
  saveSession();
  welcome(); // first sign-in only (the server checks)
}
async function idToken() {
  if (!session) throw new Error("Not signed in");
  if (Date.now() > session.expiresAt - 60000) {
    const t = await refresh(session.refreshToken);
    session.idToken = t.id_token; session.refreshToken = t.refresh_token;
    session.expiresAt = Date.now() + Number(t.expires_in) * 1000;
    saveSession();
  }
  return session.idToken;
}

/* ---------- VENTA API on your website ---------- */
async function api(method, route, body) {
  const r = await fetch(`${cfg.apiBase.replace(/\/$/, "")}/api/${route}`, {
    method, headers: { Authorization: `Bearer ${await idToken()}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || `Server error ${r.status}`); e.status = r.status; throw e; }
  return j;
}
function welcome() { api("POST", "welcome").catch((e) => console.warn("welcome email:", e.message)); }

const pub = () => (session ? { signedIn: true, email: session.email, name: session.name, uid: session.uid } : { signedIn: false });
const wrap = (fn) => async (_e, ...a) => { try { return { ok: true, ...(await fn(...a)) }; } catch (e) { return { ok: false, error: e.message, status: e.status }; } };

/* ---------- deep link from the website: venta://auth?state=...&rt=... ---------- */
async function handleDeepLink(url) {
  if (!url || !url.startsWith("venta://")) return;
  try {
    const u = new URL(url);
    const state = u.searchParams.get("state") || "", rt = u.searchParams.get("rt") || "";
    if (!pendingState || state !== pendingState || !rt) return notify({ ok: false, error: "Sign-in link expired. Try again." });
    pendingState = "";
    const t = await refresh(rt);
    await setSessionFromTokens(t.id_token, t.refresh_token, t.expires_in);
    notify({ ok: true, ...pub() });
  } catch (e) {
    notify({ ok: false, error: e.message });
  }
}

function init(config, onAuth) {
  cfg = config; notify = onAuth;
  loadSession();

  ipcMain.handle("auth:status", wrap(async () => {
    if (!ready()) return { configured: false, ...pub() };
    if (session) { try { await idToken(); } catch { session = null; saveSession(); } }
    return { configured: true, ...pub() };
  }));
  ipcMain.handle("auth:signIn", wrap(async (email, password) => {
    const j = await idt("signInWithPassword", { email, password, returnSecureToken: true });
    await setSessionFromTokens(j.idToken, j.refreshToken, j.expiresIn);
    return pub();
  }));
  ipcMain.handle("auth:signUp", wrap(async (email, password, name) => {
    const j = await idt("signUp", { email, password, returnSecureToken: true });
    let tok = j.idToken;
    if (name) { const u = await idt("update", { idToken: tok, displayName: String(name).slice(0, 60), returnSecureToken: true }); tok = u.idToken || tok; }
    await setSessionFromTokens(tok, j.refreshToken, j.expiresIn);
    return pub();
  }));
  ipcMain.handle("auth:reset", wrap(async (email) => {
    await idt("sendOobCode", { requestType: "PASSWORD_RESET", email });
    return {};
  }));
  ipcMain.handle("auth:google", wrap(async () => {
    pendingState = crypto.randomBytes(24).toString("hex");
    await shell.openExternal(`${cfg.apiBase.replace(/\/$/, "")}/login.html?state=${pendingState}`);
    return {};
  }));
  ipcMain.handle("auth:signOut", wrap(async () => { session = null; saveSession(); return {}; }));

  ipcMain.handle("store:me", wrap(async () => api("GET", "me")));
  ipcMain.handle("store:checkout", wrap(async (product) => {
    const j = await api("POST", "checkout", { product });
    await shell.openExternal(j.url); // Paddle secure checkout in the player's browser
    return { id: j.id };
  }));
}

module.exports = { init, handleDeepLink };
