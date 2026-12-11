/**
 * Telegram Bot Webhook đơn giản cho lệnh /start
 * Đăng ký webhook: https://api.telegram.org/bot<BOT_TOKEN>/setWebhook?url=https://your-project.vercel.app/api/webhook
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(200).send('OK');

  try {
    const update = req.body;
    const msg = update?.message;
    if (msg?.text?.startsWith('/start')) {
      const chatId = msg.chat.id;
      const webAppUrl = process.env.WEBAPP_URL;

      await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: '⛏️ Chào mừng đến với DeepMine! Bấm nút bên dưới để bắt đầu đào mỏ kiếm Xu và Đá quý.',
          reply_markup: {
            inline_keyboard: [[
              { text: '🚀 Mở Mỏ Đào Ngay', web_app: { url: webAppUrl } }
            ]]
          }
        })
      });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(200).json({ ok: false });
  }
}
