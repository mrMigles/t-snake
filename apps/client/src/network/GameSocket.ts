import type { ClientMessage, PlayerIdentity, ServerMessage } from '@snake/shared';

export type ConnectionState = 'CONNECTING' | 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';

export interface GameSocketOptions {
  roomId: string;
  gameToken?: string;
  devUser?: string;
}

export class GameSocket {
  private socket?: WebSocket;
  private reconnectTimer?: number;
  private pingTimer?: number;
  private shouldReconnect = true;
  private reconnectAttempt = 0;
  private readonly messageListeners = new Set<(message: ServerMessage) => void>();
  private readonly stateListeners = new Set<(state: ConnectionState) => void>();
  private identity?: PlayerIdentity;
  latencyMs = 0;

  constructor(private readonly options: GameSocketOptions) {}

  connect(): void {
    this.emitState(this.reconnectAttempt === 0 ? 'CONNECTING' : 'RECONNECTING');
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.socket = new WebSocket(`${protocol}//${location.host}/ws`);
    this.socket.addEventListener('open', () => {
      this.reconnectAttempt = 0;
      this.emitState('CONNECTED');
      this.send({
        type: 'authenticate',
        ...(this.options.gameToken ? { gameToken: this.options.gameToken } : {}),
        ...(this.options.devUser ? { devUser: this.options.devUser } : {})
      });
      this.startPing();
    });
    this.socket.addEventListener('message', (event) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      if (message.type === 'authenticated') {
        this.identity = message.user;
        this.send({ type: 'join_room', roomId: this.options.roomId });
      } else if (message.type === 'pong') {
        this.latencyMs = Math.max(0, Date.now() - message.clientTimestamp);
      }
      for (const listener of this.messageListeners) listener(message);
    });
    this.socket.addEventListener('close', (event) => {
      this.stopPing();
      if (!this.shouldReconnect || event.code === 4001) {
        this.emitState('OFFLINE');
        return;
      }
      this.emitState('RECONNECTING');
      const delay = Math.min(5_000, 500 * 2 ** this.reconnectAttempt);
      this.reconnectAttempt += 1;
      this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
    });
    this.socket.addEventListener('error', () => this.socket?.close());
  }

  send(message: ClientMessage): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  onMessage(listener: (message: ServerMessage) => void): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  onState(listener: (state: ConnectionState) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  getIdentity(): PlayerIdentity | undefined {
    return this.identity;
  }

  close(): void {
    this.shouldReconnect = false;
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
    this.stopPing();
    this.socket?.close();
  }

  private emitState(state: ConnectionState): void {
    for (const listener of this.stateListeners) listener(state);
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => this.send({ type: 'ping', clientTimestamp: Date.now() }), 5_000);
  }

  private stopPing(): void {
    if (this.pingTimer) window.clearInterval(this.pingTimer);
  }
}
