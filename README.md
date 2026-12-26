# Krikbuzz Live

## Run
1. Install Node.js 22.13 or newer.
2. In this folder: `npm install`
3. Copy `.env.example` to `.env` and edit it (Windows: `copy .env.example .env`, Mac/Linux: `cp .env.example .env`).
4. `npm start`, then open http://localhost:3000

`npm test` runs unit and contract tests. With the server running, `npm run load` checks 50 WebSocket clients.

## AI
Without LLM_API_KEY and LLM_MODEL the app uses template commentary, a word-list moderator and fixed question matching.
With them, the model writes commentary, moderates chat and classifies questions.

## Design notes
- **Reconnect:** the client sends its last `seq`; the server replays later balls and subscribes the socket in one synchronous step.
- **No invented stats:** the model only picks a question type. Code computes the answer from stored balls, or refuses.
  Commentary containing a number other than the ball's runs is discarded.
- **Predictions:** overs are numbered from 1. Only the over after the current one is open. A unique index stops duplicates.
- **At 100,000 fans:** the single process fails first (socket memory and fan-out loop), then SQLite writes.
  Next step: several WebSocket nodes behind Redis pub/sub, one simulator, and Postgres.

## Not included
Redis scaling, innings summaries, bonus features, deployment. The database grows while the demo runs; delete `krikbuzz.db` to reset.
