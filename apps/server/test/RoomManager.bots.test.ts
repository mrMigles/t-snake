import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoomManager, type SocketPeer } from '../src/rooms/RoomManager.js';
import { createBotAdapter } from '../src/bot/createBot.js';

const managers: RoomManager[] = [];
const peer = (id: string): SocketPeer => ({ id, send: () => undefined, replace: () => undefined });
const host = { id: '123', displayName: 'Host' };

afterEach(() => {
  managers.splice(0).forEach((manager) => manager.close());
  vi.restoreAllMocks();
});

describe('room bot authority', () => {
  it('allows only a host to add bots, marks them explicitly and enforces capacity', () => {
    const manager = new RoomManager({ maxPlayers: 2 });
    managers.push(manager);
    manager.createRoom(host, undefined, 'room');
    manager.join('room', host, peer('host'));
    expect(() => manager.addBot('room', 'intruder')).toThrow('Only the host');
    manager.addBot('room', host.id);
    const bots = manager.getRoomState('room').players.filter((player) => player.isBot);
    expect(bots).toHaveLength(1);
    expect(bots[0]).toMatchObject({ id: 'bot:room:0', displayName: 'Viper AI', connected: true });
    expect(() => manager.addBot('room', host.id)).toThrow('full');
    expect(manager.queueInput('room', bots[0]!.id, 1, 'UP')).toBe(false);
  });

  it('rejects lobby mutations during a round break instead of resetting the active match', async () => {
    const manager = new RoomManager({ matchCountdownMs: 0 });
    managers.push(manager);
    const room = manager.createRoom(host, undefined, 'room');
    manager.join('room', host, peer('host'));
    manager.startMatch('room', host.id);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(room.engine).toBeDefined();
    room.status = 'COUNTDOWN';
    expect(() => manager.startMatch('room', host.id)).toThrow('already started');
    expect(() => manager.addBot('room', host.id)).toThrow('before a match');
  });

  it('submits only genuine numeric human IDs to the Telegram scoreboard', async () => {
    const manager = new RoomManager();
    managers.push(manager);
    const room = manager.createRoom(host, '-321', 'room');
    manager.setLobbyMessage(room.id, 17);
    manager.addBot(room.id, host.id);
    const adapter = createBotAdapter('123:token', 'snake', 'https://example.com', 3_600, manager, { warn: () => undefined });
    const setScore = vi.spyOn(adapter.bot.api, 'setGameScore').mockResolvedValue(true);
    const players = manager.getRoomState(room.id).players;
    const bot = players.find((player) => player.isBot)!;
    await adapter.updateResults(room, { winnerId: host.id, players: [
      ...players,
      { ...bot, id: '456' },
      { ...players[0]!, id: 'dev:test' }
    ] });
    expect(setScore).toHaveBeenCalledTimes(1);
    expect(setScore).toHaveBeenCalledWith(-321, 17, 123, 0, { force: true });
  });
});
