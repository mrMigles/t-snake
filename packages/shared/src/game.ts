export const DIRECTIONS = ['UP', 'DOWN', 'LEFT', 'RIGHT'] as const;
export type Direction = (typeof DIRECTIONS)[number];

export interface Point {
  x: number;
  y: number;
}

export interface GameConfig {
  width: number;
  height: number;
  initialLength: number;
  baseMovesPerSecond: number;
  foodScore: number;
  koScore: number;
  roundWinScore: number;
  matchWinScore: number;
  winsToMatch: number;
  maxRounds: number;
  suddenDeathAfterMs: number;
  roundTimeLimitMs: number;
  maxMovesPerSecond: number;
  foodCount: (alivePlayers: number) => number;
}

export const DEFAULT_GAME_CONFIG: GameConfig = {
  width: 28,
  height: 38,
  initialLength: 4,
  baseMovesPerSecond: 7,
  foodScore: 10,
  koScore: 100,
  roundWinScore: 250,
  matchWinScore: 500,
  winsToMatch: 2,
  maxRounds: 3,
  suddenDeathAfterMs: 45_000,
  roundTimeLimitMs: 90_000,
  maxMovesPerSecond: 12,
  foodCount: (alivePlayers) => Math.max(2, Math.ceil(alivePlayers / 2) + 1)
};

export function isOpposite(a: Direction, b: Direction): boolean {
  return (
    (a === 'UP' && b === 'DOWN') ||
    (a === 'DOWN' && b === 'UP') ||
    (a === 'LEFT' && b === 'RIGHT') ||
    (a === 'RIGHT' && b === 'LEFT')
  );
}

export function movePoint(point: Point, direction: Direction): Point {
  switch (direction) {
    case 'UP': return { x: point.x, y: point.y - 1 };
    case 'DOWN': return { x: point.x, y: point.y + 1 };
    case 'LEFT': return { x: point.x - 1, y: point.y };
    case 'RIGHT': return { x: point.x + 1, y: point.y };
  }
}

export function pointKey(point: Point): string {
  return `${point.x},${point.y}`;
}
