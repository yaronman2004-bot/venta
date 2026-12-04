// VENTA launcher — Electron main process
// Reads manifest.json from your server, downloads FIVE O'CLOCK / KILL ENGINE (zip),
// installs them into the player's VENTA library, updates them when a newer version
// is published, and launches the .exe.
const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const { spawn, execFile } = require("child_process");
const https = require("https");
const http = require("http");

let win;
let manifest = null;           // last manifest fetched from the server
let manifestError = "";
const running = { game: null, engine: null };
const jobs = { game: null, engine: null };
const NAMES = { game: "FIVE O'CLOCK", engine: "KILL ENGINE" };
const auth = require("./auth");

// venta:// links (Google sign-in coming back from the website)
if (process.defaultApp && process.argv.length >= 2) app.setAsDefaultProtocolClient("venta", process.execPath, [path.resolve(process.argv[1])]);
else app.setAsDefaultProtocolClient("venta");
const linkIn = (argv) => (argv || []).find((a) => typeof a === "string" && a.startsWith("venta://"));

/* ---------- config ---------- */
const defaultsPath = path.join(__dirname, "config.json");
const userPath = () => path.join(app.getPath("userData"), "venta-config.json");
const defaultLibrary = () => path.join(app.getPath("home"), "VENTA Library");

function loadConfig() {
  const d = JSON.parse(fs.readFileSync(defaultsPath, "utf8"));
  let u = {};
  try { u = JSON.parse(fs.readFileSync(userPath(), "utf8")); } catch {}
  return {
    manifestUrl: d.manifestUrl, launcherVersion: d.launcherVersion || app.getVersion(),
    checkoutUrl: d.checkoutUrl || "", library: u.library || defaultLibrary(),
    game: { ...d.game, ...(u.game || {}) }, engine: { ...d.engine, ...(u.engine || {}) }
  };
}
function saveUser(patch) {
  let u = {};
  try { u = JSON.parse(fs.readFileSync(userPath(), "utf8")); } catch {}
  for (const k of Object.keys(patch)) {
    u[k] = patch[k] && typeof patch[k] === "object" && !Array.isArray(patch[k]) ? { ...(u[k] || {}), ...patch[k] } : patch[k];
  }
  fs.mkdirSync(path.dirname(userPath()), { recursive: true });
  fs.writeFileSync(userPath(), JSON.stringify(u, null, 2));
}
const valid = (k) => k === "game" || k === "engine";
const isFile = (p) => { try { return !!p && fs.statSync(p).isFile(); } catch { return false; } };
const installDir = (cfg, kind) => path.join(cfg.library, cfg[kind].folder);
const exePath = (cfg, kind) => cfg[kind].exe || path.join(installDir(cfg, kind), cfg[kind].exeName);
const send = (ch, data) => win && !win.isDestroyed() && win.webContents.send(ch, data);

// "1.2.10" > "1.2.9"
function newer(a, b) {
  const pa = String(a || "0").split(/[.\-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b || "0").split(/[.\-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}
function findFile(dir, name, depth = 0) {
  if (depth > 4) return null;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) if (e.isFile() && e.name.toLowerCase() === name.toLowerCase()) return path.join(dir, e.name);
  for (const e of entries) if (e.isDirectory()) { const f = findFile(path.join(dir, e.name), name, depth + 1); if (f) return f; }
  return null;
}

/* ---------- network ---------- */
function get(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https") ? https : http;
    const req = lib.get(url, { headers: { "User-Agent": "VENTA-Launcher", "Cache-Control": "no-cache" } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 8) {
        res.resume();
        return resolve(get(new URL(res.headers.location, url).toString(), redirects + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error("Server answered HTTP " + res.statusCode)); }
      resolve({ res, req });
    });
    req.on("error", reject);
    req.setTimeout(30000, () => req.destroy(new Error("Connection timed out")));
  });
}
async function fetchManifest() {
  const cfg = loadConfig();
  if (!cfg.manifestUrl || cfg.manifestUrl.includes("YOUR-SITE")) { manifestError = "manifestUrl is not set in config.json"; return null; }
  try {
    const { res } = await get(cfg.manifestUrl + (cfg.manifestUrl.includes("?") ? "&" : "?") + "t=" + Date.now());
    let body = "";
    res.setEncoding("utf8");
    for await (const chunk of res) body += chunk;
    manifest = JSON.parse(body);
    manifestError = "";
  } catch (err) {
    manifestError = err.message;
  }
  return manifest;
}
async function downloadTo(url, dest, job, onProgress) {
  const { res, req } = await get(url);
  job.req = req;
  const total = +res.headers["content-length"] || 0;
  return new Promise((resolve, reject) => {
    let got = 0, last = Date.now(), lastGot = 0;
    const out = fs.createWriteStream(dest);
    res.on("data", (c) => {
      got += c.length;
      const now = Date.now();
      if (now - last > 350) { onProgress({ got, total, speed: (got - lastGot) / ((now - last) / 1000) }); last = now; lastGot = got; }
    });
    res.pipe(out);
    out.on("finish", () => out.close(() => (total && got < total ? reject(new Error("Download incomplete")) : resolve(dest))));
    out.on("error", reject);
    res.on("error", reject);
    res.on("aborted", () => reject(new Error(job.canceled ? "canceled" : "Connection lost")));
  });
}
function extractZip(zip, dest) {
  fs.mkdirSync(dest, { recursive: true });
  return new Promise((resolve, reject) => {
    const win32 = process.platform === "win32";
    const tar = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
    const ps = () => execFile("powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force`],
      { maxBuffer: 1 << 26 }, (err) => (err ? reject(err) : resolve()));
    if (win32 && !isFile(tar)) return ps();
    execFile(win32 ? tar : "unzip", win32 ? ["-xf", zip, "-C", dest] : ["-o", "-q", zip, "-d", dest], { maxBuffer: 1 << 26 },
      (err) => { if (!err) return resolve(); if (win32) ps(); else reject(err); });
  });
}

/* ---------- window ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 980, minHeight: 640,
    backgroundColor: "#101014", title: "VENTA", autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.loadFile(path.join(__dirname, "app", "index.html"));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
}

/* ---------- status ---------- */
function status() {
  const cfg = loadConfig();
  const one = (k) => {
    const exe = exePath(cfg, k);
    const found = isFile(exe);
    const latest = manifest && manifest[k] ? manifest[k] : null;
    const installed = cfg[k].version || "";
    return {
      path: exe, dir: installDir(cfg, k), found, running: !!running[k], installing: !!jobs[k],
      installedVersion: installed, latestVersion: latest ? latest.version : "", notes: latest ? latest.notes || "" : "",
      size: latest ? latest.size || "" : "", canDownload: !!(latest && latest.url),
      updateAvailable: !!(found && latest && latest.url && (!installed || newer(latest.version, installed))),
      available: !!(latest && latest.available)
    };
  };
  const L = manifest && manifest.launcher;
  return {
    library: cfg.library, game: one("game"), engine: one("engine"), checkoutUrl: cfg.checkoutUrl,
    online: !!manifest && !manifestError, manifestError,
    launcher: { version: cfg.launcherVersion, latest: L ? L.version : "", url: L ? L.url : "", update: !!(L && newer(L.version, cfg.launcherVersion)) }
  };
}
ipcMain.handle("venta:status", () => status());
ipcMain.handle("venta:checkUpdates", async () => { await fetchManifest(); return status(); });

/* ---------- launch ---------- */
ipcMain.handle("venta:launch", (_e, kind) => {
  if (!valid(kind)) return { ok: false, error: "bad-kind" };
  const cfg = loadConfig();
  const exe = exePath(cfg, kind);
  if (!isFile(exe)) return { ok: false, error: "not-found", path: exe };
  if (jobs[kind]) return { ok: false, error: "installing" };
  if (running[kind]) return { ok: false, error: "already-running" };
  try {
    const child = spawn(exe, cfg[kind].args || [], { cwd: path.dirname(exe), detached: true, stdio: "ignore" });
    running[kind] = child;
    child.on("error", (err) => { running[kind] = null; send("venta:exit", { kind, error: err.message }); });
    child.on("exit", (code) => { running[kind] = null; send("venta:exit", { kind, code }); });
    child.unref();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

/* ---------- install & update (same flow) ----------
   1. download the zip from manifest[kind].url to temp
   2. extract into "<folder>.new"
   3. swap: old folder -> "<folder>.old", new -> folder, delete old
   The current install keeps working until the new one is fully ready. */
ipcMain.handle("venta:install", async (_e, kind) => {
  if (!valid(kind)) return { ok: false };
  if (jobs[kind]) return { ok: false, error: "already-installing" };
  if (running[kind]) return { ok: false, error: `Close ${NAMES[kind]} before updating` };
  await fetchManifest();
  const entry = manifest && manifest[kind];
  if (!entry || !entry.url) return { ok: false, error: manifestError || "No download in manifest.json" };
  const cfg = loadConfig();
  const dir = installDir(cfg, kind), fresh = dir + ".new", old = dir + ".old";
  const zip = path.join(app.getPath("temp"), `venta-${kind}-${Date.now()}.zip`);
  const job = (jobs[kind] = { req: null, canceled: false });
  try {
    fs.mkdirSync(cfg.library, { recursive: true });
    await downloadTo(entry.url, zip, job, (p) => send("venta:progress", { kind, phase: "download", ...p }));
    if (job.canceled) throw new Error("canceled");
    send("venta:progress", { kind, phase: "extract" });
    fs.rmSync(fresh, { recursive: true, force: true });
    await extractZip(zip, fresh);
    const found = findFile(fresh, cfg[kind].exeName);
    if (!found) throw new Error(`${cfg[kind].exeName} was not found inside the zip`);
    fs.rmSync(old, { recursive: true, force: true });
    if (fs.existsSync(dir)) fs.renameSync(dir, old);
    fs.renameSync(fresh, dir);
    fs.rmSync(old, { recursive: true, force: true });
    const exe = path.join(dir, path.relative(fresh, found));
    saveUser({ [kind]: { exe, version: entry.version } });
    send("venta:progress", { kind, phase: "done" });
    return { ok: true, version: entry.version };
  } catch (err) {
    fs.rmSync(fresh, { recursive: true, force: true });
    if (!fs.existsSync(dir) && fs.existsSync(old)) { try { fs.renameSync(old, dir); } catch {} }
    return { ok: false, error: job.canceled ? "canceled" : err.message };
  } finally {
    jobs[kind] = null;
    try { fs.unlinkSync(zip); } catch {}
  }
});

ipcMain.handle("venta:cancel", (_e, kind) => {
  const job = valid(kind) && jobs[kind];
  if (!job) return { ok: false };
  job.canceled = true;
  if (job.req) job.req.destroy(new Error("canceled"));
  return { ok: true };
});

ipcMain.handle("venta:uninstall", async (_e, kind) => {
  if (!valid(kind)) return { ok: false };
  if (running[kind]) return { ok: false, error: `Close ${NAMES[kind]} first` };
  const cfg = loadConfig();
  const dir = installDir(cfg, kind);
  const { response } = await dialog.showMessageBox(win, {
    type: "warning", buttons: ["Uninstall", "Cancel"], defaultId: 1, cancelId: 1,
    title: "Uninstall " + NAMES[kind], message: `Uninstall ${NAMES[kind]}?`, detail: `This deletes the folder:\n${dir}`
  });
  if (response !== 0) return { ok: false, canceled: true };
  if (path.dirname(dir) !== path.resolve(cfg.library)) return { ok: false, error: "unsafe path" };
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (err) { return { ok: false, error: err.message }; }
  saveUser({ [kind]: { exe: "", version: "" } });
  return { ok: true };
});

/* ---------- locate / folders / links ---------- */
ipcMain.handle("venta:locate", async (_e, kind) => {
  if (!valid(kind)) return { ok: false };
  const cfg = loadConfig();
  const res = await dialog.showOpenDialog(win, {
    title: "Locate " + NAMES[kind], defaultPath: cfg.library, properties: ["openFile"],
    filters: [{ name: "Programs", extensions: ["exe"] }, { name: "All files", extensions: ["*"] }]
  });
  if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true };
  saveUser({ [kind]: { exe: res.filePaths[0] } });
  return { ok: true, path: res.filePaths[0] };
});
ipcMain.handle("venta:chooseLibrary", async () => {
  const cfg = loadConfig();
  const res = await dialog.showOpenDialog(win, { title: "Choose VENTA library folder", defaultPath: cfg.library, properties: ["openDirectory", "createDirectory"] });
  if (res.canceled || !res.filePaths[0]) return { ok: false };
  saveUser({ library: res.filePaths[0] });
  return { ok: true, path: res.filePaths[0] };
});
ipcMain.handle("venta:openFolder", (_e, kind) => {
  if (!valid(kind)) return { ok: false };
  const exe = exePath(loadConfig(), kind);
  if (isFile(exe)) { shell.showItemInFolder(exe); return { ok: true }; }
  return { ok: false };
});
ipcMain.handle("venta:openExternal", (_e, url) => {
  if (typeof url === "string" && /^https:\/\//.test(url)) { shell.openExternal(url); return { ok: true }; }
  return { ok: false };
});

/* ---------- lifecycle ---------- */
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_e, argv) => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
    auth.handleDeepLink(linkIn(argv));
  });
  app.on("open-url", (e, url) => { e.preventDefault(); auth.handleDeepLink(url); }); // macOS
  app.whenReady().then(async () => {
    auth.init(JSON.parse(fs.readFileSync(defaultsPath, "utf8")), (r) => send("venta:auth", r));
    createWindow();
    const first = linkIn(process.argv);
    if (first) win.webContents.once("did-finish-load", () => auth.handleDeepLink(first));
    await fetchManifest();
    send("venta:refresh", {});
    // check for updates every 30 minutes
    setInterval(async () => { await fetchManifest(); send("venta:refresh", {}); }, 30 * 60 * 1000);
  });
  app.on("window-all-closed", () => app.quit());
}
