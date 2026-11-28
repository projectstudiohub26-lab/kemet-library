const { INDEX_PATH, OVERRIDES_PATH, readJson } = require('./_lib');
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  const [idx, ov] = await Promise.all([
    readJson(INDEX_PATH, null),
    readJson(OVERRIDES_PATH, null),
  ]);
  res.json({ url: idx.url, overridesUrl: ov.url });
};
