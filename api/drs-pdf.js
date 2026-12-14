module.exports = async function handler(req, res) {
  const origin = String(req.headers.origin || '');
  const allowed = origin === 'https://monotrans.vercel.app' || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
  res.setHeader('Access-Control-Allow-Origin', allowed ? origin : 'https://monotrans.vercel.app');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const orderId = String(req.query.orderId || '').replace(/\D/g, '');
  if (!orderId) return res.status(400).json({ error: 'Missing orderId' });

  try {
    const upstream = await fetch(`https://webservices.al-dawaa.com/drs/pdf.transfer.php?orderId=${orderId}`);
    if (!upstream.ok) return res.status(upstream.status).json({ error: `Upstream ${upstream.status}` });
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.status(200).send(buf);
  } catch (e) {
    return res.status(502).json({ error: e.message || 'Fetch failed' });
  }
}
