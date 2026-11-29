// Vercel serverless function: checks the Budgeting passcode on the server.
// 5 wrong attempts within 60 seconds from the same address lock that address for 5 minutes (counted in Supabase).
import crypto from 'node:crypto';

const sha = (s) => crypto.createHash('sha256').update(s).digest();
const SB_URL = process.env.VITE_SUPABASE_URL || 'https://tvlfxyfbyhotqgigurec.supabase.co';
const SB_KEY = process.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR2bGZ4eWZieWhvdHFnaWd1cmVjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI5NTg3MjAsImV4cCI6MjEwODUzNDcyMH0.st0wVPcahaEhl1pA0MslvyduQZSo9Bu_rMWboG1LGJo';

async function rpc(name, args) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error('limit service ' + r.status);
  return r.json();
}

const lockedMsg = (s) => `Too many wrong attempts. Try again in ${Math.max(1, Math.ceil(s / 60))} minute(s).`;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  const configured = (process.env.BUDGETING_PASSCODE || '').trim();
  const body = typeof req.body === 'string' ? safeParse(req.body) : req.body || {};
  const raw = typeof body.passcode === 'string' ? body.passcode.trim() : '';
  if (!raw) return res.status(400).json({ error: 'Please enter the budgeting passcode.' });
  if (!configured) return res.status(409).json({ error: 'Budgeting passcode has not been set up yet.' });

  const ip = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'unknown').split(',')[0].trim();
  try {
    const left = await rpc('budgeting_lock_left', { p_key: ip });
    if (left > 0) return res.status(429).json({ error: lockedMsg(left), retryAfter: left });
  } catch (_) {
    // If the counter is unreachable we still check the passcode (the 600 ms delay below still slows guessing).
  }

  if (!crypto.timingSafeEqual(sha(raw), sha(configured))) {
    await new Promise((r) => setTimeout(r, 600)); // slow down guessing
    try {
      const left = await rpc('budgeting_record_fail', { p_key: ip });
      if (left > 0) return res.status(429).json({ error: lockedMsg(left), retryAfter: left });
    } catch (_) { /* ignore */ }
    return res.status(401).json({ error: 'Incorrect budgeting passcode. Please try again.' });
  }
  return res.status(200).json({ unlocked: true });
}

function safeParse(s) {
  try { return JSON.parse(s); } catch { return {}; }
}
