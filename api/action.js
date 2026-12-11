```javascript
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

function getOreValue(depth) {
  if (depth >= 80) return 28;
  if (depth >= 50) return 15;
  if (depth >= 25) return 8;
  if (depth >= 10) return 4;
  return 2;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const { initData, action, payload } = req.body || {};
    const tgUser = verifyTelegramInitData(initData);
    if (!tgUser?.id) return res.status(401).json({ error: 'Unauthorized' });

    const sql = neon(process.env.DATABASE_URL);
    const tid = Number(tgUser.id);
    const [p] = await sql`SELECT * FROM players WHERE telegram_id = ${tid}`;
    if (!p) return res.status(404).json({ error: 'Player not found' });

    if (action === 'harvest') {
      const ore = Math.floor(p.storage_ore);
      if (ore <= 0) return res.status(400).json({ error: 'Kho trống' });
      const earned = Math.round(ore * getOreValue(p.depth) * p.prestige_mult);
      const [updated] = await sql`
        UPDATE players SET gold = gold + ${earned}, storage_ore = 0, updated_at = NOW()
        WHERE telegram_id = ${tid} RETURNING *
      `;
      return res.status(200).json({ player: updated, earned });
    }

    if (action === 'upgrade') {
      const key = payload?.key;
      const baseCosts = { drill: 25, auto: 40, storage: 30, luck: 55 };
      const colMap = { drill: 'drill_lv', auto: 'auto_lv', storage: 'storage_lv', luck: 'luck_lv' };
      if (!baseCosts[key]) return res.status(400).json({ error: 'Invalid key' });
      const currentLv = p[colMap[key]];
      const cost = Math.floor(baseCosts[key] * Math.pow(1.48, currentLv - 1));
      if (p.gold < cost) return res.status(400).json({ error: 'Không đủ Xu' });
      const nextLv = currentLv + 1;
      let updated;
      if (key === 'drill') [updated] = await sql`UPDATE players SET gold = gold - ${cost}, drill_lv = ${nextLv}, updated_at = NOW() WHERE telegram_id = ${tid} RETURNING *`;
      if (key === 'auto') [updated] = await sql`UPDATE players SET gold = gold - ${cost}, auto_lv = ${nextLv}, updated_at = NOW() WHERE telegram_id = ${tid} RETURNING *`;
      if (key === 'storage') [updated] = await sql`UPDATE players SET gold = gold - ${cost}, storage_lv = ${nextLv}, updated_at = NOW() WHERE telegram_id = ${tid} RETURNING *`;
      if (key === 'luck') [updated] = await sql`UPDATE players SET gold = gold - ${cost}, luck_lv = ${nextLv}, updated_at = NOW() WHERE telegram_id = ${tid} RETURNING *`;
      return res.status(200).json({ player: updated });
    }

    if (action === 'tnt') {
      if (p.gold < 80) return res.status(400).json({ error: 'Không đủ 80 Xu' });
      const dmg = Math.max(40, Math.round(p.layer_max_hp * 0.6));
      let newLayerHp = p.layer_hp - dmg;
      let newDepth = p.depth;
      let newMaxHp = p.layer_max_hp;
      let bonusGold = 0;
      if (newLayerHp <= 0) {
        newDepth += 1;
        const baseHp = newDepth >= 80 ? 520 : newDepth >= 50 ? 350 : newDepth >= 25 ? 220 : newDepth >= 10 ? 140 : 80;
        newMaxHp = baseHp + newDepth * 4;
        newLayerHp = newMaxHp;
        bonusGold = Math.round(12 * p.prestige_mult);
      }
      const [updated] = await sql`
        UPDATE players SET gold = gold - 80 + ${bonusGold}, depth = ${newDepth}, layer_hp = ${newLayerHp}, layer_max_hp = ${newMaxHp}, updated_at = NOW()
        WHERE telegram_id = ${tid} RETURNING *
      `;
      return res.status(200).json({ player: updated });
    }

    if (action === 'refill_energy') {
      if (p.energy >= p.max_energy || p.gems < 1) return res.status(400).json({ error: 'Không thể hồi' });
      const [updated] = await sql`UPDATE players SET gems = gems - 1, energy = max_energy, updated_at = NOW() WHERE telegram_id = ${tid} RETURNING *`;
      return res.status(200).json({ player: updated });
    }

    if (action === 'ad_reward') {
      const recent = await sql`SELECT id FROM ad_rewards WHERE telegram_id = ${tid} AND created_at > NOW() - INTERVAL '15 seconds' LIMIT 1`;
      if (recent.length > 0) return res.status(200).json({ player: p, deduplicated: true });
      const zoneId = String(payload?.zone || '3616603');
      await sql`INSERT INTO ad_rewards (telegram_id, zone_id, ymid) VALUES (${tid}, ${zoneId}, ${String(tid)})`;
      const [updated] = await sql`
        UPDATE players SET gems = gems + 2, energy = LEAST(max_energy, energy + 5), gold = gold + 50, updated_at = NOW()
        WHERE telegram_id = ${tid} RETURNING *
      `;
      return res.status(200).json({ player: updated });
    }

    if (action === 'prestige') {
      if (p.depth < 50) return res.status(400).json({ error: 'Chưa đạt 50m' });
      const [updated] = await sql`
        UPDATE players SET prestige_mult = prestige_mult + 1, depth = 0, gold = 0, storage_ore = 0,
          layer_hp = 80, layer_max_hp = 80, drill_lv = 1, auto_lv = 1, storage_lv = 1, luck_lv = 1, updated_at = NOW()
        WHERE telegram_id = ${tid} RETURNING *
      `;
      return res.status(200).json({ player: updated });
    }

    if (action === 'hit_boss') {
      if (p.energy < 2) return res.status(400).json({ error: 'Không đủ Thể lực' });
      const dmg = Math.round((8 + (p.drill_lv - 1) * 6) * p.prestige_mult) * 5;
      await sql`UPDATE players SET energy = energy - 2, updated_at = NOW() WHERE telegram_id = ${tid}`;
      await sql`
        INSERT INTO boss_contributions (telegram_id, username, total_damage) VALUES (${tid}, ${p.username}, ${dmg})
        ON CONFLICT (telegram_id) DO UPDATE SET total_damage = boss_contributions.total_damage + ${dmg}
      `;
      const [boss] = await sql`UPDATE boss_state SET hp = hp - ${dmg}, updated_at = NOW() WHERE id = 1 RETURNING *`;
      let bossDefeated = false;
      if (boss.hp <= 0) {
        bossDefeated = true;
        const nextMax = Math.round(boss.max_hp * 1.4);
        await sql`UPDATE boss_state SET hp = ${nextMax}, max_hp = ${nextMax}, updated_at = NOW() WHERE id = 1`;
        await sql`UPDATE players SET gold = gold + 250, gems = gems + 3 WHERE telegram_id = ${tid}`;
      }
      const [updated] = await sql`SELECT * FROM players WHERE telegram_id = ${tid}`;
      const [latestBoss] = await sql`SELECT * FROM boss_state WHERE id = 1`;
      return res.status(200).json({ player: updated, boss: latestBoss, bossDefeated, dmg });
    }

    return res.status(400).json({ error: 'Unknown action' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
```