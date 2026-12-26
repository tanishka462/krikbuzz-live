export const BUCKETS = ['0-5', '6-10', '11+'];
export const bucketOf = r => r <= 5 ? '0-5' : r <= 10 ? '6-10' : '11+';
export const points = (guess, actual) => [10, 3, 0][Math.abs(BUCKETS.indexOf(guess) - BUCKETS.indexOf(actual))];
export const overs = legal => `${Math.floor(legal / 6)}.${legal % 6}`;
export const TEAMS = [
  { name: 'Jaipur Falcons', players: ['A Rathore','V Meena','K Shekhawat','R Bansal','S Qureshi','D Joshi','M Gill','P Nair','T Khan','H Saini','J Das'] },
  { name: 'Mumbai Tides', players: ['R Kulkarni','I Shaikh','N Patil','S Iyer','A Dsouza','K Rane','Y Sawant','F Contractor','B More','G Pillai','L Fernandes'] }];
const OUTCOMES = [[0,34],[1,35],[2,9],[3,1],[4,11],[6,5],['W',5],['wd',3],['nb',1]];
const pick = rnd => { let n = rnd() * 104; for (const [o, w] of OUTCOMES) if ((n -= w) < 0) return o; return 0; };

/** Builds the delivery that follows `p` (the last stored ball, or undefined). */
export function nextBall(p, rnd = Math.random) {
  const fresh = !p || p.matchOver, swap = !fresh && p.inningsOver;
  const game = fresh ? (p?.game || 0) + 1 : p.game;
  const innings = fresh ? 1 : swap ? 2 : p.innings;
  const s = fresh || swap
    ? { striker: 0, non: 1, runs: 0, wickets: 0, legal: 0, target: swap ? p.score.runs + 1 : null }
    : { ...p.state };
  const bat = TEAMS[innings - 1], bowl = TEAMS[2 - innings];
  const over = Math.floor(s.legal / 6) + 1;
  const o = pick(rnd), wicket = o === 'W', extra = o === 'wd' || o === 'nb' ? o : null;
  const runs = wicket ? 0 : extra ? 1 : o, legal = !extra;
  const ball = { game, innings, over, ball: s.legal % 6 + 1, team: bat.name,
    batter: bat.players[s.striker], bowler: bowl.players[10 - (over - 1) % 5],
    runs, batterRuns: extra ? 0 : runs, extra, wicket, legal };
  s.runs += runs; if (legal) s.legal++;
  if (wicket) { s.wickets++; if (s.wickets < 10) s.striker = s.wickets + 1; }
  else if (!extra && runs % 2) [s.striker, s.non] = [s.non, s.striker];
  const overEnd = legal && s.legal % 6 === 0;
  if (overEnd) [s.striker, s.non] = [s.non, s.striker];
  ball.inningsOver = s.legal === 120 || s.wickets === 10 || (!!s.target && s.runs >= s.target);
  ball.overDone = overEnd || ball.inningsOver;
  ball.matchOver = ball.inningsOver && innings === 2;
  ball.state = s;
  ball.score = { runs: s.runs, wickets: s.wickets, overs: overs(s.legal), target: s.target,
    runRate: s.legal ? +(s.runs * 6 / s.legal).toFixed(2) : 0 };
  return ball;
}

/** The only over open for predictions: the one after the over in progress. */
export function openOver(last) {
  if (!last || last.matchOver) return { game: (last?.game || 0) + 1, innings: 1, over: 1 };
  if (last.inningsOver) return { game: last.game, innings: 2, over: 1 };
  return last.over < 20 ? { game: last.game, innings: last.innings, over: last.over + 1 } : null;
}

export const template = b => `${b.bowler} to ${b.batter}: ` + (b.wicket ? 'OUT!' : b.extra === 'wd' ? 'wide.'
  : b.extra === 'nb' ? 'no-ball.' : b.runs === 6 ? 'SIX!' : b.runs === 4 ? 'FOUR!' : b.runs ? `${b.runs} run(s).` : 'no run.');
