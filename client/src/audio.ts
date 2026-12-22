/**
 * Lucky Chips audio engine — everything is synthesized with Web Audio.
 *
 * Music: three generative lounge tracks (smooth jazz / chillhop / jazz)
 * built from Rhodes-style electric piano, warm bass, brush drums and
 * probabilistic piano phrases over ii–V–I progressions, through a generated
 * impulse reverb and a master compressor. Tracks crossfade every ~85 s.
 * Music is OFF by default; enabling it starts at 15% volume.
 *
 * Buses: music / sfx / ui / ambient (hall soundscapes of the 3D world:
 * crowd murmur, fountain, distant chips/cards/glasses per room — see
 * world3d/soundscape.ts), each with its own volume, plus a global mute.
 * One shared AudioContext, per-effect + global voice limiting, throttling,
 * a glue compressor into a brick-wall peak limiter, and automatic
 * suspend/resume with page visibility.
 *
 * Softness rules for effects (user feedback: blackjack/roulette were harsh):
 * card/chip/roulette sounds are filtered noise, not tonal pings; no loud
 * sine partials above ~2 kHz in everyday effects; every envelope attacks
 * over >= 4 ms; effect volumes are conservative and the limiter catches
 * accidental stacking (e.g. many Plinko balls at once).
 */

import {
  soundscapeForRoom, chooseAmbientEvent, nextEventDelay, eventSoundscape,
  type AmbientEventKind, type RoomSoundscape,
} from './world3d/soundscape';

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
  private limiter: DynamicsCompressorNode | null = null;
  /** Effect reverb sends go through this gain so stopGameSounds() can cut
   *  effect tails without touching the music reverb. */
  private sfxReverbSend: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private uiBus: GainNode | null = null;
  private ambientBus: GainNode | null = null;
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
  ambientVolume = 0.5;
  muted = false;
  musicEnabled = false;
  winSound = 'coins';

  private voiceState = new Map<string, { last: number; active: number }>();
  /** Global simultaneous-effect budget across all effect types. */
  private activeVoices = 0;
  private static readonly MAX_GLOBAL_VOICES = 12;
  /** Hall soundscape state: current room (null = outside the 3D world),
   *  the continuous bed nodes and the one-shot scheduler timer. */
  private ambientRoom: string | null = null;
  private ambientBed: {
    crowdGain: GainNode; crowdFilter: BiquadFilterNode;
    toneGain: GainNode; fountainGain: GainNode;
    sources: AudioBufferSourceNode[]; lfos: OscillatorNode[];
  } | null = null;
  private ambientTimer: number | null = null;
  /** Live event hosted by a room (10.8): while the player is in that
   *  room the soundscape livens up with the show's excitement arc. */
  private ambientEvent: { id: string; roomId: string; excitement: number } | null = null;
  private wheelLoop: { src: AudioBufferSourceNode; gain: GainNode; lfo: OscillatorNode } | null = null;
  private scratchLoopNodes: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

  /* ---------------------------------------------------------- lifecycle */

  /** Create/resume the context. Call from a user gesture. Music stays off
   *  unless it was explicitly enabled (setMusicEnabled / startMusic /
   *  setMusicVolume with a positive value via settings). */
  start() {
    try { this.startInner(); } catch { this.ctx = null; /* audio is optional, game must go on */ }
  }
  private startInner() {
    if (this.ctx) {
      if (this.ctx.state !== 'running' && !document.hidden) this.ctx.resume().catch(() => {});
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
    // Brick-wall peak limiter after the glue compressor: stacking effects
    // (Plinko balls, chip clicks) can never spike above this ceiling.
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -7;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.18;
    this.master.connect(this.limiter);
    this.limiter.connect(ctx.destination);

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
    this.ambientBus = mkBus();
    this.sfxReverbSend = ctx.createGain();
    this.sfxReverbSend.gain.value = 1;
    this.sfxReverbSend.connect(this.reverb);

    // Shared white-noise buffer for brushes and effects.
    const len = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    document.addEventListener('visibilitychange', this.onVisibility);
    this.applyVolumes();
    if (this.musicEnabled) this.beginMusic();
    // The world may have mounted before the first user gesture created us.
    if (this.ambientRoom) this.applyAmbientRoom();
  }

  private onVisibility = () => {
    if (!this.ctx) return;
    if (document.hidden) {
      this.wasPlayingBeforeHidden = this.ctx.state === 'running';
      if (this.wasPlayingBeforeHidden) void this.ctx.suspend();
    } else if (this.wasPlayingBeforeHidden) {
      void this.ctx.resume().then(() => this.applyVolumes());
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
  setAmbientVolume(v: number) { this.ambientVolume = clamp01(v); this.applyVolumes(); }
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
    this.ambientBus?.gain.setTargetAtTime(this.muted ? 0 : this.ambientVolume, t, 0.1);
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
  private rhodes(midi: number, time: number, velocity: number, dur: number, dest: GainNode, melody = false, reverbTarget: AudioNode | null = null) {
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
    send.connect(reverbTarget ?? this.reverb!);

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


  /* ---------------------------------------------------------- hall ambience */

  /** Tell the engine which 3D room the player is in (null = left the
   *  world). The bed crossfades to that room's soundscape over ~1 s, the
   *  same breath the light mood takes crossing a doorway. Safe to call
   *  before start(): the room is remembered and applied on creation. */
  setAmbientRoom(roomId: string | null) {
    if (roomId === this.ambientRoom) return;
    this.ambientRoom = roomId;
    if (this.ctx) this.applyAmbientRoom();
  }

  /** Tell the engine which live event is running and how excited its
   *  room is (event-reaction.ts). Only affects the player while they
   *  are in the event's room; safe to call every second — the bed
   *  re-aims only when something actually changed. */
  setAmbientEvent(eventId: string | null, roomId: string | null, excitement = 0) {
    const next = eventId && roomId ? { id: eventId, roomId, excitement } : null;
    const prev = this.ambientEvent;
    const changed = (prev?.id ?? null) !== (next?.id ?? null)
      || (prev?.roomId ?? null) !== (next?.roomId ?? null)
      || Math.abs((prev?.excitement ?? 0) - (next?.excitement ?? 0)) > 0.12;
    this.ambientEvent = next;
    if (changed && this.ctx && this.ambientRoom) this.applyAmbientRoom();
  }

  private currentSoundscape(): RoomSoundscape {
    const base = soundscapeForRoom(this.ambientRoom!);
    const ev = this.ambientEvent;
    return ev && ev.roomId === this.ambientRoom
      ? eventSoundscape(base, ev.id, ev.excitement) : base;
  }

  private applyAmbientRoom() {
    if (!this.ctx || !this.ambientBus) return;
    if (this.ambientTimer !== null) {
      window.clearTimeout(this.ambientTimer);
      this.ambientTimer = null;
    }
    const now = this.ctx.currentTime;
    if (!this.ambientRoom) {
      // Leaving the world: fade the bed out and stop its sources.
      const bed = this.ambientBed;
      this.ambientBed = null;
      if (bed) {
        for (const g of [bed.crowdGain, bed.toneGain, bed.fountainGain]) {
          g.gain.cancelScheduledValues(now);
          g.gain.setTargetAtTime(0, now, 0.3);
        }
        window.setTimeout(() => {
          for (const src of bed.sources) { try { src.stop(); } catch { /* stopped */ } }
          for (const lfo of bed.lfos) { try { lfo.stop(); } catch { /* stopped */ } }
        }, 1400);
      }
      return;
    }
    const profile = this.currentSoundscape();
    const bed = this.ambientBed ?? this.buildAmbientBed();
    // Conservative bed levels: murmur under conversation, fountain a wash.
    bed.crowdGain.gain.setTargetAtTime(profile.crowd * 0.05, now, 0.8);
    bed.crowdFilter.frequency.setTargetAtTime(profile.brightness, now, 0.8);
    bed.toneGain.gain.setTargetAtTime(profile.roomTone * 0.028, now, 0.8);
    bed.fountainGain.gain.setTargetAtTime(profile.fountain * 0.032, now, 0.8);
    this.scheduleAmbientEvent(profile, true);
  }

  /** Continuous bed: two murmur bands (voices are formants, not hiss),
   *  a low room tone and the fountain wash, each breathing on a slow LFO
   *  so the room never sounds like a looped recording. */
  private buildAmbientBed() {
    const ctx = this.ctx!;
    const sources: AudioBufferSourceNode[] = [];
    const lfos: OscillatorNode[] = [];
    const layer = (type: BiquadFilterType, freq: number, q: number) => {
      const src = this.noiseSource();
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(this.ambientBus!);
      src.start(0, rand(0, 1.5));
      sources.push(src);
      return { filter: f, gain: g };
    };
    const breathe = (target: AudioParam, rate: number, depth: number) => {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const g = ctx.createGain();
      g.gain.value = depth;
      lfo.connect(g); g.connect(target);
      lfo.start();
      lfos.push(lfo);
    };
    const crowd = layer('bandpass', 540, 0.55);
    // High murmur band rides through the main crowd gain at a fixed share,
    // so one crossfade (and one breathing LFO) moves the whole murmur.
    const crowdHigh = layer('bandpass', 1150, 0.8);
    crowdHigh.gain.disconnect();
    crowdHigh.gain.gain.value = 0.35;
    crowdHigh.gain.connect(crowd.gain);
    const tone = layer('lowpass', 230, 0.5);
    const fountain = layer('bandpass', 3300, 0.45);
    breathe(crowd.gain.gain, 0.07, 0.008);
    breathe(crowd.filter.frequency, 0.05, 70);
    breathe(fountain.gain.gain, 0.11, 0.004);
    this.ambientBed = {
      crowdGain: crowd.gain, crowdFilter: crowd.filter,
      toneGain: tone.gain, fountainGain: fountain.gain, sources, lfos,
    };
    return this.ambientBed;
  }

  private scheduleAmbientEvent(profile: RoomSoundscape, first = false) {
    if (this.ambientTimer !== null) window.clearTimeout(this.ambientTimer);
    // First sound after entering a room waits a little: no noise burst
    // the moment a doorway is crossed.
    const delay = Math.max(first ? 3 : 0, nextEventDelay(profile, Math.random()));
    this.ambientTimer = window.setTimeout(() => {
      this.ambientTimer = null;
      if (!this.ambientRoom || !this.ctx) return;
      const current = this.currentSoundscape();
      const kind = chooseAmbientEvent(current, Math.random());
      if (kind && !this.muted && this.ambientVolume > 0) this.playAmbientEvent(kind);
      this.scheduleAmbientEvent(current);
    }, delay * 1000);
  }

  /** One distant room sound, panned somewhere in the hall and sent to the
   *  reverb so it reads as across the room, not in the player's hands. */
  private playAmbientEvent(kind: AmbientEventKind) {
    if (!this.ctx || !this.ambientBus) return;
    const ctx = this.ctx;
    const dest = ctx.createGain();
    dest.gain.value = 1;
    if (ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = rand(-0.65, 0.65);
      dest.connect(pan); pan.connect(this.ambientBus);
    } else dest.connect(this.ambientBus);
    const now = ctx.currentTime;
    switch (kind) {
      case 'chips':
        for (let i = 0; i < 3; i++)
          this.noiseBurst(0.04, 0.016 - i * 0.003, 'bandpass', rand(2300, 3100), i * rand(0.05, 0.09), 2.5, dest);
        break;
      case 'cards':
        this.noiseBurst(0.24, 0.02, 'bandpass', rand(1200, 1500), 0, 0.7, dest, 650, 0.07);
        this.noiseBurst(0.16, 0.012, 'bandpass', 1000, 0.3, 0.7, dest, 600, 0.05);
        break;
      case 'slots': // a machine paying out somewhere down the row
        [76, 79, 83].forEach((n, i) => this.rhodes(n, now + i * 0.11, 0.035, 0.7, dest, true));
        break;
      case 'glass':
        this.tone(rand(1950, 2200), 0.35, 'sine', 0.011, 0, undefined, dest, 0.5);
        this.tone(rand(2700, 3000), 0.22, 'sine', 0.005, 0.01, undefined, dest, 0.5);
        break;
      case 'billiard':
        this.noiseBurst(0.04, 0.028, 'bandpass', rand(1100, 1400), 0, 2.2, dest);
        this.tone(rand(650, 780), 0.05, 'triangle', 0.011, 0, undefined, dest, 0.3);
        this.noiseBurst(0.04, 0.018, 'bandpass', rand(1100, 1400), rand(0.16, 0.3), 2.2, dest);
        break;
      case 'wheel':
        for (let i = 0; i < 5; i++)
          this.noiseBurst(0.03, 0.013, 'bandpass', rand(900, 1200), i * 0.13, 2, dest);
        break;
      case 'roulette':
        this.noiseBurst(1.1, 0.016, 'lowpass', 320, 0, 0.6, dest, undefined, 0.3);
        for (let i = 0; i < 4; i++)
          this.noiseBurst(0.03, 0.012, 'bandpass', rand(1150, 1500), 0.2 + i * 0.22, 2.2, dest);
        break;
      case 'voice': // an unintelligible murmur swell — a laugh two tables away
        this.noiseBurst(0.9, 0.02, 'bandpass', rand(550, 700), 0, 1.4, dest, rand(800, 950), 0.3);
        this.noiseBurst(0.6, 0.012, 'bandpass', rand(900, 1100), 0.25, 1.6, dest, 700, 0.2);
        break;
    }
    window.setTimeout(() => dest.disconnect(), 4000);
  }

  /* ---------------------------------------------------------- effect core */

  /** Voice limiting + throttling so rapid repeats never stack into noise.
   *  Also enforces the global simultaneous-voice budget. */
  private gate(name: string, throttleMs: number, maxVoices: number, voiceMs: number): boolean {
    if (!this.ctx) return false;
    if (this.activeVoices >= AudioEngine.MAX_GLOBAL_VOICES) return false;
    const now = performance.now();
    const state = this.voiceState.get(name) ?? { last: 0, active: 0 };
    if (now - state.last < throttleMs || state.active >= maxVoices) return false;
    state.last = now;
    state.active++;
    this.activeVoices++;
    this.voiceState.set(name, state);
    window.setTimeout(() => {
      state.active = Math.max(0, state.active - 1);
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }, voiceMs);
    return true;
  }

  /** Soft tone: >= 5 ms attack, gentle lowpass so nothing pierces. */
  private tone(
    freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.1,
    delay = 0, slideTo?: number, bus: GainNode | null = this.sfxBus, reverbSend = 0,
  ) {
    if (!this.ctx || !bus) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 4200;
    lp.Q.value = 0.4;
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + dur);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(vol, now + Math.max(0.005, Math.min(0.02, dur * 0.25)));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(bus);
    if (reverbSend > 0) {
      const send = this.ctx.createGain();
      send.gain.value = reverbSend;
      gain.connect(send);
      send.connect(bus === this.sfxBus && this.sfxReverbSend ? this.sfxReverbSend : this.reverb!);
    }
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  /** Filtered-noise burst with a smooth attack (default >= 4 ms). */
  private noiseBurst(
    dur: number, vol: number, filterType: BiquadFilterType, freq: number,
    delay = 0, q = 1, bus: GainNode | null = this.sfxBus, sweepTo?: number,
    attack = 0.005,
  ) {
    if (!this.ctx || !bus) return;
    const now = this.ctx.currentTime + delay;
    const src = this.noiseSource();
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(freq, now);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), now + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(vol, now + Math.max(0.004, Math.min(attack, dur * 0.6)));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(f); f.connect(g); g.connect(bus);
    src.start(now, rand(0, 1.5));
    src.stop(now + dur + 0.05);
  }

  /** One ceramic chip contact: soft filtered tick + low body, no ping. */
  private chipClick(delay: number, vol: number, baseFreq: number) {
    this.noiseBurst(0.04, vol, 'bandpass', baseFreq, delay, 2.5);
    this.tone(baseFreq * 0.42, 0.05, 'triangle', vol * 0.3, delay);
  }

  /** Stop every game effect (loops, scheduled notes, reverb tails) when
   *  leaving a game. Music and UI sounds keep working. */
  stopGameSounds() {
    this.rouletteWheelStop();
    this.scratchStop();
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const oldBus = this.sfxBus;
    const oldSend = this.sfxReverbSend;
    if (oldBus) {
      oldBus.gain.cancelScheduledValues(now);
      oldBus.gain.setTargetAtTime(0, now, 0.03);
      window.setTimeout(() => oldBus.disconnect(), 250);
    }
    if (oldSend) {
      oldSend.gain.cancelScheduledValues(now);
      oldSend.gain.setTargetAtTime(0, now, 0.03);
      window.setTimeout(() => oldSend.disconnect(), 250);
    }
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.connect(this.master);
    this.sfxReverbSend = this.ctx.createGain();
    this.sfxReverbSend.connect(this.reverb!);
    this.voiceState.clear();
    this.activeVoices = 0;
    this.applyVolumes();
  }

  /** Settings preview buttons. */
  previewSound(kind: 'music' | 'sfx' | 'ui' | 'card' | 'chip' | 'wheel') {
    this.start();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    switch (kind) {
      case 'music':
        if (this.musicBus) {
          [53, 57, 60, 64].forEach((n, i) =>
            this.rhodes(n, now + i * 0.03, 0.22, 1.4, this.musicBus!, true));
        }
        break;
      case 'ui': this.click(); break;
      case 'card': this.cardSlide(); window.setTimeout(() => this.cardFlip(), 260); break;
      case 'chip': this.chip(); break;
      case 'wheel':
        for (let i = 0; i < 6; i++) {
          window.setTimeout(() => this.wheelClick(1 - i / 7), i * (70 + i * 35));
        }
        break;
      default: this.chipSoft(); window.setTimeout(() => this.cardSlide(), 200);
    }
  }

  /* ---------------------------------------------------------- ui / chips */

  click() {
    if (!this.gate('click', 40, 3, 120)) return;
    this.tone(660, 0.05, 'sine', 0.035, 0, 520, this.uiBus);
    this.noiseBurst(0.025, 0.012, 'lowpass', 2600, 0, 0.7, this.uiBus);
  }

  /** Single gentle chip-on-chip contact. */
  chipSoft() {
    if (!this.gate('chipSoft', 45, 4, 200)) return;
    this.chipClick(0, 0.07, rand(2300, 3000));
  }

  chip() {
    if (!this.gate('chip', 45, 4, 250)) return;
    const base = rand(2400, 3200);
    this.chipClick(0, 0.1, base);
    this.chipClick(rand(0.04, 0.065), 0.075, base * rand(0.85, 1.05));
    this.chipClick(rand(0.09, 0.12), 0.05, base * rand(0.9, 1.1));
  }

  chipStack() {
    if (!this.gate('chipStack', 90, 3, 500)) return;
    for (let i = 0; i < 6; i++) {
      this.chipClick(i * rand(0.035, 0.055), 0.095 - i * 0.008, rand(2200, 3300));
    }
    this.noiseBurst(0.14, 0.035, 'lowpass', 700, 0.18);
  }

  /* ---------------------------------------------------------- cards */

  /** Card sliding over felt: soft filtered-noise swish, no tone. */
  cardSlide() {
    if (!this.gate('cardSlide', 50, 4, 350)) return;
    this.noiseBurst(0.24, 0.05, 'bandpass', rand(1200, 1500), 0, 0.7, this.sfxBus, 650, 0.07);
    this.noiseBurst(0.16, 0.022, 'lowpass', 2400, 0.02, 0.7, this.sfxBus, 1200, 0.05);
  }

  /** Quiet card flip: two short paper swishes. */
  cardFlip() {
    if (!this.gate('cardFlip', 60, 4, 300)) return;
    this.noiseBurst(0.09, 0.04, 'bandpass', 1500, 0, 0.8, this.sfxBus, 900, 0.03);
    this.noiseBurst(0.08, 0.032, 'bandpass', 1100, 0.09, 0.8, this.sfxBus, 700, 0.03);
  }

  card() { this.cardSlide(); }

  /** Riffle shuffle: series of soft paper bursts, low and warm. */
  shuffle() {
    if (!this.gate('shuffle', 250, 2, 1100)) return;
    for (let i = 0; i < 14; i++) {
      this.noiseBurst(0.06, rand(0.025, 0.05), 'bandpass', rand(850, 1500),
        i * rand(0.04, 0.055), 0.8, this.sfxBus, undefined, 0.02);
    }
    this.noiseBurst(0.28, 0.04, 'bandpass', 1000, 0.78, 0.7, this.sfxBus, 600, 0.09);
    this.chipClick(1.02, 0.04, 2400);
  }

  /* ---------------------------------------------------------- roulette */

  /** Soft wooden tick (ball over a separator / pocket divider). */
  rouletteTick() { this.ballClick(0.5); }

  ballClick(intensity = 0.6) {
    if (!this.gate('ballClick', 30, 4, 140)) return;
    const v = clamp01(intensity);
    this.noiseBurst(0.035, 0.015 + 0.04 * v, 'bandpass', rand(1100, 1500), 0, 2.2);
    this.tone(rand(620, 780), 0.04, 'triangle', 0.008 + 0.016 * v);
  }

  /** Ball settling into a pocket: quiet low thock. */
  ballPocket() {
    if (!this.gate('ballPocket', 150, 2, 450)) return;
    this.tone(250, 0.16, 'sine', 0.075, 0, 175, this.sfxBus, 0.25);
    this.noiseBurst(0.06, 0.045, 'lowpass', 750, 0, 0.8);
    this.chipClick(0.1, 0.03, 2200);
  }

  ballStop() { this.ballPocket(); }

  /** Low wooden-wheel rumble loop with slow modulation. Call
   *  rouletteWheelStop() when the wheel stops (or stopGameSounds()). */
  rouletteWheelStart() {
    if (!this.ctx || !this.sfxBus || this.wheelLoop) return;
    const ctx = this.ctx;
    const src = this.noiseSource();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    lp.Q.value = 0.6;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.6);
    // Slow amplitude wobble, like a heavy wheel turning.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.9;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.012;
    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);
    src.connect(lp); lp.connect(gain); gain.connect(this.sfxBus);
    src.start(now, rand(0, 1.5));
    lfo.start(now);
    this.wheelLoop = { src, gain, lfo };
  }

  rouletteWheelStop() {
    if (!this.ctx || !this.wheelLoop) return;
    const { src, gain, lfo } = this.wheelLoop;
    this.wheelLoop = null;
    const now = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0, now, 0.25);
    window.setTimeout(() => { try { src.stop(); lfo.stop(); } catch { /* already stopped */ } }, 900);
  }

  /** Decelerating soft ball clicks around the rim, ~2.4 s. */
  rouletteBall() {
    if (!this.gate('rouletteBall', 400, 1, 2600)) return;
    let t = 0;
    let interval = 0.06;
    while (t < 2.3) {
      const decay = 1 - t / 3.4;
      this.noiseBurst(0.035, 0.05 * decay, 'bandpass', rand(1150, 1550), t, 2.2);
      this.tone(rand(640, 800), 0.035, 'triangle', 0.014 * decay, t);
      t += interval;
      interval *= 1.13;
    }
    window.setTimeout(() => this.ballPocket(), (t + 0.05) * 1000);
  }

  rouletteSpin() {
    if (!this.gate('rouletteSpin', 400, 1, 3200)) return;
    this.rouletteWheelStart();
    this.rouletteBall();
    window.setTimeout(() => this.rouletteWheelStop(), 2600);
  }

  /* ---------------------------------------------------------- coin */

  /** Light metallic ring at the toss (quiet, lowpassed). */
  coinToss() {
    if (!this.gate('coinToss', 120, 2, 500)) return;
    const base = rand(1750, 1950);
    this.tone(base, 0.32, 'sine', 0.028, 0, base * 0.99, this.sfxBus, 0.3);
    this.tone(base * 1.34, 0.2, 'sine', 0.014, 0, undefined, this.sfxBus, 0.3);
    this.noiseBurst(0.05, 0.02, 'bandpass', 1600, 0, 1.5);
  }

  /** Coin hitting the surface; intensity 0..1 scales volume and ring. */
  coinBounce(intensity = 0.7) {
    if (!this.gate('coinBounce', 45, 4, 350)) return;
    const v = clamp01(intensity);
    this.tone(rand(1150, 1350), 0.14 + 0.12 * v, 'sine', 0.012 + 0.04 * v, 0, undefined, this.sfxBus, 0.25);
    this.tone(rand(300, 360), 0.07, 'triangle', 0.02 + 0.035 * v, 0, 220);
    this.noiseBurst(0.04, 0.015 + 0.03 * v, 'bandpass', 1300, 0, 2);
  }

  /** Coin spinning on its edge: rapid soft ticks settling down. */
  coinEdge() {
    if (!this.gate('coinEdge', 200, 1, 1000)) return;
    let t = 0;
    let interval = 0.035;
    while (t < 0.75) {
      this.noiseBurst(0.025, 0.028 * (1 - t), 'bandpass', rand(1400, 1800), t, 2.5);
      t += interval;
      interval *= 1.16;
    }
  }

  coinLand() {
    if (!this.gate('coinLand', 120, 2, 600)) return;
    this.coinBounce(1);
    this.tone(rand(1500, 1650), 0.3, 'sine', 0.03, 0.02, undefined, this.sfxBus, 0.35);
  }

  /** Full flip sequence synced to a ~0.9 s animation: toss, two decaying
   *  bounces, edge spin, land. Callers needing exact sync should call
   *  coinToss/coinBounce/coinEdge/coinLand at their own event moments. */
  coinFlip() {
    if (!this.gate('coinFlip', 200, 1, 1600)) return;
    this.coinToss();
    window.setTimeout(() => this.coinBounce(0.85), 620);
    window.setTimeout(() => this.coinBounce(0.5), 800);
    window.setTimeout(() => this.coinEdge(), 920);
    window.setTimeout(() => this.coinLand(), 1720);
  }

  /* ---------------------------------------------------------- fortune wheel / lever / scratch */

  /** Mechanical separator click for the fortune wheel. The caller drives
   *  timing from the wheel angle; velocity 0..1 scales volume/tone. */
  wheelClick(velocity = 0.6) {
    if (!this.gate('wheelClick', 24, 4, 120)) return;
    const v = clamp01(velocity);
    this.noiseBurst(0.03, 0.012 + 0.035 * v, 'bandpass', rand(850, 1250), 0, 2);
    this.tone(rand(420, 540), 0.035, 'triangle', 0.006 + 0.014 * v);
  }

  /** Slot lever being pulled: ratchet clicks + spring creak. */
  leverPull() {
    if (!this.gate('leverPull', 150, 2, 700)) return;
    for (let i = 0; i < 5; i++) {
      this.noiseBurst(0.03, 0.03 + i * 0.006, 'bandpass', rand(700, 1000), i * 0.07, 2.5);
    }
    this.tone(190, 0.3, 'triangle', 0.03, 0, 130);
  }

  /** Lever mechanism engaging at the bottom of the pull. */
  leverClick() {
    if (!this.gate('leverClick', 100, 2, 400)) return;
    this.noiseBurst(0.045, 0.07, 'bandpass', 650, 0, 2);
    this.tone(240, 0.09, 'triangle', 0.06, 0, 160);
    this.chipClick(0.05, 0.035, 2300);
  }

  /** Quiet scratching loop while the finger moves over a scratch card. */
  scratchStart() {
    if (!this.ctx || !this.sfxBus || this.scratchLoopNodes) return;
    const ctx = this.ctx;
    const src = this.noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1700;
    bp.Q.value = 0.7;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.028, now + 0.08);
    src.connect(bp); bp.connect(gain); gain.connect(this.sfxBus);
    src.start(now, rand(0, 1.5));
    this.scratchLoopNodes = { src, gain };
  }

  scratchStop() {
    if (!this.ctx || !this.scratchLoopNodes) return;
    const { src, gain } = this.scratchLoopNodes;
    this.scratchLoopNodes = null;
    const now = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0, now, 0.04);
    window.setTimeout(() => { try { src.stop(); } catch { /* already stopped */ } }, 250);
  }

  /** One short scratch stroke (alternative to the loop). */
  scratchTick() {
    if (!this.gate('scratchTick', 40, 3, 160)) return;
    this.noiseBurst(0.11, 0.03, 'bandpass', rand(1500, 2000), 0, 0.7, this.sfxBus, 1100, 0.035);
  }

  /* ---------------------------------------------------------- dice / slots / plinko */

  diceBounce(intensity = 0.7) {
    if (!this.gate('diceBounce', 45, 4, 250)) return;
    const v = clamp01(intensity);
    this.noiseBurst(0.045, 0.02 + 0.055 * v, 'bandpass', rand(750, 1100), 0, 2);
    this.tone(rand(260, 380), 0.06, 'triangle', 0.015 + 0.04 * v, 0, 190);
  }

  diceLand() {
    if (!this.gate('diceLand', 120, 2, 400)) return;
    this.diceBounce(1);
    this.noiseBurst(0.09, 0.04, 'lowpass', 600, 0.02);
  }

  diceRoll() {
    if (!this.gate('diceRoll', 250, 2, 1200)) return;
    let t = 0;
    for (let i = 0; i < 7; i++) {
      const v = 1 - i / 9;
      this.noiseBurst(0.045, 0.075 * v, 'bandpass', rand(750, 1150), t, 2);
      this.tone(rand(270, 400), 0.055, 'triangle', 0.045 * v, t, 200);
      t += rand(0.08, 0.15);
    }
    window.setTimeout(() => this.diceLand(), (t + 0.04) * 1000);
  }

  slotStop() {
    if (!this.gate('slotStop', 60, 5, 300)) return;
    this.noiseBurst(0.06, 0.07, 'bandpass', 560, 0, 1.8);
    this.tone(165, 0.1, 'triangle', 0.08, 0, 115);
    this.chipClick(0.035, 0.035, 2400);
  }

  /** Wooden peg knock; pitch 0..1 maps across roughly an octave.
   *  Hard-capped at 4 simultaneous voices for many-ball drops. */
  plinkoPeg(pitch?: number) {
    if (!this.gate('plinkoPeg', 40, 4, 200)) return;
    const p = pitch === undefined ? Math.random() : clamp01(pitch);
    const freq = 540 * Math.pow(2, p * 0.85) * rand(0.97, 1.03);
    this.tone(freq, 0.08, 'sine', 0.055, 0, freq * 0.85, this.sfxBus, 0.2);
    this.noiseBurst(0.025, 0.02, 'bandpass', freq * 2.2, 0, 3);
  }

  /* ---------------------------------------------------------- other games */

  mine() { this.mineBoom(); }

  mineBoom() {
    if (!this.gate('mineBoom', 250, 2, 900)) return;
    this.noiseBurst(0.55, 0.24, 'lowpass', 800, 0, 0.7, this.sfxBus, 110);
    this.tone(92, 0.55, 'sine', 0.26, 0, 38, this.sfxBus, 0.4);
    this.noiseBurst(0.18, 0.06, 'bandpass', 1800, 0.02, 1);
  }

  safe() { this.safeCell(); }

  safeCell() {
    if (!this.gate('safeCell', 60, 4, 400)) return;
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    this.rhodes(76, now, 0.12, 0.5, this.sfxBus, true, this.sfxReverbSend); // E5
    this.rhodes(79, now + 0.07, 0.1, 0.6, this.sfxBus, true, this.sfxReverbSend); // G5
  }

  plane() { this.planeTakeoff(); }

  planeTakeoff() {
    if (!this.gate('planeTakeoff', 500, 1, 2600)) return;
    this.noiseBurst(2.2, 0.09, 'bandpass', 360, 0, 1.2, this.sfxBus, 1300, 0.4);
    this.tone(125, 2.0, 'triangle', 0.03, 0, 300, this.sfxBus, 0.3);
  }

  crashBoom() {
    if (!this.gate('crashBoom', 300, 2, 1100)) return;
    this.noiseBurst(0.7, 0.24, 'lowpass', 1200, 0, 0.7, this.sfxBus, 90);
    this.tone(145, 0.7, 'triangle', 0.16, 0, 42, this.sfxBus, 0.5);
    this.noiseBurst(0.32, 0.05, 'bandpass', 2400, 0.03, 1, this.sfxBus, 600);
  }

  /* ---------------------------------------------------------- outcomes */

  lose() {
    if (!this.gate('lose', 250, 2, 900)) return;
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    this.rhodes(57, now, 0.14, 0.7, this.sfxBus, true, this.sfxReverbSend); // A3
    this.rhodes(53, now + 0.18, 0.13, 0.9, this.sfxBus, true, this.sfxReverbSend); // F3
  }

  levelUp() {
    if (!this.gate('levelUp', 400, 1, 1600)) return;
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    [65, 69, 72, 76, 79].forEach((note, i) => {
      this.rhodes(note, now + i * 0.11, 0.16, 1.1, this.sfxBus!, true, this.sfxReverbSend);
    });
    this.chipStack();
  }

  purchase() {
    if (!this.gate('purchase', 200, 2, 800)) return;
    this.chipStack();
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    this.rhodes(72, now + 0.22, 0.12, 0.7, this.sfxBus, true, this.sfxReverbSend);
    this.rhodes(76, now + 0.32, 0.12, 0.9, this.sfxBus, true, this.sfxReverbSend);
  }

  bigWin() { this.win(true); }

  win(big = false) {
    if (!this.gate(big ? 'bigWin' : 'win', 300, 2, 1800)) return;
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const kind = this.winSound;
    if (kind === 'fanfare' || kind === 'royal') {
      [60, 64, 67, 72].forEach((note, i) => {
        this.tone(mtof(note), 0.5, 'triangle', 0.11, i * 0.12, undefined, this.sfxBus, 0.5);
        this.tone(mtof(note) / 2, 0.5, 'sine', 0.06, i * 0.12);
      });
      if (big) {
        [67, 71, 74, 79].forEach((note, i) => {
          this.tone(mtof(note), 0.6, 'triangle', 0.11, 0.5 + i * 0.12, undefined, this.sfxBus, 0.5);
        });
      }
    } else if (kind === 'jazz') {
      [67, 71, 74, 78, 81].forEach((note, i) => {
        this.rhodes(note, now + i * 0.1, 0.15, 0.8, this.sfxBus!, true, this.sfxReverbSend);
      });
    } else {
      // Default: soft jazz arpeggio (Cmaj9) + a few ceramic chip contacts.
      const arp = big ? [60, 64, 67, 71, 74, 79, 83] : [60, 64, 67, 71, 74];
      arp.forEach((note, i) => {
        this.rhodes(note, now + i * 0.09, 0.17, 1.0, this.sfxBus!, true, this.sfxReverbSend);
      });
      const clicks = big ? 10 : 5;
      for (let i = 0; i < clicks; i++) {
        this.chipClick(0.15 + i * rand(0.05, 0.09), 0.045, rand(2400, 3300));
      }
      if (big) this.bass(36, now, 0.45, 1.2, this.sfxBus);
    }
  }
}

export const audio = new AudioEngine();
export type { TrackDef };
export const MUSIC_TRACKS = TRACKS.map(t => t.name);
