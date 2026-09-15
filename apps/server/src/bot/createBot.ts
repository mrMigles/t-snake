import type { MatchResult, PlayerIdentity } from '@snake/shared';
import { Bot } from 'grammy';
import type { ManagedRoom, RoomManager } from '../rooms/RoomManager.js';
import { issueGameLaunchToken } from '../telegram/gameToken.js';

export interface BotAdapter {
  bot: Bot;
  updateLobby(room: ManagedRoom): Promise<void>;
  updateResults(room: ManagedRoom, result: MatchResult): Promise<void>;
}

export function createBotAdapter(
  token: string,
  gameShortName: string,
  publicBaseUrl: string,
  gameTokenTtlSeconds: number,
  roomManager: RoomManager,
  logger: { warn(data: object, message: string): void }
): BotAdapter {
  const bot = new Bot(token);

  bot.command('snake', async (ctx) => {
    if (!ctx.from || !ctx.chat || !['group', 'supergroup'].includes(ctx.chat.type)) {
      await ctx.reply('Snake Battle starts from a Telegram group or supergroup.');
      return;
    }

    const room = roomManager.createRoom(toIdentity(ctx.from), String(ctx.chat.id));
    const message = await ctx.replyWithGame(gameShortName);
    roomManager.setLobbyMessage(room.id, message.message_id);
  });

  bot.on('callback_query:game_short_name', async (ctx) => {
    const callback = ctx.callbackQuery;
    if (callback.game_short_name !== gameShortName) {
      await ctx.answerCallbackQuery({ text: 'Unknown game.', show_alert: true });
      return;
    }

    const message = callback.message;
    const room = message
      ? roomManager.getRoomByLobbyMessage(String(message.chat.id), message.message_id)
      : undefined;
    if (!message || !room || room.status === 'EXPIRED') {
      await ctx.answerCallbackQuery({ text: 'This game room has expired. Start a new one with /snake.', show_alert: true });
      return;
    }

    const launchUrl = new URL(publicBaseUrl);
    launchUrl.searchParams.set('room', room.id);
    launchUrl.searchParams.set(
      'gameToken',
      issueGameLaunchToken(toIdentity(ctx.from), room.id, String(message.chat.id), token, gameTokenTtlSeconds)
    );
    await ctx.answerCallbackQuery({ url: launchUrl.toString(), cache_time: 0 });
  });

  bot.catch((error) => logger.warn({ error: error.error instanceof Error ? error.error.message : String(error.error) }, 'bot error'));

  const updateLobby = async (room: ManagedRoom): Promise<void> => {
    if (!room.chatId || !room.lobbyMessageId) return;
    try {
      await bot.api.editMessageText(room.chatId, room.lobbyMessageId, lobbyText(room));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes('message is not modified')) logger.warn({ roomId: room.id, error: message }, 'lobby update failed');
    }
  };

  const updateResults = async (room: ManagedRoom, result: MatchResult): Promise<void> => {
    if (!room.chatId || !room.lobbyMessageId) return;
    for (const player of result.players) {
      if (player.isBot || !/^\d+$/.test(player.id)) continue;
      try {
        await bot.api.setGameScore(Number(room.chatId), room.lobbyMessageId, Number(player.id), player.stats.score, { force: true });
      } catch (error) {
        logger.warn({ roomId: room.id, playerId: player.id, error: error instanceof Error ? error.message : String(error) }, 'game score update failed');
      }
    }
  };

  return { bot, updateLobby, updateResults };
}

function toIdentity(user: { id: number; first_name: string; last_name?: string; username?: string }): PlayerIdentity {
  const displayName = [user.first_name, user.last_name].filter(Boolean).join(' ').slice(0, 64);
  return {
    id: String(user.id),
    displayName,
    ...(user.username ? { username: user.username } : {})
  };
}

function lobbyText(room: ManagedRoom): string {
  const players = [...room.players.values()].filter((player) => player.role === 'PLAYER');
  const countdown = room.countdownEndsAt ? Math.max(0, Math.ceil((room.countdownEndsAt - Date.now()) / 1_000)) : undefined;
  const status = countdown !== undefined
    ? `Starting in ${countdown} seconds...`
    : room.status === 'RUNNING'
      ? 'Match in progress - open the game to spectate.'
      : 'Waiting for players...';
  return [
    'SNAKE BATTLE',
    '',
    `Players: ${players.length}/8`,
    '',
    ...players.map((player) => `${player.connected ? '[online]' : '[waiting]'} ${player.identity.displayName}`),
    '',
    status
  ].join('\n');
}
