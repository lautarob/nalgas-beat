import { analyzeBeats } from './beat.js';

let ctx = null;

/** Hay que llamarla desde un toque: los celulares arrancan el audio en silencio. */
export function unlockAudio() {
  // En iPhone, "playback" hace que suene aunque el interruptor esté en silencio.
  if (navigator.audioSession) navigator.audioSession.type = 'playback';
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== 'running') ctx.resume();
  return ctx;
}

/** Libera el audio para no pisar a la app de música que suena de fondo. */
export function releaseAudio() {
  ctx?.close();
  ctx = null;
  if (navigator.audioSession) navigator.audioSession.type = 'ambient';
}

function toMono(buffer) {
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < mono.length; i++) mono[i] += data[i] / buffer.numberOfChannels;
  }
  return mono;
}

export async function decodeSong(arrayBuffer) {
  let buffer;
  try {
    buffer = await unlockAudio().decodeAudioData(arrayBuffer);
  } catch {
    throw new Error('Este navegador no puede leer ese audio. Probá con un mp3 o m4a.');
  }
  await new Promise((r) => setTimeout(r)); // deja pintar el "cargando"
  return { buffer, ...analyzeBeats(toMono(buffer), buffer.sampleRate) };
}

/** Repite el tramo central cortando justo en un compás, para estirar un preview de 30 s. */
export function extendSong(song) {
  const { buffer, beats, strengthAt } = song;
  const a = Math.min(4, beats.length - 1);
  const span = Math.floor((beats.length - 2 - a) / 8) * 8;
  if (span < 16) return song;
  const rate = buffer.sampleRate;
  const from = Math.round(beats[a] * rate);
  const to = Math.round(beats[a + span] * rate);
  const fade = Math.round(rate * 0.012);
  const length = to + (buffer.length - from);
  const out = new AudioBuffer({ length, numberOfChannels: buffer.numberOfChannels, sampleRate: rate });
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const src = buffer.getChannelData(c);
    const dst = out.getChannelData(c);
    dst.set(src.subarray(0, to));
    dst.set(src.subarray(from), to);
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      const tail = src[to + i] ?? 0;
      dst[to + i] = tail * (1 - k) + src[from + i] * k;
    }
  }
  const jump = (to - from) / rate;
  const cut = to / rate;
  return {
    ...song,
    buffer: out,
    beats: [...beats.slice(0, a + span), ...beats.slice(a).map((b) => b + jump)],
    strengthAt: (t) => strengthAt(t < cut ? t : t - jump),
  };
}

/** Reproduce un AudioBuffer y dice en qué segundo de la canción va, tal como se escucha. */
export class BufferSource {
  constructor(buffer, leadIn = 2.4) {
    this.buffer = buffer;
    this.position = -leadIn;
    this.playing = false;
  }

  async play() {
    const audio = unlockAudio();
    if (audio.state !== 'running') await audio.resume();
    this.gain = audio.createGain();
    this.gain.gain.value = 0.85;
    this.gain.connect(audio.destination);
    this.node = audio.createBufferSource();
    this.node.buffer = this.buffer;
    this.node.connect(this.gain);
    const begin = audio.currentTime + 0.08;
    this.origin = begin - this.position;
    this.node.start(begin + Math.max(0, -this.position), Math.max(0, this.position));
    this.smooth = null;
    this.playing = true;
  }

  time() {
    if (!this.playing) return this.position;
    const raw = ctx.currentTime - this.origin - (ctx.outputLatency || ctx.baseLatency || 0);
    const now = performance.now() / 1000;
    // currentTime avanza a saltos; se interpola con el reloj de la página.
    if (!this.smooth) this.smooth = { now, value: raw };
    const guess = this.smooth.value + (now - this.smooth.now);
    const drift = raw - guess;
    this.smooth = { now, value: Math.abs(drift) > 0.06 ? raw : guess + drift * 0.05 };
    return this.smooth.value;
  }

  pause() {
    if (!this.playing) return;
    this.position = ctx.currentTime - this.origin;
    this.playing = false;
    this.node.stop();
    this.node.disconnect();
    this.gain.disconnect();
  }

  stop() {
    if (this.playing) this.gain.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.3);
    const { node } = this;
    if (this.playing) node.stop(ctx.currentTime + 0.35);
    this.playing = false;
  }
}

/** Reloj para música que suena en otra app: no emite ni un sonido. */
export class ClockSource {
  constructor() {
    this.origin = performance.now() / 1000;
    this.external = true;
  }
  async play() {}
  time() {
    return performance.now() / 1000 - this.origin;
  }
  pause() {}
  stop() {}
}

export function clap(strong) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(strong ? 330 : 240, t);
  osc.frequency.exponentialRampToValueAtTime(90, t + 0.08);
  gain.gain.setValueAtTime(strong ? 0.28 : 0.18, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.11);
}

/** Tema propio sintetizado: el juego siempre tiene algo para tocar, incluso sin internet. */
export async function renderDemo() {
  const rate = 44100;
  const bpm = 108;
  const beat = 60 / bpm;
  const bars = 24;
  const off = new OfflineAudioContext(1, Math.ceil(rate * (bars * 4 * beat + 1.2)), rate);
  const master = off.createDynamicsCompressor();
  master.connect(off.destination);
  const noise = off.createBuffer(1, rate / 2, rate);
  noise.getChannelData(0).forEach((_, i, a) => (a[i] = Math.random() * 2 - 1));
  const env = (t, peak, len) => {
    const g = off.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    g.connect(master);
    return g;
  };
  const tone = (t, freq, len, peak, type, to) => {
    const o = off.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + len * 0.6);
    o.connect(env(t, peak, len));
    o.start(t);
    o.stop(t + len);
  };
  const hiss = (t, len, peak, freq) => {
    const s = off.createBufferSource();
    s.buffer = noise;
    const f = off.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = freq;
    s.connect(f).connect(env(t, peak, len));
    s.start(t, 0, len);
  };
  const midi = (n) => 440 * 2 ** ((n - 69) / 12);
  const roots = [45, 41, 48, 43];
  const riff = [0, null, 7, 12, null, 10, 7, null, 3, null, 7, 10, 12, null, 15, 12];
  for (let bar = 0; bar < bars; bar++) {
    const t0 = 0.1 + bar * 4 * beat;
    const root = roots[bar % 4];
    for (let b = 0; b < 4; b++) {
      tone(t0 + b * beat, 150, 0.24, 0.95, 'sine', 42);
      hiss(t0 + (b + 0.5) * beat, 0.05, 0.16, 7000);
      hiss(t0 + (b + 0.75) * beat, 0.16, b % 2 ? 0.38 : 0.2, 1800);
    }
    for (const s of [0, 1.5, 2, 3.5]) tone(t0 + s * beat, midi(root - 12 + (s === 3.5 ? 7 : 0)), beat * 0.6, 0.42, 'triangle');
    if (bar >= 4) {
      const minor = [45].includes(root) ? 3 : 4;
      for (const s of [0.5, 1.5, 2.5, 3.5]) for (const n of [12, 12 + minor, 19]) tone(t0 + s * beat, midi(root + n), 0.16, 0.07, 'sawtooth');
    }
    if (bar >= 8) riff.forEach((n, i) => n !== null && tone(t0 + (i * beat) / 4, midi(69 + n), 0.18, 0.1, 'square'));
  }
  return off.startRendering();
}
