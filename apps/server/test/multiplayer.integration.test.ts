import type { AddressInfo } from 'node:net';
import type { ServerMessage } from '@snake/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createApplication, type SnakeApplication } from '../src/app.js';

interface TestClient {
  socket: WebSocket;
  send(message: object): void;
  waitFor<T extends ServerMessage['type']>(type: T, timeoutMs?: number): Promise<Extract<ServerMessage, { type: T }>>;
}

const applications: SnakeApplication[] = [];
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.close();
  for (const application of applications.splice(0)) await application.close();
});

describe('multiplayer websocket flow', () => {
  it('starts solo with three authoritative bots and completes a bounded match', async () => {
    const application = await createApplication({
      production: false, devAuthEnabled: true, logger: false,
      matchCountdownMs: 0,
      gameConfig: { baseMovesPerSecond: 30, maxMovesPerSecond: 30, roundTimeLimitMs: 500, maxRounds: 1, winsToMatch: 1 }
    });
    applications.push(application);
    await application.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = application.app.server.address() as AddressInfo;
    const host = await createClient(`ws://127.0.0.1:${port}/ws`);
    host.send({ type: 'authenticate', devUser: 'Solo' });
    await host.waitFor('authenticated');
    host.send({ type: 'join_room', roomId: 'solo-integration' });
    await host.waitFor('room_state');
    host.send({ type: 'start_match' });
    await host.waitFor('round_started');
    const initial = await host.waitFor('game_state');
    expect(initial.state.snakes).toHaveLength(4);
    const room = application.rooms.getRoomState('solo-integration');
    expect(room.players.filter((player) => player.isBot)).toHaveLength(3);
    expect(room.players.filter((player) => !player.isBot).map((player) => player.id)).toEqual(['dev:solo']);
    const result = await host.waitFor('match_finished', 2_000);
    expect(result.result.players).toHaveLength(4);
    const final = application.rooms.getRoom('solo-integration')!.engine!.getSnapshot();
    expect(final.snakes.filter((snake) => snake.playerId.startsWith('bot:')).some((snake) => snake.lastProcessedInputSeq > 0)).toBe(true);
    // Reload/reconnect after the final tick must restore results and host retry.
    const returningHost = await createClient(`ws://127.0.0.1:${port}/ws`);
    returningHost.send({ type: 'authenticate', devUser: 'Solo' });
    await returningHost.waitFor('authenticated');
    const recoveryOrder: string[] = [];
    returningHost.socket.on('message', (raw) => recoveryOrder.push((JSON.parse(raw.toString()) as ServerMessage).type));
    returningHost.send({ type: 'join_room', roomId: 'solo-integration' });
    expect((await returningHost.waitFor('room_state')).room.status).toBe('FINISHED');
    const restoredSnapshot = await returningHost.waitFor('game_state');
    const restoredResult = await returningHost.waitFor('match_finished');
    expect(restoredSnapshot.state.tick).toBe(final.tick);
    expect(restoredResult.result).toEqual(result.result);
    expect(recoveryOrder.slice(0, 3)).toEqual(['room_state', 'game_state', 'match_finished']);
    returningHost.send({ type: 'rematch' });
    // Rematch preserves bot identities and resets all match statistics.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(application.rooms.getRoomState('solo-integration').players.every((player) => player.stats.score === 0)).toBe(true);
  });

  it('authenticates two dev users, synchronizes state, accepts input and announces a deterministic winner', async () => {
    const application = await createApplication({
      production: false,
      devAuthEnabled: true,
      logger: false,
      lobbyCountdownMs: 10_000,
      matchCountdownMs: 0,
      roundBreakMs: 0,
      roundCountdownMs: 0,
      gameConfig: {
        width: 12,
        height: 12,
        initialLength: 3,
        baseMovesPerSecond: 30,
        maxMovesPerSecond: 30,
        foodCount: () => 0
      }
    });
    applications.push(application);
    await application.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = application.app.server.address() as AddressInfo;
    const sergey = await createClient(`ws://127.0.0.1:${port}/ws`);
    const alex = await createClient(`ws://127.0.0.1:${port}/ws`);

    sergey.send({ type: 'authenticate', devUser: 'Sergey' });
    await sergey.waitFor('authenticated');
    sergey.send({ type: 'join_room', roomId: 'integration-room' });
    await sergey.waitFor('room_state');

    alex.send({ type: 'authenticate', devUser: 'Alex' });
    await alex.waitFor('authenticated');
    alex.send({ type: 'join_room', roomId: 'integration-room' });
    const joinedRoom = await alex.waitFor('room_state');
    expect(joinedRoom.room.players.filter((player) => player.connected)).toHaveLength(2);

    sergey.send({ type: 'start_match' });
    await Promise.all([sergey.waitFor('round_started'), alex.waitFor('round_started')]);
    sergey.send({ type: 'input', seq: 1, direction: 'UP' });

    const [sergeyState, alexState] = await Promise.all([sergey.waitFor('game_state'), alex.waitFor('game_state')]);
    expect(sergeyState.state.tick).toBe(alexState.state.tick);
    expect(sergeyState.state.snakes).toEqual(alexState.state.snakes);

    const death = await alex.waitFor('player_died', 2_000);
    expect(death).toMatchObject({ playerId: 'dev:sergey', reason: 'WALL' });
    const round = await alex.waitFor('round_finished', 2_000);
    expect(round.winnerId).toBe('dev:alex');
  });
});

async function createClient(url: string): Promise<TestClient> {
  const socket = new WebSocket(url);
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  const buffered: ServerMessage[] = [];
  const waiters = new Map<string, Array<(message: ServerMessage) => void>>();
  socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString()) as ServerMessage;
    const queue = waiters.get(message.type);
    const waiter = queue?.shift();
    if (waiter) waiter(message);
    else buffered.push(message);
  });
  return {
    socket,
    send: (message) => socket.send(JSON.stringify(message)),
    waitFor: <T extends ServerMessage['type']>(type: T, timeoutMs = 1_000) => {
      const existingIndex = buffered.findIndex((message) => message.type === type);
      if (existingIndex >= 0) {
        const existing = buffered.splice(existingIndex, 1)[0];
        return Promise.resolve(existing as Extract<ServerMessage, { type: T }>);
      }
      return new Promise<Extract<ServerMessage, { type: T }>>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error(`Timed out waiting for ${type}`)), timeoutMs);
        const queue = waiters.get(type) ?? [];
        queue.push((message) => {
          clearTimeout(timeout);
          resolve(message as Extract<ServerMessage, { type: T }>);
        });
        waiters.set(type, queue);
      });
    }
  };
}
