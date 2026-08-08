import type { MatchResult } from '@snake/shared';
import { Bot, InlineKeyboard } from 'grammy';
import type { ManagedRoom, RoomManager } from '../rooms/RoomManager.js';

export interface BotAdapter {
  bot: Bot;
  updateLobby(room: ManagedRoom): Promise<void>;
  updateResults(room: ManagedRoom, result: MatchResult): Promise<void>;
}

export function createBotAdapter(
  token: string,
  botUsername: string,
  roomManager: RoomManager,
  logger: { warn(data: object, message: string): void }
): BotAdapter {
  const bot = new Bot(token);
  const launchUrl = (roomId: string) => `https://t.me/${botUsername}?startapp=${encodeURIComponent(roomId)}`;

  bot.command('snake', async (ctx) => {
    if (!ctx.from || !ctx.chat || !['group', 'supergroup'].includes(ctx.chat.type)) {
      await ctx.reply('Snake Battle starts from a Telegram group or supergroup.');
      return;
    }
    const displayName = [ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' ').slice(0, 64);
    const identity = {
      id: String(ctx.from.id),
      displayName,
      ...(ctx.from.username ? { username: ctx.from.username } : {})
    };
    const room = roomManager.createRoom(identity, String(ctx.chat.id));
    const message = await ctx.reply(lobbyText(room), {
      reply_markup: new InlineKeyboard().url('🐍 JOIN GAME', launchUrl(room.id))
    });
    roomManager.setLobbyMessage(room.id, message.message_id);
  });

  bot.catch((error) => logger.warn({ error: error.error instanceof Error ? error.error.message : String(error.error) }, 'bot error'));

  const updateLobby = async (room: ManagedRoom): Promise<void> => {
    if (!room.chatId || !room.lobbyMessageId) return;
    try {
      await bot.api.editMessageText(room.chatId, room.lobbyMessageId, lobbyText(room), {
        reply_markup: new InlineKeyboard().url(room.status === 'FINISHED' ? '🐍 PLAY AGAIN' : '🐍 JOIN GAME', launchUrl(room.id))
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes('message is not modified')) logger.warn({ roomId: room.id, error: message }, 'lobby update failed');
    }
  };

  const updateResults = async (room: ManagedRoom, result: MatchResult): Promise<void> => {
    if (!room.chatId || !room.lobbyMessageId) return;
    const sorted = [...result.players].sort((a, b) => b.stats.roundWins - a.stats.roundWins || b.stats.score - a.stats.score);
    const winner = sorted.find((player) => player.id === result.winnerId);
    const koLeader = [...sorted].sort((a, b) => b.stats.kos - a.stats.kos)[0];
    const medals = ['🥇', '🥈', '🥉'];
    const lines = [
      '🐍 SNAKE BATTLE — RESULTS',
      '',
      ...sorted.map((player, index) => `${medals[index] ?? '•'} ${player.displayName} — ${player.stats.roundWins} win${player.stats.roundWins === 1 ? '' : 's'}`),
      '',
      `🏆 Winner: ${winner?.displayName ?? 'Unknown'}`,
      `💀 Most KOs: ${koLeader?.displayName ?? 'None'} — ${koLeader?.stats.kos ?? 0}`
    ];
    try {
      await bot.api.editMessageText(room.chatId, room.lobbyMessageId, lines.join('\n'), {
        reply_markup: new InlineKeyboard().url('🐍 PLAY AGAIN', launchUrl(room.id))
      });
    } catch (error) {
      logger.warn({ roomId: room.id, error: error instanceof Error ? error.message : String(error) }, 'result update failed');
    }
  };

  return { bot, updateLobby, updateResults };
}

function lobbyText(room: ManagedRoom): string {
  const players = [...room.players.values()].filter((player) => player.role === 'PLAYER');
  const joined = players.length;
  const countdown = room.countdownEndsAt ? Math.max(0, Math.ceil((room.countdownEndsAt - Date.now()) / 1_000)) : undefined;
  const status = countdown !== undefined
    ? `Starting in ${countdown} seconds…`
    : room.status === 'RUNNING'
      ? 'Match in progress — join to spectate.'
      : 'Waiting for players…';
  return [
    '🐍 SNAKE BATTLE',
    '',
    `Players: ${joined}/8`,
    '',
    ...players.map((player) => `${player.connected ? '✅' : '○'} ${player.identity.displayName}`),
    '',
    status
  ].join('\n');
}
