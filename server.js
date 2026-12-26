import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, createHmac, timingSafeEqual } from 'node:crypto';
import { BUCKETS, bucketOf, points, nextBall, openOver, template } from './logic.js';
import { commentary, abusive, intentOf, answer } from './ai.js';

const db = new DatabaseSync(process.env.DB_FILE || 'krikbuzz.db');
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE, name TEXT, hash TEXT, role TEXT);
CREATE TABLE IF NOT EXISTS balls(seq INTEGER PRIMARY KEY, game INT, innings INT, over INT, data TEXT);
CREATE INDEX IF NOT EXISTS balls_over ON balls(game,innings,over);
CREATE TABLE IF NOT EXISTS predictions(user_id INT, game INT, innings INT, over INT, bucket TEXT, points INT,
  UNIQUE(user_id,game,innings,over));
CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY, name TEXT, text TEXT, at INT);`);
const get = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);

const SECRET = process.env.JWT_SECRET || randomBytes(32).toString('hex');
const sign = body => createHmac('sha256', SECRET).update(body).digest('base64url');
const makeToken = id => { const b = Buffer.from(JSON.stringify({ id, exp: Date.now() + 6048e5 })).toString('base64url'); return `${b}.${sign(b)}`; };
const hashPw = (pw, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`;
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const publicUser = u => ({ id: u.id, email: u.email, name: u.name, role: u.role });

const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (ADMIN_EMAIL && ADMIN_PASSWORD) run(`INSERT INTO users(email,name,hash,role) VALUES(?,?,?,'admin')
  ON CONFLICT(email) DO UPDATE SET hash=excluded.hash, role='admin'`, ADMIN_EMAIL.toLowerCase(), 'Admin', hashPw(ADMIN_PASSWORD));

const clients = new Set();
const send = (ws, msg) => { if (ws.readyState !== 1) return; if (ws.bufferedAmount > 1e6) return ws.terminate(); ws.send(msg); };
const broadcast = obj => { const m = JSON.stringify(obj); for (const ws of clients) send(ws, m); };
const parse = r => ({ type: 'ball', seq: r.seq, ...JSON.parse(r.data) });
const lastBall = () => { const r = get('SELECT * FROM balls ORDER BY seq DESC LIMIT 1'); return r && parse(r); };
const ballsSince = n => all('SELECT * FROM balls WHERE seq>? ORDER BY seq', n).map(parse);

function bowl() {
  const ball = nextBall(lastBall());
  ball.commentary = template(ball);
  const seq = Number(run('INSERT INTO balls(game,innings,over,data) VALUES(?,?,?,?)',
    ball.game, ball.innings, ball.over, JSON.stringify(ball)).lastInsertRowid);
  const msg = { type: 'ball', seq, ...ball };
  broadcast(msg);
  if (ball.overDone) {
    const rows = all('SELECT data FROM balls WHERE game=? AND innings=? AND over=?', ball.game, ball.innings, ball.over);
    const actual = bucketOf(rows.reduce((t, r) => t + JSON.parse(r.data).runs, 0));
    for (const b of BUCKETS) run('UPDATE predictions SET points=? WHERE game=? AND innings=? AND over=? AND bucket=?',
      points(b, actual), ball.game, ball.innings, ball.over, b);
    broadcast({ type: 'leaderboard' });
  }
  commentary(ball).then(line => { // not awaited: never delays the feed
    if (!line) return;
    ball.commentary = line;
    run('UPDATE balls SET data=? WHERE seq=?', JSON.stringify(ball), seq);
    broadcast({ type: 'commentary', seq, commentary: line });
  }).catch(console.error);
  return msg;
}

const app = express();
app.use(express.json({ limit: '10kb' }));
app.use(express.static(new URL('./public', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1').replace(/%20/g, ' ')));
const fail = (res, code, error) => res.status(code).json({ error });
const auth = (req, res, next) => {
  const [body, sig] = (req.headers.authorization || '').replace('Bearer ', '').split('.');
  if (!body || !sig || !same(sig, sign(body))) return fail(res, 401, 'Log in to continue');
  const p = JSON.parse(Buffer.from(body, 'base64url'));
  req.user = p.exp > Date.now() && get('SELECT * FROM users WHERE id=?', p.id);
  req.user ? next() : fail(res, 401, 'Session expired, log in again');
};
const demo = (req, res, next) => req.params.id === 'demo' ? next() : fail(res, 404, 'Match not found');

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.post('/api/auth/signup', (req, res) => {
  const { email, password, name } = req.body || {};
  if (![email, password, name].every(v => typeof v === 'string') || !/^\S+@\S+\.\S+$/.test(email) || password.length < 6 || !name.trim())
    return fail(res, 400, 'Enter a name, a valid email and a password of 6+ characters');
  const mail = email.toLowerCase();
  if (get('SELECT 1 FROM users WHERE email=?', mail)) return fail(res, 409, 'That email is already registered');
  run("INSERT INTO users(email,name,hash,role) VALUES(?,?,?,'fan')", mail, name.trim().slice(0, 30), hashPw(password));
  const u = get('SELECT * FROM users WHERE email=?', mail);
  res.status(201).json({ token: makeToken(u.id), user: publicUser(u) });
});
app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const u = get('SELECT * FROM users WHERE email=?', String(email).toLowerCase());
  if (!u || !same(u.hash, hashPw(String(password), u.hash.split(':')[0]))) return fail(res, 401, 'Wrong email or password');
  res.json({ token: makeToken(u.id), user: publicUser(u) });
});
app.get('/api/matches', (req, res) => res.json({ matches: [{ id: 'demo', title: 'Jaipur Falcons v Mumbai Tides', status: 'live' }] }));
app.get('/api/matches/:id/balls', demo, (req, res) => res.json({ balls: ballsSince(Number(req.query.since) || 0) }));
app.post('/api/matches/:id/predictions', demo, auth, (req, res) => {
  const { innings, over, bucket } = req.body || {}, open = openOver(lastBall());
  if (!BUCKETS.includes(bucket)) return fail(res, 400, 'Bucket must be 0-5, 6-10 or 11+');
  if (!open || innings !== open.innings || over !== open.over) return fail(res, 409, 'Predictions for that over are not open');
  const r = run('INSERT OR IGNORE INTO predictions(user_id,game,innings,over,bucket) VALUES(?,?,?,?,?)', req.user.id, open.game, innings, over, bucket);
  r.changes ? res.status(201).json({ ok: true }) : fail(res, 409, 'You already predicted this over');
});
app.get('/api/matches/:id/leaderboard', demo, (req, res) => res.json({ leaderboard: all(
  `SELECT u.name, SUM(COALESCE(p.points,0)) AS points FROM predictions p JOIN users u ON u.id=p.user_id
   GROUP BY u.id ORDER BY points DESC, u.name LIMIT 20`) }));
const recent = new Map();
app.get('/api/matches/:id/chat', demo, (req, res) => res.json({ messages: all('SELECT * FROM chat ORDER BY id DESC LIMIT 30').reverse() }));
app.post('/api/matches/:id/chat', demo, auth, async (req, res) => {
  const text = String(req.body?.text || '').trim(), now = Date.now();
  if (!text || text.length > 200) return fail(res, 400, 'Messages need 1 to 200 characters');
  const times = (recent.get(req.user.id) || []).filter(t => now - t < 10000);
  if (times.length >= 5) return fail(res, 429, 'Slow down: 5 messages per 10 seconds');
  recent.set(req.user.id, [...times, now]);
  if (await abusive(text)) return fail(res, 422, 'Message blocked by moderation');
  const msg = { name: req.user.name, text, at: now };
  run('INSERT INTO chat(name,text,at) VALUES(?,?,?)', msg.name, text, now);
  broadcast({ type: 'chat', ...msg });
  res.status(201).json(msg);
});
app.post('/api/matches/:id/ask', demo, auth, async (req, res) => {
  const q = String(req.body?.question || '').slice(0, 200);
  if (!q.trim()) return fail(res, 400, 'Type a question');
  const intent = await intentOf(q), last = lastBall();
  const balls = last ? all('SELECT * FROM balls WHERE game=? ORDER BY seq', last.game).map(parse) : [];
  res.json({ answer: answer(intent, balls) });
});
app.post('/api/matches/:id/simulate', demo, auth, (req, res) =>
  req.user.role === 'admin' ? res.json({ ball: bowl() }) : fail(res, 403, 'Admins only'));
app.use((err, req, res, next) => { console.error(err); fail(res, err.status || 500, 'Request failed'); });

const server = createServer(app);
new WebSocketServer({ server, path: '/ws' }).on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams;
  if (q.get('matchId') !== 'demo') return ws.close(1008, 'Unknown match');
  // Replay and subscribe run synchronously, so no live ball can slip in between.
  const since = q.has('since') ? Number(q.get('since')) || 0 : Math.max(0, (lastBall()?.seq || 0) - 30);
  for (const b of ballsSince(since)) send(ws, JSON.stringify(b));
  clients.add(ws);
  ws.on('close', () => clients.delete(ws));
  ws.on('error', () => clients.delete(ws));
});
server.listen(process.env.PORT || 3000, () => {
  console.log(`Krikbuzz Live on http://localhost:${server.address().port}`);
  setInterval(bowl, Number(process.env.SIM_MS) || 2500);
});
