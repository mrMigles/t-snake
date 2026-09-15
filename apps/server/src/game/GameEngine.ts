import {
  DEFAULT_GAME_CONFIG,
  isOpposite,
  movePoint,
  pointKey,
  type DeathReason,
  type Direction,
  type GameConfig,
  type GameSnapshot,
  type PlayerIdentity,
  type PlayerStats,
  type Point,
  type SnakeSnapshot
} from '@snake/shared';
import { SeededRandom } from './random.js';

const COLORS = ['#55f4c4', '#ff5d8f', '#ffd166', '#6ea8ff', '#bf7aff', '#ff8c42', '#8ee35d', '#f06cff'];

interface EnginePlayer {
  identity: PlayerIdentity;
  color: string;
  body: Point[];
  direction: Direction;
  inputQueue: Array<{ seq: number; direction: Direction }>;
  lastProcessedInputSeq: number;
  alive: boolean;
  connected: boolean;
  stats: PlayerStats;
}

export interface DeathEvent {
  playerId: string;
  reason: DeathReason;
  killerId?: string;
}

export interface TickResult {
  deaths: DeathEvent[];
  roundFinished: boolean;
  roundWinnerId?: string;
  matchFinished: boolean;
  matchWinnerId?: string;
}

export interface EngineStateOverride {
  players: Array<{
    id: string;
    body: Point[];
    direction: Direction;
    alive?: boolean;
  }>;
  food?: Point[];
}

const emptyStats = (): PlayerStats => ({ score: 0, foodEaten: 0, kos: 0, deaths: 0, roundWins: 0 });

export class GameEngine {
  readonly config: GameConfig;
  private readonly random: SeededRandom;
  private readonly players = new Map<string, EnginePlayer>();
  private food: Point[] = [];
  private tickId = 0;
  private roundNumber = 0;
  private roundStartedAt = 0;
  private roundActive = false;
  private matchWinnerId: string | undefined;

  constructor(config: Partial<GameConfig> = {}, seed = 1) {
    this.config = { ...DEFAULT_GAME_CONFIG, ...config };
    this.random = new SeededRandom(seed);
  }

  addPlayer(identity: PlayerIdentity, color?: string): boolean {
    if (this.players.has(identity.id) || this.players.size >= 8) return false;
    this.players.set(identity.id, {
      identity,
      color: color ?? COLORS[this.players.size % COLORS.length] ?? '#ffffff',
      body: [],
      direction: 'RIGHT',
      inputQueue: [],
      lastProcessedInputSeq: 0,
      alive: false,
      connected: true,
      stats: emptyStats()
    });
    return true;
  }

  setConnected(playerId: string, connected: boolean): void {
    const player = this.players.get(playerId);
    if (player) player.connected = connected;
  }

  queueInput(playerId: string, seq: number, direction: Direction): boolean {
    const player = this.players.get(playerId);
    const latestSeq = player?.inputQueue.at(-1)?.seq ?? player?.lastProcessedInputSeq ?? 0;
    if (!player?.alive || seq <= latestSeq || player.inputQueue.length >= 2) return false;
    const previous = player.inputQueue.at(-1)?.direction ?? player.direction;
    if (direction === previous || isOpposite(previous, direction)) return false;
    player.inputQueue.push({ seq, direction });
    return true;
  }

  startRound(now = Date.now()): void {
    if (this.players.size < 2) throw new Error('At least two players are required');
    this.roundNumber += 1;
    this.roundStartedAt = now;
    this.roundActive = true;
    this.food = [];
    const spawns = this.createSpawns(this.players.size);
    [...this.players.values()].forEach((player, index) => {
      const spawn = spawns[index];
      if (!spawn) throw new Error('No safe spawn available');
      player.body = spawn.body;
      player.direction = spawn.direction;
      player.inputQueue = [];
      player.lastProcessedInputSeq = 0;
      player.alive = player.connected;
    });
    this.fillFood();
  }

  tick(now = Date.now()): TickResult {
    const emptyResult: TickResult = {
      deaths: [],
      roundFinished: false,
      matchFinished: false
    };
    if (!this.roundActive) return emptyResult;
    this.tickId += 1;

    const living = [...this.players.entries()].filter(([, player]) => player.alive);
    for (const [, player] of living) {
      const input = player.inputQueue.shift();
      if (input) {
        player.direction = input.direction;
        player.lastProcessedInputSeq = input.seq;
      }
    }

    const nextHeads = new Map<string, Point>();
    for (const [id, player] of living) {
      const head = player.body[0];
      if (head) nextHeads.set(id, movePoint(head, player.direction));
    }

    const deaths = new Map<string, DeathEvent>();
    const destinationGroups = new Map<string, string[]>();
    for (const [id, destination] of nextHeads) {
      const key = pointKey(destination);
      const group = destinationGroups.get(key) ?? [];
      group.push(id);
      destinationGroups.set(key, group);
    }
    for (const ids of destinationGroups.values()) {
      if (ids.length > 1) {
        for (const id of ids) deaths.set(id, { playerId: id, reason: 'HEAD_TO_HEAD' });
      }
    }

    for (let index = 0; index < living.length; index += 1) {
      const [idA, playerA] = living[index] as [string, EnginePlayer];
      for (let otherIndex = index + 1; otherIndex < living.length; otherIndex += 1) {
        const [idB, playerB] = living[otherIndex] as [string, EnginePlayer];
        const nextA = nextHeads.get(idA);
        const nextB = nextHeads.get(idB);
        const headA = playerA.body[0];
        const headB = playerB.body[0];
        if (nextA && nextB && headA && headB && pointKey(nextA) === pointKey(headB) && pointKey(nextB) === pointKey(headA)) {
          deaths.set(idA, { playerId: idA, reason: 'HEAD_SWAP' });
          deaths.set(idB, { playerId: idB, reason: 'HEAD_SWAP' });
        }
      }
    }

    const occupied = new Map<string, string[]>();
    for (const [ownerId, player] of living) {
      for (const cell of player.body) {
        const key = pointKey(cell);
        const owners = occupied.get(key) ?? [];
        owners.push(ownerId);
        occupied.set(key, owners);
      }
    }

    for (const [id, player] of living) {
      if (deaths.has(id)) continue;
      const destination = nextHeads.get(id);
      if (!destination) continue;
      if (destination.x < 0 || destination.x >= this.config.width || destination.y < 0 || destination.y >= this.config.height) {
        deaths.set(id, { playerId: id, reason: 'WALL' });
        continue;
      }
      const owners = occupied.get(pointKey(destination));
      if (owners?.includes(id)) {
        deaths.set(id, { playerId: id, reason: 'SELF' });
        continue;
      }
      const killerId = owners?.find((ownerId) => ownerId !== id);
      if (killerId) deaths.set(id, { playerId: id, reason: 'BODY', killerId });
      void player;
    }

    for (const death of deaths.values()) {
      const player = this.players.get(death.playerId);
      if (!player) continue;
      player.alive = false;
      player.stats.deaths += 1;
      if (death.killerId) {
        const killer = this.players.get(death.killerId);
        if (killer) {
          killer.stats.kos += 1;
          killer.stats.score += this.config.koScore;
        }
      }
    }

    for (const [id, player] of living) {
      if (deaths.has(id)) continue;
      const destination = nextHeads.get(id);
      if (!destination) continue;
      const foodIndex = this.food.findIndex((food) => pointKey(food) === pointKey(destination));
      if (foodIndex >= 0) {
        player.body = [destination, ...player.body];
        this.food.splice(foodIndex, 1);
        player.stats.foodEaten += 1;
        player.stats.score += this.config.foodScore;
      } else {
        player.body = [destination, ...player.body.slice(0, -1)];
      }
    }

    if (!this.isSuddenDeath(now)) this.fillFood();

    const survivors = [...this.players.entries()].filter(([, player]) => player.alive);
    const timeLimitReached = now - this.roundStartedAt >= this.config.roundTimeLimitMs;
    if (survivors.length <= 1 || timeLimitReached) {
      this.roundActive = false;
      const roundWinnerId = survivors.sort(([idA, a], [idB, b]) =>
        b.stats.score - a.stats.score || b.stats.foodEaten - a.stats.foodEaten || idA.localeCompare(idB)
      )[0]?.[0];
      if (roundWinnerId) {
        const winner = this.players.get(roundWinnerId);
        if (winner) {
          winner.stats.roundWins += 1;
          winner.stats.score += this.config.roundWinScore;
        }
      }
      const matchWinnerId = this.determineMatchWinner();
      if (matchWinnerId) {
        this.matchWinnerId = matchWinnerId;
        const winner = this.players.get(matchWinnerId);
        if (winner) winner.stats.score += this.config.matchWinScore;
      }
      return {
        deaths: [...deaths.values()],
        roundFinished: true,
        ...(roundWinnerId ? { roundWinnerId } : {}),
        matchFinished: Boolean(matchWinnerId),
        ...(matchWinnerId ? { matchWinnerId } : {})
      };
    }

    return { ...emptyResult, deaths: [...deaths.values()] };
  }

  forceKill(playerId: string): TickResult {
    const player = this.players.get(playerId);
    if (!player?.alive || !this.roundActive) return { deaths: [], roundFinished: false, matchFinished: false };
    player.alive = false;
    player.stats.deaths += 1;
    const death: DeathEvent = { playerId, reason: 'DISCONNECT' };
    const survivors = [...this.players.entries()].filter(([, candidate]) => candidate.alive);
    if (survivors.length > 1) return { deaths: [death], roundFinished: false, matchFinished: false };
    this.roundActive = false;
    const roundWinnerId = survivors[0]?.[0];
    if (roundWinnerId) {
      const winner = this.players.get(roundWinnerId);
      if (winner) {
        winner.stats.roundWins += 1;
        winner.stats.score += this.config.roundWinScore;
      }
    }
    const matchWinnerId = this.determineMatchWinner();
    if (matchWinnerId) {
      this.matchWinnerId = matchWinnerId;
      const winner = this.players.get(matchWinnerId);
      if (winner) winner.stats.score += this.config.matchWinScore;
    }
    return {
      deaths: [death],
      roundFinished: true,
      ...(roundWinnerId ? { roundWinnerId } : {}),
      matchFinished: Boolean(matchWinnerId),
      ...(matchWinnerId ? { matchWinnerId } : {})
    };
  }

  getSnapshot(now = Date.now()): GameSnapshot {
    return {
      tick: this.tickId,
      serverTimestamp: now,
      width: this.config.width,
      height: this.config.height,
      round: this.roundNumber,
      maxRounds: this.config.maxRounds,
      suddenDeath: this.isSuddenDeath(now),
      movesPerSecond: this.getMovesPerSecond(now),
      roundEndsAt: this.roundStartedAt + this.config.roundTimeLimitMs,
      snakes: [...this.players.entries()].map(([playerId, player]): SnakeSnapshot => ({
        playerId,
        displayName: player.identity.displayName,
        color: player.color,
        body: player.body.map((point) => ({ ...point })),
        direction: player.direction,
        alive: player.alive,
        connected: player.connected,
        lastProcessedInputSeq: player.lastProcessedInputSeq,
        stats: { ...player.stats }
      })),
      food: this.food.map((point) => ({ ...point }))
    };
  }

  getMovesPerSecond(now = Date.now()): number {
    const elapsed = now - this.roundStartedAt;
    if (elapsed < 30_000) return this.config.baseMovesPerSecond;
    if (elapsed < 45_000) return Math.min(this.config.baseMovesPerSecond + 1, this.config.maxMovesPerSecond);
    return Math.min(9 + Math.floor((elapsed - 45_000) / 10_000), this.config.maxMovesPerSecond);
  }

  getTickIntervalMs(now = Date.now()): number {
    return Math.round(1000 / this.getMovesPerSecond(now));
  }

  isRoundActive(): boolean {
    return this.roundActive;
  }

  getMatchWinnerId(): string | undefined {
    return this.matchWinnerId;
  }

  loadRoundState(state: EngineStateOverride, now = Date.now()): void {
    if (this.roundNumber === 0) this.roundNumber = 1;
    this.roundStartedAt = now;
    this.roundActive = true;
    this.food = (state.food ?? []).map((point) => ({ ...point }));
    for (const override of state.players) {
      const player = this.players.get(override.id);
      if (!player) throw new Error(`Unknown player ${override.id}`);
      player.body = override.body.map((point) => ({ ...point }));
      player.direction = override.direction;
      player.alive = override.alive ?? true;
      player.inputQueue = [];
    }
  }

  resetMatch(): void {
    this.food = [];
    this.tickId = 0;
    this.roundNumber = 0;
    this.roundActive = false;
    this.matchWinnerId = undefined;
    for (const player of this.players.values()) {
      player.body = [];
      player.alive = false;
      player.inputQueue = [];
      player.lastProcessedInputSeq = 0;
      player.stats = emptyStats();
    }
  }

  private isSuddenDeath(now: number): boolean {
    return this.roundActive && now - this.roundStartedAt >= this.config.suddenDeathAfterMs;
  }

  private fillFood(): void {
    const aliveCount = [...this.players.values()].filter((player) => player.alive).length;
    const target = this.config.foodCount(aliveCount);
    const occupied = new Set<string>();
    for (const player of this.players.values()) {
      if (!player.alive) continue;
      for (const point of player.body) occupied.add(pointKey(point));
    }
    for (const point of this.food) occupied.add(pointKey(point));
    const emptyCells: Point[] = [];
    for (let y = 0; y < this.config.height; y += 1) {
      for (let x = 0; x < this.config.width; x += 1) {
        if (!occupied.has(`${x},${y}`)) emptyCells.push({ x, y });
      }
    }
    while (this.food.length < target && emptyCells.length > 0) {
      const index = this.random.integer(emptyCells.length);
      const [cell] = emptyCells.splice(index, 1);
      if (cell) this.food.push(cell);
    }
  }

  private createSpawns(count: number): Array<{ body: Point[]; direction: Direction }> {
    const { width, height, initialLength } = this.config;
    const templates: Array<{ head: Point; direction: Direction }> = [
      { head: { x: 4, y: 4 }, direction: 'RIGHT' },
      { head: { x: width - 5, y: height - 5 }, direction: 'LEFT' },
      { head: { x: width - 5, y: 4 }, direction: 'DOWN' },
      { head: { x: 4, y: height - 5 }, direction: 'UP' },
      { head: { x: Math.floor(width / 2), y: 4 }, direction: 'DOWN' },
      { head: { x: Math.floor(width / 2), y: height - 5 }, direction: 'UP' },
      { head: { x: 4, y: Math.floor(height / 2) }, direction: 'RIGHT' },
      { head: { x: width - 5, y: Math.floor(height / 2) }, direction: 'LEFT' }
    ];
    const chosen = templates.slice(0, count);
    return chosen.map(({ head, direction }) => {
      const body: Point[] = [];
      const backward: Direction = direction === 'UP' ? 'DOWN' : direction === 'DOWN' ? 'UP' : direction === 'LEFT' ? 'RIGHT' : 'LEFT';
      let point = head;
      for (let index = 0; index < initialLength; index += 1) {
        body.push(point);
        point = movePoint(point, backward);
      }
      return { body, direction };
    });
  }

  private determineMatchWinner(): string | undefined {
    const ranked = [...this.players.entries()].sort(([idA, a], [idB, b]) =>
      b.stats.roundWins - a.stats.roundWins ||
      b.stats.score - a.stats.score ||
      b.stats.kos - a.stats.kos ||
      b.stats.foodEaten - a.stats.foodEaten ||
      idA.localeCompare(idB)
    );
    const winsLeader = ranked.find(([, player]) => player.stats.roundWins >= this.config.winsToMatch);
    if (winsLeader) return winsLeader[0];
    if (this.roundNumber >= this.config.maxRounds) return ranked[0]?.[0];
    return undefined;
  }
}
