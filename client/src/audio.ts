/**
 * Lucky Chips audio engine — everything is synthesized with Web Audio.
 *
 * Music: three generative lounge tracks (smooth jazz / chillhop / jazz)
 * built from Rhodes-style electric piano, warm bass, brush drums and
 * probabilistic piano phrases over ii–V–I progressions, through a generated
 * impulse reverb and a master compressor. Tracks crossfade every ~85 s.
 * Music is OFF by default; enabling it starts at 15% volume.
 *
 * Buses: music / sfx / ui, each with its own volume, plus a global mute.
 * One shared AudioContext, voice limiting + throttling per effect, and
 * automatic suspend/resume with page visibility.
 */

const mtof = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/* ------------------------------------------------------------------ tracks */

interface ChordDef {
  /** Bass root as MIDI note. */
  root: number;
  /** Rhodes voicing as MIDI notes (rootless, warm register). */
  voicing: number[];
  /** Scale tones for melody phrases, MIDI notes. */
  scale: number[];
}

interface TrackDef {
  name: string;
  bpm: number;
  swing: number; // 0 = straight, ~0.18 = laid-back swing on off-8ths
  chords: ChordDef[]; // one chord per bar
  melodyDensity: number; // 0..1 probability of a phrase in a bar
  brushLevel: number;
  rideLevel: number;
  bassStyle: 'walking' | 'root' | 'syncopated';
}

/** Build a chord from a root and interval sets (semitones above root). */
function chord(root: number, voicing: number[], scale: number[]): ChordDef {
  return {
    root,
    voicing: voicing.map(i => root + 12 + i),
    scale: scale.map(i => root + 24 + i),
  };
}

// Voicing/scale interval recipes (semitones above chord root).
const MIN9 = { v: [3, 7, 10, 14], s: [0, 2, 3, 5, 7, 9, 10, 12] }; // m9 / dorian
const DOM13 = { v: [4, 10, 14, 21], s: [0, 2, 4, 6, 7, 9, 10, 12] }; // 13 / lydian-dominant
const MAJ9 = { v: [4, 7, 11, 14], s: [0, 2, 4, 6, 7, 9, 11, 12] }; // maj9 / lydian
const MIN7 = { v: [3, 7, 10, 14], s: [0, 2, 3, 5, 7, 9, 10, 12] };
const HALFDIM = { v: [3, 6, 10, 14], s: [0, 2, 3, 5, 6, 8, 10, 12] }; // ø7

const TRACKS: TrackDef[] = [
  {
    // Smooth jazz in F: Gm9 – C13 – Fmaj9 – Dm9 (ii–V–I–vi)
    name: 'Velvet Lounge',
    bpm: 72, swing: 0.16, melodyDensity: 0.55, brushLevel: 0.5, rideLevel: 0.35,
    bassStyle: 'walking',
    chords: [
      chord(43, MIN9.v, MIN9.s),   // Gm9
      chord(48, DOM13.v, DOM13.s), // C13
      chord(41, MAJ9.v, MAJ9.s),   // Fmaj9
      chord(50, MIN7.v, MIN7.s),   // Dm9
    ],
  },
  {
    // Chillhop in E♭: Cm9 – A♭maj9 – E♭maj9 – B♭13 (vi–IV–I–V), slower, sparser
    name: 'Midnight Rhodes',
    bpm: 80, swing: 0.22, melodyDensity: 0.4, brushLevel: 0.35, rideLevel: 0.15,
    bassStyle: 'syncopated',
    chords: [
      chord(48, MIN9.v, MIN9.s),   // Cm9
      chord(44, MAJ9.v, MAJ9.s),   // Abmaj9
      chord(39, MAJ9.v, MAJ9.s),   // Ebmaj9
      chord(46, DOM13.v, DOM13.s), // Bb13
    ],
  },
  {
    // Jazz in B♭: Cm9 – F13 – B♭maj9 – Aø7 D7alt-ish turnaround, brighter
    name: 'Blue Note',
    bpm: 98, swing: 0.2, melodyDensity: 0.7, brushLevel: 0.65, rideLevel: 0.55,
    bassStyle: 'walking',
    chords: [
      chord(48, MIN9.v, MIN9.s),    // Cm9
      chord(41, DOM13.v, DOM13.s),  // F13
      chord(46, MAJ9.v, MAJ9.s),    // Bbmaj9
      chord(45, HALFDIM.v, HALFDIM.s), // Aø7
    ],
  },
];

const TRACK_SECONDS = 85; // crossfade to the next track after this long
const CROSSFADE_SECONDS = 5;

interface Deck {
  track: TrackDef;
  gain: GainNode;
  bar: number;
  nextBarTime: number;
  fadeOutAt: number; // ctx time when this deck stops being scheduled
}

/* ------------------------------------------------------------------ engine */

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: DynamicsCompressorNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private uiBus: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private decks: Deck[] = [];
  private schedulerTimer: number | null = null;
  private trackIndex = 0;
  private trackStartedAt = 0;
  private wasPlayingBeforeHidden = false;

  /** Stored slider values. Music starts disabled regardless of the value. */
  musicVolume = 0.15;
  sfxVolume = 0.7;
  uiVolume = 0.5;
  muted = false;
  musicEnabled = false;
  winSound = 'coins';

  private voiceState = new Map<string, { last: number; active: number }>();

  /* ---------------------------------------------------------- lifecycle */

  /** Create/resume the context. Call from a user gesture. Music stays off
   *  unless it was explicitly enabled (setMusicEnabled / startMusic /
   *  setMusicVolume with a positive value via settings). */
  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createDynamicsCompressor();
    this.master.threshold.value = -18;
    this.master.knee.value = 24;
    this.master.ratio.value = 4;
    this.master.attack.value = 0.004;
    this.master.release.value = 0.24;
    this.master.connect(ctx.destination);

    // Generated stereo impulse reverb (exponentially decaying noise).
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(2.8, 2.6);
    const reverbOut = ctx.createGain();
    reverbOut.gain.value = 0.9;
    this.reverb.connect(reverbOut);
    reverbOut.connect(this.master);

    const mkBus = () => {
      const g = ctx.createGain();
      g.connect(this.master!);
      return g;
    };
    this.musicBus = mkBus();
    this.sfxBus = mkBus();
    this.uiBus = mkBus();

    // Shared white-noise buffer for brushes and effects.
    const len = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    document.addEventListener('visibilitychange', this.onVisibility);
    this.applyVolumes();
    if (this.musicEnabled) this.beginMusic();
  }

  private onVisibility = () => {
    if (!this.ctx) return;
    if (document.hidden) {
      this.wasPlayingBeforeHidden = this.ctx.state === 'running';
      if (this.wasPlayingBeforeHidden) void this.ctx.suspend();
    } else if (this.wasPlayingBeforeHidden) {
      void this.ctx.resume();
    }
  };

  private makeImpulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buffer = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buffer;
  }

  /* ---------------------------------------------------------- settings */

  /** Back-compatible combined setter used by App/Screens. A positive music
   *  value coming from saved settings enables music; 0 disables it. */
  setVolumes(music: number, sfx: number, muted: boolean) {
    this.sfxVolume = clamp01(sfx);
    this.muted = muted;
    this.setMusicVolume(music);
    this.applyVolumes();
  }

  setMusicVolume(v: number) {
    this.musicVolume = clamp01(v);
    if (this.musicVolume > 0 && !this.musicEnabled) {
      this.musicEnabled = true;
      if (this.ctx) this.beginMusic();
    } else if (this.musicVolume === 0 && this.musicEnabled) {
      this.musicEnabled = false;
      this.endMusic();
    }
    this.applyVolumes();
  }

  setSfxVolume(v: number) { this.sfxVolume = clamp01(v); this.applyVolumes(); }
  setUiVolume(v: number) { this.uiVolume = clamp01(v); this.applyVolumes(); }
  setMuted(muted: boolean) { this.muted = muted; this.applyVolumes(); }

  setMusicEnabled(on: boolean) {
    if (on === this.musicEnabled) return;
    this.musicEnabled = on;
    if (on) {
      if (this.musicVolume === 0) this.musicVolume = 0.15;
      if (this.ctx) this.beginMusic();
    } else {
      this.endMusic();
    }
    this.applyVolumes();
  }

  startMusic() { this.setMusicEnabled(true); }
  stopMusic() { this.setMusicEnabled(false); }

  private applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Music slider is perceptual: square it and cap the bus for headroom.
    this.musicBus?.gain.setTargetAtTime(this.muted ? 0 : this.musicVolume * this.musicVolume * 1.6, t, 0.15);
    this.sfxBus?.gain.setTargetAtTime(this.muted ? 0 : this.sfxVolume, t, 0.03);
    this.uiBus?.gain.setTargetAtTime(this.muted ? 0 : this.uiVolume, t, 0.03);
  }

  /* ---------------------------------------------------------- music core */

  private beginMusic() {
    if (!this.ctx || !this.musicBus || this.schedulerTimer !== null) return;
    this.trackStartedAt = this.ctx.currentTime;
    this.decks = [this.makeDeck(TRACKS[this.trackIndex], this.ctx.currentTime + 0.1, 4)];
    this.schedulerTimer = window.setInterval(() => this.schedule(), 40);
    this.schedule();
  }

  private endMusic() {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (!this.ctx) { this.decks = []; return; }
    const now = this.ctx.currentTime;
    for (const deck of this.decks) {
      deck.gain.gain.cancelScheduledValues(now);
      deck.gain.gain.setTargetAtTime(0, now, 0.4);
      window.setTimeout(() => deck.gain.disconnect(), 2000);
    }
    this.decks = [];
  }

  private makeDeck(track: TrackDef, startAt: number, fadeInSeconds: number): Deck {
    const gain = this.ctx!.createGain();
    gain.gain.setValueAtTime(0, this.ctx!.currentTime);
    gain.gain.linearRampToValueAtTime(1, startAt + fadeInSeconds);
    gain.connect(this.musicBus!);
    return { track, gain, bar: 0, nextBarTime: startAt, fadeOutAt: Infinity };
  }

  /** Lookahead scheduler: keep ~0.35 s of music scheduled ahead. */
  private schedule() {
    if (!this.ctx) return;
    const horizon = this.ctx.currentTime + 0.35;

    // Track rotation with crossfade.
    if (this.ctx.currentTime - this.trackStartedAt > TRACK_SECONDS && this.decks.length === 1) {
      this.trackIndex = (this.trackIndex + 1) % TRACKS.length;
      this.trackStartedAt = this.ctx.currentTime;
      const old = this.decks[0];
      const now = this.ctx.currentTime;
      old.fadeOutAt = now + CROSSFADE_SECONDS;
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setValueAtTime(old.gain.gain.value, now);
      old.gain.gain.linearRampToValueAtTime(0, now + CROSSFADE_SECONDS);
      window.setTimeout(() => old.gain.disconnect(), (CROSSFADE_SECONDS + 1) * 1000);
      this.decks.push(this.makeDeck(TRACKS[this.trackIndex], now, CROSSFADE_SECONDS));
    }
    this.decks = this.decks.filter(d => d.fadeOutAt > this.ctx!.currentTime - 1);

    for (const deck of this.decks) {
      const barDur = (60 / deck.track.bpm) * 4;
      while (deck.nextBarTime < horizon && deck.nextBarTime < deck.fadeOutAt) {
        this.scheduleBar(deck, deck.nextBarTime);
        deck.nextBarTime += barDur;
        deck.bar++;
      }
    }
  }

  private scheduleBar(deck: Deck, barStart: number) {
    const { track } = deck;
    const beat = 60 / track.bpm;
    const eighth = beat / 2;
    const chordDef = track.chords[deck.bar % track.chords.length];
    const nextChord = track.chords[(deck.bar + 1) % track.chords.length];
    const swingDelay = eighth * track.swing;
    const at = (step: number) => barStart + step * eighth + (step % 2 === 1 ? swingDelay : 0);

    // Rhodes comping: gentle chord stabs, pattern varies by bar.
    const compPatterns = [[0, 3, 6], [0, 4], [2, 5], [0, 3, 5, 6]];
    const pattern = compPatterns[deck.bar % compPatterns.length];
    for (const step of pattern) {
      const vel = step === 0 ? 0.5 : rand(0.3, 0.45);
      chordDef.voicing.forEach((note, i) => {
        this.rhodes(note, at(step) + i * 0.012, vel / chordDef.voicing.length * 2.2, beat * 2.2, deck.gain);
      });
    }

    // Bass.
    if (track.bassStyle === 'walking') {
      const walk = [chordDef.root, chordDef.root + 7, chordDef.root + 9, nextChord.root - 1];
      walk.forEach((note, i) => this.bass(note, barStart + i * beat, 0.5, beat * 0.95, deck.gain));
    } else if (track.bassStyle === 'syncopated') {
      this.bass(chordDef.root, at(0), 0.55, beat * 1.4, deck.gain);
      this.bass(chordDef.root + 7, at(3), 0.35, beat * 0.8, deck.gain);
      this.bass(chordDef.root, at(6), 0.45, beat * 0.9, deck.gain);
    } else {
      this.bass(chordDef.root, at(0), 0.55, beat * 1.8, deck.gain);
      this.bass(chordDef.root + 7, at(4), 0.4, beat * 1.8, deck.gain);
    }

    // Drums: soft kick on 1 & 3.5, brush swishes on 2 & 4, ride pattern.
    this.kick(at(0), 0.5, deck.gain);
    if (Math.random() < 0.7) this.kick(at(5), 0.28, deck.gain);
    this.brush(at(2), track.brushLevel, deck.gain);
    this.brush(at(6), track.brushLevel * 0.9, deck.gain);
    for (let step = 0; step < 8; step++) {
      if (step % 2 === 0 || Math.random() < 0.75) {
        this.ride(at(step), track.rideLevel * (step % 2 === 0 ? 1 : 0.6), deck.gain);
      }
    }

    // Probabilistic piano phrase from chord/scale tones.
    if (Math.random() < track.melodyDensity) {
      let step = [0, 1, 2, 4][Math.floor(Math.random() * 4)];
      let idx = Math.floor(rand(2, chordDef.scale.length - 2));
      const notes = 3 + Math.floor(Math.random() * 5);
      for (let n = 0; n < notes && step < 8; n++) {
        const note = chordDef.scale[Math.max(0, Math.min(chordDef.scale.length - 1, idx))];
        this.rhodes(note, at(step), rand(0.16, 0.3), beat * rand(0.9, 1.8), deck.gain, true);
        idx += [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)];
        step += Math.random() < 0.65 ? 1 : 2;
      }
    }
  }

  /* ---------------------------------------------------------- instruments */

  /** Rhodes electric piano: sine fundamental + soft harmonics + tremolo. */
  private rhodes(midi: number, time: number, velocity: number, dur: number, dest: GainNode, melody = false) {
    const ctx = this.ctx!;
    const freq = mtof(midi);
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, time);
    out.gain.linearRampToValueAtTime(velocity, time + 0.008);
    out.gain.exponentialRampToValueAtTime(velocity * 0.35, time + 0.35);
    out.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = melody ? 2600 : 1900;
    lp.Q.value = 0.4;
    out.connect(lp);
    lp.connect(dest);
    // Reverb send.
    const send = ctx.createGain();
    send.gain.value = 0.35;
    lp.connect(send);
    send.connect(this.reverb!);

    const partials: Array<[number, number]> = [[1, 1], [2, 0.32], [3, 0.1], [4.2, 0.045]];
    for (const [mult, amp] of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * mult;
      const g = ctx.createGain();
      g.gain.value = amp;
      // Bell-ish partials decay faster than the fundamental.
      if (mult > 1) {
        g.gain.setValueAtTime(amp, time);
        g.gain.exponentialRampToValueAtTime(0.0001, time + Math.min(dur, 0.5 / mult + 0.15));
      }
      osc.connect(g);
      g.connect(out);
      osc.start(time);
      osc.stop(time + dur + 0.05);
    }
    // Gentle tremolo, classic Rhodes suitcase amp.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 4.6;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = velocity * 0.12;
    lfo.connect(lfoGain);
    lfoGain.connect(out.gain);
    lfo.start(time);
    lfo.stop(time + dur + 0.05);
  }

  private bass(midi: number, time: number, velocity: number, dur: number, dest: GainNode) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = mtof(midi);
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = mtof(midi);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, time);
    lp.frequency.exponentialRampToValueAtTime(180, time + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(velocity * 0.5, time + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    const subGain = ctx.createGain();
    subGain.gain.value = 0.6;
    osc.connect(lp);
    sub.connect(subGain);
    subGain.connect(lp);
    lp.connect(g);
    g.connect(dest);
    osc.start(time); osc.stop(time + dur + 0.05);
    sub.start(time); sub.stop(time + dur + 0.05);
  }

  private noiseSource(): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    return src;
  }

  private kick(time: number, velocity: number, dest: GainNode) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, time);
    osc.frequency.exponentialRampToValueAtTime(48, time + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(velocity * 0.5, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.18);
    osc.connect(g);
    g.connect(dest);
    osc.start(time);
    osc.stop(time + 0.2);
  }

  /** Brush swish on snare: band-passed noise with a slow swell. */
  private brush(time: number, level: number, dest: GainNode) {
    const ctx = this.ctx!;
    const src = this.noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 5200;
    bp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(level * 0.12, time + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.32);
    src.connect(bp); bp.connect(g); g.connect(dest);
    src.start(time, rand(0, 1.5));
    src.stop(time + 0.4);
  }

  /** Ride cymbal ping: high-passed noise tick + faint metallic partial. */
  private ride(time: number, level: number, dest: GainNode) {
    const ctx = this.ctx!;
    const src = this.noiseSource();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(level * 0.05, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);
    src.connect(hp); hp.connect(g); g.connect(dest);
    src.start(time, rand(0, 1.5));
    src.stop(time + 0.3);
  }

  /* ---------------------------------------------------------- effect core */

  /** Voice limiting + throttling so rapid repeats never stack into noise. */
  private gate(name: string, throttleMs: number, maxVoices: number, voiceMs: number): boolean {
    if (!this.ctx) return false;
    const now = performance.now();
    const state = this.voiceState.get(name) ?? { last: 0, active: 0 };
    if (now - state.last < throttleMs || state.active >= maxVoices) return false;
    state.last = now;
    state.active++;
    this.voiceState.set(name, state);
    window.setTimeout(() => { state.active = Math.max(0, state.active - 1); }, voiceMs);
    return true;
  }

  private tone(
    freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.15,
    delay = 0, slideTo?: number, bus: GainNode | null = this.sfxBus, reverbSend = 0,
  ) {
    if (!this.ctx || !bus) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + dur);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(bus);
    if (reverbSend > 0 && this.reverb) {
      const send = this.ctx.createGain();
      send.gain.value = reverbSend;
      gain.connect(send);
      send.connect(this.reverb);
    }
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  private noiseBurst(
    dur: number, vol: number, filterType: BiquadFilterType, freq: number,
    delay = 0, q = 1, bus: GainNode | null = this.sfxBus, sweepTo?: number,
  ) {
    if (!this.ctx || !bus) return;
    const now = this.ctx.currentTime + delay;
    const src = this.noiseSource();
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(freq, now);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, now + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(vol, now + Math.min(0.01, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(f); f.connect(g); g.connect(bus);
    src.start(now, rand(0, 1.5));
    src.stop(now + dur + 0.05);
  }

  /** One ceramic chip click: short noise tick + resonant body. */
  private chipClick(delay: number, vol: number, baseFreq: number) {
    this.noiseBurst(0.035, vol, 'bandpass', baseFreq, delay, 6);
    this.tone(baseFreq * 0.62, 0.045, 'triangle', vol * 0.35, delay);
    this.tone(baseFreq * 1.47, 0.03, 'sine', vol * 0.18, delay);
  }

  /* ---------------------------------------------------------- effects */

  click() {
    if (!this.gate('click', 40, 3, 120)) return;
    this.tone(840, 0.05, 'sine', 0.05, 0, 620, this.uiBus);
    this.noiseBurst(0.02, 0.02, 'highpass', 4000, 0, 1, this.uiBus);
  }

  chip() {
    if (!this.gate('chip', 45, 4, 250)) return;
    const base = rand(3200, 4200);
    this.chipClick(0, 0.16, base);
    this.chipClick(rand(0.035, 0.06), 0.12, base * rand(0.85, 1.1));
    this.chipClick(rand(0.08, 0.11), 0.08, base * rand(0.9, 1.2));
  }

  chipStack() {
    if (!this.gate('chipStack', 90, 3, 500)) return;
    for (let i = 0; i < 6; i++) {
      this.chipClick(i * rand(0.03, 0.05), 0.15 - i * 0.012, rand(2800, 4300));
    }
    this.noiseBurst(0.12, 0.05, 'lowpass', 900, 0.16);
  }

  card() {
    if (!this.gate('card', 50, 4, 300)) return;
    this.noiseBurst(0.14, 0.1, 'bandpass', 1600, 0, 0.8, this.sfxBus, 900);
    this.noiseBurst(0.05, 0.05, 'highpass', 5000, 0.09);
  }

  shuffle() {
    if (!this.gate('shuffle', 200, 2, 900)) return;
    for (let i = 0; i < 9; i++) {
      this.noiseBurst(0.07, rand(0.05, 0.1), 'bandpass', rand(1200, 2200), i * 0.07, 0.9);
    }
    this.noiseBurst(0.2, 0.07, 'bandpass', 1400, 0.68, 0.8, this.sfxBus, 800);
  }

  rouletteTick() {
    if (!this.gate('rouletteTick', 35, 4, 120)) return;
    this.noiseBurst(0.025, 0.07, 'bandpass', rand(2600, 3400), 0, 5);
    this.tone(rand(1500, 1900), 0.03, 'triangle', 0.025);
  }

  /** Decelerating ball clicks around the rim, ~2.4 s. */
  rouletteBall() {
    if (!this.gate('rouletteBall', 400, 1, 2600)) return;
    let t = 0;
    let interval = 0.055;
    while (t < 2.3) {
      this.noiseBurst(0.025, 0.09 * (1 - t / 3.2), 'bandpass', rand(2400, 3300), t, 5);
      t += interval;
      interval *= 1.13;
    }
    this.ballStopAt(t + 0.05);
  }

  rouletteSpin() {
    if (!this.gate('rouletteSpin', 400, 1, 3000)) return;
    this.noiseBurst(1.6, 0.035, 'bandpass', 500, 0, 2, this.sfxBus, 1100);
    this.rouletteBall();
  }

  private ballStopAt(delay: number) {
    this.tone(290, 0.16, 'sine', 0.11, delay, 210);
    this.noiseBurst(0.05, 0.08, 'bandpass', 950, delay, 3);
    this.chipClick(delay + 0.09, 0.05, 2600);
  }

  ballStop() {
    if (!this.gate('ballStop', 150, 2, 400)) return;
    this.ballStopAt(0);
  }

  slotStop() {
    if (!this.gate('slotStop', 60, 5, 300)) return;
    this.noiseBurst(0.05, 0.12, 'bandpass', 700, 0, 2);
    this.tone(180, 0.09, 'triangle', 0.12, 0, 120);
    this.chipClick(0.03, 0.06, 3400);
  }

  mine() { this.mineBoom(); }

  mineBoom() {
    if (!this.gate('mineBoom', 250, 2, 900)) return;
    this.noiseBurst(0.55, 0.32, 'lowpass', 900, 0, 0.7, this.sfxBus, 120);
    this.tone(95, 0.55, 'sine', 0.32, 0, 38, this.sfxBus, 0.4);
    this.noiseBurst(0.2, 0.1, 'bandpass', 2400, 0.02, 1);
  }

  safe() { this.safeCell(); }

  safeCell() {
    if (!this.gate('safeCell', 60, 4, 400)) return;
    // Soft major-third chime, Rhodes-flavoured.
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    this.rhodes(76, now, 0.14, 0.5, this.sfxBus, true); // E5
    this.rhodes(79, now + 0.07, 0.12, 0.6, this.sfxBus, true); // G5
  }

  plane() { this.planeTakeoff(); }

  planeTakeoff() {
    if (!this.gate('planeTakeoff', 500, 1, 2600)) return;
    // Filtered jet noise swelling up, no piercing tone.
    this.noiseBurst(2.2, 0.11, 'bandpass', 380, 0, 1.2, this.sfxBus, 1500);
    this.noiseBurst(2.2, 0.05, 'highpass', 2400, 0.3, 0.7, this.sfxBus, 5200);
    this.tone(130, 2.0, 'triangle', 0.035, 0, 330, this.sfxBus, 0.3);
  }

  crashBoom() {
    if (!this.gate('crashBoom', 300, 2, 1100)) return;
    this.noiseBurst(0.7, 0.3, 'lowpass', 1400, 0, 0.7, this.sfxBus, 90);
    this.tone(150, 0.7, 'triangle', 0.2, 0, 42, this.sfxBus, 0.5);
    this.noiseBurst(0.35, 0.08, 'bandpass', 3200, 0.03, 1, this.sfxBus, 700);
  }

  coinFlip() {
    if (!this.gate('coinFlip', 150, 2, 900)) return;
    // Spinning coin: metallic partials with tremolo-like beating.
    for (let i = 0; i < 7; i++) {
      const f = 2100 + Math.sin(i * 1.7) * 500;
      this.tone(f, 0.09, 'triangle', 0.045, i * 0.085);
      this.tone(f * 1.51, 0.06, 'sine', 0.02, i * 0.085);
    }
    this.chipClick(0.68, 0.1, 3000);
    this.tone(1560, 0.25, 'sine', 0.05, 0.68, undefined, this.sfxBus, 0.4);
  }

  diceRoll() {
    if (!this.gate('diceRoll', 250, 2, 1100)) return;
    let t = 0;
    for (let i = 0; i < 8; i++) {
      this.noiseBurst(0.04, rand(0.08, 0.15), 'bandpass', rand(900, 1700), t, 3);
      this.tone(rand(300, 520), 0.05, 'triangle', 0.06, t);
      t += rand(0.07, 0.16);
    }
    this.noiseBurst(0.08, 0.14, 'bandpass', 800, t + 0.05, 2);
    this.tone(210, 0.12, 'triangle', 0.1, t + 0.05, 150);
  }

  /** Wooden peg knock; pitch 0..1 maps across roughly an octave. */
  plinkoPeg(pitch?: number) {
    if (!this.gate('plinkoPeg', 28, 6, 180)) return;
    const p = pitch === undefined ? Math.random() : clamp01(pitch);
    const freq = 620 * Math.pow(2, p * 0.9) * rand(0.97, 1.03);
    this.tone(freq, 0.07, 'sine', 0.09, 0, freq * 0.82, this.sfxBus, 0.25);
    this.tone(freq * 2.76, 0.035, 'sine', 0.028);
    this.noiseBurst(0.02, 0.035, 'bandpass', freq * 3, 0, 4);
  }

  lose() {
    if (!this.gate('lose', 250, 2, 900)) return;
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    this.rhodes(57, now, 0.16, 0.7, this.sfxBus, true); // A3
    this.rhodes(53, now + 0.18, 0.15, 0.9, this.sfxBus, true); // F3
  }

  levelUp() {
    if (!this.gate('levelUp', 400, 1, 1600)) return;
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    [65, 69, 72, 76, 79].forEach((note, i) => {
      this.rhodes(note, now + i * 0.11, 0.18, 1.1, this.sfxBus!, true);
    });
    this.chipStack();
  }

  purchase() {
    if (!this.gate('purchase', 200, 2, 800)) return;
    this.chipStack();
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    this.rhodes(72, now + 0.22, 0.14, 0.7, this.sfxBus, true);
    this.rhodes(76, now + 0.32, 0.14, 0.9, this.sfxBus, true);
  }

  bigWin() { this.win(true); }

  win(big = false) {
    if (!this.gate(big ? 'bigWin' : 'win', 300, 2, 1800)) return;
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const kind = this.winSound;
    if (kind === 'fanfare' || kind === 'royal') {
      // Warm brass-ish stack: triangle + soft square through lowpass feel.
      [60, 64, 67, 72].forEach((note, i) => {
        this.tone(mtof(note), 0.5, 'triangle', 0.13, i * 0.12, undefined, this.sfxBus, 0.5);
        this.tone(mtof(note) / 2, 0.5, 'sine', 0.07, i * 0.12);
      });
      if (big) {
        [67, 71, 74, 79].forEach((note, i) => {
          this.tone(mtof(note), 0.6, 'triangle', 0.13, 0.5 + i * 0.12, undefined, this.sfxBus, 0.5);
        });
      }
    } else if (kind === 'jazz') {
      [67, 71, 74, 78, 81].forEach((note, i) => {
        this.rhodes(note, now + i * 0.1, 0.17, 0.8, this.sfxBus!, true);
      });
    } else {
      // Default: soft jazz arpeggio (Cmaj9) + a few ceramic chip clicks.
      const arp = big ? [60, 64, 67, 71, 74, 79, 83] : [60, 64, 67, 71, 74];
      arp.forEach((note, i) => {
        this.rhodes(note, now + i * 0.09, 0.19, 1.0, this.sfxBus!, true);
      });
      const clicks = big ? 10 : 5;
      for (let i = 0; i < clicks; i++) {
        this.chipClick(0.15 + i * rand(0.05, 0.09), 0.07, rand(3000, 4400));
      }
      if (big) this.bass(36, now, 0.5, 1.2, this.sfxBus);
    }
  }
}

export const audio = new AudioEngine();
export type { TrackDef };
export const MUSIC_TRACKS = TRACKS.map(t => t.name);
