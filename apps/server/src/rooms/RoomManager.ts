import { randomBytes } from 'node:crypto';
import {
  type Direction,
  type GameConfig,
  type MatchResult,
  type PlayerIdentity,
  type PlayerStats,
  type RoomPlayer,
  type RoomState,
  type RoomStatus,
  type ServerMessage
} from '@snake/shared';
import { GameEngine, type TickResult } from '../game/GameEngine.js';
import { chooseBotDirection } from '../game/BotController.js';

const COLORS = ['#55f4c4', '#ff5d8f', '#ffd166', '#6ea8ff', '#bf7aff', '#ff8c42', '#8ee35d', '#f06cff'];
const emptyStats = (): PlayerStats => ({ score: 0, foodEaten: 0, kos: 0, deaths: 0, roundWins: 0 });

export interface SocketPeer {
  id: string;
  send(message: ServerMessage): void;
  replace(): void;
}

interface ManagedPlayer {
  identity: PlayerIdentity;
  color: string;
  connected: boolean;
  isBot?: boolean;
  role: 'PLAYER' | 'SPECTATOR';
  stats: PlayerStats;
  peer?: SocketPeer;
  disconnectTimer?: ReturnType<typeof setTimeout>;
}

export interface ManagedRoom {
  id: string;
  chatId?: string;
  creatorId: string;
  status: RoomStatus;
  players: Map<string, ManagedPlayer>;
  createdAt: number;
  lastActivityAt: number;
  lobbyMessageId?: number;
  countdownEndsAt?: number;
  timer?: ReturnType<typeof setTimeout>;
  tickTimer?: ReturnType<typeof setTimeout>;
  engine?: GameEngine;
}

export interface RoomManagerOptions {
  maxPlayers?: number;
  lobbyTtlMs?: number;
  lobbyCountdownMs?: number;
  matchCountdownMs?: number;
  roundBreakMs?: number;
  roundCountdownMs?: number;
  disconnectGraceMs?: number;
  gameConfig?: Partial<GameConfig>;
  onRoomChanged?: (room: ManagedRoom) => void | Promise<void>;
  onMatchFinished?: (room: ManagedRoom, result: MatchResult) => void | Promise<void>;
  logger?: {
    info(data: object, message: string): void;
    warn(data: object, message: string): void;
  };
}

export class RoomError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export class RoomManager {
  private readonly rooms = new Map<string, ManagedRoom>();
  private readonly maxPlayers: number;
  private readonly lobbyTtlMs: number;
  private readonly lobbyCountdownMs: number;
  private readonly matchCountdownMs: number;
  private readonly roundBreakMs: number;
  private readonly roundCountdownMs: number;
  private readonly disconnectGraceMs: number;
  private readonly gameConfig: Partial<GameConfig>;
  private readonly onRoomChanged?: RoomManagerOptions['onRoomChanged'];
  private readonly onMatchFinished?: RoomManagerOptions['onMatchFinished'];
  private readonly logger?: RoomManagerOptions['logger'];
  private readonly cleanupTimer: ReturnType<typeof setInterval>;

  constructor(options: RoomManagerOptions = {}) {
    this.maxPlayers = options.maxPlayers ?? 8;
    this.lobbyTtlMs = options.lobbyTtlMs ?? 300_000;
    this.lobbyCountdownMs = options.lobbyCountdownMs ?? 20_000;
    this.matchCountdownMs = options.matchCountdownMs ?? 3_000;
    this.roundBreakMs = options.roundBreakMs ?? 3_000;
    this.roundCountdownMs = options.roundCountdownMs ?? 3_000;
    this.disconnectGraceMs = options.disconnectGraceMs ?? 5_000;
    this.gameConfig = options.gameConfig ?? {};
    this.onRoomChanged = options.onRoomChanged;
    this.onMatchFinished = options.onMatchFinished;
    this.logger = options.logger;
    this.cleanupTimer = setInterval(() => this.cleanupExpiredRooms(), 30_000);
    this.cleanupTimer.unref();
  }

  createRoom(creator: PlayerIdentity, chatId?: string, requestedId?: string): ManagedRoom {
    const id = requestedId ?? randomBytes(18).toString('base64url');
    if (this.rooms.has(id)) throw new RoomError('ROOM_EXISTS', 'A room with that ID already exists');
    const now = Date.now();
    const room: ManagedRoom = {
      id,
      ...(chatId ? { chatId } : {}),
      creatorId: creator.id,
      status: 'LOBBY',
      players: new Map([[creator.id, {
        identity: creator,
        color: COLORS[0] ?? '#ffffff',
        connected: false,
        role: 'PLAYER',
        stats: emptyStats()
      }]]),
      createdAt: now,
      lastActivityAt: now
    };
    this.rooms.set(id, room);
    this.logger?.info({ roomId: id, chatId }, 'room created');
    return room;
  }

  getRoom(roomId: string): ManagedRoom | undefined {
    return this.rooms.get(roomId);
  }

  getRoomByLobbyMessage(chatId: string, messageId: number): ManagedRoom | undefined {
    return [...this.rooms.values()].find((room) => room.chatId === chatId && room.lobbyMessageId === messageId);
  }

  ensureDevRoom(roomId: string, creator: PlayerIdentity): ManagedRoom {
    return this.rooms.get(roomId) ?? this.createRoom(creator, undefined, roomId);
  }

  setLobbyMessage(roomId: string, messageId: number): void {
    const room = this.rooms.get(roomId);
    if (room) room.lobbyMessageId = messageId;
  }

  join(roomId: string, identity: PlayerIdentity, peer: SocketPeer, authChatId?: string): RoomState {
    const room = this.rooms.get(roomId);
    if (!room || room.status === 'EXPIRED') throw new RoomError('ROOM_NOT_FOUND', 'This game room no longer exists');
    if (room.chatId && authChatId && room.chatId !== authChatId) throw new RoomError('WRONG_CHAT', 'This room belongs to another Telegram chat');
    room.lastActivityAt = Date.now();
    let player = room.players.get(identity.id);
    if (player) {
      player.peer?.replace();
      if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
      player.identity = identity;
      player.connected = true;
      player.peer = peer;
      room.engine?.setConnected(identity.id, true);
    } else {
      const activePlayers = [...room.players.values()].filter((candidate) => candidate.role === 'PLAYER').length;
      const mayPlay = !room.engine && (room.status === 'LOBBY' || room.status === 'COUNTDOWN') && activePlayers < this.maxPlayers;
      if (!mayPlay && !room.engine && room.status !== 'RUNNING' && room.status !== 'FINISHED') {
        throw new RoomError('ROOM_FULL', 'This room is full');
      }
      player = {
        identity,
        color: COLORS[room.players.size % COLORS.length] ?? '#ffffff',
        connected: true,
        role: mayPlay ? 'PLAYER' : 'SPECTATOR',
        stats: emptyStats(),
        peer
      };
      room.players.set(identity.id, player);
      this.logger?.info({ roomId, playerId: identity.id, role: player.role }, 'player joined');
      this.broadcast(room, { type: 'player_joined', playerId: identity.id });
    }
    const connectedPlayers = this.connectedPlayers(room);
    if (room.status === 'LOBBY' && connectedPlayers.length >= 2) this.beginLobbyCountdown(room);
    this.broadcastRoom(room);
    // A rejoining peer must recover state even when the engine has stopped ticking.
    // Preserve room-before-game ordering used by the initial match start.
    if (room.engine) {
      peer.send({ type: 'game_state', state: room.engine.getSnapshot() });
      const winnerId = room.engine.getMatchWinnerId();
      if (room.status === 'FINISHED' && winnerId) {
        peer.send({ type: 'match_finished', result: { winnerId, players: this.toRoomState(room).players } });
      }
    }
    void this.onRoomChanged?.(room);
    return this.toRoomState(room);
  }

  leave(roomId: string, playerId: string, peerId?: string): void {
    const room = this.rooms.get(roomId);
    const player = room?.players.get(playerId);
    if (!room || !player) return;
    if (peerId && player.peer?.id !== peerId) return;
    player.connected = false;
    delete player.peer;
    room.engine?.setConnected(playerId, false);
    this.broadcast(room, { type: 'player_left', playerId });
    if (room.status === 'RUNNING' && player.role === 'PLAYER') {
      if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
      player.disconnectTimer = setTimeout(() => {
        if (player.connected || room.status !== 'RUNNING') return;
        const result = room.engine?.forceKill(playerId);
        if (result) {
          for (const death of result.deaths) this.broadcast(room, { type: 'player_died', ...death });
          this.broadcastSnapshot(room);
          if (result.roundFinished) this.handleRoundFinished(room, result);
        }
      }, this.disconnectGraceMs);
    }
    this.broadcastRoom(room);
    this.logger?.info({ roomId, playerId }, 'player disconnected');
    void this.onRoomChanged?.(room);
  }

  startMatch(roomId: string, requesterId: string): void {
    const room = this.requireRoom(roomId);
    if (room.creatorId !== requesterId) throw new RoomError('NOT_HOST', 'Only the host can start the match');
    if (room.engine || !['LOBBY', 'COUNTDOWN'].includes(room.status)) throw new RoomError('MATCH_STARTED', 'The match has already started');
    if (!this.connectedPlayers(room).some((player) => !player.isBot)) throw new RoomError('NEED_PLAYERS', 'A connected human player is required');
    if (this.connectedPlayers(room).length === 1) {
      const reservedSlots = [...room.players.values()].filter((player) => player.role === 'PLAYER').length;
      const target = Math.min(4, 1 + this.maxPlayers - reservedSlots);
      if (target < 2) throw new RoomError('ROOM_FULL', 'No slot is available for an opponent');
      while (this.connectedPlayers(room).length < target) this.insertBot(room);
    }
    room.lastActivityAt = Date.now();
    this.beginMatchCountdown(room);
  }

  addBot(roomId: string, requesterId: string): void {
    const room = this.requireRoom(roomId);
    if (room.creatorId !== requesterId) throw new RoomError('NOT_HOST', 'Only the host can add a bot');
    if (room.engine || !['LOBBY', 'COUNTDOWN'].includes(room.status)) throw new RoomError('MATCH_STARTED', 'Bots can only join before a match');
    this.insertBot(room);
    room.lastActivityAt = Date.now();
    this.broadcastRoom(room);
    void this.onRoomChanged?.(room);
  }

  private insertBot(room: ManagedRoom): void {
    const players = [...room.players.values()].filter((player) => player.role === 'PLAYER');
    if (players.length >= this.maxPlayers) throw new RoomError('ROOM_FULL', 'This room is full');
    const names = ['Viper', 'Nyx', 'Circuit', 'Mamba', 'Flux', 'Echo', 'Onyx', 'Volt'];
    let index = 0;
    while (room.players.has(`bot:${room.id}:${index}`)) index += 1;
    const id = `bot:${room.id}:${index}`;
    room.players.set(id, {
      identity: { id, displayName: `${names[index % names.length]} AI` },
      color: COLORS[players.length % COLORS.length] ?? '#ffffff',
      connected: true,
      isBot: true,
      role: 'PLAYER',
      stats: emptyStats()
    });
    this.broadcast(room, { type: 'player_joined', playerId: id });
  }

  rematch(roomId: string, requesterId: string): void {
    const room = this.requireRoom(roomId);
    if (room.creatorId !== requesterId) throw new RoomError('NOT_HOST', 'Only the host can start a rematch');
    if (room.status !== 'FINISHED') throw new RoomError('MATCH_ACTIVE', 'The current match is not finished');
    room.lastActivityAt = Date.now();
    delete room.engine;
    room.status = 'LOBBY';
    delete room.countdownEndsAt;
    let playerCount = 0;
    for (const player of room.players.values()) {
      player.stats = emptyStats();
      if (player.connected && playerCount < this.maxPlayers) {
        player.role = 'PLAYER';
        playerCount += 1;
      } else {
        player.role = 'SPECTATOR';
      }
    }
    this.broadcastRoom(room);
    if (playerCount >= 2) this.beginLobbyCountdown(room);
    void this.onRoomChanged?.(room);
  }

  queueInput(roomId: string, playerId: string, seq: number, direction: Direction): boolean {
    const room = this.rooms.get(roomId);
    if (room?.players.get(playerId)?.isBot) return false;
    return room?.engine?.queueInput(playerId, seq, direction) ?? false;
  }

  getRoomState(roomId: string): RoomState {
    return this.toRoomState(this.requireRoom(roomId));
  }

  close(): void {
    clearInterval(this.cleanupTimer);
    for (const room of this.rooms.values()) this.clearRoomTimers(room);
  }

  private beginLobbyCountdown(room: ManagedRoom): void {
    if (room.timer) clearTimeout(room.timer);
    room.status = 'COUNTDOWN';
    const now = Date.now();
    room.countdownEndsAt = now + this.lobbyCountdownMs;
    this.broadcast(room, { type: 'countdown', startsAt: now, endsAt: room.countdownEndsAt });
    room.timer = setTimeout(() => this.beginMatchCountdown(room), this.lobbyCountdownMs);
    this.broadcastRoom(room);
    void this.onRoomChanged?.(room);
  }

  private beginMatchCountdown(room: ManagedRoom): void {
    if (room.timer) clearTimeout(room.timer);
    room.status = 'COUNTDOWN';
    const now = Date.now();
    room.countdownEndsAt = now + this.matchCountdownMs;
    this.broadcast(room, { type: 'countdown', startsAt: now, endsAt: room.countdownEndsAt });
    this.broadcastRoom(room);
    room.timer = setTimeout(() => this.beginMatch(room), this.matchCountdownMs);
    void this.onRoomChanged?.(room);
  }

  private beginMatch(room: ManagedRoom): void {
    const participants = this.connectedPlayers(room);
    if (participants.length < 2) {
      room.status = 'LOBBY';
      delete room.countdownEndsAt;
      this.broadcastRoom(room);
      return;
    }
    room.status = 'RUNNING';
    delete room.countdownEndsAt;
    const seed = [...room.id].reduce((value, character) => ((value * 31) ^ character.charCodeAt(0)) >>> 0, 2166136261);
    room.engine = new GameEngine(this.gameConfig, seed);
    for (const player of participants) room.engine.addPlayer(player.identity, player.color);
    room.engine.startRound();
    this.syncStats(room);
    this.broadcastRoom(room);
    this.broadcast(room, { type: 'round_started', round: 1 });
    this.broadcastSnapshot(room);
    this.logger?.info({ roomId: room.id, players: participants.length }, 'match started');
    this.scheduleTick(room);
    void this.onRoomChanged?.(room);
  }

  private scheduleTick(room: ManagedRoom): void {
    if (room.status !== 'RUNNING' || !room.engine?.isRoundActive()) return;
    room.tickTimer = setTimeout(() => {
      if (room.status !== 'RUNNING' || !room.engine) return;
      const snapshot = room.engine.getSnapshot();
      for (const player of room.players.values()) {
        if (!player.isBot) continue;
        const direction = chooseBotDirection(snapshot, player.identity.id);
        if (direction) room.engine.queueInput(player.identity.id, snapshot.tick + 1, direction);
      }
      const result = room.engine.tick();
      for (const death of result.deaths) this.broadcast(room, { type: 'player_died', ...death });
      this.syncStats(room);
      this.broadcastSnapshot(room);
      if (result.roundFinished) this.handleRoundFinished(room, result);
      else this.scheduleTick(room);
    }, room.engine.getTickIntervalMs());
  }

  private handleRoundFinished(room: ManagedRoom, result: TickResult): void {
    if (!room.engine) return;
    const round = room.engine.getSnapshot().round;
    this.broadcast(room, {
      type: 'round_finished',
      round,
      ...(result.roundWinnerId ? { winnerId: result.roundWinnerId } : {})
    });
    this.logger?.info({ roomId: room.id, round, winnerId: result.roundWinnerId }, 'round ended');
    if (result.matchFinished && result.matchWinnerId) {
      room.status = 'FINISHED';
      room.lastActivityAt = Date.now();
      this.syncStats(room);
      const matchResult: MatchResult = { winnerId: result.matchWinnerId, players: this.toRoomState(room).players };
      this.broadcast(room, { type: 'match_finished', result: matchResult });
      this.broadcastRoom(room);
      this.logger?.info({ roomId: room.id, winnerId: result.matchWinnerId }, 'match ended');
      void this.onMatchFinished?.(room, matchResult);
      void this.onRoomChanged?.(room);
      return;
    }
    room.timer = setTimeout(() => {
      room.status = 'COUNTDOWN';
      const now = Date.now();
      room.countdownEndsAt = now + this.roundCountdownMs;
      this.broadcast(room, { type: 'countdown', startsAt: now, endsAt: room.countdownEndsAt });
      this.broadcastRoom(room);
      room.timer = setTimeout(() => {
        if (!room.engine) return;
        room.status = 'RUNNING';
        delete room.countdownEndsAt;
        room.engine.startRound();
        const nextRound = room.engine.getSnapshot().round;
        this.broadcast(room, { type: 'round_started', round: nextRound });
        this.broadcastRoom(room);
        this.broadcastSnapshot(room);
        this.scheduleTick(room);
      }, this.roundCountdownMs);
    }, this.roundBreakMs);
  }

  private syncStats(room: ManagedRoom): void {
    const snapshot = room.engine?.getSnapshot();
    if (!snapshot) return;
    for (const snake of snapshot.snakes) {
      const player = room.players.get(snake.playerId);
      if (player) player.stats = { ...snake.stats };
    }
  }

  private broadcastSnapshot(room: ManagedRoom): void {
    if (room.engine) this.broadcast(room, { type: 'game_state', state: room.engine.getSnapshot() });
  }

  private broadcastRoom(room: ManagedRoom): void {
    this.broadcast(room, { type: 'room_state', room: this.toRoomState(room) });
  }

  private broadcast(room: ManagedRoom, message: ServerMessage): void {
    for (const player of room.players.values()) {
      if (player.connected) player.peer?.send(message);
    }
  }

  private connectedPlayers(room: ManagedRoom): ManagedPlayer[] {
    return [...room.players.values()].filter((player) => player.connected && player.role === 'PLAYER');
  }

  private toRoomState(room: ManagedRoom): RoomState {
    const players: RoomPlayer[] = [...room.players.entries()].map(([id, player]) => ({
      id,
      displayName: player.identity.displayName,
      color: player.color,
      connected: player.connected,
      ...(player.isBot ? { isBot: true } : {}),
      role: player.role,
      stats: { ...player.stats }
    }));
    return {
      roomId: room.id,
      status: room.status,
      creatorId: room.creatorId,
      players,
      ...(room.countdownEndsAt ? { countdownEndsAt: room.countdownEndsAt } : {}),
      maxPlayers: this.maxPlayers
    };
  }

  private requireRoom(roomId: string): ManagedRoom {
    const room = this.rooms.get(roomId);
    if (!room || room.status === 'EXPIRED') throw new RoomError('ROOM_NOT_FOUND', 'This game room no longer exists');
    return room;
  }

  private cleanupExpiredRooms(): void {
    const now = Date.now();
    for (const [id, room] of this.rooms) {
      if (room.status === 'RUNNING' || now - room.lastActivityAt <= this.lobbyTtlMs) continue;
      room.status = 'EXPIRED';
      this.broadcastRoom(room);
      this.clearRoomTimers(room);
      this.rooms.delete(id);
      this.logger?.info({ roomId: id }, 'room expired');
    }
  }

  private clearRoomTimers(room: ManagedRoom): void {
    if (room.timer) clearTimeout(room.timer);
    if (room.tickTimer) clearTimeout(room.tickTimer);
    for (const player of room.players.values()) if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
  }
}
