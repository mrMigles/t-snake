import { describe, expect, it } from 'vitest';
import { isOpposite, movePoint, type GameSnapshot, type Point } from '@snake/shared';
import { chooseBotDirection } from '../src/game/BotController.js';
import { GameEngine } from '../src/game/GameEngine.js';

const body = (x: number, y: number): Point[] => [{ x, y }, { x: x - 1, y }, { x: x - 2, y }];
function arena(points = body(4, 4), food: Point[] = []): GameSnapshot {
  const engine = new GameEngine({ width: 12, height: 12, foodCount: () => 0 });
  engine.addPlayer({ id: 'bot', displayName: 'Bot' });
  engine.addPlayer({ id: 'other', displayName: 'Other' });
  engine.loadRoundState({ players: [
    { id: 'bot', body: points, direction: 'RIGHT' },
    { id: 'other', body: body(9, 9), direction: 'RIGHT' }
  ], food }, 0);
  return engine.getSnapshot(0);
}

describe('authoritative bot steering', () => {
  it('turns before a wall and never reverses into its neck', () => {
    const state = arena(body(11, 4));
    const direction = chooseBotDirection(state, 'bot')!;
    expect(['UP', 'DOWN']).toContain(direction);
    expect(isOpposite(direction, 'RIGHT')).toBe(false);
  });

  it('seeks reachable food and avoids a contested head destination', () => {
    const state = arena(body(4, 4), [{ x: 5, y: 4 }]);
    expect(chooseBotDirection(state, 'bot')).toBe('RIGHT');
    state.snakes[1]!.body = [{ x: 6, y: 4 }, { x: 7, y: 4 }, { x: 8, y: 4 }];
    state.snakes[1]!.direction = 'LEFT';
    expect(chooseBotDirection(state, 'bot')).not.toBe('RIGHT');
  });

  it('avoids a body-enclosed pocket even when food is inside', () => {
    const state = arena(body(4, 4), [{ x: 5, y: 4 }]);
    state.snakes[1]!.body = [
      { x: 8, y: 7 }, { x: 7, y: 7 }, { x: 6, y: 7 },
      { x: 5, y: 3 }, { x: 6, y: 3 }, { x: 6, y: 4 }, { x: 6, y: 5 }, { x: 5, y: 5 }
    ];
    expect(chooseBotDirection(state, 'bot')).not.toBe('RIGHT');
  });

  it('does not steer dead or missing snakes', () => {
    const state = arena();
    state.snakes[0]!.alive = false;
    expect(chooseBotDirection(state, 'bot')).toBeUndefined();
    expect(chooseBotDirection(state, 'missing')).toBeUndefined();
  });

  it('replays identically and keeps a bot alive through an unobstructed arena', () => {
    const run = () => {
      const engine = new GameEngine({ foodCount: () => 3, roundTimeLimitMs: 60_000 }, 33);
      engine.addPlayer({ id: 'bot:a', displayName: 'A' });
      engine.addPlayer({ id: 'bot:b', displayName: 'B' });
      engine.startRound(0);
      for (let tick = 1; tick <= 120 && engine.isRoundActive(); tick += 1) {
        const snapshot = engine.getSnapshot(tick * 100);
        for (const snake of snapshot.snakes) {
          const direction = chooseBotDirection(snapshot, snake.playerId);
          if (direction) engine.queueInput(snake.playerId, tick, direction);
        }
        engine.tick(tick * 100);
      }
      return engine.getSnapshot(12_000);
    };
    const result = run();
    expect(result).toEqual(run());
    expect(result.snakes.some((snake) => snake.alive)).toBe(true);
    expect(result.snakes.some((snake) => snake.stats.foodEaten > 0)).toBe(true);
    for (const snake of result.snakes.filter((candidate) => candidate.alive)) {
      const next = movePoint(snake.body[0]!, chooseBotDirection(result, snake.playerId)!);
      expect(next.x).toBeGreaterThanOrEqual(0);
      expect(next.x).toBeLessThan(result.width);
    }
  });
});
