import { RADIO_TRACKS } from "../config/radioTracks";
import { boatInput, boatPhysics } from "../store/boatInput";
import { carPhysics } from "../store/hubState";
import { useBoatStore } from "../store/useBoatStore";

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Lightweight autoplay-safe Web Audio API soundscape manager.
 * Synthesizes ambient loops, reactive engine/motor/cooking SFX, crisp UI pops,
 * and gracefully falls back to warm procedural lo-fi chords when local MP3s are absent.
 */
class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private forestGain: GainNode | null = null;
  private riverGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private cricketGain: GainNode | null = null;
  private sizzleGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private motorOsc: OscillatorNode | null = null;
  private radioGain: GainNode | null = null;

  private audioEl: HTMLAudioElement | null = null;
  private mp3Availability = new Map<string, boolean>();
  private chordTimer: number | null = null;
  private cricketTimer: number | null = null;
  private rafId: number | null = null;
  private chordStep = 0;

  private muted = false;
  private volume = 0.6;
  private unlocked = false;
  private radioPlaying = false;
  private radioTrackIndex = 0;
  private usingSynthRadio = false;
  private lastStorePhase = "";
  private listeners = new Set<() => void>();

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn());
  }

  /**
   * Binds global first-gesture unlock listeners (safe across desktop & mobile browsers).
   */
  public bindUnlock(): () => void {
    const unlockNow = () => {
      this.unlock();
    };
    window.addEventListener("pointerdown", unlockNow, { passive: true });
    window.addEventListener("keydown", unlockNow, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlockNow);
      window.removeEventListener("keydown", unlockNow);
    };
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.buildGraph(this.ctx);
      this.startLoop();
    }

    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }

    if (!this.unlocked) {
      this.unlocked = true;
      this.notify();
      const store = useBoatStore.getState();
      this.syncRadio(store.radio.isPlaying, store.radio.trackIndex);
    }
  }

  public setMuted(next: boolean): void {
    this.muted = next;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.05
      );
    }
    if (this.audioEl) {
      this.audioEl.volume = this.muted ? 0 : this.volume * 0.45;
    }
    this.notify();
  }

  public toggleMute(): void {
    this.unlock();
    this.setMuted(!this.muted);
  }

  public setVolume(val: number): void {
    this.unlock();
    this.volume = Math.max(0, Math.min(1, val));
    if (this.muted && this.volume > 0) this.muted = false;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.04
      );
    }
    if (this.audioEl) {
      this.audioEl.volume = this.muted ? 0 : this.volume * 0.45;
    }
    this.notify();
  }

  private createNoiseBuffer(ctx: AudioContext, seconds = 2.5): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Soft pink-ish filtered noise for natural breeze, water, and sizzle
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.06) * 1.4;
    }
    return buf;
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    master.connect(ctx.destination);
    this.masterGain = master;

    const noiseBuf = this.createNoiseBuffer(ctx, 3.0);

    // 1. Forest breeze loop
    const forestSrc = ctx.createBufferSource();
    forestSrc.buffer = noiseBuf;
    forestSrc.loop = true;
    const forestFilter = ctx.createBiquadFilter();
    forestFilter.type = "bandpass";
    forestFilter.frequency.value = 340;
    forestFilter.Q.value = 0.7;
    const forestLfo = ctx.createOscillator();
    const forestLfoGain = ctx.createGain();
    forestLfo.frequency.value = 0.14;
    forestLfoGain.gain.value = 120;
    forestLfo.connect(forestLfoGain).connect(forestFilter.frequency);
    forestLfo.start();
    const forestGain = ctx.createGain();
    forestGain.gain.value = 0;
    forestSrc.connect(forestFilter).connect(forestGain).connect(master);
    forestSrc.start();
    this.forestGain = forestGain;

    // 2. Flowing river water loop
    const riverSrc = ctx.createBufferSource();
    riverSrc.buffer = noiseBuf;
    riverSrc.loop = true;
    const riverFilter = ctx.createBiquadFilter();
    riverFilter.type = "lowpass";
    riverFilter.frequency.value = 520;
    const riverLfo = ctx.createOscillator();
    const riverLfoGain = ctx.createGain();
    riverLfo.frequency.value = 0.25;
    riverLfoGain.gain.value = 130;
    riverLfo.connect(riverLfoGain).connect(riverFilter.frequency);
    riverLfo.start();
    const riverGain = ctx.createGain();
    riverGain.gain.value = 0;
    riverSrc.connect(riverFilter).connect(riverGain).connect(master);
    riverSrc.start();
    this.riverGain = riverGain;

    // 2b. Cozy looping rain ambience (filtered pink/white noise + gentle patter LFO)
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuf;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = "bandpass";
    rainFilter.frequency.value = 1450;
    rainFilter.Q.value = 0.5;
    const rainLfo = ctx.createOscillator();
    const rainLfoGain = ctx.createGain();
    rainLfo.frequency.value = 0.42;
    rainLfoGain.gain.value = 280;
    rainLfo.connect(rainLfoGain).connect(rainFilter.frequency);
    rainLfo.start();
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    rainSrc.connect(rainFilter).connect(rainGain).connect(master);
    rainSrc.start();
    this.rainGain = rainGain;

    // 3. Night crickets bus
    const cricketGain = ctx.createGain();
    cricketGain.gain.value = 0;
    cricketGain.connect(master);
    this.cricketGain = cricketGain;
    this.startCricketScheduler();

    // 4. Cooking pan sizzle loop
    const sizzleSrc = ctx.createBufferSource();
    sizzleSrc.buffer = noiseBuf;
    sizzleSrc.loop = true;
    const sizzleFilter = ctx.createBiquadFilter();
    sizzleFilter.type = "highpass";
    sizzleFilter.frequency.value = 3400;
    const sizzleGain = ctx.createGain();
    sizzleGain.gain.value = 0;
    sizzleSrc.connect(sizzleFilter).connect(sizzleGain).connect(master);
    sizzleSrc.start();
    this.sizzleGain = sizzleGain;

    // 5. Car engine hum (HUB_FOREST)
    const engOsc = ctx.createOscillator();
    engOsc.type = "triangle";
    engOsc.frequency.value = 54;
    const engFilter = ctx.createBiquadFilter();
    engFilter.type = "lowpass";
    engFilter.frequency.value = 190;
    const engGain = ctx.createGain();
    engGain.gain.value = 0;
    engOsc.connect(engFilter).connect(engGain).connect(master);
    engOsc.start();
    this.engineOsc = engOsc;
    this.engineGain = engGain;

    // 6. Electric trolling motor hum (RIVER_VOYAGE)
    const motOsc = ctx.createOscillator();
    motOsc.type = "sine";
    motOsc.frequency.value = 128;
    const motGain = ctx.createGain();
    motGain.gain.value = 0;
    motOsc.connect(motGain).connect(master);
    motOsc.start();
    this.motorOsc = motOsc;
    this.motorGain = motGain;

    // 7. Procedural lo-fi radio bus
    const radioGain = ctx.createGain();
    radioGain.gain.value = 0.24;
    const radioLp = ctx.createBiquadFilter();
    radioLp.type = "lowpass";
    radioLp.frequency.value = 1450;
    radioGain.connect(radioLp).connect(master);
    this.radioGain = radioGain;
  }

  private startCricketScheduler(): void {
    if (this.cricketTimer !== null) return;
    this.cricketTimer = window.setInterval(() => {
      if (!this.ctx || !this.cricketGain || this.muted) return;
      const store = useBoatStore.getState();
      if (store.timeOfDay !== "night") return;
      if (Math.random() > 0.6) return;
      const now = this.ctx.currentTime;
      const baseFreq = 3900 + Math.random() * 550;
      const chirps = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < chirps; i++) {
        const t0 = now + i * 0.085;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(baseFreq, t0);
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.032, t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.07);
        osc.connect(g).connect(this.cricketGain);
        osc.start(t0);
        osc.stop(t0 + 0.075);
      }
    }, 900);
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    const tick = () => {
      this.updateContinuousAudio();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private updateContinuousAudio(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const store = useBoatStore.getState();

    // Smooth environment crossfade by phase & timeOfDay
    const targetForest =
      store.gamePhase === "HUB_FOREST" ? 0.16 : store.gamePhase === "BOAT_BUILDER" ? 0.08 : 0.03;
    const targetRiver =
      store.gamePhase === "RIVER_VOYAGE" ? 0.18 : store.gamePhase === "BOAT_BUILDER" ? 0.1 : 0;
    const targetCricket = store.timeOfDay === "night" ? 0.9 : 0;
    const cookingNow =
      store.gamePhase === "RIVER_VOYAGE" &&
      (store.isCooking || store.cookingStartedAt !== null);

    this.forestGain?.gain.setTargetAtTime(targetForest, now, 0.35);
    this.riverGain?.gain.setTargetAtTime(targetRiver, now, 0.35);
    this.rainGain?.gain.setTargetAtTime(store.isRaining ? 0.22 : 0, now, 0.5);
    this.cricketGain?.gain.setTargetAtTime(
      store.isRaining ? targetCricket * 0.25 : targetCricket,
      now,
      0.45
    );
    this.sizzleGain?.gain.setTargetAtTime(cookingNow ? 0.085 : 0, now, 0.18);

    // Reactive car engine hum (HUB_FOREST while seated in car) with gentle wet-surface/brake ducking
    // (Leaves Car Radio completely untouched!)
    if (this.engineGain && this.engineOsc) {
      const inCar = store.gamePhase === "HUB_FOREST" && store.hubMode !== "ROAMING";
      const spd = Math.min(1, Math.abs(carPhysics.speed) / 14);
      const isBraking = (boatInput.keyboard.backward || boatInput.touch.backward) && carPhysics.speed > 0.6;
      const wetDuck = store.isRaining ? 0.84 : 1.0;
      const brakeDuck = isBraking ? 0.72 : 1.0;
      this.engineGain.gain.setTargetAtTime(inCar ? (0.04 + spd * 0.09) * wetDuck * brakeDuck : 0, now, 0.1);
      this.engineOsc.frequency.setTargetAtTime(52 + spd * 64 * (isBraking ? 0.88 : 1.0), now, 0.08);
    }

    // Reactive electric trolling motor hum (RIVER_VOYAGE)
    if (this.motorGain && this.motorOsc) {
      const onRiver = store.gamePhase === "RIVER_VOYAGE";
      const spd = Math.min(1, Math.abs(boatPhysics.speed) / 4.65);
      this.motorGain.gain.setTargetAtTime(onRiver && spd > 0.02 ? 0.015 + spd * 0.045 : 0, now, 0.12);
      this.motorOsc.frequency.setTargetAtTime(118 + spd * 110, now, 0.08);
    }

    if (this.lastStorePhase !== store.gamePhase) {
      this.lastStorePhase = store.gamePhase;
    }
  }

  // ---------- One-shot UI / Gameplay SFX ----------

  public playPlace(): void {
    this.unlock();
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(560, now + 0.055);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  public playRemove(): void {
    this.unlock();
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(135, now + 0.075);
    g.gain.setValueAtTime(0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playCollect(): void {
    this.unlock();
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    const notes = [523.25, 659.25, 783.99];
    const now = ctx.currentTime;
    notes.forEach((hz, i) => {
      const t0 = now + i * 0.07;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(hz, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
      osc.connect(g).connect(master);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    });
  }

  public playCookDone(): void {
    this.unlock();
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    const notes = [587.33, 739.99, 880, 1174.66];
    const now = ctx.currentTime;
    notes.forEach((hz, i) => {
      const t0 = now + i * 0.09;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(hz, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.18, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.42);
      osc.connect(g).connect(master);
      osc.start(t0);
      osc.stop(t0 + 0.44);
    });
  }

  public playCoffeeSfx(): void {
    this.unlock();
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    const now = ctx.currentTime;
    [659.25, 880, 1046.5].forEach((hz, i) => {
      const t0 = now + i * 0.08;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(hz, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.32);
      osc.connect(g).connect(master);
      osc.start(t0);
      osc.stop(t0 + 0.34);
    });
  }

  public playRegisterSfx(): void {
    this.unlock();
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    const now = ctx.currentTime;
    [987.77, 1318.51].forEach((hz, i) => {
      const t0 = now + i * 0.075;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(hz, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.18, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.35);
      osc.connect(g).connect(master);
      osc.start(t0);
      osc.stop(t0 + 0.38);
    });
  }

  public playDiscoverySfx(): void {
    this.unlock();
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    const now = ctx.currentTime;
    [440, 554.37, 659.25, 880].forEach((hz, i) => {
      const t0 = now + i * 0.11;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(hz, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.15, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.65);
      osc.connect(g).connect(master);
      osc.start(t0);
      osc.stop(t0 + 0.68);
    });
  }

  // ---------- Synced Car & Cabin Radio (MP3 with automatic warm lo-fi synth fallback) ----------

  public syncRadio(isPlaying: boolean, trackIndex: number): void {
    const safeIdx =
      ((trackIndex % RADIO_TRACKS.length) + RADIO_TRACKS.length) %
      RADIO_TRACKS.length;
    const trackChanged = safeIdx !== this.radioTrackIndex;
    this.radioTrackIndex = safeIdx;
    this.radioPlaying = isPlaying;

    if (!this.unlocked || !this.ctx) return;

    if (!isPlaying) {
      this.stopSynthRadio();
      if (this.audioEl) {
        this.audioEl.pause();
      }
      return;
    }

    const track = RADIO_TRACKS[safeIdx];
    if (trackChanged) {
      this.chordStep = 0;
    }

    // Check cached availability so missing MP3s fall back cleanly without repeat requests
    const cached = this.mp3Availability.get(track.url);
    if (cached === false) {
      this.startSynthRadio(safeIdx);
      return;
    }

    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.loop = true;
      this.audioEl.preload = "none";
    }

    this.audioEl.volume = this.muted ? 0 : this.volume * 0.45;
    if (cached === true) {
      this.stopSynthRadio();
      if (!this.audioEl.src.endsWith(track.url)) {
        this.audioEl.src = track.url;
      }
      this.audioEl.play().catch(() => this.startSynthRadio(safeIdx));
      return;
    }

    // First-time probe: if local MP3 isn't provided (404), fall back immediately to synth chords
    this.startSynthRadio(safeIdx);
    fetch(track.url, { method: "HEAD" })
      .then((res) => {
        const ct = res.headers.get("content-type") || "";
        const ok = res.ok && !ct.includes("text/html");
        this.mp3Availability.set(track.url, ok);
        if (ok && this.radioPlaying && this.radioTrackIndex === safeIdx && this.audioEl) {
          this.stopSynthRadio();
          this.audioEl.src = track.url;
          this.audioEl.play().catch(() => this.startSynthRadio(safeIdx));
        }
      })
      .catch(() => {
        this.mp3Availability.set(track.url, false);
      });
  }

  private startSynthRadio(trackIdx: number): void {
    const ctx = this.ctx;
    const bus = this.radioGain;
    if (!ctx || !bus) return;
    if (this.audioEl) this.audioEl.pause();

    if (this.usingSynthRadio && this.chordTimer !== null) {
      this.stopSynthRadio();
    }
    this.usingSynthRadio = true;

    const track = RADIO_TRACKS[trackIdx] ?? RADIO_TRACKS[0];
    const barMs = Math.round((60 / track.bpm) * 4 * 1000);

    const playBar = () => {
      if (!this.ctx || !this.radioGain || !this.radioPlaying) return;
      const chord = track.chords[this.chordStep % track.chords.length];
      this.chordStep++;
      const now = this.ctx.currentTime;
      const dur = barMs / 1000;

      chord.forEach((midi, idx) => {
        if (!this.ctx || !this.radioGain) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = idx === 0 ? "triangle" : "sine";
        osc.frequency.setValueAtTime(midiToHz(midi), now);
        g.gain.setValueAtTime(0.0008, now);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.14 : 0.085, now + 0.12);
        g.gain.exponentialRampToValueAtTime(0.0008, now + dur * 0.96);
        osc.connect(g).connect(this.radioGain);
        osc.start(now);
        osc.stop(now + dur);
      });
    };

    playBar();
    this.chordTimer = window.setInterval(playBar, barMs);
  }

  private stopSynthRadio(): void {
    this.usingSynthRadio = false;
    if (this.chordTimer !== null) {
      window.clearInterval(this.chordTimer);
      this.chordTimer = null;
    }
  }
}

export const audioManager = new AudioManager();
