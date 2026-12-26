import { test } from 'node:test';
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { points, bucketOf, nextBall } from '../logic.js';

test('scoring and buckets', () => {
  assert.equal(bucketOf(5), '0-5'); assert.equal(bucketOf(11), '11+');
  assert.equal(points('0-5', '0-5'), 10); assert.equal(points('0-5', '6-10'), 3); assert.equal(points('0-5', '11+'), 0);
});
test('wides do not count as legal balls', () => {
  const b = nextBall(undefined, () => 0.97);
  assert.equal(b.extra, 'wd'); assert.equal(b.score.overs, '0.0'); assert.equal(b.score.runs, 1);
});
test('API contract', async t => {
  const p = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: '3999', DB_FILE: ':memory:', SIM_MS: '600000', LLM_API_KEY: '' } });
  t.after(() => p.kill());
  await new Promise(r => p.stdout.once('data', r));
  const call = async (path, body, token) => {
    const r = await fetch('http://localhost:3999/api/' + path, body && { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return [r.status, await r.json()];
  };
  assert.equal((await call('health'))[1].status, 'ok');
  const [, { token }] = await call('auth/signup', { email: 'a@b.co', password: 'secret1', name: 'A' });
  assert.equal((await call('matches/demo/simulate', {}, token))[0], 403);
  const pred = { innings: 1, over: 1, bucket: '0-5' };
  assert.equal((await call('matches/demo/predictions', pred, token))[0], 201);
  assert.equal((await call('matches/demo/predictions', pred, token))[0], 409);
  assert.equal((await call('matches/demo/chat', { text: 'you idiot' }, token))[0], 422);
});
