import Phaser from 'phaser';
import type { DeathReason, Direction, GameSnapshot, Point } from '@snake/shared';
import { InputBuffer } from '../game/InputBuffer.js';

interface DeathEffect {
  body: Point[];
  color: number;
  startedAt: number;
}

export class GameScene extends Phaser.Scene {
  private graphics!: Phaser.GameObjects.Graphics;
  private current: GameSnapshot | undefined;
  private previous: GameSnapshot | undefined;
  private receivedAt = 0;
  private localPlayerId: string | undefined;
  private inputBuffer: InputBuffer | undefined;
  private readonly labels = new Map<string, Phaser.GameObjects.Text>();
  private readonly deathEffects = new Map<string, DeathEffect>();
  private swipeStart: { x: number; y: number } | undefined;

  constructor() {
    super('Game');
  }

  create(): void {
    this.graphics = this.add.graphics();
    this.input.keyboard?.on('keydown', (event: KeyboardEvent) => {
      const direction = keyDirection(event.key);
      if (direction) {
        event.preventDefault();
        this.inputBuffer?.push(direction);
      }
    });
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.swipeStart = { x: pointer.x, y: pointer.y };
    });
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      if (!this.swipeStart) return;
      const dx = pointer.x - this.swipeStart.x;
      const dy = pointer.y - this.swipeStart.y;
      this.swipeStart = undefined;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
      this.inputBuffer?.push(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'RIGHT' : 'LEFT') : (dy > 0 ? 'DOWN' : 'UP'));
    });
  }

  configure(localPlayerId: string, sendInput: (seq: number, direction: Direction) => void): void {
    this.localPlayerId = localPlayerId;
    this.inputBuffer = new InputBuffer(sendInput);
  }

  setSnapshot(snapshot: GameSnapshot): void {
    if (this.current?.round !== snapshot.round) {
      this.previous = undefined;
      this.deathEffects.clear();
      const local = snapshot.snakes.find((snake) => snake.playerId === this.localPlayerId);
      if (local) this.inputBuffer?.reset(local.direction);
    } else {
      this.previous = this.current;
    }
    this.current = snapshot;
    this.receivedAt = performance.now();
    const local = snapshot.snakes.find((snake) => snake.playerId === this.localPlayerId);
    if (local) this.inputBuffer?.setAuthoritative(local.direction, local.lastProcessedInputSeq);
  }

  showDeath(playerId: string, _reason: DeathReason): void {
    const snake = this.current?.snakes.find((candidate) => candidate.playerId === playerId);
    if (!snake) return;
    this.deathEffects.set(playerId, {
      body: snake.body.map((point) => ({ ...point })),
      color: Phaser.Display.Color.HexStringToColor(snake.color).color,
      startedAt: performance.now()
    });
  }

  update(time: number): void {
    const snapshot = this.current;
    if (!snapshot) return;
    const layout = boardLayout(snapshot.width, snapshot.height);
    const progress = Phaser.Math.Clamp((performance.now() - this.receivedAt) / (1000 / snapshot.movesPerSecond), 0, 1);
    this.graphics.clear();
    for (const label of this.labels.values()) label.setVisible(false);
    this.drawBoard(layout, snapshot.width, snapshot.height);
    this.drawFood(snapshot.food, layout, time);
    for (const snake of snapshot.snakes) {
      if (!snake.alive) continue;
      const prior = this.previous?.snakes.find((candidate) => candidate.playerId === snake.playerId);
      this.drawSnake(snake.body, prior?.body, layout, progress, snake.color, snake.playerId === this.localPlayerId);
      this.updateLabel(snake.playerId, initials(snake.displayName), snake.body[0], prior?.body[0], layout, progress, snake.color);
    }
    for (const [id, effect] of this.deathEffects) {
      const age = performance.now() - effect.startedAt;
      if (age > 700) {
        this.deathEffects.delete(id);
        continue;
      }
      this.graphics.fillStyle(effect.color, (1 - age / 700) * (Math.floor(age / 90) % 2 ? 0.35 : 0.9));
      for (const cell of effect.body) this.graphics.fillRoundedRect(layout.x + cell.x * layout.cell + 2, layout.y + cell.y * layout.cell + 2, layout.cell - 4, layout.cell - 4, 4);
    }
  }

  private drawBoard(layout: BoardLayout, width: number, height: number): void {
    this.graphics.fillStyle(0x0b1020, 1);
    this.graphics.fillRoundedRect(layout.x - 4, layout.y - 4, width * layout.cell + 8, height * layout.cell + 8, 12);
    this.graphics.lineStyle(1, 0x26304c, 0.28);
    for (let x = 0; x <= width; x += 1) this.graphics.lineBetween(layout.x + x * layout.cell, layout.y, layout.x + x * layout.cell, layout.y + height * layout.cell);
    for (let y = 0; y <= height; y += 1) this.graphics.lineBetween(layout.x, layout.y + y * layout.cell, layout.x + width * layout.cell, layout.y + y * layout.cell);
  }

  private drawFood(food: Point[], layout: BoardLayout, time: number): void {
    const pulse = 0.78 + Math.sin(time / 150) * 0.12;
    for (const cell of food) {
      const cx = layout.x + (cell.x + 0.5) * layout.cell;
      const cy = layout.y + (cell.y + 0.5) * layout.cell;
      this.graphics.fillStyle(0xff477e, 0.18);
      this.graphics.fillCircle(cx, cy, layout.cell * 0.58 * pulse);
      this.graphics.fillStyle(0xff668f, 1);
      this.graphics.fillCircle(cx, cy, layout.cell * 0.28 * pulse);
      this.graphics.fillStyle(0xffffff, 0.8);
      this.graphics.fillCircle(cx - layout.cell * 0.08, cy - layout.cell * 0.08, Math.max(1, layout.cell * 0.055));
    }
  }

  private drawSnake(body: Point[], previousBody: Point[] | undefined, layout: BoardLayout, progress: number, color: string, local: boolean): void {
    const parsed = Phaser.Display.Color.HexStringToColor(color).color;
    for (let index = body.length - 1; index >= 0; index -= 1) {
      const current = body[index];
      if (!current) continue;
      const previous = previousBody?.[Math.min(index, previousBody.length - 1)] ?? current;
      const x = Phaser.Math.Linear(previous.x, current.x, progress);
      const y = Phaser.Math.Linear(previous.y, current.y, progress);
      const px = layout.x + x * layout.cell + 1.5;
      const py = layout.y + y * layout.cell + 1.5;
      if (local) {
        this.graphics.fillStyle(0xffffff, index === 0 ? 0.9 : 0.45);
        this.graphics.fillRoundedRect(px - 1.5, py - 1.5, layout.cell - 0.1, layout.cell - 0.1, Math.max(3, layout.cell * 0.28));
      }
      this.graphics.fillStyle(parsed, index === 0 ? 1 : 0.82);
      this.graphics.fillRoundedRect(px, py, layout.cell - 3, layout.cell - 3, Math.max(2, layout.cell * 0.24));
      if (index === 0) {
        this.graphics.fillStyle(0xffffff, 0.7);
        this.graphics.fillCircle(px + layout.cell * 0.62, py + layout.cell * 0.3, Math.max(1.2, layout.cell * 0.07));
      }
    }
  }

  private updateLabel(id: string, value: string, head: Point | undefined, prior: Point | undefined, layout: BoardLayout, progress: number, color: string): void {
    if (!head) return;
    let label = this.labels.get(id);
    if (!label) {
      label = this.add.text(0, 0, value, { fontFamily: 'system-ui, sans-serif', fontSize: '11px', fontStyle: 'bold', color: '#ffffff', backgroundColor: '#080b17bb', padding: { x: 3, y: 1 } }).setOrigin(0.5, 1);
      this.labels.set(id, label);
    }
    label.setText(value).setVisible(true).setColor(color);
    const from = prior ?? head;
    label.setPosition(
      layout.x + (Phaser.Math.Linear(from.x, head.x, progress) + 0.5) * layout.cell,
      layout.y + Phaser.Math.Linear(from.y, head.y, progress) * layout.cell - 2
    );
  }
}

interface BoardLayout { x: number; y: number; cell: number }

function boardLayout(width: number, height: number): BoardLayout {
  const cell = Math.min(520 / width, 650 / height);
  return { x: (560 - width * cell) / 2, y: 86 + (650 - height * cell) / 2, cell };
}

function keyDirection(key: string): Direction | undefined {
  const normalized = key.toLowerCase();
  if (normalized === 'arrowup' || normalized === 'w') return 'UP';
  if (normalized === 'arrowdown' || normalized === 's') return 'DOWN';
  if (normalized === 'arrowleft' || normalized === 'a') return 'LEFT';
  if (normalized === 'arrowright' || normalized === 'd') return 'RIGHT';
  return undefined;
}

function initials(name: string): string {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('').slice(0, 2);
}
