import { getDb } from '../lib/db.js';
import { verifyTelegramInitData } from '../lib/telegramAuth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { initData } = req.body || {};
    const tgUser = verifyTelegramInitData(initData);
    if (!tgUser?.id) {
      return res.status(401).json({ error: 'Unauthorized Telegram initData' });
    }

    const sql = getDb();
    const tid = Number(tgUser.id);
    const uname = tgUser.username || tgUser.first_name || 'tho_mo';

    // Tạo user mới nếu chưa có
    await sql`
      INSERT INTO players (telegram_id, username)
      VALUES (${tid}, ${uname})
      ON CONFLICT (telegram_id) DO UPDATE SET username = EXCLUDED.username
    `;

    const [player] = await sql`SELECT * FROM players WHERE telegram_id = ${tid}`;

    // Tính sản lượng đào tự động trong thời gian offline
    const now = Date.now();
    const last = new Date(player.updated_at).getTime();
    const elapsedSec = Math.max(0, Math.floor((now - last) / 1000));

    const autoRate = (1.5 + (player.auto_lv - 1) * 1.8) * player.prestige_mult;
    const maxStorage = 50 + (player.storage_lv - 1) * 45;
    const offlineOre = Math.min(maxStorage - player.storage_ore, elapsedSec * autoRate);

    let updatedPlayer = player;
    if (offlineOre > 0.5) {
      const newOre = Math.min(maxStorage, player.storage_ore + offlineOre);
      const regenEnergy = Math.min(player.max_energy, player.energy + Math.floor(elapsedSec / 15));
      const [row] = await sql`
        UPDATE players
        SET storage_ore = ${newOre}, energy = ${regenEnergy}, updated_at = NOW()
        WHERE telegram_id = ${tid}
        RETURNING *
      `;
      updatedPlayer = row;
    }

    const [boss] = await sql`SELECT * FROM boss_state WHERE id = 1`;
    const leaderboard = await sql`
      SELECT username, total_damage
      FROM boss_contributions
      ORDER BY total_damage DESC
      LIMIT 10
    `;

    return res.status(200).json({
      player: updatedPlayer,
      offlineGained: Math.floor(offlineOre),
      boss,
      leaderboard
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}