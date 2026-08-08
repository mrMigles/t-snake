# Snake Battle

Snake Battle is a real-time multiplayer version of classic Snake for Telegram group chats. Two to eight players share one authoritative grid, contest scarce food, and eliminate rivals only through normal Snake movement: walls, bodies, cutoffs, and panic. Matches are best-of-three short rounds with instant rematches.

## Architecture

- `apps/client` — Phaser 3 + Vite Mini App. Phaser renders and interpolates server snapshots; the browser only sends direction requests.
- `apps/server` — Fastify HTTP service, `ws` WebSocket server, in-memory rooms, deterministic game engine, and grammY bot.
- `packages/shared` — strict TypeScript DTOs, protocol unions, directions, game constants, and shared state types.
- `tests/e2e` — two-browser Playwright smoke test.

The server owns movement, collision resolution, food, growth, scoring, rounds, and winners. Rooms and statistics are intentionally kept in memory; the process is designed for one server instance in this MVP.

## Local setup

Requirements: Node.js 22+ and pnpm 11+.

```bash
pnpm install
pnpm dev
```

Open these URLs in separate tabs or windows:

- `http://localhost:5173/?devRoom=test&devUser=Sergey`
- `http://localhost:5173/?devRoom=test&devUser=Alex`
- Add more players by changing `devUser`, up to eight.

The first user to create a local room is its host. When two users are connected, a 20-second auto-start begins and the host also gets **START NOW**. Swipe on the board on mobile, or use Arrow keys/WASD on desktop.

Development authentication is guarded twice: it is enabled only when `DEV_AUTH_ENABLED=true` **and** `NODE_ENV` is not `production`. Production ignores dev usernames even if the flag is accidentally present.

## Commands

```bash
pnpm dev          # client and server with live reload
pnpm build        # production client and server bundles
pnpm typecheck    # strict TypeScript checks in every workspace
pnpm lint         # ESLint
pnpm test         # engine and WebSocket integration tests
pnpm test:e2e     # two-browser Playwright smoke test
pnpm start        # run the built server
```

If Playwright Chromium is not installed yet, run `pnpm exec playwright install chromium` once.

## Telegram setup

1. Create a bot with [@BotFather](https://t.me/BotFather) and keep the token private.
2. Configure the bot's main Mini App in BotFather (Bot Settings → Configure Mini App, or `/newapp`) and point it at the public HTTPS URL of this service.
3. Set the environment values from `.env.example`:

   - `BOT_TOKEN` — BotFather token.
   - `BOT_USERNAME` — username without `@`; used for `https://t.me/<bot>?startapp=<room>` links.
   - `PUBLIC_BASE_URL` — public HTTPS origin (reserved for deployment/proxy configuration).
   - `PORT` — server port, default `3000`.
   - `DEV_AUTH_ENABLED` — use `true` locally; it cannot activate in production.

4. Start the service, add the bot to a group, and send `/snake`.

The bot rejects `/snake` outside groups/supergroups, creates a cryptographically random five-minute room, and edits one lobby message as players connect. Telegram `initData` is validated server-side with the bot token, including signature and `auth_date`; browser-supplied identity fields are never trusted. If Telegram supplies chat context, it must match the room's originating group.

Telegram Mini Apps require HTTPS. Put a TLS reverse proxy or managed ingress in front of the service and ensure it forwards WebSocket upgrades on `/ws`. The app uses same-origin WebSockets in production.

## Production and Docker

Build and run directly:

```bash
pnpm build
NODE_ENV=production BOT_TOKEN=... BOT_USERNAME=... pnpm start
```

The GitHub Actions workflow validates every push and publishes lowercase GHCR image tags under `ghcr.io/mrmigles/t-snake`. The default branch also publishes `latest`.

To run the published image without creating or mounting an environment file, set the values in your shell and start Compose:

```powershell
$env:BOT_TOKEN="123456:telegram-token"
$env:BOT_USERNAME="your_bot_username"
$env:PUBLIC_BASE_URL="https://snake.example.com"
$env:HOST_PORT="3000"

docker compose pull
docker compose up -d
```

Optional shell variables are `AUTH_MAX_AGE_SECONDS` (default `86400`) and `LOBBY_TTL_MS` (default `300000`). You can also replace the `${...}` expressions directly in `docker-compose.yml` with literal values if you prefer to keep everything inline on the server.

To build locally instead of using GHCR:

```bash
docker build -t t-snake:local .
docker run --rm -p 3000:3000 \
  -e BOT_TOKEN=... \
  -e BOT_USERNAME=... \
  -e PUBLIC_BASE_URL=https://snake.example.com \
  t-snake:local
```

The multi-stage image builds all workspaces, keeps only the server's production dependencies and built client, runs as the non-root `node` user, and exposes port 3000. `GET /health` returns HTTP 200 when the service is running.

## Rules and networking notes

Every tick is resolved from the same previous state: intended directions, next heads, same-cell collisions, head swaps, then walls and bodies. Player iteration order cannot affect the result. A two-entry server input queue supports rapid turns without permitting reversals. Disconnected snakes keep moving for five seconds; a matching reconnect takes over the same player, while a second connection replaces the older one.

Sudden death begins at 45 seconds: global speed rises toward 12 moves per second and consumed food is no longer replaced. Dead bodies fade only on clients and immediately stop participating in server collision checks.

## Known MVP limitations

- Rooms, matches, and statistics are in memory; a server restart ends active games.
- One process/server instance is supported; there is no shared room store or horizontal coordination.
- There are no persistent accounts, history, progression, matchmaking, or moderation tools.
- Reconnect support is intentionally basic and does not include rollback netcode.
- Telegram lobby message updates depend on the bot retaining permission to edit its own message.
