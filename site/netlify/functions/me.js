// GET /api/me — who is signed in and which games they own.
const { firebase, requireUser, json, fail } = require("../lib/venta");

exports.handler = async (event) => {
  try {
    const user = await requireUser(event);
    const snap = await firebase().firestore().collection("users").doc(user.uid).get();
    const d = snap.exists ? snap.data() : {};
    return json(200, {
      uid: user.uid, email: user.email || "", name: user.name || d.name || "",
      owned: d.owned || {}
    });
  } catch (err) {
    return fail(err);
  }
};
