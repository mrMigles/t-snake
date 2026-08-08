export class AudioFeedback {
  muted = localStorage.getItem('snake-muted') === 'true';
  private context?: AudioContext;

  toggle(): boolean {
    this.muted = !this.muted;
    localStorage.setItem('snake-muted', String(this.muted));
    return this.muted;
  }

  play(kind: 'food' | 'ko' | 'death' | 'win'): void {
    if (this.muted) return;
    const AudioContextClass = window.AudioContext;
    this.context ??= new AudioContextClass();
    const context = this.context;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;
    const frequencies = { food: [520, 780], ko: [180, 90], death: [140, 55], win: [440, 880] } as const;
    const [start, end] = frequencies[kind];
    oscillator.type = kind === 'food' || kind === 'win' ? 'sine' : 'square';
    oscillator.frequency.setValueAtTime(start, now);
    oscillator.frequency.exponentialRampToValueAtTime(end, now + (kind === 'win' ? 0.3 : 0.12));
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(kind === 'ko' ? 0.12 : 0.07, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'win' ? 0.35 : 0.15));
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + (kind === 'win' ? 0.36 : 0.16));
  }
}
