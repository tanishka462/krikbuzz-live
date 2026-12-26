# Architecture

One Node.js process (Express + ws) serves the web page, REST API and WebSocket hub. Data is in SQLite.

- server.js: auth, routes, simulator timer, WebSocket fan-out
- logic.js: cricket rules, scoring, prediction window
- ai.js: commentary, moderation, question classification
- public/index.html: mobile web client

## Ball flow
The simulator builds a ball, stores it with a sequence number and broadcasts it. AI commentary follows separately, so it never blocks the feed.

## Reconnect
The client sends its last sequence number. The server replays later balls, then adds the socket to the live list.

## Grounded answers
The model only classifies the question. Code calculates the answer from stored balls.

## Limits and next steps
One instance only. Free hosting loses SQLite data on restart. At scale: Redis pub/sub, several WebSocket nodes and Postgres.