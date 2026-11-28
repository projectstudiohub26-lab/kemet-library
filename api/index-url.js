const { INDEX_PATH, readJson } = require('./_lib');
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  const idx = await readJson(INDEX_PATH, null);
  res.json({ url: idx.url });
};
