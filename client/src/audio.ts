/** All sound is synthesized with Web Audio — no audio files. */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private chordIdx = 0;
  musicVolume = 0.2;
  sfxVolume = 0.7;
  muted = false;
  winSound = 'coins';

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.musicGain = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.musicGain.connect(this.ctx.destination);
    this.sfxGain.connect(this.ctx.destination);
    this.applyVolumes();
    this.startMusic();
  }
  setVolumes(music: number, sfx: number, muted: boolean) {
    this.musicVolume = music; this.sfxVolume = sfx; this.muted = muted;
    this.applyVolumes();
  }
  private applyVolumes() {
    if (!this.ctx || !this.musicGain || !this.sfxGain) return;
    const t = this.ctx.currentTime;
    this.musicGain.gain.setTargetAtTime(this.muted ? 0 : this.musicVolume * 0.5, t, 0.1);
    this.sfxGain.gain.setTargetAtTime(this.muted ? 0 : this.sfxVolume, t, 0.05);
  }

  // Generative lo-fi lounge: soft Rhodes-ish chords + vinyl noise, slow loop.
  private startMusic() {
    if (!this.ctx || this.musicTimer !== null) return;
    const chords = [
      [261.6, 329.6, 392.0, 493.9], // Cmaj7
      [220.0, 261.6, 329.6, 392.0], // Am7
      [174.6, 220.0, 261.6, 329.6], // Fmaj7
      [196.0, 246.9, 293.7, 349.2], // G7
    ];
    const playChord = () => {
      if (!this.ctx || !this.musicGain) return;
      const now = this.ctx.currentTime;
      const chord = chords[this.chordIdx++ % chords.length];
      chord.forEach((freq, i) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        const filter = this.ctx!.createBiquadFilter();
        osc.type = 'sine'; osc.frequency.value = freq;
        filter.type = 'lowpass'; filter.frequency.value = 900;
        gain.gain.setValueAtTime(0, now + i * 0.12);
        gain.gain.linearRampToValueAtTime(0.05, now + i * 0.12 + 0.4);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 4.2);
        osc.connect(filter); filter.connect(gain); gain.connect(this.musicGain!);
        osc.start(now + i * 0.12); osc.stop(now + 4.4);
      });
      // soft bass root
      const bass = this.ctx.createOscillator(); const bg = this.ctx.createGain();
      bass.type = 'triangle'; bass.frequency.value = chord[0] / 2;
      bg.gain.setValueAtTime(0.06, now);
      bg.gain.exponentialRampToValueAtTime(0.0001, now + 3.8);
      bass.connect(bg); bg.connect(this.musicGain!);
      bass.start(now); bass.stop(now + 4);
    };
    playChord();
    this.musicTimer = window.setInterval(playChord, 4000);
    // vinyl crackle
    const len = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (Math.random() < 0.002 ? 0.25 : 0.012);
    const src = this.ctx.createBufferSource(); src.buffer = buffer; src.loop = true;
    const g = this.ctx.createGain(); g.gain.value = 0.15;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3500;
    src.connect(f); f.connect(g); g.connect(this.musicGain!);
    src.start();
  }

  private tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.15, delay = 0, slideTo?: number) {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator(); const gain = this.ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain); gain.connect(this.sfxGain!);
    osc.start(now); osc.stop(now + dur + 0.05);
  }
  private noise(dur: number, vol = 0.1, freq = 2000, delay = 0) {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buffer;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.sfxGain!);
    src.start(now);
  }

  click() { this.tone(660, 0.06, 'sine', 0.05); }
  chip() { this.noise(0.05, 0.12, 4200); this.tone(2400, 0.05, 'triangle', 0.04); this.noise(0.05, 0.1, 3600, 0.05); }
  card() { this.noise(0.12, 0.08, 1400); }
  rouletteTick() { this.noise(0.03, 0.06, 3000); }
  ballStop() { this.tone(320, 0.15, 'sine', 0.1); this.noise(0.06, 0.08, 900); }
  mine() { this.noise(0.5, 0.3, 220); this.tone(90, 0.5, 'sine', 0.3, 0, 40); }
  safe() { this.tone(880, 0.12, 'sine', 0.08); this.tone(1320, 0.15, 'sine', 0.06, 0.07); }
  plane() { this.noise(1.2, 0.05, 700); this.tone(220, 1.2, 'sawtooth', 0.015, 0, 660); }
  crashBoom() { this.noise(0.6, 0.25, 300); this.tone(160, 0.6, 'sawtooth', 0.12, 0, 50); }
  coinFlip() { this.tone(1800, 0.3, 'triangle', 0.06, 0, 900); }
  plinkoPeg() { this.tone(900 + Math.random() * 600, 0.05, 'sine', 0.04); }
  lose() { this.tone(330, 0.25, 'sine', 0.08); this.tone(247, 0.35, 'sine', 0.08, 0.16); }
  win(big = false) {
    const kind = this.winSound;
    if (kind === 'fanfare' || kind === 'royal') {
      [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.12, i * 0.11));
      if (big) [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.4, 'triangle', 0.12, 0.45 + i * 0.11));
    } else if (kind === 'jazz') {
      [392, 494, 587, 740, 880].forEach((f, i) => this.tone(f, 0.22, 'sine', 0.1, i * 0.09));
    } else {
      // rain of coins
      for (let i = 0; i < (big ? 14 : 7); i++) {
        this.noise(0.05, 0.09, 3800 + Math.random() * 1600, i * 0.06);
        this.tone(2200 + Math.random() * 1200, 0.07, 'triangle', 0.04, i * 0.06);
      }
    }
  }
}
export const audio = new AudioEngine();
