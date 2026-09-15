import { isOpposite, type Direction } from '@snake/shared';

interface PendingInput {
  seq: number;
  direction: Direction;
}

export class InputBuffer {
  private seq = 0;
  private authoritativeDirection: Direction = 'RIGHT';
  private pending: PendingInput[] = [];
  private lastSentAt = 0;

  constructor(private readonly send: (seq: number, direction: Direction) => void) {}

  setAuthoritative(direction: Direction, lastProcessedSeq: number): void {
    this.seq = Math.max(this.seq, lastProcessedSeq);
    this.authoritativeDirection = direction;
    this.pending = this.pending.filter((input) => input.seq > lastProcessedSeq);
  }

  push(direction: Direction): boolean {
    const previous = this.pending.at(-1)?.direction ?? this.authoritativeDirection;
    const now = performance.now();
    if (direction === previous || isOpposite(previous, direction) || this.pending.length >= 2 || now - this.lastSentAt < 25) return false;
    const input = { seq: ++this.seq, direction };
    this.pending.push(input);
    this.lastSentAt = now;
    this.send(input.seq, input.direction);
    return true;
  }

  reset(direction: Direction): void {
    this.authoritativeDirection = direction;
    this.pending = [];
  }
}
