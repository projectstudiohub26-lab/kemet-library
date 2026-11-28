const { isAuthed } = require('./_lib');
const { handleUpload } = require('@vercel/blob/client');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  if (!isAuthed(req)) return res.status(401).json({ error: 'auth' });
  try {
    const jsonResponse = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async () => ({
        allowedContentTypes: [
          'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic',
          'video/mp4', 'video/quicktime', 'video/webm',
        ],
        maximumSizeInBytes: 100 * 1024 * 1024,
        addRandomSuffix: true,
      }),
      onUploadCompleted: async () => {},
    });
    res.json(jsonResponse);
  } catch (e) {
    res.status(400).json({ error: String((e && e.message) || e) });
  }
};
