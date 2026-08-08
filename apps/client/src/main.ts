import Phaser from 'phaser';
import type { MatchResult, RoomPlayer, RoomState } from '@snake/shared';
import './styles.css';
import { AudioFeedback } from './game/AudioFeedback.js';
import { gameHaptic } from './game/haptics.js';
import { GameSocket, type ConnectionState } from './network/GameSocket.js';
import { BootScene } from './scenes/BootScene.js';
import { GameScene } from './scenes/GameScene.js';

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) throw new Error('Application root is missing');

const params = new URLSearchParams(location.search);
const roomId = params.get('room') ?? params.get('devRoom');
const gameToken = params.get('gameToken') ?? undefined;
const devUser = params.get('devUser') ?? undefined;
if (gameToken) {
  const cleanUrl = new URL(location.href);
  cleanUrl.searchParams.delete('gameToken');
  history.replaceState(null, '', cleanUrl);
}

root.innerHTML = `
  <div class="ambient ambient-a"></div><div class="ambient ambient-b"></div>
  <main class="shell">
    <header class="topbar">
      <div class="brand"><span class="brand-mark">S</span><span>SNAKE <b>BATTLE</b></span></div>
      <div class="top-actions">
        <span id="connection" class="connection"><i></i><span>Connecting</span></span>
        <button id="mute" class="icon-button" type="button" aria-label="Mute sound">♪</button>
      </div>
    </header>

    <section id="launcher" class="screen launcher" hidden data-testid="launcher">
      <div class="hero-snake" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>
      <p class="eyebrow">TELEGRAM PARTY GAME</p>
      <h1>Cut them off.<br><em>Own the grid.</em></h1>
      <p class="lede">Classic Snake, built for fast multiplayer rounds. No weapons. No power-ups. Just nerve.</p>
      <form id="dev-form" class="dev-card">
        <div class="dev-label"><span>LOCAL PLAYGROUND</span><small>Open this page in more tabs</small></div>
        <label>Room <input name="room" value="test" maxlength="40" required /></label>
        <label>Your name <input name="user" value="Sergey" maxlength="32" required /></label>
        <button class="primary" type="submit">ENTER THE ARENA <span>→</span></button>
      </form>
    </section>

    <section id="lobby" class="screen lobby" hidden data-testid="lobby">
      <div class="status-orbit"><div class="orbit-ring"></div><span>🐍</span></div>
      <p class="eyebrow">ROOM <span id="room-code"></span></p>
      <h1>THE GRID IS<br><em>WARMING UP</em></h1>
      <div class="lobby-meta"><span id="player-count">0 / 8 PLAYERS</span><span id="lobby-timer">WAITING</span></div>
      <div id="player-list" class="player-list"></div>
      <button id="start" class="primary" type="button" hidden data-testid="start-match">START NOW <span>→</span></button>
      <p class="lobby-hint">Share the Telegram lobby link. The game starts automatically when everyone is ready.</p>
    </section>

    <section id="arena" class="screen arena" hidden data-testid="arena">
      <div class="hud">
        <div><span id="round-label" class="eyebrow">ROUND 1 / 3</span><div id="round-dots" class="round-dots">○ ○ ○</div></div>
        <ol id="leaderboard" class="leaderboard"></ol>
      </div>
      <div id="game-canvas" class="game-canvas" data-testid="game-canvas"></div>
      <div id="banner" class="banner" hidden></div>
      <div class="controls-hint"><span>SWIPE TO TURN</span><span>WASD / ARROWS</span></div>
    </section>

    <section id="results" class="screen results" hidden data-testid="results">
      <div class="trophy">🏆</div>
      <p class="eyebrow">MATCH COMPLETE</p>
      <h1 id="winner-name">WINNER</h1>
      <div id="winner-stats" class="winner-stats"></div>
      <div id="results-list" class="results-list"></div>
      <button id="rematch" class="primary" type="button" hidden data-testid="rematch">REMATCH <span>↻</span></button>
      <p id="rematch-note" class="lobby-hint"></p>
    </section>

    <div id="error" class="error-toast" hidden role="alert"></div>
  </main>
`;

const audio = new AudioFeedback();
const gameScene = new GameScene();
new Phaser.Game({
  type: Phaser.AUTO,
  width: 560,
  height: 760,
  parent: 'game-canvas',
  backgroundColor: '#080b17',
  scene: [new BootScene(), gameScene],
  render: { antialias: true, roundPixels: false },
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH }
});

const elements = {
  launcher: getElement('launcher'), lobby: getElement('lobby'), arena: getElement('arena'), results: getElement('results'),
  connection: getElement('connection'), mute: getButton('mute'), roomCode: getElement('room-code'), playerCount: getElement('player-count'),
  lobbyTimer: getElement('lobby-timer'), playerList: getElement('player-list'), start: getButton('start'), banner: getElement('banner'),
  roundLabel: getElement('round-label'), roundDots: getElement('round-dots'), leaderboard: getElement('leaderboard'), error: getElement('error'),
  winnerName: getElement('winner-name'), winnerStats: getElement('winner-stats'), resultsList: getElement('results-list'), rematch: getButton('rematch'),
  rematchNote: getElement('rematch-note'), devForm: document.querySelector<HTMLFormElement>('#dev-form')
};

elements.mute.textContent = audio.muted ? '×' : '♪';
elements.mute.addEventListener('click', () => { elements.mute.textContent = audio.toggle() ? '×' : '♪'; });
elements.devForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(elements.devForm ?? undefined);
  location.href = `/?devRoom=${encodeURIComponent(String(data.get('room')))}&devUser=${encodeURIComponent(String(data.get('user')))}`;
});

if (!roomId || (!devUser && !gameToken)) {
  showScreen('launcher');
  setConnection('OFFLINE');
} else {
  const socket = new GameSocket({ roomId, ...(devUser ? { devUser } : {}), ...(gameToken ? { gameToken } : {}) });
  let room: RoomState | undefined;
  let matchStarted = false;
  let lastFood = 0;
  let countdownEndsAt: number | undefined;
  let bannerTimer: number | undefined;

  elements.start.addEventListener('click', () => socket.send({ type: 'start_match' }));
  elements.rematch.addEventListener('click', () => socket.send({ type: 'rematch' }));
  socket.onState(setConnection);
  socket.onMessage((message) => {
    if (message.type === 'authenticated') {
      gameScene.configure(message.user.id, (seq, direction) => socket.send({ type: 'input', seq, direction }));
    } else if (message.type === 'room_state') {
      const previousStatus = room?.status;
      room = message.room;
      if (previousStatus === 'FINISHED' && room.status === 'LOBBY') {
        matchStarted = false;
        lastFood = 0;
      }
      if (!matchStarted && room.status !== 'FINISHED') renderLobby(room);
      else if (room.status === 'COUNTDOWN') countdownEndsAt = room.countdownEndsAt;
    } else if (message.type === 'countdown') {
      countdownEndsAt = message.endsAt;
      if (matchStarted) showBanner('NEXT ROUND', 3_200);
    } else if (message.type === 'round_started') {
      matchStarted = true;
      countdownEndsAt = undefined;
      showScreen('arena');
      showBanner(message.round === 1 ? 'GO!' : `ROUND ${message.round}`, 1_000);
    } else if (message.type === 'game_state') {
      gameScene.setSnapshot(message.state);
      renderHud(message.state.snakes.map((snake) => ({ id: snake.playerId, displayName: snake.displayName, color: snake.color, connected: snake.connected, role: 'PLAYER', stats: snake.stats })), message.state.round, message.state.maxRounds, socket.getIdentity()?.id);
      const local = message.state.snakes.find((snake) => snake.playerId === socket.getIdentity()?.id);
      if (local && local.stats.foodEaten > lastFood) {
        audio.play('food'); gameHaptic('food');
      }
      lastFood = local?.stats.foodEaten ?? lastFood;
    } else if (message.type === 'player_died') {
      gameScene.showDeath(message.playerId, message.reason);
      if (message.playerId === socket.getIdentity()?.id) {
        showBanner('YOU CRASHED', 1_700); audio.play('death'); gameHaptic('death');
      } else if (message.killerId === socket.getIdentity()?.id) {
        showBanner('KO +100', 1_100); audio.play('ko'); gameHaptic('ko');
      }
    } else if (message.type === 'round_finished') {
      const winner = room?.players.find((player) => player.id === message.winnerId);
      showBanner(winner ? `${winner.displayName} TAKES THE ROUND` : 'TOTAL WIPEOUT', 2_600);
    } else if (message.type === 'match_finished') {
      renderResults(message.result);
      audio.play('win'); gameHaptic('win');
    } else if (message.type === 'error') {
      showError(message.message);
    }
  });

  window.setInterval(() => {
    if (!countdownEndsAt) return;
    const seconds = Math.max(0, Math.ceil((countdownEndsAt - Date.now()) / 1_000));
    elements.lobbyTimer.textContent = seconds > 0 ? `STARTING IN ${seconds}` : 'STARTING…';
    if (matchStarted && seconds > 0) {
      elements.banner.hidden = false;
      elements.banner.textContent = String(seconds);
    }
  }, 200);
  socket.connect();
  window.addEventListener('beforeunload', () => socket.close());

  function renderLobby(state: RoomState): void {
    showScreen('lobby');
    elements.roomCode.textContent = state.roomId.slice(0, 8).toUpperCase();
    const players = state.players.filter((player) => player.role === 'PLAYER');
    const connected = players.filter((player) => player.connected).length;
    elements.playerCount.textContent = `${connected} / ${state.maxPlayers} PLAYERS`;
    elements.lobbyTimer.textContent = state.countdownEndsAt ? 'STARTING SOON' : 'WAITING';
    elements.playerList.replaceChildren(...players.map((player, index) => playerRow(player, index + 1)));
    const localId = socket.getIdentity()?.id;
    elements.start.hidden = state.creatorId !== localId || connected < 2;
  }

  function renderResults(result: MatchResult): void {
    showScreen('results');
    const sorted = [...result.players].sort((a, b) => b.stats.roundWins - a.stats.roundWins || b.stats.score - a.stats.score);
    const winner = sorted.find((player) => player.id === result.winnerId);
    elements.winnerName.textContent = `${winner?.displayName.toUpperCase() ?? 'PLAYER'} WINS`;
    elements.winnerStats.replaceChildren(
      stat('ROUND WINS', winner?.stats.roundWins ?? 0),
      stat('SCORE', winner?.stats.score ?? 0),
      stat('KOs', winner?.stats.kos ?? 0),
      stat('FOOD', winner?.stats.foodEaten ?? 0)
    );
    elements.resultsList.replaceChildren(...sorted.map((player, index) => resultRow(player, index + 1)));
    const isHost = room?.creatorId === socket.getIdentity()?.id;
    elements.rematch.hidden = !isHost;
    elements.rematchNote.textContent = isHost ? 'Same room. Same rivals. One tap.' : 'Waiting for the host to call a rematch…';
  }

  function showBanner(text: string, duration: number): void {
    if (bannerTimer) window.clearTimeout(bannerTimer);
    elements.banner.textContent = text;
    elements.banner.hidden = false;
    bannerTimer = window.setTimeout(() => { elements.banner.hidden = true; }, duration);
  }
}

function renderHud(players: RoomPlayer[], round: number, maxRounds: number, localPlayerId?: string): void {
  elements.roundLabel.textContent = `ROUND ${round} / ${maxRounds}`;
  const localWins = players.find((player) => player.id === localPlayerId)?.stats.roundWins ?? 0;
  elements.roundDots.textContent = Array.from({ length: maxRounds }, (_, index) => index < localWins ? '●' : '○').join(' ');
  const sorted = [...players].sort((a, b) => b.stats.score - a.stats.score).slice(0, 4);
  elements.leaderboard.replaceChildren(...sorted.map((player) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    const score = document.createElement('strong');
    name.textContent = player.displayName;
    name.style.setProperty('--player-color', player.color);
    score.textContent = String(player.stats.score);
    item.append(name, score);
    return item;
  }));
}

function playerRow(player: RoomPlayer, index: number): HTMLElement {
  const row = document.createElement('div');
  row.className = `player-row${player.connected ? '' : ' disconnected'}`;
  row.dataset.testid = 'player-row';
  const number = document.createElement('span');
  number.className = 'player-number';
  number.textContent = String(index).padStart(2, '0');
  const dot = document.createElement('i');
  dot.style.backgroundColor = player.color;
  const name = document.createElement('strong');
  name.textContent = player.displayName;
  const status = document.createElement('small');
  status.textContent = player.connected ? 'READY' : 'INVITED';
  row.append(number, dot, name, status);
  return row;
}

function resultRow(player: RoomPlayer, index: number): HTMLElement {
  const row = document.createElement('div');
  row.className = 'result-row';
  const rank = document.createElement('span');
  rank.textContent = `#${index}`;
  const name = document.createElement('strong');
  name.textContent = player.displayName;
  const score = document.createElement('b');
  score.textContent = `${player.stats.score} PTS`;
  row.append(rank, name, score);
  return row;
}

function stat(label: string, value: number): HTMLElement {
  const box = document.createElement('div');
  const strong = document.createElement('strong');
  const small = document.createElement('small');
  strong.textContent = String(value);
  small.textContent = label;
  box.append(strong, small);
  return box;
}

function showScreen(name: 'launcher' | 'lobby' | 'arena' | 'results'): void {
  for (const screen of [elements.launcher, elements.lobby, elements.arena, elements.results]) screen.hidden = screen.id !== name;
  root!.dataset.screen = name;
}

function setConnection(state: ConnectionState): void {
  elements.connection.className = `connection ${state.toLowerCase()}`;
  const label = elements.connection.querySelector('span');
  if (label) label.textContent = state === 'CONNECTED' ? 'Live' : state === 'RECONNECTING' ? 'Reconnecting' : state === 'CONNECTING' ? 'Connecting' : 'Offline';
}

function showError(message: string): void {
  elements.error.textContent = message;
  elements.error.hidden = false;
  window.setTimeout(() => { elements.error.hidden = true; }, 5_000);
}

function getElement(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element;
}

function getButton(id: string): HTMLButtonElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLButtonElement)) throw new Error(`Missing button #${id}`);
  return element;
}
