// GET /api/assets/icon?path=/ui/zzz/IconRole01.png
//
// Tiny, locked-down image proxy for agent / W-Engine / disc icons.
//
// Why it exists: the "build card" feature draws icons onto a <canvas> and
// exports it as a PNG. A canvas that has drawn a cross-origin image WITHOUT
// CORS headers is "tainted" and refuses to export. Serving the icons through
// our own API (which already sends the right CORS headers) guarantees the
// export works, whatever the icon CDN does.
//
// Safety: this is NOT a general proxy. The host is fixed, the path must match
// a strict allow-list pattern (/ui/zzz/... .png, no dots/".." in directories),
// the response must be an image, and it is size-capped.

const ICON_HOST = 'https://enka.network';
const ICON_PATH_PATTERN = /^\/ui\/zzz\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.png$/;
const MAX_ICON_BYTES = 2 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 8000;

async function getIcon(req, res, next) {
  const iconPath = req.query.path;

  if (typeof iconPath !== 'string' || iconPath.length > 200 || !ICON_PATH_PATTERN.test(iconPath)) {
    return res.status(400).json({ message: 'Invalid icon path.' });
  }

  try {
    const upstream = await fetch(`${ICON_HOST}${iconPath}`, {
      headers: { 'User-Agent': process.env.ENKA_USER_AGENT || 'zzz-companion-app' },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    if (!upstream.ok) {
      return res.status(upstream.status === 404 ? 404 : 502).json({ message: 'Icon not available.' });
    }

    const contentType = upstream.headers.get('content-type') || '';
    if (!contentType.startsWith('image/')) {
      return res.status(502).json({ message: 'Icon not available.' });
    }

    const body = Buffer.from(await upstream.arrayBuffer());
    if (body.length > MAX_ICON_BYTES) {
      return res.status(502).json({ message: 'Icon not available.' });
    }

    res.set({
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=86400',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
    return res.status(200).send(body);
  } catch (err) {
    err.status = 502;
    err.message = 'Could not fetch the icon.';
    return next(err);
  }
}

module.exports = { getIcon, ICON_PATH_PATTERN };
