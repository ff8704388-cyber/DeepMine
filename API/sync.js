import { neon } from '@neondatabase/serverless';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const sql = neon(process.env.DATABASE_URL);
  const { initData, coins, gems, energy } = req.body;

  try {
    // Lưu hoặc cập nhật người dùng
    await sql`
      INSERT INTO users (init_data, coins, gems, energy, updated_at)
      VALUES (${initData}, ${coins}, ${gems}, ${energy}, NOW())
      ON CONFLICT (init_data)
      DO UPDATE SET
        coins = EXCLUDED.coins,
        gems = EXCLUDED.gems,
        energy = EXCLUDED.energy,
        updated_at = NOW();
    `;

    return res.status(200).json({ status: 'success' });
  } catch (error) {
    console.error('Sync error:', error);
    return res.status(500).json({ error: 'Sync failed' });
  }
}