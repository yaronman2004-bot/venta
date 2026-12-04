// GET /api/me — who is signed in and which games they own.
const { requireUser, stores, getUser, json, fail } = require("../lib/venta");

exports.handler = async (event) => {
  try {
    const user = await requireUser(event);
    const d = await getUser(stores(event), user.uid);
    return json(200, { uid: user.uid, email: user.email, name: user.name || d.name || "", owned: d.owned || {} });
  } catch (err) {
    console.error(err);
    return fail(err);
  }
};
