import { createApplication } from './app.js';
import { loadEnvironment } from './environment.js';

loadEnvironment();

const port = Number(process.env.PORT ?? 3000);
const production = process.env.NODE_ENV === 'production';
const e2eFast = !production && process.env.E2E_FAST === 'true';
const botToken = process.env.BOT_TOKEN || undefined;
const application = await createApplication({
  production,
  devAuthEnabled: process.env.DEV_AUTH_ENABLED === 'true',
  ...(botToken ? {
    botToken,
    ...(process.env.GAME_SHORT_NAME ? { gameShortName: process.env.GAME_SHORT_NAME } : {}),
    ...(process.env.PUBLIC_BASE_URL ? { publicBaseUrl: process.env.PUBLIC_BASE_URL } : {})
  } : {}),
  gameTokenTtlSeconds: Number(process.env.GAME_TOKEN_TTL_SECONDS ?? 3_600),
  lobbyTtlMs: Number(process.env.LOBBY_TTL_MS ?? 300_000),
  ...(e2eFast ? {
    matchCountdownMs: 100,
    roundBreakMs: 100,
    roundCountdownMs: 100,
    gameConfig: {
      width: 24,
      height: 24,
      initialLength: 3,
      baseMovesPerSecond: 7,
      maxMovesPerSecond: 7,
      winsToMatch: 1,
      foodCount: () => 0
    }
  } : {})
});

await application.app.listen({ port, host: '0.0.0.0' });
application.app.log.info({ port }, 'snake server listening');
if (application.bot) {
  void application.bot.bot.start({ onStart: () => application.app.log.info('telegram bot started') });
}

const shutdown = async () => {
  application.bot?.bot.stop();
  await application.close();
  process.exit(0);
};

process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());

export { createApplication } from './app.js';
export { GameEngine } from './game/GameEngine.js';
