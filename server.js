const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const fetch = require('node-fetch');

const app = express();
app.use(cors());
app.use(express.json());

// ── Конфиг (через переменные окружения Railway) ──────────────
const BOT_TOKEN   = process.env.BOT_TOKEN;
const CHANNEL     = process.env.CHANNEL_USERNAME || '@biopractika_ru';
const PORT        = process.env.PORT || 3000;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// ── Инициализация таблицы ─────────────────────────────────────
async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS scores (
      user_id     BIGINT PRIMARY KEY,
      first_name  TEXT NOT NULL,
      username    TEXT,
      score       INTEGER NOT NULL DEFAULT 0,
      updated_at  TIMESTAMP DEFAULT NOW()
    )
  `);
  console.log('DB ready');
}

// ── Проверка подписки на канал ────────────────────────────────
// GET /check-sub?user_id=123456789
app.get('/check-sub', async (req, res) => {
  const { user_id } = req.query;
  if (!user_id) return res.status(400).json({ error: 'user_id required' });

  try {
    const url = `https://api.telegram.org/bot${BOT_TOKEN}/getChatMember?chat_id=${CHANNEL}&user_id=${user_id}`;
    const r = await fetch(url);
    const data = await r.json();

    if (!data.ok) return res.status(400).json({ subscribed: false, error: data.description });

    const status = data.result.status;
    // member, administrator, creator = подписан
    const subscribed = ['member','administrator','creator'].includes(status);
    res.json({ subscribed });
  } catch (e) {
    console.error(e);
    res.status(500).json({ subscribed: false, error: e.message });
  }
});

// ── Сохранить результат ───────────────────────────────────────
// POST /score  body: { user_id, first_name, username, score }
app.post('/score', async (req, res) => {
  const { user_id, first_name, username, score } = req.body;
  if (!user_id || !first_name || score === undefined) {
    return res.status(400).json({ error: 'user_id, first_name, score required' });
  }

  try {
    await pool.query(`
      INSERT INTO scores (user_id, first_name, username, score, updated_at)
      VALUES ($1, $2, $3, $4, NOW())
      ON CONFLICT (user_id) DO UPDATE
        SET first_name = EXCLUDED.first_name,
            username   = EXCLUDED.username,
            score      = GREATEST(scores.score, EXCLUDED.score),
            updated_at = NOW()
    `, [user_id, first_name, username || null, score]);

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// ── Глобальный лидерборд ──────────────────────────────────────
// GET /leaderboard?user_id=123456789   (user_id опционально — для подсветки)
app.get('/leaderboard', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT user_id, first_name, username, score
      FROM scores
      ORDER BY score DESC
      LIMIT 10
    `);
    res.json({ leaderboard: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// ── Health check ──────────────────────────────────────────────
app.get('/', (req, res) => res.json({ status: 'ok', service: 'Biopractika API' }));

initDB().then(() => {
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
});
