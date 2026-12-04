// POST /api/paddle-webhook — Paddle calls this after a payment.
// Only here (signature-checked) is a game marked as owned.
const crypto = require("crypto");
const { stores, updateUser, json } = require("../lib/venta");

function verify(raw, header, secret) {
  // Paddle-Signature: ts=1671552777;h1=eb4d0dc8...
  const parts = Object.fromEntries(String(header || "").split(";").map((p) => p.split("=")));
  if (!parts.ts || !parts.h1 || !secret) return false;
  if (Math.abs(Date.now() / 1000 - Number(parts.ts)) > 300) return false; // 5 min replay window
  const expected = crypto.createHmac("sha256", secret).update(`${parts.ts}:${raw}`).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(parts.h1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

exports.handler = async (event) => {
  const raw = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  const sig = event.headers["paddle-signature"] || event.headers["Paddle-Signature"];
  if (!verify(raw, sig, process.env.PADDLE_WEBHOOK_SECRET)) return json(400, { error: "Bad signature" });

  const evt = JSON.parse(raw);
  const s = stores(event);

  if (evt.event_type === "transaction.completed" || evt.event_type === "transaction.paid") {
    const t = evt.data;
    const cd = t.custom_data || {};
    if (cd.uid && cd.product) {
      await updateUser(s, cd.uid, { owned: { [cd.product]: true } });
      await s.purchases.setJSON(t.id, {
        uid: cd.uid, product: cd.product, status: t.status,
        total: t.details && t.details.totals ? t.details.totals.grand_total : null,
        currency: t.currency_code || "", paidAt: new Date().toISOString()
      });
    }
  }

  // Refund approved in Paddle → take the game back
  if ((evt.event_type === "adjustment.created" || evt.event_type === "adjustment.updated")
      && evt.data.action === "refund" && evt.data.status === "approved") {
    const p = await s.purchases.get(evt.data.transaction_id, { type: "json" });
    if (p) {
      await updateUser(s, p.uid, { owned: { [p.product]: false } });
      await s.purchases.setJSON(evt.data.transaction_id, { ...p, status: "refunded" });
    }
  }
  return json(200, { received: true });
};

module.exports.verify = verify;
