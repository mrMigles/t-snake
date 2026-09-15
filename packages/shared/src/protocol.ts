import type { Direction } from './game.js';
import type { GameSnapshot, MatchResult, PlayerIdentity, RoomState } from './types.js';

export type ClientMessage =
  | { type: 'authenticate'; gameToken?: string; devUser?: string }
  | { type: 'join_room'; roomId: string }
  | { type: 'input'; seq: number; direction: Direction }
  | { type: 'ping'; clientTimestamp: number }
  | { type: 'leave_room' }
  | { type: 'start_match' }
  | { type: 'add_bot' }
  | { type: 'rematch' };

export type ServerMessage =
  | { type: 'authenticated'; user: PlayerIdentity }
  | { type: 'room_state'; room: RoomState }
  | { type: 'player_joined'; playerId: string }
  | { type: 'player_left'; playerId: string }
  | { type: 'countdown'; startsAt: number; endsAt: number }
  | { type: 'round_started'; round: number }
  | { type: 'game_state'; state: GameSnapshot }
  | { type: 'player_died'; playerId: string; reason: DeathReason; killerId?: string }
  | { type: 'round_finished'; winnerId?: string; round: number }
  | { type: 'match_finished'; result: MatchResult }
  | { type: 'pong'; clientTimestamp: number; serverTimestamp: number }
  | { type: 'error'; code: string; message: string };

export type DeathReason = 'WALL' | 'SELF' | 'BODY' | 'HEAD_TO_HEAD' | 'HEAD_SWAP' | 'DISCONNECT';
