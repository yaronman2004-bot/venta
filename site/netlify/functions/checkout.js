// POST /api/checkout  { product: "five-oclock" }
// Creates a Paddle transaction for the signed-in player and returns the payment page URL.
// The card is entered in Paddle's secure checkout — card details never touch VENTA.
const { requireUser, stores, getUser, json, fail, PRODUCTS, siteUrl, paddleApi } = require("../lib/venta");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "POST only" });
  try {
    const user = await requireUser(event);
    const { product = "five-oclock" } = JSON.parse(event.body || "{}");
    const p = PRODUCTS[product];
    if (!p) return json(400, { error: "Unknown product" });

    if (((await getUser(stores(event), user.uid)).owned || {})[product]) return json(409, { error: "You already own this game" });
    if (!process.env.PADDLE_API_KEY || !process.env[p.priceEnv]) return json(503, { error: "Payments aren't set up yet" });

    const r = await fetch(`${paddleApi()}/transactions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.PADDLE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [{ price_id: process.env[p.priceEnv], quantity: 1 }],
        custom_data: { uid: user.uid, product }
      })
    });
    const j = await r.json();
    if (!r.ok) { console.error("Paddle", r.status, JSON.stringify(j)); return json(502, { error: "Payment service error" }); }

    const txn = j.data.id;
    const url = `${siteUrl()}/pay.html?txn=${encodeURIComponent(txn)}&email=${encodeURIComponent(user.email || "")}`;
    return json(200, { url, id: txn });
  } catch (err) {
    console.error(err);
    return fail(err);
  }
};
