import type { DeathReason, Direction, GameSnapshot, MatchResult } from '@snake/shared';
import { GameEngine } from '../../../server/src/game/GameEngine.js';
import { chooseBotDirection } from '../../../server/src/game/BotController.js';

export const PRACTICE_ID = 'pilot';
export class Practice {
  private engine: GameEngine;
  private timer: number | undefined;
  private time = 0;
  private paused = false;
  private ended = false;
  private botSeq = 100_000;
  constructor(seed: number, private readonly onSnapshot: (snapshot: GameSnapshot) => void,
    private readonly onDeath: (id: string, reason: DeathReason) => void,
    private readonly onFinish: (result: MatchResult) => void) {
    this.engine = new GameEngine({ baseMovesPerSecond: 5, initialLength: 5, winsToMatch: 1, maxRounds: 1, roundTimeLimitMs: 60_000, foodCount: () => 7 }, seed);
    for (const [id, name, color] of [[PRACTICE_ID,'You','#55f4c4'],['bot-1','Viper','#ff5d8f'],['bot-2','Relay','#ffd166'],['bot-3','Ghost','#6ea8ff']] as const) {
      this.engine.addPlayer({ id, displayName: name }, color);
    }
    this.engine.startRound(this.time);
    // An authored opening gives the player a visible reward before the first turn.
    const opening = this.engine.getSnapshot(this.time);
    this.engine.loadRoundState({ players: opening.snakes.map(s => ({ id: s.playerId, body: s.body, direction: s.direction })), food: [{ x: 10,y: 4 },{ x: 14,y: 10 },{ x: 7,y: 20 },{ x: 20,y: 25 },{ x: 21,y: 9 },{ x: 14,y: 29 },{ x: 5,y: 30 }] },this.time);
    this.emit(); this.schedule();
  }
  input(seq: number, direction: Direction): void { if (!this.paused && !this.ended) this.engine.queueInput(PRACTICE_ID,seq,direction); }
  setPaused(paused: boolean): void { this.paused = paused; }
  snapshot(): GameSnapshot { return this.engine.getSnapshot(this.time); }
  dispose(): void { if (this.timer) clearTimeout(this.timer); this.ended = true; }
  loadShowcase(stress = false): void {
    this.time = stress ? 48_000 : 0;
    const sample = showcaseSnapshot();
    this.engine.loadRoundState({ players: sample.snakes.map(s => ({ id: s.playerId, body: s.body, direction: s.direction })), food: sample.food },0);
    this.emit();
  }
  fail(): void { this.onDeath(PRACTICE_ID,'WALL'); this.engine.forceKill(PRACTICE_ID); this.emit(); this.finish(); }
  private emit(): void { this.onSnapshot(this.snapshot()); }
  private schedule(): void {
    this.timer = window.setTimeout(() => {
      if (this.ended) return;
      if (!this.paused) {
        const before = this.snapshot();
        for (const snake of before.snakes) if (snake.playerId !== PRACTICE_ID && snake.alive) {
          const direction = chooseBotDirection(before,snake.playerId);
          if (direction) this.engine.queueInput(snake.playerId,++this.botSeq,direction);
        }
        this.time += this.engine.getTickIntervalMs(this.time);
        const result = this.engine.tick(this.time);
        for (const death of result.deaths) this.onDeath(death.playerId,death.reason);
        this.emit();
        if (result.roundFinished || !this.snapshot().snakes.find(s => s.playerId === PRACTICE_ID)?.alive) { this.finish(result.matchWinnerId); return; }
      }
      this.schedule();
    },this.engine.getTickIntervalMs(this.time));
  }
  private finish(winnerId?: string): void {
    this.ended = true;
    const snapshot = this.snapshot();
    const winner = winnerId ?? [...snapshot.snakes].sort((a,b) => Number(b.alive)-Number(a.alive) || b.stats.score-a.stats.score)[0]?.playerId ?? PRACTICE_ID;
    this.onFinish({ winnerId: winner, players: snapshot.snakes.map(s => ({ id:s.playerId, displayName:s.displayName,color:s.color,connected:true,role:'PLAYER',stats:s.stats,isBot:s.playerId !== PRACTICE_ID })) });
  }
}

export function showcaseSnapshot(): GameSnapshot {
  const path = (points: number[][]) => points.map(p => ({ x:p[0]!, y:p[1]! }));
  return { tick:0,serverTimestamp:0,width:28,height:38,round:1,maxRounds:1,suddenDeath:false,movesPerSecond:5,food:path([[12,13],[6,7],[20,7],[22,19],[8,26],[17,31],[6,33]]),snakes:[
    { playerId:PRACTICE_ID,displayName:'You',color:'#55f4c4',direction:'RIGHT',body:path([[10,13],[9,13],[8,13],[7,13],[6,13],[5,13],[5,14],[5,15],[5,16],[5,17],[6,17],[7,17],[8,17],[9,17],[10,17]]) },
    { playerId:'bot-1',displayName:'Viper',color:'#ff5d8f',direction:'DOWN',body:path([[19,15],[19,14],[19,13],[19,12],[19,11],[18,11],[17,11],[16,11],[15,11],[15,10],[15,9],[15,8]]) },
    { playerId:'bot-2',displayName:'Relay',color:'#ffd166',direction:'LEFT',body:path([[12,25],[13,25],[14,25],[15,25],[16,25],[17,25],[18,25],[18,24],[18,23],[18,22],[17,22],[16,22]]) },
    { playerId:'bot-3',displayName:'Ghost',color:'#6ea8ff',direction:'UP',body:path([[8,31],[8,32],[9,32],[10,32],[11,32],[12,32],[13,32],[14,32]]) }
  ].map(s => ({ ...s, direction:s.direction as Direction,alive:true,connected:true,lastProcessedInputSeq:0,stats:{score:0,foodEaten:0,kos:0,deaths:0,roundWins:0} })) };
}
