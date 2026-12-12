import { neon } from '@neondatabase/serverless';

export default async function handler(req, res) {
  try {
    const { ymid, zone_id, telegram_id, secret } = req.query;
    if (process.env.MONETAG_SECRET && secret !== process.env.MONETAG_SECRET) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const tid = Number(telegram_id || ymid);
    if (!tid || Number.isNaN(tid)) return res.status(400).json({ error: 'Missing valid telegram_id' });

    const sql = neon(process.env.DATABASE_URL);
    const recent = await sql`SELECT id FROM ad_rewards WHERE telegram_id = ${tid} AND created_at > NOW() - INTERVAL '15 seconds' LIMIT 1`;
    if (recent.length > 0) return res.status(200).json({ ok: true, deduplicated: true });

    await sql`INSERT INTO ad_rewards (telegram_id, zone_id, ymid) VALUES (${tid}, ${String(zone_id || '12469060')}, ${String(ymid || '')})`;
    await sql`
      UPDATE players SET gems = gems + 20, energy = LEAST(max_energy, energy + 5), gold = gold + 50, updated_at = NOW()
      WHERE telegram_id = ${tid}
    `;
    return res.status(200).json({ ok: true, gems_added: 20 });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}