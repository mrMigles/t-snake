import { DIRECTIONS, isOpposite, movePoint, type Direction, type GameSnapshot } from '@snake/shared';

/** Bots only choose an input intent. Movement, food and collisions remain in GameEngine. */
export function chooseBotDirection(snapshot: GameSnapshot, playerId: string): Direction | undefined {
  const snake = snapshot.snakes.find((candidate) => candidate.playerId === playerId);
  const head = snake?.body[0];
  if (!snake?.alive || !head) return undefined;
  const { width, height } = snapshot;
  const key = (x: number, y: number): number => y * width + x;
  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height;
  const occupied = new Set<number>();
  const danger = new Set<number>();
  const food = new Set(snapshot.food.map((point) => key(point.x, point.y)));
  for (const other of snapshot.snakes) {
    if (!other.alive) continue;
    for (const cell of other.body) occupied.add(key(cell.x, cell.y));
    const otherHead = other.body[0];
    if (other.playerId === playerId || !otherHead) continue;
    for (const direction of DIRECTIONS) {
      if (isOpposite(direction, other.direction)) continue;
      const next = movePoint(otherHead, direction);
      if (inside(next.x, next.y)) danger.add(key(next.x, next.y));
    }
  }
  const personality = [...playerId].reduce((hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0, 0);
  const choices = DIRECTIONS.map((_, index) => DIRECTIONS[(index + personality) % DIRECTIONS.length]!);
  let best = snake.direction;
  let bestScore = -Infinity;
  for (const direction of choices) {
    if (isOpposite(direction, snake.direction)) continue;
    const destination = movePoint(head, direction);
    if (!inside(destination.x, destination.y)) continue;
    const target = key(destination.x, destination.y);
    const tail = snake.body.at(-1);
    const tailKey = tail ? key(tail.x, tail.y) : -1;
    const tailVacates = !food.has(target);
    if (occupied.has(target) && !(tailVacates && target === tailKey)) continue;

    // Flood fill measures usable escape space and finds food by actual route length.
    const visited = new Uint8Array(width * height);
    const queue = new Int32Array(width * height);
    const distances = new Int32Array(width * height);
    queue[0] = target;
    visited[target] = 1;
    let read = 0;
    let count = 1;
    let foodDistance = food.has(target) ? 0 : width + height;
    while (read < count) {
      const cell = queue[read++]!;
      const x = cell % width;
      const y = Math.floor(cell / width);
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (!inside(nx, ny)) continue;
        const neighbor = key(nx, ny);
        if (visited[neighbor] || (occupied.has(neighbor) && !(tailVacates && neighbor === tailKey))) continue;
        visited[neighbor] = 1;
        distances[neighbor] = distances[cell]! + 1;
        queue[count++] = neighbor;
        if (food.has(neighbor)) foodDistance = Math.min(foodDistance, distances[neighbor]!);
      }
    }
    const escapeRoom = Math.min(count, snake.body.length * 3 + 12);
    const trapped = count < snake.body.length + 2;
    const score = escapeRoom * 5 - foodDistance * 3 - (danger.has(target) ? 180 : 0)
      - (trapped ? 500 : 0) + (direction === snake.direction ? 0.5 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = direction;
    }
  }
  return best;
}
