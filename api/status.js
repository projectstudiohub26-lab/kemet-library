const { CONFIG_PATH, isAuthed, readJson } = require('./_lib');
module.exports = async (req, res) => {
  const cfg = await readJson(CONFIG_PATH, null);
  res.json({ configured: !!(cfg.data && cfg.data.passwordHash), authed: isAuthed(req) });
};
