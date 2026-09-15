import type { DeathReason, Direction, GameSnapshot, MatchResult, RoomPlayer, RoomState } from '@snake/shared';
import './styles.css';
import { AudioFeedback } from './game/AudioFeedback.js';
import { InputBuffer } from './game/InputBuffer.js';
import { gameHaptic } from './game/haptics.js';
import { Practice, PRACTICE_ID, showcaseSnapshot } from './game/Practice.js';
import { GameSocket, type ConnectionState } from './network/GameSocket.js';
import { GameScene } from './scenes/GameScene.js';

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) throw new Error('Application root is missing');
const params = new URLSearchParams(location.search);
const roomId = params.get('room') ?? params.get('devRoom');
const gameToken = params.get('gameToken') ?? undefined;
const devUser = params.get('devUser') ?? undefined;
if (gameToken) { const clean = new URL(location.href); clean.searchParams.delete('gameToken'); history.replaceState(null,'',clean); }
const icon = (name: string) => {
  const paths: Record<string,string> = {
    sound:'<path d="M11 4 6 8H3v8h3l5 4V4Zm4 4a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
    settings:'<path d="M4 7h16M4 17h16M8 4v6m8 4v6"/>',
    expand:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
    arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
    pause:'<path d="M8 5v14m8-14v14"/>',
    bolt:'<path d="m13 2-8 12h6l-1 8 9-13h-7l1-7Z"/>',
    crown:'<path d="m3 6 4 4 5-7 5 7 4-4-2 13H5L3 6Zm2 10h14"/>'
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? paths.arrow}</svg>`;
};
root.innerHTML = `
  <div class="shell">
    <header class="topbar">
      <a class="brand" href="./" aria-label="Snake Battle home"><span class="brand-mark">S</span><span>SNAKE<span class="brand-light">BATTLE</span><small>NEON CIRCUIT</small></span></a>
      <div class="header-center"><span class="live-dot"></span> THE CIRCUIT IS OPEN <span class="season">VOL. 01</span></div>
      <nav class="top-actions" aria-label="Game settings"><span id="connection" class="connection">PRACTICE READY</span><button id="mute" class="icon-button" aria-label="Mute sound">${icon('sound')}</button><button id="settings-open" class="icon-button" aria-label="Settings">${icon('settings')}</button><button id="fullscreen" class="icon-button desktop-only" aria-label="Enter fullscreen">${icon('expand')}</button></nav>
    </header>
    <main class="layout">
      <aside class="command-panel">
        <div class="edition"><span>ARCADE / SURVIVAL</span><span>01 — 08</span></div>
        <section id="launcher" data-testid="launcher" class="screen">
          <p class="eyebrow">ENTER THE CIRCUIT</p><h1>SMALL<br>TURN.<br><em>BIG<br>CONSEQUENCE.</em></h1>
          <p class="lede">Hunt energy. Cut off your rivals.<br>Be the last snake on the grid.</p>
          <button id="practice" class="primary" data-testid="practice">QUICK PLAY ${icon('arrow')}</button><p class="action-note">YOU + 3 BOTS · INSTANT PRACTICE</p>
          <button id="room-open" class="secondary">PLAY WITH FRIENDS <span>↗</span></button>
          <div class="telegram-note"><span>↗</span><p>Better with your group.<small>Launch a shared game in Telegram with /snake.</small></p></div>
        </section>
        <section id="lobby" class="screen" data-testid="lobby" hidden>
          <p class="eyebrow">YOUR STARTING GRID</p><h1>ASSEMBLE<br><em>THE RIVALS.</em></h1>
          <p class="room-label">ROOM <strong id="room-code"></strong></p><div class="lobby-meta"><span id="player-count"></span><span id="lobby-timer">WAITING</span></div>
          <div id="player-list" class="player-list"></div>
          <button id="start" class="primary" data-testid="start-match">START MATCH ${icon('arrow')}</button>
          <button id="add-bot" class="secondary">+ ADD BOT</button><p id="lobby-note" class="action-note">Solo starts fill the grid with three bots.</p>
        </section>
        <section id="pilot" class="screen" hidden>
          <p class="eyebrow" id="mode-label">PRACTICE / SOLO CIRCUIT</p><h1 class="play-title">MAKE<br>YOUR<br><em>MOVE.</em></h1>
          <div class="pilot-score"><span>YOUR SCORE</span><strong id="score">0000</strong><div><span id="food-count">0 ENERGY</span><span id="ko-count">0 KOs</span></div></div>
          <div class="survival"><span>ROUND REMAINING</span><strong id="time-left">01:00</strong><div class="time-track"><i id="time-fill"></i></div></div>
          <p id="player-state" class="player-state"><i></i> YOU ARE IN THE FIGHT</p><button id="pause" class="secondary">${icon('pause')} PAUSE PRACTICE</button>
        </section>
        <section id="results" class="screen" data-testid="results" hidden>
          <p class="eyebrow">CIRCUIT COMPLETE</p><div class="result-emblem">${icon('crown')}</div><h1 id="winner-name">RUN<br><em>COMPLETE.</em></h1><p id="result-reason" class="lede"></p>
          <div id="results-list" class="results-list"></div><button id="rematch" class="primary" data-testid="rematch">RUN IT BACK ${icon('arrow')}</button><button id="home" class="secondary">BACK TO CIRCUIT</button><p id="rematch-note" class="action-note"></p>
        </section>
        <div class="panel-foot"><span class="live-dot"></span> ONE GRID. NO SECOND CHANCES.</div>
      </aside>
      <section id="arena" class="arena" data-testid="arena">
        <div class="arena-top"><div><span class="eyebrow" id="arena-label">THE FOUNDRY</span><h2 id="arena-subtitle">NEON CIRCUIT <span>/ 01</span></h2></div><div class="round-status"><span id="round-label">EXHIBITION</span><div id="round-dots">● ○ ○</div></div></div>
        <div class="viewport-wrap"><div id="game-canvas" class="game-canvas" data-testid="game-canvas"></div><div class="arena-corner corner-tl"></div><div class="arena-corner corner-br"></div><div id="banner" class="banner" role="status" hidden></div><span class="world-label">FOUNDRY 01 / CONTAINMENT FIELD</span></div>
        <div class="arena-bottom"><span id="objective">${icon('bolt')} COLLECT. GROW. OUTLAST.</span><span id="speed">28 × 38 GRID</span></div>
        <div id="touch-controls" class="touch-controls" aria-label="Directional controls"><div class="dpad"><button data-direction="UP" aria-label="Turn up">↑</button><button data-direction="LEFT" aria-label="Turn left">←</button><span class="dpad-center">S</span><button data-direction="RIGHT" aria-label="Turn right">→</button><button data-direction="DOWN" aria-label="Turn down">↓</button></div><div class="touch-note"><strong>YOUR NEXT MOVE.</strong><span>Swipe the arena<br>or tap to turn.</span><button id="mobile-pause" class="icon-button" aria-label="Pause practice">${icon('pause')}</button></div></div>
      </section>
      <aside class="intel-panel"><div class="intel-heading"><span>LIVE STANDINGS</span><span id="alive-count">04</span></div><ol id="leaderboard" class="leaderboard"></ol>
        <div class="rules"><p class="eyebrow">KNOW YOUR CIRCUIT</p><div><b>01</b><p>FEED THE MACHINE<small>Energy grows your snake.<br>Every cell is worth 10 points.</small></p></div><div><b>02</b><p>TAKE THEIR SPACE<small>Make rivals hit your body.<br>Every knockout earns 100.</small></p></div><div><b>03</b><p>STAY ALIVE<small>Walls and bodies are lethal.<br>Speed rises as time runs out.</small></p></div></div>
        <div class="control-guide"><div class="key-row"><kbd>W</kbd><span>or</span><kbd>↑</kbd></div><div class="key-row"><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span>/</span><kbd>←</kbd><kbd>↓</kbd><kbd>→</kbd></div><p>STEER WITH WASD / ARROW KEYS</p></div><div class="best"><span>PERSONAL BEST · PRACTICE</span><strong id="best-score">0000</strong></div>
      </aside>
    </main><footer class="footer"><span>SNAKE BATTLE <b>© 2026</b></span><span>BUILT FOR THE LAST ONE STANDING.</span><span>TELEGRAM GAMES <span class="live-dot"></span></span></footer>
  </div>
  <dialog id="settings"><button class="dialog-close" data-close="settings" aria-label="Close settings">×</button><p class="eyebrow">PIT STOP</p><h2>YOUR SETUP.</h2><p id="pause-note">Tune your circuit.</p><label class="setting-row">Sound <button id="sound-setting" class="secondary">ON</button></label><label class="setting-row">Reduce motion <input id="reduced-motion" type="checkbox"></label><p class="dialog-tip">Practice pauses here. Shared matches keep running for everyone.</p><button class="primary" data-close="settings">BACK TO THE GRID ${icon('arrow')}</button></dialog>
  <dialog id="room-dialog"><button class="dialog-close" data-close="room-dialog" aria-label="Close multiplayer">×</button><p class="eyebrow">SHARED CIRCUIT</p><h2>BRING YOUR RIVALS.</h2><p>In Telegram, send /snake in your group and tap Play on the game message.</p><form id="dev-form"><p class="eyebrow">LOCAL ROOM PLAY</p><label>Room code<input name="room" value="circuit" maxlength="40" required></label><label>Pilot name<input name="user" value="Pilot" maxlength="32" required></label><button class="primary" type="submit">JOIN ROOM ${icon('arrow')}</button><small>Local room links require development mode on the server.</small></form></dialog>
  <div id="error" class="error-toast" role="alert" hidden></div>`;

function el(id:string): HTMLElement { const node = document.getElementById(id); if (!node) throw new Error(`Missing ${id}`); return node; }
const audio = new AudioFeedback();
const scene = new GameScene(el('game-canvas'));
let practice: Practice | undefined;
let socket: GameSocket | undefined;
let input: InputBuffer | undefined;
let snapshot = showcaseSnapshot();
let room: RoomState | undefined;
let localId = PRACTICE_ID;
let screen = 'launcher';
let mode: 'practice' | 'online' = 'practice';
let paused = false;
let capturePaused = false;
let seed = 42;
let lastFood = 0;
let lastReason = '';
let countdownEndsAt: number | undefined;
let bannerTimer: number | undefined;
let best = Number(localStorage.getItem('snake-best') ?? 0);
let reduced = localStorage.getItem('snake-reduced-motion') === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches;
scene.configure(localId);
scene.setSnapshot(snapshot);
renderHud(snapshot);
setScreen('launcher');
updateSound(); applyMotion();
el('best-score').textContent = String(best).padStart(4,'0');

function setScreen(next:string): void {
  screen = next; root!.dataset.screen = next;
  for (const id of ['launcher','lobby','pilot','results']) el(id).hidden = id !== next;
  el('touch-controls').classList.toggle('playing',next === 'pilot');
  audio.setActive(next === 'pilot' && !paused && !document.hidden);
  scene.resize();
}
function startPractice(): void {
  closeSettings(); practice?.dispose(); socket?.close(); socket = undefined;
  mode = 'practice'; localId = PRACTICE_ID; lastFood = 0; lastReason = ''; paused = false; capturePaused = false;
  input = new InputBuffer((seq,direction) => practice?.input(seq,direction));
  scene.configure(localId); setScreen('pilot');
  el('mode-label').textContent = 'PRACTICE / SOLO CIRCUIT';
  el('pause').hidden = false; el('mobile-pause').hidden = false;
  el('arena-subtitle').innerHTML = 'THE FOUNDRY <span>/ 01</span>';
  setConnection('OFFLINE');
  practice = new Practice(seed,receiveSnapshot,handleDeath,renderResults);
  input.reset(practice.snapshot().snakes[0]?.direction ?? 'RIGHT');
  audio.play('start'); showBanner('YOU ARE MINT. MAKE YOUR MOVE.',1600);
}
function receiveSnapshot(state:GameSnapshot): void {
  if (capturePaused) return;
  const newRound = snapshot.round !== state.round;
  snapshot = state; scene.setSnapshot(state);
  const local = state.snakes.find(s => s.playerId === localId);
  if (local) {
    if (newRound) input?.reset(local.direction);
    input?.setAuthoritative(local.direction,local.lastProcessedInputSeq);
    if (local.stats.foodEaten > lastFood) { audio.play('food'); gameHaptic('food'); if (!reduced) el('score').animate([{transform:'scale(1.08)'},{transform:'scale(1)'}],{duration:180}); }
    lastFood = local.stats.foodEaten;
  }
  renderHud(state);
}
function renderHud(state:GameSnapshot): void {
  const local = state.snakes.find(s => s.playerId === localId);
  el('score').textContent = String(local?.stats.score ?? 0).padStart(4,'0');
  el('food-count').textContent = `${local?.stats.foodEaten ?? 0} ENERGY`;
  el('ko-count').textContent = `${local?.stats.kos ?? 0} KOs`;
  const seconds = Math.max(0,Math.ceil(((state.roundEndsAt ?? 60000)-state.serverTimestamp)/1000));
  el('time-left').textContent = `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
  el('time-fill').style.width = `${Math.min(100,seconds/(mode === 'practice' ? 60 : 90)*100)}%`;
  el('round-label').textContent = screen === 'launcher' ? 'EXHIBITION' : `ROUND ${state.round} / ${state.maxRounds}`;
  el('round-dots').textContent = Array.from({length:state.maxRounds},(_,i) => i < (local?.stats.roundWins ?? 0) ? '●' : '○').join(' ');
  el('speed').textContent = `${state.movesPerSecond.toFixed(0)} CELLS / SEC`;
  el('objective').innerHTML = `${icon('bolt')} ${state.suddenDeath ? 'SUDDEN DEATH · NO NEW ENERGY' : 'COLLECT. GROW. OUTLAST.'}`;
  el('arena').classList.toggle('sudden-death',state.suddenDeath);
  el('alive-count').textContent = `${String(state.snakes.filter(s => s.alive).length).padStart(2,'0')} ALIVE`;
  const status = !local ? 'SPECTATING THE CIRCUIT' : local.alive ? 'YOU ARE IN THE FIGHT' : 'ELIMINATED · WATCH THE RIVALS';
  el('player-state').textContent = status;
  el('leaderboard').replaceChildren(...[...state.snakes].sort((a,b) => b.stats.score-a.stats.score).map((s,index) => {
    const li = document.createElement('li'); li.className = `${s.playerId === localId ? 'you' : ''} ${s.alive ? '' : 'eliminated'}`; li.style.setProperty('--rival',s.color);
    const rank = document.createElement('span'); rank.className = 'rank'; rank.textContent = String(index+1).padStart(2,'0');
    const avatar = document.createElement('span'); avatar.className = 'rival-mark'; avatar.textContent = s.displayName.slice(0,1).toUpperCase();
    const label = document.createElement('span'); label.className = 'rival-name'; label.textContent = s.displayName;
    const small = document.createElement('small'); small.textContent = s.playerId === localId ? 'YOU / MINT' : s.alive ? 'IN THE CIRCUIT' : 'ELIMINATED'; label.append(small);
    const score = document.createElement('strong'); score.textContent = String(s.stats.score).padStart(3,'0'); li.append(rank,avatar,label,score); return li;
  }));
}
const reasons:Record<DeathReason,string> = { WALL:'You hit the arena wall. Turn before the edge.', SELF:'You crossed your own trail. Leave an escape route.', BODY:'A rival cut you off. Watch where their head is going.', HEAD_TO_HEAD:'Head-on collision. Contest space, not the same cell.', HEAD_SWAP:'You met a rival head-on. Give yourself another route.', DISCONNECT:'Connection lost. Your snake left the circuit.' };
function handleDeath(id:string, reason:DeathReason): void {
  scene.showDeath(id,reason);
  if (id === localId) { lastReason = reasons[reason]; showBanner('ELIMINATED · ' + reason.replaceAll('_',' '),2000); audio.play('death'); gameHaptic('death'); }
  else { audio.play('ko'); }
}
function renderResults(result:MatchResult): void {
  setScreen('results'); el('banner').hidden = true; scene.setPaused(false);
  const won = result.winnerId === localId;
  const winner = result.players.find(p => p.id === result.winnerId);
  el('winner-name').textContent = won ? 'YOU WIN.' : mode === 'practice' ? 'RUN COMPLETE.' : `${winner?.displayName ?? 'PILOT'} WINS`;
  el('result-reason').textContent = won ? 'The circuit is yours. Ready to defend it?' : lastReason || 'A new round, a better route. Go again.';
  const localScore = result.players.find(p => p.id === localId)?.stats.score ?? 0;
  if (mode === 'practice' && localScore > best) { best = localScore; localStorage.setItem('snake-best',String(best)); el('best-score').textContent = String(best).padStart(4,'0'); }
  el('results-list').replaceChildren(...[...result.players].sort((a,b) => b.stats.roundWins-a.stats.roundWins || b.stats.score-a.stats.score).map((p,i) => playerRow(p,i,true)));
  const canRetry = mode === 'practice' || room?.creatorId === localId;
  el('rematch').hidden = !canRetry;
  el('rematch-note').textContent = canRetry ? 'NEW ROUTE. SAME RIVALS.' : 'Waiting for the host to call a rematch.';
  el('home').hidden = mode === 'online';
  if (won) { audio.play('win'); gameHaptic('win'); }
}
function playerRow(p:RoomPlayer,index:number,result = false):HTMLElement {
  const row = document.createElement('div'); row.className = 'player-row'; row.dataset.testid = 'player-row'; row.style.setProperty('--rival',p.color);
  const rank = document.createElement('span'); rank.textContent = String(index+1).padStart(2,'0');
  const dot = document.createElement('i'); dot.style.background = p.color;
  const name = document.createElement('strong'); name.textContent = p.displayName;
  const status = document.createElement('small'); status.textContent = result ? `${p.stats.score} PTS` : p.isBot ? 'BOT' : p.connected ? 'READY' : 'AWAY'; row.append(rank,dot,name,status); return row;
}
function renderLobby(state:RoomState):void {
  setScreen('lobby'); el('room-code').textContent = state.roomId.slice(0,12).toUpperCase();
  const players = state.players.filter(p => p.role === 'PLAYER');
  el('player-count').textContent = `${players.filter(p => p.connected).length} / ${state.maxPlayers} PILOTS`;
  el('player-list').replaceChildren(...players.map((p,i) => playerRow(p,i)));
  el('start').hidden = state.creatorId !== localId;
  el('add-bot').hidden = state.creatorId !== localId || players.length >= state.maxPlayers || state.status !== 'LOBBY' && state.status !== 'COUNTDOWN';
  el('lobby-note').textContent = state.creatorId === localId ? 'Solo starts fill the grid with three bots.' : 'Your host will start the match. Get ready.';
}
function connectOnline():void {
  if (!roomId) return;
  mode = 'online'; socket = new GameSocket({ roomId,...(devUser ? {devUser} : {}),...(gameToken ? {gameToken} : {}) });
  socket.onState(setConnection);
  socket.onMessage(message => {
    if (capturePaused) return;
    switch (message.type) {
      case 'authenticated': localId = message.user.id; scene.configure(localId); input = new InputBuffer((seq,direction) => socket?.send({type:'input',seq,direction})); break;
      case 'room_state': {
        const previous = room?.status; room = message.room;
        if (previous === 'FINISHED' && room.status === 'LOBBY') { lastFood=0; lastReason=''; }
        if (!['RUNNING','FINISHED'].includes(room.status) && (screen !== 'pilot' || previous === 'FINISHED')) renderLobby(room);
        if (room.status === 'RUNNING' && screen !== 'pilot') enterOnlinePlay();
        countdownEndsAt = room.countdownEndsAt; break;
      }
      case 'countdown': countdownEndsAt = message.endsAt; break;
      case 'round_started': lastReason=''; countdownEndsAt=undefined; enterOnlinePlay(); input?.reset(snapshot.snakes.find(s => s.playerId === localId)?.direction ?? 'RIGHT'); showBanner(`ROUND ${message.round} · GO`,1300); audio.play('start'); break;
      case 'game_state': receiveSnapshot(message.state); break;
      case 'player_died': handleDeath(message.playerId,message.reason); break;
      case 'round_finished': showBanner(message.winnerId === localId ? 'ROUND WON +250' : 'ROUND COMPLETE',2300); break;
      case 'match_finished': renderResults(message.result); break;
      case 'error': showError(message.message); break;
    }
  }); socket.connect(); setScreen('lobby');
}
function enterOnlinePlay():void { setScreen('pilot'); el('mode-label').textContent = 'MULTIPLAYER / SHARED CIRCUIT'; el('pause').hidden = true; el('mobile-pause').hidden = true; }
function turn(direction:Direction):void { if (screen !== 'pilot' || paused || capturePaused || document.querySelector('dialog[open]')) return; if (input?.push(direction)) audio.play('turn'); }
const keyMap:Record<string,Direction> = { arrowup:'UP',w:'UP',arrowdown:'DOWN',s:'DOWN',arrowleft:'LEFT',a:'LEFT',arrowright:'RIGHT',d:'RIGHT' };
window.addEventListener('keydown',event => {
  if (event.target instanceof HTMLInputElement) return;
  const direction = keyMap[event.key.toLowerCase()];
  if (direction && screen === 'pilot') { event.preventDefault(); turn(direction); }
  if ((event.key === 'Escape' || event.key.toLowerCase() === 'p') && screen === 'pilot' && mode === 'practice') { event.preventDefault(); if ((el('settings') as HTMLDialogElement).open) closeSettings(); else openSettings(); }
});
let swipe: {x:number;y:number;id:number} | undefined;
const canvas = el('game-canvas');
canvas.addEventListener('pointerdown',event => { swipe = {x:event.clientX,y:event.clientY,id:event.pointerId}; canvas.setPointerCapture(event.pointerId); });
canvas.addEventListener('pointermove',event => {
  if (!swipe || swipe.id !== event.pointerId) return;
  const dx = event.clientX-swipe.x, dy = event.clientY-swipe.y;
  if (Math.max(Math.abs(dx),Math.abs(dy)) < 20) return;
  turn(Math.abs(dx)>Math.abs(dy) ? dx>0 ? 'RIGHT':'LEFT' : dy>0 ? 'DOWN':'UP'); swipe = {x:event.clientX,y:event.clientY,id:event.pointerId};
});
for (const name of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(name,() => {swipe=undefined;});
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-direction]')) button.addEventListener('pointerdown',event => { event.preventDefault(); audio.unlock(); turn(button.dataset.direction as Direction); });
window.addEventListener('pointerdown',() => audio.unlock(),{capture:true});
window.addEventListener('keydown',() => audio.unlock(),{capture:true});
window.addEventListener('blur',() => {swipe=undefined; if (mode === 'practice' && screen === 'pilot') openSettings();});
document.addEventListener('visibilitychange',() => { if (document.hidden && mode === 'practice' && screen === 'pilot') openSettings(); audio.setActive(!document.hidden && screen === 'pilot' && !paused); });
el('practice').addEventListener('click',startPractice);
el('rematch').addEventListener('click',() => { if (mode === 'practice') startPractice(); else socket?.send({type:'rematch'}); });
el('start').addEventListener('click',() => socket?.send({type:'start_match'}));
el('add-bot').addEventListener('click',() => socket?.send({type:'add_bot'}));
el('home').addEventListener('click',() => { practice?.dispose(); practice=undefined; scene.setSnapshot(showcaseSnapshot()); setScreen('launcher'); renderHud(showcaseSnapshot()); });
el('room-open').addEventListener('click',() => (el('room-dialog') as HTMLDialogElement).showModal());
for (const id of ['settings-open','pause','mobile-pause']) el(id).addEventListener('click',openSettings);
function openSettings():void { paused = mode === 'practice' && screen === 'pilot'; practice?.setPaused(paused); scene.setPaused(paused); audio.setActive(false); const dialog=el('settings') as HTMLDialogElement; if (!dialog.open) dialog.showModal(); el('pause-note').textContent=paused ? 'Practice paused. Take a breath.' : 'Tune your circuit.'; }
function closeSettings():void { (el('settings') as HTMLDialogElement).close(); paused=false; practice?.setPaused(capturePaused); scene.setPaused(capturePaused); audio.setActive(screen==='pilot' && !document.hidden); }
el('settings').addEventListener('cancel',event => {event.preventDefault();closeSettings();});
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-close]')) button.addEventListener('click',() => { if (button.dataset.close==='settings') closeSettings(); else (el(button.dataset.close!) as HTMLDialogElement).close(); });
function updateSound():void { el('mute').classList.toggle('muted',audio.muted); el('mute').setAttribute('aria-label',audio.muted?'Unmute sound':'Mute sound'); el('sound-setting').textContent=audio.muted?'OFF':'ON'; }
for (const id of ['mute','sound-setting']) el(id).addEventListener('click',() => {audio.toggle();updateSound();});
function applyMotion():void { root!.classList.toggle('reduced-motion',reduced); (el('reduced-motion') as HTMLInputElement).checked=reduced; scene.setReducedMotion(reduced); }
el('reduced-motion').addEventListener('change',event => {reduced=(event.target as HTMLInputElement).checked;localStorage.setItem('snake-reduced-motion',String(reduced));applyMotion();});
el('fullscreen').addEventListener('click',() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => showError('Fullscreen is unavailable in this browser.')); });
el('dev-form').addEventListener('submit',event => { event.preventDefault(); const data=new FormData(event.target as HTMLFormElement); const url=new URL(location.href);url.search='';url.searchParams.set('devRoom',String(data.get('room')));url.searchParams.set('devUser',String(data.get('user')));location.href=url.href; });
function showBanner(text:string,duration:number):void { if(bannerTimer) clearTimeout(bannerTimer);el('banner').textContent=text;el('banner').hidden=false;bannerTimer=window.setTimeout(() => {el('banner').hidden=true;},duration); }
function showError(message:string):void {el('error').textContent=message;el('error').hidden=false;setTimeout(() => {el('error').hidden=true;},6000);}
function setConnection(state:ConnectionState):void {el('connection').textContent=mode==='practice'?'PRACTICE READY':state==='CONNECTED'?'CONNECTED':state;el('connection').dataset.state=state;}
setInterval(() => { if(capturePaused || !countdownEndsAt) return;const seconds=Math.max(0,Math.ceil((countdownEndsAt-Date.now())/1000));el('lobby-timer').textContent=`START IN ${seconds}s`;if(screen==='pilot' && seconds>0)showBanner(`NEXT ROUND IN ${seconds}`,1100); },200);
if (roomId && (devUser || gameToken)) connectOnline();
window.addEventListener('beforeunload',() => {practice?.dispose();socket?.close();scene.dispose();audio.dispose();});

// Explicit opt-in inspection surface. It can only change the local practice simulation.
if (params.get('qa') === '1') {
  const debugWindow = window as unknown as Record<string,unknown>;
  debugWindow.__THREE_GAME_DIAGNOSTICS__ = { get renderer() {return {render:{...scene.renderer.info.render},memory:{...scene.renderer.info.memory}};}, get rendering() {return scene.getDiagnostics();}, get state() {return {screen,mode,paused,capturePaused,snapshot,localId,audio:audio.getDiagnostics()};} };
  debugWindow.__THREE_GAME_TEST_HOOKS__ = {
    seed(value:number) {seed=value;},
    setState(name:string) {
      if (mode==='online') throw new Error('Inspection state changes require practice mode');
      if (!['active-play','stress','fail','settings','menu'].includes(name)) throw new Error(`Unknown state ${name}`);
      startPractice(); practice!.loadShowcase(name==='stress'); el('banner').hidden=true;
      if(name==='fail')practice!.fail();
      if(name==='settings')openSettings();
      if(name==='menu'){practice!.dispose();setScreen('launcher');}
      return {state:name};
    },
    setPausedForScreenshot(value:boolean) {capturePaused=value;practice?.setPaused(value||paused);scene.setPaused(value||paused);if(value){el('banner').hidden=true;}},
    setReducedMotion(value:boolean){reduced=value;applyMotion();},
    hideDebugUi(){document.querySelectorAll('[data-debug]').forEach(node => node.remove());}
  };
}
