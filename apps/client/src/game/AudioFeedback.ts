type Cue = 'food' | 'ko' | 'death' | 'win' | 'turn' | 'start';
export class AudioFeedback {
  muted = localStorage.getItem('snake-muted') === 'true';
  private context: AudioContext | undefined;
  private master: GainNode | undefined;
  private bed: OscillatorNode | undefined;
  private active = false;
  unlock(): void {
    if (!window.AudioContext) return;
    this.context ??= new AudioContext();
    if (!this.master) {
      this.master = this.context.createGain();
      this.master.gain.value = this.muted ? 0 : 0.7;
      this.master.connect(this.context.destination);
    }
    void this.context.resume(); this.setActive(this.active);
  }
  toggle(): boolean {
    this.muted = !this.muted;
    localStorage.setItem('snake-muted', String(this.muted));
    if (this.master && this.context) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.context.currentTime, 0.025);
    return this.muted;
  }
  setActive(active: boolean): void {
    this.active = active;
    if (!active && this.bed) { this.bed.stop(); this.bed.disconnect(); this.bed = undefined; }
    if (!active || this.bed || !this.context || !this.master) return;
    this.bed = this.context.createOscillator(); this.bed.type = 'sine'; this.bed.frequency.value = 55;
    const gain = this.context.createGain(); gain.gain.value = 0.026;
    this.bed.connect(gain).connect(this.master); this.bed.onended = () => gain.disconnect(); this.bed.start();
  }
  play(kind: Cue): void {
    if (this.muted || this.context?.state !== 'running' || !this.master) return;
    const notes: Record<Cue, number[]> = { food: [660,990], ko: [220,110,55], death: [180,90,40], win: [440,554,660,880], turn: [240], start: [330,440,660] };
    notes[kind].forEach((frequency,index) => {
      const context = this.context!;
      const voice = context.createOscillator(), gain = context.createGain(), at = context.currentTime + index * 0.07;
      voice.type = kind === 'death' || kind === 'ko' ? 'triangle' : 'sine';
      voice.frequency.setValueAtTime(frequency,at); voice.frequency.exponentialRampToValueAtTime(frequency * 0.65,at + 0.18);
      gain.gain.setValueAtTime(0.0001,at); gain.gain.exponentialRampToValueAtTime(kind === 'turn' ? 0.018 : 0.12,at + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001,at + 0.2);
      voice.connect(gain).connect(this.master!); voice.onended = () => { voice.disconnect(); gain.disconnect(); };
      voice.start(at); voice.stop(at + 0.21);
    });
  }
  getDiagnostics(): object { return { state: this.context?.state ?? 'locked', muted: this.muted, ambience: Boolean(this.bed) }; }
  dispose(): void { this.setActive(false); void this.context?.close(); }
}
