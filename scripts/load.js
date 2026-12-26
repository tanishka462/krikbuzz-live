import WebSocket from 'ws';
const url = (process.argv[2] || 'ws://localhost:3000') + '/ws?matchId=demo';
const seen = new Map();
for (let i = 0; i < 50; i++) new WebSocket(url).on('message', d => {
  const m = JSON.parse(d); if (m.type !== 'ball') return;
  if (!seen.has(m.seq)) seen.set(m.seq, []); seen.get(m.seq).push(Date.now());
});
setTimeout(() => {
  const full = [...seen.values()].filter(t => t.length === 50);
  console.log(`${full.length} balls reached all 50 clients; worst spread ${Math.max(...full.map(t => Math.max(...t) - Math.min(...t)))} ms`);
  process.exit();
}, 15000);
