// POST /api/welcome — sends the welcome email once per account.
// The launcher calls this after every sign-in; it only emails the first time.
const { requireUser, stores, getUser, updateUser, json, fail, siteUrl } = require("../lib/venta");

const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "POST only" });
  try {
    const user = await requireUser(event);
    const s = stores(event);
    const d = await getUser(s, user.uid);
    if (d.welcomedAt) return json(200, { sent: false });
    const profile = { email: user.email, name: user.name || d.name || "", createdAt: d.createdAt || new Date().toISOString() };
    if (!user.email || !process.env.RESEND_API_KEY) { await updateUser(s, user.uid, profile); return json(200, { sent: false, reason: "email not configured" }); }
    await updateUser(s, user.uid, { ...profile, welcomedAt: new Date().toISOString() });

    const name = esc(user.name || user.email.split("@")[0]);
    const html = `<div style="font-family:Arial,sans-serif;background:#0c0c10;color:#f5f5f7;padding:32px">
      <div style="max-width:520px;margin:0 auto;background:#17171d;border-radius:14px;padding:32px">
        <h1 style="margin:0 0 12px;font-size:26px">Welcome to VENTA, ${name}!</h1>
        <p style="color:#c9c9d3;line-height:1.6">Your account is ready. Open VENTA to get <b>FIVE O'CLOCK</b> and download <b>KILL ENGINE</b> for free.</p>
        <p style="color:#c9c9d3;line-height:1.6">Signed up with: ${esc(user.email)}</p>
        <a href="${siteUrl()}" style="display:inline-block;margin-top:12px;background:#2b7fff;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold">Open VENTA website</a>
        <p style="color:#77778a;font-size:12px;margin-top:28px">If you didn't create this account, you can ignore this email.</p>
      </div></div>`;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.EMAIL_FROM || "VENTA <onboarding@resend.dev>", to: [user.email], subject: "Welcome to VENTA", html })
    });
    if (!r.ok) {
      await updateUser(s, user.uid, { welcomedAt: null }); // retry next sign-in
      console.error("Resend error", r.status, await r.text());
      return json(502, { error: "Email service error" });
    }
    return json(200, { sent: true });
  } catch (err) {
    console.error(err);
    return fail(err);
  }
};
