import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import Database from 'better-sqlite3';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'ledi-dev-secret-change-me';
const db = new Database(process.env.DB_PATH || './ledi.db');

app.use(cors({ origin: process.env.CLIENT_ORIGIN || '*', credentials: true }));
app.use(express.json({ limit: '6mb' }));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('tracker', 'partner')),
    widget_token TEXT UNIQUE NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS pairings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tracker_id INTEGER NOT NULL,
    partner_id INTEGER,
    code TEXT UNIQUE NOT NULL,
    is_paused INTEGER DEFAULT 0,
    show_cycle_day INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(tracker_id) REFERENCES users(id),
    FOREIGN KEY(partner_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS cycle_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tracker_id INTEGER NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT,
    FOREIGN KEY(tracker_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS daily_checkins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tracker_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    mood_tags TEXT DEFAULT '[]',
    symptoms TEXT DEFAULT '[]',
    flow_intensity TEXT DEFAULT '',
    journal TEXT DEFAULT '',
    UNIQUE(tracker_id, date),
    FOREIGN KEY(tracker_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id INTEGER NOT NULL,
    tracker_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT,
    image_data TEXT,
    trigger_type TEXT NOT NULL DEFAULT 'anytime',
    trigger_value TEXT DEFAULT '',
    is_favorite INTEGER DEFAULT 0,
    is_read INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(author_id) REFERENCES users(id),
    FOREIGN KEY(tracker_id) REFERENCES users(id)
  );
`);

const PHASE_META = {
  Menstrual: {
    accent: '#C87A6D',
    bg: '#F9EFEA',
    nudge: 'Warm tea, soft blankets, and a short handwritten note go a long way today.'
  },
  Follicular: {
    accent: '#7FA08A',
    bg: '#EFF5F0',
    nudge: 'Fresh energy is rising — a playful message or sharing a fun idea fits well.'
  },
  Ovulatory: {
    accent: '#D4A36A',
    bg: '#FBF5EA',
    nudge: 'Bright, social energy — a great day for a voice note or planning a little date.'
  },
  Luteal: {
    accent: '#8E84A8',
    bg: '#F3F0F7',
    nudge: 'Winding down energy — keep things gentle, cozy, and low-pressure.'
  }
};

function computeCycleState(trackerId) {
  const logs = db
    .prepare('SELECT start_date, end_date FROM cycle_logs WHERE tracker_id = ? ORDER BY start_date DESC LIMIT 12')
    .all(trackerId);

  if (!logs.length) {
    return {
      has_data: false,
      phase: 'Follicular',
      cycle_day: null,
      avg_cycle_length: 28,
      next_period_date: null,
      ...PHASE_META.Follicular
    };
  }

  let avgCycle = 28;
  if (logs.length >= 2) {
    const diffs = [];
    for (let i = 0; i < logs.length - 1; i++) {
      const a = new Date(logs[i].start_date);
      const b = new Date(logs[i + 1].start_date);
      const d = Math.round((a - b) / (1000 * 60 * 60 * 24));
      if (d >= 18 && d <= 45) diffs.push(d);
    }
    if (diffs.length) avgCycle = Math.round(diffs.reduce((s, x) => s + x, 0) / diffs.length);
  }

  const latestStart = new Date(logs[0].start_date);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  latestStart.setHours(0, 0, 0, 0);

  const rawDay = Math.floor((today - latestStart) / (1000 * 60 * 60 * 24)) + 1;
  const cycleDay = rawDay > 0 ? ((rawDay - 1) % avgCycle) + 1 : 1;

  let phase = 'Luteal';
  if (cycleDay <= 5) phase = 'Menstrual';
  else if (cycleDay <= Math.round(avgCycle * 0.46)) phase = 'Follicular';
  else if (cycleDay <= Math.round(avgCycle * 0.58)) phase = 'Ovulatory';

  const nextStart = new Date(latestStart);
  nextStart.setDate(latestStart.getDate() + avgCycle);

  return {
    has_data: true,
    phase,
    cycle_day: cycleDay,
    avg_cycle_length: avgCycle,
    next_period_date: nextStart.toISOString().slice(0, 10),
    ...PHASE_META[phase]
  };
}

function getTodayStr() {
  return new Date().toISOString().slice(0, 10);
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not authenticated' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session' });
  }
}

app.post('/api/auth/register', (req, res) => {
  const { name, email, password, role } = req.body;
  if (!name || !email || !password || !['tracker', 'partner'].includes(role)) {
    return res.status(400).json({ error: 'Please fill in all fields.' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase());
  if (existing) return res.status(409).json({ error: 'An account with that email already exists.' });

  const hash = bcrypt.hashSync(password, 10);
  const widgetToken = crypto.randomBytes(24).toString('hex');
  const result = db
    .prepare('INSERT INTO users (name, email, password_hash, role, widget_token) VALUES (?, ?, ?, ?, ?)')
    .run(name.trim(), email.toLowerCase(), hash, role, widgetToken);

  const user = { id: result.lastInsertRowid, name: name.trim(), email: email.toLowerCase(), role, widget_token: widgetToken };
  const token = jwt.sign({ id: user.id, role: user.role, name: user.name }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get((email || '').toLowerCase());
  if (!row || !bcrypt.compareSync(password || '', row.password_hash)) {
    return res.status(401).json({ error: 'Incorrect email or password.' });
  }
  const user = { id: row.id, name: row.name, email: row.email, role: row.role, widget_token: row.widget_token };
  const token = jwt.sign({ id: user.id, role: user.role, name: user.name }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user });
});

app.get('/api/me', requireAuth, (req, res) => {
  const row = db.prepare('SELECT id, name, email, role, widget_token FROM users WHERE id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'User not found' });
  res.json({ user: row });
});

app.post('/api/pairing/generate', requireAuth, (req, res) => {
  if (req.user.role !== 'tracker') return res.status(403).json({ error: 'Only the tracker can generate codes.' });
  const existing = db.prepare('SELECT * FROM pairings WHERE tracker_id = ?').get(req.user.id);
  if (existing) return res.json({ pairing: existing });

  const code = 'LDI-' + Math.floor(100 + Math.random() * 900);
  db.prepare('INSERT INTO pairings (tracker_id, code) VALUES (?, ?)').run(req.user.id, code);
  const pairing = db.prepare('SELECT * FROM pairings WHERE tracker_id = ?').get(req.user.id);
  res.json({ pairing });
});

app.get('/api/pairing/status', requireAuth, (req, res) => {
  if (req.user.role === 'tracker') {
    const pairing = db.prepare('SELECT * FROM pairings WHERE tracker_id = ?').get(req.user.id);
    const partner = pairing?.partner_id
      ? db.prepare('SELECT id, name FROM users WHERE id = ?').get(pairing.partner_id)
      : null;
    return res.json({ pairing: pairing || null, partner });
  }
  const pairing = db.prepare('SELECT id, tracker_id, is_paused, show_cycle_day FROM pairings WHERE partner_id = ?').get(req.user.id);
  const tracker = pairing ? db.prepare('SELECT id, name FROM users WHERE id = ?').get(pairing.tracker_id) : null;
  res.json({ pairing: pairing || null, tracker });
});

app.post('/api/pairing/join', requireAuth, (req, res) => {
  if (req.user.role !== 'partner') return res.status(403).json({ error: 'Only partner accounts can join with a code.' });
  const code = (req.body.code || '').trim().toUpperCase();
  const pairing = db.prepare('SELECT * FROM pairings WHERE code = ?').get(code);
  if (!pairing) return res.status(404).json({ error: 'Code not found. Double-check the 6 characters and try again.' });
  if (pairing.partner_id && pairing.partner_id !== req.user.id) {
    return res.status(409).json({ error: 'This code has already been used by another account.' });
  }
  db.prepare('UPDATE pairings SET partner_id = ? WHERE id = ?').run(req.user.id, pairing.id);
  res.json({ success: true, message: 'Connected! You can now see phase and mood tags only.' });
});

app.patch('/api/pairing/settings', requireAuth, (req, res) => {
  if (req.user.role !== 'tracker') return res.status(403).json({ error: 'Forbidden' });
  const { is_paused, show_cycle_day } = req.body;
  const pairing = db.prepare('SELECT * FROM pairings WHERE tracker_id = ?').get(req.user.id);
  if (!pairing) return res.status(404).json({ error: 'No pairing found.' });
  db.prepare('UPDATE pairings SET is_paused = ?, show_cycle_day = ? WHERE id = ?').run(
    is_paused !== undefined ? (is_paused ? 1 : 0) : pairing.is_paused,
    show_cycle_day !== undefined ? (show_cycle_day ? 1 : 0) : pairing.show_cycle_day,
    pairing.id
  );
  res.json({ pairing: db.prepare('SELECT * FROM pairings WHERE id = ?').get(pairing.id) });
});

app.get('/api/tracker/dashboard', requireAuth, (req, res) => {
  if (req.user.role !== 'tracker') return res.status(403).json({ error: 'Tracker access only.' });
  const cycle = computeCycleState(req.user.id);
  const today = getTodayStr();
  const checkin = db.prepare('SELECT * FROM daily_checkins WHERE tracker_id = ? AND date = ?').get(req.user.id, today);
  const logs = db.prepare('SELECT * FROM cycle_logs WHERE tracker_id = ? ORDER BY start_date DESC LIMIT 6').all(req.user.id);
  const unreadNotes = db.prepare('SELECT COUNT(*) as count FROM notes WHERE tracker_id = ? AND is_read = 0').get(req.user.id).count;

  res.json({
    cycle,
    checkin: checkin
      ? {
          date: checkin.date,
          mood_tags: JSON.parse(checkin.mood_tags || '[]'),
          symptoms: JSON.parse(checkin.symptoms || '[]'),
          flow_intensity: checkin.flow_intensity,
          journal: checkin.journal
        }
      : { date: today, mood_tags: [], symptoms: [], flow_intensity: '', journal: '' },
    logs,
    unread_notes: unreadNotes
  });
});

app.post('/api/tracker/period', requireAuth, (req, res) => {
  if (req.user.role !== 'tracker') return res.status(403).json({ error: 'Tracker access only.' });
  const { start_date, end_date } = req.body;
  if (!start_date) return res.status(400).json({ error: 'Start date is required.' });
  db.prepare('INSERT INTO cycle_logs (tracker_id, start_date, end_date) VALUES (?, ?, ?)').run(
    req.user.id,
    start_date,
    end_date || null
  );
  res.json({ cycle: computeCycleState(req.user.id) });
});

app.post('/api/tracker/checkin', requireAuth, (req, res) => {
  if (req.user.role !== 'tracker') return res.status(403).json({ error: 'Tracker access only.' });
  const today = req.body.date || getTodayStr();
  const { mood_tags = [], symptoms = [], flow_intensity = '', journal = '' } = req.body;
  db.prepare(`
    INSERT INTO daily_checkins (tracker_id, date, mood_tags, symptoms, flow_intensity, journal)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(tracker_id, date) DO UPDATE SET
      mood_tags = excluded.mood_tags,
      symptoms = excluded.symptoms,
      flow_intensity = excluded.flow_intensity,
      journal = excluded.journal
  `).run(req.user.id, today, JSON.stringify(mood_tags), JSON.stringify(symptoms), flow_intensity, journal);
  res.json({ saved: true });
});

function buildPartnerDTO(trackerId, showCycleDay) {
  const cycle = computeCycleState(trackerId);
  const today = getTodayStr();
  const checkin = db.prepare('SELECT mood_tags FROM daily_checkins WHERE tracker_id = ? AND date = ?').get(trackerId, today);
  const moodTags = checkin ? JSON.parse(checkin.mood_tags || '[]') : [];

  return {
    phase: cycle.phase,
    accent: cycle.accent,
    bg: cycle.bg,
    nudge: cycle.nudge,
    cycle_day: showCycleDay ? cycle.cycle_day : null,
    mood_tags: moodTags,
    updated_date: today
  };
}

app.get('/api/partner/dashboard', requireAuth, (req, res) => {
  if (req.user.role !== 'partner') return res.status(403).json({ error: 'Partner access only.' });
  const pairing = db.prepare('SELECT * FROM pairings WHERE partner_id = ?').get(req.user.id);
  if (!pairing) return res.json({ paired: false });
  if (pairing.is_paused) return res.json({ paired: true, paused: true });

  const tracker = db.prepare('SELECT name FROM users WHERE id = ?').get(pairing.tracker_id);
  res.json({
    paired: true,
    paused: false,
    tracker_name: tracker?.name || 'Partner',
    ...buildPartnerDTO(pairing.tracker_id, Boolean(pairing.show_cycle_day))
  });
});

app.get('/api/notes', requireAuth, (req, res) => {
  let trackerId = req.user.id;
  if (req.user.role === 'partner') {
    const pairing = db.prepare('SELECT tracker_id FROM pairings WHERE partner_id = ?').get(req.user.id);
    if (!pairing) return res.json({ notes: [] });
    trackerId = pairing.tracker_id;
  }
  const notes = db.prepare('SELECT * FROM notes WHERE tracker_id = ? ORDER BY created_at DESC').all(trackerId);
  res.json({ notes });
});

app.post('/api/notes', requireAuth, (req, res) => {
  let trackerId = req.user.id;
  if (req.user.role === 'partner') {
    const pairing = db.prepare('SELECT tracker_id FROM pairings WHERE partner_id = ?').get(req.user.id);
    if (!pairing) return res.status(400).json({ error: 'Pair with your partner first.' });
    trackerId = pairing.tracker_id;
  }
  const { title, body = '', image_data = null, trigger_type = 'anytime', trigger_value = '' } = req.body;
  if (!title) return res.status(400).json({ error: 'Please add a short title.' });
  const info = db
    .prepare(
      'INSERT INTO notes (author_id, tracker_id, title, body, image_data, trigger_type, trigger_value) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(req.user.id, trackerId, title.trim(), body.trim(), image_data, trigger_type, trigger_value);
  res.json({ id: info.lastInsertRowid });
});

app.patch('/api/notes/:id/read', requireAuth, (req, res) => {
  if (req.user.role !== 'tracker') return res.status(403).json({ error: 'Forbidden' });
  db.prepare('UPDATE notes SET is_read = 1 WHERE id = ? AND tracker_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

app.patch('/api/notes/:id/favorite', requireAuth, (req, res) => {
  if (req.user.role !== 'tracker') return res.status(403).json({ error: 'Forbidden' });
  db.prepare('UPDATE notes SET is_favorite = 1 - is_favorite WHERE id = ? AND tracker_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

app.get('/api/widget/tracker', (req, res) => {
  const token = req.query.token;
  if (!token) return res.status(401).json({ error: 'Missing widget token' });
  const user = db.prepare("SELECT id, name FROM users WHERE widget_token = ? AND role = 'tracker'").get(token);
  if (!user) return res.status(403).json({ error: 'Invalid token' });

  const cycle = computeCycleState(user.id);
  const unread = db.prepare('SELECT COUNT(*) as count FROM notes WHERE tracker_id = ? AND is_read = 0').get(user.id).count;
  res.json({
    app: 'Ledi',
    role: 'tracker',
    phase: cycle.phase,
    cycle_day: cycle.cycle_day,
    accent: cycle.accent,
    bg: cycle.bg,
    unread_notes: unread
  });
});

app.get('/api/widget/partner', (req, res) => {
  const token = req.query.token;
  if (!token) return res.status(401).json({ error: 'Missing widget token' });
  const user = db.prepare("SELECT id FROM users WHERE widget_token = ? AND role = 'partner'").get(token);
  if (!user) return res.status(403).json({ error: 'Invalid token' });

  const pairing = db.prepare('SELECT * FROM pairings WHERE partner_id = ?').get(user.id);
  if (!pairing) return res.json({ app: 'Ledi', status: 'unpaired', phase: '—', mood_tags: [] });
  if (pairing.is_paused) {
    return res.json({ app: 'Ledi', status: 'paused', phase: 'Paused', accent: '#9B9A97', bg: '#F4F3F1', mood_tags: [] });
  }
  const dto = buildPartnerDTO(pairing.tracker_id, Boolean(pairing.show_cycle_day));
  res.json({ app: 'Ledi', role: 'partner', status: 'active', ...dto });
});

app.listen(PORT, () => console.log(`Ledi server running on http://localhost:${PORT}`));
