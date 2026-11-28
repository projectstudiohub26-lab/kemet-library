const { clearCookie } = require('./_lib');
module.exports = async (req, res) => { clearCookie(res); res.json({ ok: true }); };
