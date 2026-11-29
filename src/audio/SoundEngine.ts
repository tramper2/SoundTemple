import { SOUND_CHANNELS } from "../data/templeData";
import type { SoundChannel, WeatherPreset } from "../types";

type ChannelId = SoundChannel["id"];
type SfxId = "bell" | "moktak" | "beads" | "stone" | "chime";

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private channelGains = new Map<ChannelId, GainNode>();
  private proceduralSources = new Map<ChannelId, AudioBufferSourceNode>();
  private fileBackedChannels = new Set<ChannelId>();
  private sfxBuffers = new Map<SfxId, AudioBuffer>();
  private volumes = new Map<ChannelId, number>();
  private muted = false;
  private started = false;
  private chimeTimer: number | null = null;
  private birdTimer: number | null = null;

  constructor() {
    for (const ch of SOUND_CHANNELS) {
      this.volumes.set(ch.id, ch.defaultVolume);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(id: ChannelId): number {
    return this.volumes.get(id) ?? 0.3;
  }

  public start(): void {
    if (this.started && this.ctx) {
      if (this.ctx.state === "suspended") {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.85;
    this.masterGain.connect(this.ctx.destination);

    // Create channel gain nodes
    for (const ch of SOUND_CHANNELS) {
      const g = this.ctx.createGain();
      g.gain.value = this.volumes.get(ch.id) ?? ch.defaultVolume;
      g.connect(this.masterGain);
      this.channelGains.set(ch.id, g);
    }

    // Start procedural ambient fallbacks immediately
    this.buildNoiseLoop("stream", 520, "bandpass", 1.1, 0.28);
    this.buildNoiseLoop("wind", 260, "lowpass", 0.7, 0.14);
    this.buildNoiseLoop("rain", 2600, "highpass", 0.6, 0.0);

    // Periodic pentatonic wind chimes (only when no real audio file is loaded for "chime")
    this.chimeTimer = window.setInterval(() => {
      if (!this.ctx || this.muted || this.fileBackedChannels.has("chime")) return;
      const vol = this.volumes.get("chime") ?? 0;
      if (vol > 0.02 && Math.random() < 0.62) {
        this.playWindChimeNote(vol);
      }
    }, 3400);

    // Periodic gentle birds (only when no real audio file is loaded for "birds")
    this.birdTimer = window.setInterval(() => {
      if (!this.ctx || this.muted || this.fileBackedChannels.has("birds")) return;
      const vol = this.volumes.get("birds") ?? 0;
      if (vol > 0.02 && Math.random() < 0.55) {
        this.playBirdChirp(vol);
      }
    }, 2800);

    this.started = true;

    // Asynchronously upgrade any channel or SFX that has a real file in public/audio/
    void this.tryLoadCustomAudioAssets();
  }

  private async tryFetchAudioBuffer(basePath: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    const base = import.meta.env.BASE_URL || "/";
    const normalized = basePath.startsWith("/") ? `${base}${basePath.slice(1)}` : basePath;
    for (const ext of [".mp3", ".ogg", ".wav"]) {
      const url = `${normalized}${ext}`;
      try {
        const head = await fetch(url, { method: "HEAD" });
        if (!head.ok) continue;
        const ct = head.headers.get("content-type") || "";
        if (ct.includes("text/html")) continue;

        const res = await fetch(url);
        if (!res.ok) continue;
        const arrayBuf = await res.arrayBuffer();
        return await this.ctx.decodeAudioData(arrayBuf);
      } catch {
        // Try next extension
      }
    }
    return null;
  }

  private async tryLoadCustomAudioAssets(): Promise<void> {
    if (!this.ctx) return;

    // 1. Ambient loop channels
    for (const ch of SOUND_CHANNELS) {
      const buffer = await this.tryFetchAudioBuffer(`/audio/${ch.id}`);
      if (!buffer || !this.ctx) continue;

      // Stop procedural fallback source if running
      const prev = this.proceduralSources.get(ch.id);
      if (prev) {
        try {
          prev.stop();
        } catch {
          // ignore
        }
        this.proceduralSources.delete(ch.id);
      }

      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(this.channelGains.get(ch.id)!);
      src.start();
      this.fileBackedChannels.add(ch.id);
      console.info(`[SoundEngine] Loaded real ambient audio: /audio/${ch.id}`);
    }

    // 2. Ritual one-shot SFX
    const sfxList: SfxId[] = ["bell", "moktak", "beads", "stone", "chime"];
    for (const id of sfxList) {
      const buffer = await this.tryFetchAudioBuffer(`/audio/sfx/${id}`);
      if (buffer) {
        this.sfxBuffers.set(id, buffer);
        console.info(`[SoundEngine] Loaded real SFX audio: /audio/sfx/${id}`);
      }
    }
  }

  private playSfxBuffer(id: SfxId, gainLevel = 0.85): boolean {
    if (!this.ctx || !this.masterGain || this.muted) return false;
    const buf = this.sfxBuffers.get(id);
    if (!buf) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = gainLevel;
    src.connect(g);
    g.connect(this.masterGain);
    src.start();
    return true;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.85, this.ctx.currentTime, 0.08);
    }
  }

  public toggleMute(): boolean {
    if (!this.started) {
      this.muted = false;
      this.start();
      return false;
    }
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setChannelVolume(id: ChannelId, value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    this.volumes.set(id, clamped);
    const node = this.channelGains.get(id);
    if (node && this.ctx) {
      node.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.1);
    }
  }

  public syncWeather(weather: WeatherPreset): void {
    if (weather === "rain") {
      this.setChannelVolume("rain", 0.52);
    } else if (weather === "snow") {
      this.setChannelVolume("rain", 0.0);
      this.setChannelVolume("wind", 0.45);
    } else {
      this.setChannelVolume("rain", 0.0);
    }
  }

  // ==================== PROCEDURAL AMBIENT FALLBACK ====================

  private buildNoiseLoop(
    id: ChannelId,
    freq: number,
    filterType: BiquadFilterType,
    q: number,
    lfoRate: number,
  ): void {
    if (!this.ctx) return;
    const bufferSize = this.ctx.sampleRate * 3;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 3.2;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;

    if (lfoRate > 0) {
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.frequency.value = lfoRate;
      lfoGain.gain.value = freq * 0.22;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
    }

    const target = this.channelGains.get(id)!;
    src.connect(filter);
    filter.connect(target);
    src.start();
    this.proceduralSources.set(id, src);
  }

  private playWindChimeNote(vol: number): void {
    if (!this.ctx || !this.masterGain) return;
    const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const base = notes[Math.floor(Math.random() * notes.length)];
    const now = this.ctx.currentTime;

    for (const ratio of [1, 2.756]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = base * ratio;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(vol * (ratio === 1 ? 0.08 : 0.03), now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 2.9);
    }
  }

  private playBirdChirp(vol: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const startFreq = 2600 + Math.random() * 1400;
    osc.type = "sine";
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 1.25, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 0.92, now + 0.19);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(vol * 0.045, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  // ==================== RITUAL SFX ====================

  public playTempleBell(): void {
    this.start();
    if (this.playSfxBuffer("bell", 0.9)) return;
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const partials = [
      { freq: 112, gain: 0.28, decay: 6.5 },
      { freq: 113.4, gain: 0.22, decay: 6.2 },
      { freq: 224.5, gain: 0.14, decay: 4.4 },
      { freq: 336, gain: 0.07, decay: 2.8 },
    ];
    for (const p of partials) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = p.freq;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(p.gain, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + p.decay + 0.1);
    }
  }

  public playMoktak(): void {
    this.start();
    if (this.playSfxBuffer("moktak", 0.85)) return;
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.09);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.26, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playBeads(): void {
    this.start();
    if (this.playSfxBuffer("beads", 0.75)) return;
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1150, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.045);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.14, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playStoneStack(): void {
    this.start();
    if (this.playSfxBuffer("stone", 0.85)) return;
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.08);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.24, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playSoftChime(): void {
    this.start();
    if (this.playSfxBuffer("chime", 0.7)) return;
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 528;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.12, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 2.3);
  }

  public dispose(): void {
    if (this.chimeTimer) clearInterval(this.chimeTimer);
    if (this.birdTimer) clearInterval(this.birdTimer);
    void this.ctx?.close();
  }
}
