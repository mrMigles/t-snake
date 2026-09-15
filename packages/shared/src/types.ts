import type { Direction, Point } from './game.js';

export const ROOM_STATUSES = ['LOBBY', 'COUNTDOWN', 'RUNNING', 'FINISHED', 'EXPIRED'] as const;
export type RoomStatus = (typeof ROOM_STATUSES)[number];
export type PlayerRole = 'PLAYER' | 'SPECTATOR';

export interface PlayerIdentity {
  id: string;
  displayName: string;
  username?: string;
  photoUrl?: string;
}

export interface PlayerStats {
  score: number;
  foodEaten: number;
  kos: number;
  deaths: number;
  roundWins: number;
}

export interface SnakeSnapshot {
  playerId: string;
  displayName: string;
  color: string;
  body: Point[];
  direction: Direction;
  alive: boolean;
  connected: boolean;
  lastProcessedInputSeq: number;
  stats: PlayerStats;
}

export interface GameSnapshot {
  tick: number;
  serverTimestamp: number;
  width: number;
  height: number;
  round: number;
  maxRounds: number;
  suddenDeath: boolean;
  movesPerSecond: number;
  roundEndsAt?: number;
  snakes: SnakeSnapshot[];
  food: Point[];
}

export interface RoomPlayer {
  id: string;
  displayName: string;
  color: string;
  connected: boolean;
  isBot?: boolean;
  role: PlayerRole;
  stats: PlayerStats;
}

export interface RoomState {
  roomId: string;
  status: RoomStatus;
  creatorId: string;
  players: RoomPlayer[];
  countdownEndsAt?: number;
  maxPlayers: number;
}

export interface MatchResult {
  winnerId: string;
  players: RoomPlayer[];
}
