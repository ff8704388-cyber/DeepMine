import crypto from 'crypto';
import { neon } from '@neondatabase/serverless';

function verifyTelegramInitData(initData) {
  if (!initData || !process.env.BOT_TOKEN) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(process.env.BOT_TOKEN).digest();
  const expectedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  if (expectedHash !== hash) return null;
  const userRaw = params.get('user');
  return userRaw ? JSON.parse(userRaw) : null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const { initData } = req.body || {};
    const tgUser = verifyTelegramInitData(initData);
    if (!tgUser?.id) return res.status(401).json({ error: 'Unauthorized' });

    const sql = neon(process.env.DATABASE_URL);
    const tid = Number(tgUser.id);
    const uname = tgUser.username || tgUser.first_name || 'tho_mo';

    await sql`
      INSERT INTO players (telegram_id, username)
      VALUES (${tid}, ${uname})
      ON CONFLICT (telegram_id) DO UPDATE SET username = EXCLUDED.username
    `;

    const [player] = await sql`SELECT * FROM players WHERE telegram_id = ${tid}`;
    const elapsedSec = Math.max(0, Math.floor((Date.now() - new Date(player.updated_at).getTime()) / 1000));
    const autoRate = (1.5 + (player.auto_lv - 1) * 1.8) * player.prestige_mult;
    const maxStorage = 50 + (player.storage_lv - 1) * 45;
    const offlineOre = Math.min(maxStorage - player.storage_ore, elapsedSec * autoRate);

    let updatedPlayer = player;
    if (offlineOre > 0.5) {
      const newOre = Math.min(maxStorage, player.storage_ore + offlineOre);
      const regenEnergy = Math.min(player.max_energy, player.energy + Math.floor(elapsedSec / 15));
      const [row] = await sql`
        UPDATE players SET storage_ore = ${newOre}, energy = ${regenEnergy}, updated_at = NOW()
        WHERE telegram_id = ${tid} RETURNING *
      `;
      updatedPlayer = row;
    }

    const [boss] = await sql`SELECT * FROM boss_state WHERE id = 1`;
    const leaderboard = await sql`SELECT username, total_damage FROM boss_contributions ORDER BY total_damage DESC LIMIT 10`;
    return res.status(200).json({ player: updatedPlayer, offlineGained: Math.floor(offlineOre), boss, leaderboard });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
