# Snake Battle

Snake Battle is a real-time multiplayer Telegram HTML5 Game for group chats. Two to eight players share one authoritative grid, contest scarce food, and eliminate rivals through normal Snake movement: walls, bodies, cutoffs, and panic. Matches are best-of-three short rounds with instant rematches.

Telegram Games are HTML5 games opened by Telegram in its game webview. This project uses the actual Games flow (`sendGame` and `callback_query.game_short_name`), not a Telegram Mini App launch link.

## Architecture

- `apps/client` - Phaser 3 + Vite HTML5 game. Phaser renders and interpolates server snapshots; the browser only sends direction requests.
- `apps/server` - Fastify HTTP service, `ws` WebSocket server, in-memory rooms, deterministic game engine, and grammY bot.
- `packages/shared` - strict TypeScript DTOs, protocol unions, directions, game constants, and shared state types.
- `tests/e2e` - two-browser Playwright smoke test.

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

Development authentication is guarded twice: it is enabled only when `DEV_AUTH_ENABLED=true` and `NODE_ENV` is not `production`. Production ignores dev usernames even if the flag is accidentally present.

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

## Telegram Game setup

1. Create a bot with [@BotFather](https://t.me/BotFather) and keep the token private.
2. Send `/newgame` to BotFather, choose this bot, upload the game media, and enter the public HTTPS game URL.
3. Save the short name chosen during `/newgame` as `GAME_SHORT_NAME`.
4. Configure the environment:

   - `BOT_TOKEN` - BotFather token.
   - `GAME_SHORT_NAME` - the exact short name created with `/newgame`.
   - `PUBLIC_BASE_URL` - the same public HTTPS game URL served by this service.
   - `PORT` - server port, default `3000`.
   - `GAME_TOKEN_TTL_SECONDS` - launch-token lifetime, default `3600`.
   - `DEV_AUTH_ENABLED` - use `true` only for local browser development.

5. Start the service, add the bot to a group, and send `/snake`.

The bot rejects `/snake` outside groups and supergroups, creates a random five-minute room, and calls Telegram's `sendGame`. Telegram supplies the standard Play button. Its game callback identifies the Telegram user and original game message; the server then returns a room-bound, chat-bound, short-lived launch URL. The browser sends that signed token over the WebSocket and never receives or knows the bot token. Match scores are submitted with `setGameScore` so Telegram can render its native game leaderboard.

The public URL must use HTTPS and the reverse proxy must forward WebSocket upgrades on `/ws`. The game uses same-origin WebSockets in production.

## Production and Docker

Build and run directly:

```bash
pnpm build
NODE_ENV=production BOT_TOKEN=... GAME_SHORT_NAME=... PUBLIC_BASE_URL=https://snake.example.com pnpm start
```

The GitHub Actions workflow validates every push and publishes lowercase GHCR image tags under `ghcr.io/mrmigles/t-snake`. The default branch also publishes `latest`.

To run the published image without creating or mounting an environment file, set values directly in your shell and start Compose:

```powershell
$env:BOT_TOKEN="123456:telegram-token"
$env:GAME_SHORT_NAME="snake_battle"
$env:PUBLIC_BASE_URL="https://snake.example.com"
$env:HOST_PORT="3000"

docker compose pull
docker compose up -d
```

Optional shell variables are `GAME_TOKEN_TTL_SECONDS` (default `3600`) and `LOBBY_TTL_MS` (default `300000`). You can also replace the `${...}` expressions directly in `docker-compose.yml` with literal values if you prefer to keep everything inline on the server.

To build locally instead of using GHCR:

```bash
docker build -t t-snake:local .
docker run --rm -p 3000:3000 \
  -e BOT_TOKEN=... \
  -e GAME_SHORT_NAME=snake_battle \
  -e PUBLIC_BASE_URL=https://snake.example.com \
  t-snake:local
```

The multi-stage image builds all workspaces, keeps only the server's production dependencies and built client, runs as the non-root `node` user, and exposes port 3000. `GET /health` returns HTTP 200 when the service is running.

## Rules and networking notes

Every tick is resolved from the same previous state: intended directions, next heads, same-cell collisions, head swaps, then walls and bodies. Player iteration order cannot affect the result. A two-entry server input queue supports rapid turns without permitting reversals. Disconnected snakes keep moving for five seconds; a matching reconnect takes over the same player, while a second connection replaces the older one.

Sudden death begins at 45 seconds: global speed rises toward 12 moves per second and consumed food is no longer replaced. Dead bodies fade only on clients and immediately stop participating in server collision checks.

## Known MVP limitations

- Rooms and matches are in memory; a server restart ends active games.
- One process/server instance is supported; there is no shared room store or horizontal coordination.
- There are no persistent accounts, history, progression, matchmaking, or moderation tools.
- Reconnect support is intentionally basic and does not include rollback netcode.
- Telegram lobby and leaderboard updates depend on the bot retaining permission to edit its own message.
