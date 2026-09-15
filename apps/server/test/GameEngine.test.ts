import { describe, expect, it } from 'vitest';
import type { Direction, Point } from '@snake/shared';
import { GameEngine } from '../src/game/GameEngine.js';

const player = (id: string) => ({ id, displayName: id });
const config = { width: 12, height: 12, initialLength: 3, foodCount: () => 0 };

function engineWithPlayers(ids = ['a', 'b'], seed = 7): GameEngine {
  const engine = new GameEngine(config, seed);
  for (const id of ids) engine.addPlayer(player(id));
  return engine;
}

function statePlayer(id: string, body: Point[], direction: Direction) {
  return { id, body, direction };
}

describe('GameEngine movement and input', () => {
  it('moves every snake exactly one cell', () => {
    const engine = engineWithPlayers();
    engine.loadRoundState({ players: [
      statePlayer('a', [{ x: 2, y: 2 }, { x: 1, y: 2 }, { x: 0, y: 2 }], 'RIGHT'),
      statePlayer('b', [{ x: 9, y: 9 }, { x: 10, y: 9 }, { x: 11, y: 9 }], 'LEFT')
    ] });
    engine.tick();
    expect(engine.getSnapshot().snakes.find((snake) => snake.playerId === 'a')?.body[0]).toEqual({ x: 3, y: 2 });
  });

  it('rejects reversals and applies a valid turn', () => {
    const engine = engineWithPlayers();
    engine.loadRoundState({ players: [
      statePlayer('a', [{ x: 3, y: 3 }, { x: 2, y: 3 }, { x: 1, y: 3 }], 'RIGHT'),
      statePlayer('b', [{ x: 9, y: 9 }, { x: 10, y: 9 }, { x: 11, y: 9 }], 'LEFT')
    ] });
    expect(engine.queueInput('a', 1, 'LEFT')).toBe(false);
    expect(engine.queueInput('a', 2, 'UP')).toBe(true);
    engine.tick();
    expect(engine.getSnapshot().snakes.find((snake) => snake.playerId === 'a')?.body[0]).toEqual({ x: 3, y: 2 });
  });

  it('buffers two quick legal turns across ticks', () => {
    const engine = engineWithPlayers();
    engine.loadRoundState({ players: [
      statePlayer('a', [{ x: 4, y: 4 }, { x: 3, y: 4 }, { x: 2, y: 4 }], 'RIGHT'),
      statePlayer('b', [{ x: 9, y: 9 }, { x: 10, y: 9 }, { x: 11, y: 9 }], 'LEFT')
    ] });
    expect(engine.queueInput('a', 1, 'UP')).toBe(true);
    expect(engine.queueInput('a', 2, 'LEFT')).toBe(true);
    engine.tick();
    engine.tick();
    expect(engine.getSnapshot().snakes.find((snake) => snake.playerId === 'a')?.body[0]).toEqual({ x: 3, y: 3 });
  });
});

describe('GameEngine growth', () => {
  it('consumes food, grows by one and updates score without spawning inside a snake', () => {
    const engine = new GameEngine({ ...config, foodCount: () => 1 }, 11);
    engine.addPlayer(player('a'));
    engine.addPlayer(player('b'));
    engine.loadRoundState({
      players: [
        statePlayer('a', [{ x: 2, y: 2 }, { x: 1, y: 2 }, { x: 0, y: 2 }], 'RIGHT'),
        statePlayer('b', [{ x: 9, y: 9 }, { x: 10, y: 9 }, { x: 11, y: 9 }], 'LEFT')
      ],
      food: [{ x: 3, y: 2 }]
    });
    engine.tick();
    const snapshot = engine.getSnapshot();
    const snake = snapshot.snakes.find((candidate) => candidate.playerId === 'a');
    expect(snake?.body).toHaveLength(4);
    expect(snake?.stats.foodEaten).toBe(1);
    expect(snake?.stats.score).toBe(10);
    const occupied = new Set(snapshot.snakes.flatMap((candidate) => candidate.body.map((cell) => `${cell.x},${cell.y}`)));
    expect(snapshot.food.every((food) => !occupied.has(`${food.x},${food.y}`))).toBe(true);
  });
});

describe('GameEngine collisions and KO attribution', () => {
  it.each([
    ['wall', [{ x: 11, y: 2 }, { x: 10, y: 2 }, { x: 9, y: 2 }] as Point[], 'RIGHT' as Direction, 'WALL'],
    ['self', [{ x: 3, y: 3 }, { x: 3, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 3 }, { x: 4, y: 2 }, { x: 3, y: 2 }] as Point[], 'DOWN' as Direction, 'SELF']
  ])('detects %s collision without awarding a KO', (_name, body, direction, reason) => {
    const engine = engineWithPlayers();
    engine.loadRoundState({ players: [
      statePlayer('a', body, direction),
      statePlayer('b', [{ x: 8, y: 8 }, { x: 9, y: 8 }, { x: 10, y: 8 }], 'LEFT')
    ] });
    const result = engine.tick();
    expect(result.deaths).toContainEqual(expect.objectContaining({ playerId: 'a', reason }));
    expect(engine.getSnapshot().snakes.find((snake) => snake.playerId === 'b')?.stats.kos).toBe(0);
  });

  it('awards a KO when a snake crashes into an opponent body', () => {
    const engine = engineWithPlayers();
    engine.loadRoundState({ players: [
      statePlayer('a', [{ x: 3, y: 4 }, { x: 2, y: 4 }, { x: 1, y: 4 }], 'RIGHT'),
      statePlayer('b', [{ x: 5, y: 3 }, { x: 4, y: 3 }, { x: 4, y: 4 }, { x: 4, y: 5 }], 'RIGHT')
    ] });
    const result = engine.tick();
    expect(result.deaths).toContainEqual({ playerId: 'a', reason: 'BODY', killerId: 'b' });
    const killer = engine.getSnapshot().snakes.find((snake) => snake.playerId === 'b');
    expect(killer?.stats.kos).toBe(1);
    expect(killer?.stats.score).toBe(350);
  });

  it('kills both heads entering the same destination with no KO', () => {
    const engine = engineWithPlayers();
    engine.loadRoundState({ players: [
      statePlayer('a', [{ x: 3, y: 4 }, { x: 2, y: 4 }, { x: 1, y: 4 }], 'RIGHT'),
      statePlayer('b', [{ x: 5, y: 4 }, { x: 6, y: 4 }, { x: 7, y: 4 }], 'LEFT')
    ] });
    const result = engine.tick();
    expect(result.deaths).toEqual(expect.arrayContaining([
      { playerId: 'a', reason: 'HEAD_TO_HEAD' },
      { playerId: 'b', reason: 'HEAD_TO_HEAD' }
    ]));
    expect(engine.getSnapshot().snakes.every((snake) => snake.stats.kos === 0)).toBe(true);
  });

  it('detects a head swap explicitly', () => {
    const engine = engineWithPlayers();
    engine.loadRoundState({ players: [
      statePlayer('a', [{ x: 4, y: 4 }, { x: 3, y: 4 }, { x: 2, y: 4 }], 'RIGHT'),
      statePlayer('b', [{ x: 5, y: 4 }, { x: 6, y: 4 }, { x: 7, y: 4 }], 'LEFT')
    ] });
    expect(engine.tick().deaths).toEqual(expect.arrayContaining([
      { playerId: 'a', reason: 'HEAD_SWAP' },
      { playerId: 'b', reason: 'HEAD_SWAP' }
    ]));
  });

  it('resolves a three-player same-cell collision simultaneously', () => {
    const engine = engineWithPlayers(['a', 'b', 'c']);
    engine.loadRoundState({ players: [
      statePlayer('a', [{ x: 4, y: 5 }, { x: 3, y: 5 }, { x: 2, y: 5 }], 'RIGHT'),
      statePlayer('b', [{ x: 6, y: 5 }, { x: 7, y: 5 }, { x: 8, y: 5 }], 'LEFT'),
      statePlayer('c', [{ x: 5, y: 4 }, { x: 5, y: 3 }, { x: 5, y: 2 }], 'DOWN')
    ] });
    const result = engine.tick();
    expect(result.deaths).toHaveLength(3);
    expect(result.deaths.every((death) => death.reason === 'HEAD_TO_HEAD')).toBe(true);
  });
});

describe('GameEngine lifecycle and determinism', () => {
  it('bounds a round and awards the surviving score leader at the deadline', () => {
    const engine = new GameEngine({ ...config, roundTimeLimitMs: 100, maxRounds: 1 });
    engine.addPlayer(player('a'));
    engine.addPlayer(player('b'));
    engine.loadRoundState({ players: [
      statePlayer('a', [{ x: 2, y: 2 }, { x: 1, y: 2 }, { x: 0, y: 2 }], 'RIGHT'),
      statePlayer('b', [{ x: 9, y: 9 }, { x: 10, y: 9 }, { x: 11, y: 9 }], 'LEFT')
    ], food: [{ x: 8, y: 9 }] }, 1_000);
    expect(engine.tick(1_050).roundFinished).toBe(false);
    const result = engine.tick(1_100);
    expect(result).toMatchObject({ roundFinished: true, roundWinnerId: 'b', matchFinished: true, matchWinnerId: 'b' });
    expect(engine.getSnapshot(1_100).snakes.every((snake) => snake.alive)).toBe(true);
    expect(engine.getSnapshot(1_100).roundEndsAt).toBe(1_100);
    expect(engine.isRoundActive()).toBe(false);
  });

  it('preserves score across rounds and ends the match at two wins', () => {
    const engine = engineWithPlayers();
    const loseB = () => {
      engine.loadRoundState({ players: [
        statePlayer('a', [{ x: 2, y: 2 }, { x: 1, y: 2 }, { x: 0, y: 2 }], 'RIGHT'),
        statePlayer('b', [{ x: 11, y: 7 }, { x: 10, y: 7 }, { x: 9, y: 7 }], 'RIGHT')
      ] });
      return engine.tick();
    };
    const first = loseB();
    expect(first.roundWinnerId).toBe('a');
    expect(first.matchFinished).toBe(false);
    const firstScore = engine.getSnapshot().snakes.find((snake) => snake.playerId === 'a')?.stats.score ?? 0;
    const second = loseB();
    expect(second.matchWinnerId).toBe('a');
    expect(engine.getSnapshot().snakes.find((snake) => snake.playerId === 'a')?.stats.score).toBeGreaterThan(firstScore);
  });

  it('produces identical state from the same seed, state and inputs', () => {
    const run = () => {
      const engine = engineWithPlayers(['a', 'b', 'c'], 99);
      engine.startRound(1_000);
      engine.queueInput('a', 1, 'DOWN');
      engine.queueInput('b', 1, 'UP');
      engine.tick(1_143);
      engine.tick(1_286);
      return engine.getSnapshot(1_286);
    };
    expect(run()).toEqual(run());
  });
});
