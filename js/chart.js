import { median } from './beat.js';

export const SECTIONS = [
  { title: 'CALENTAMIENTO', hint: 'Las dos a la vez' },
  { title: 'CACHETE Y CACHETE', hint: 'De a una' },
  { title: 'A TODO TEMBLOR', hint: 'Subí el ritmo' },
  { title: 'NALGAGEDÓN', hint: 'Dale con todo' },
];

/** Carriles: 0 y 1 son nalgas; 2 y 3, dedos. Los pares van a la mano izquierda. */
export const isFinger = (lane) => lane >= 2;

export const DIFFICULTIES = {
  facil: { label: 'Fácil', minGap: 0.62, offbeat: 0, approach: 2.1, fingers: 0.34, block: 4 },
  normal: { label: 'Normal', minGap: 0.38, offbeat: 0.25, approach: 1.7, fingers: 0.42, block: 3 },
  dificil: { label: 'Difícil', minGap: 0.3, offbeat: 0.6, approach: 1.35, fingers: 0.5, block: 2 },
};

function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Con el audio disponible, el compás arranca en el tiempo con ataques más fuertes.
function findDownbeat(beats, strengthAt) {
  if (!strengthAt) return 0;
  const sums = [0, 0, 0, 0];
  beats.forEach((b, i) => (sums[i % 4] += strengthAt(b)));
  return sums.indexOf(Math.max(...sums));
}

/**
 * Pasa parte de las notas a los dedos sin tocar los tiempos ni la mano: cada pulgar sigue
 * con una sola nota a la vez. Los contratiempos y los toques van a los dedos; las
 * sostenidas quedan siempre en las nalgas. Alterna por bloques, más cortos cuanto más difícil.
 */
function shareWithFingers(notes, { fingers, block }, mixedChords) {
  let credit = 0.5;
  let count = 0;
  let useFingers = false;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const partner = n.chord ? notes[i + 1] : null;
    if (partner) i++;
    if (n.end > n.time) continue;
    if (!n.offbeat && count++ % block === 0) {
      credit += fingers;
      useFingers = credit >= 1;
      if (useFingers) credit -= 1;
    }
    if (partner && mixedChords && n.section === 3) {
      const target = count % 2 ? n : partner;
      target.lane += 2;
    } else if (useFingers || n.offbeat) {
      n.lane += 2;
      if (partner) partner.lane += 2;
    }
  }
}

/**
 * Convierte beats en notas: { time, end, lane, section, chord, offbeat }.
 * end > time significa nota sostenida. Con fingers, suma los carriles de dedos.
 */
export function buildChart(allBeats, { difficulty = 'normal', strengthAt = null, from = 0, to = Infinity, seed = 7, fingers = false } = {}) {
  const cfg = DIFFICULTIES[difficulty];
  let beats = allBeats.filter((b) => b >= from && b <= to);
  if (beats.length < 4) return { notes: [], bounds: [0, 0, 0, 0], approach: cfg.approach, end: from };
  const beat = median(beats.slice(1).map((b, i) => b - beats[i]));
  const step = Math.max(1, 2 ** Math.ceil(Math.log2(cfg.minGap / beat)));
  beats = beats.slice(findDownbeat(beats, strengthAt));
  const random = seeded(seed);
  const first = beats[0];
  const last = beats[beats.length - 1];
  const bounds = SECTIONS.map((_, i) => first + ((last - first) * i) / SECTIONS.length);
  const notes = [];
  const busyUntil = [-1, -1];
  const guard = beat * 0.7;
  const add = (lane, time, section, holdTo = time, chord = false, offbeat = false) => {
    if (time < busyUntil[lane]) return false;
    notes.push({ time, end: holdTo, lane, section, chord, offbeat });
    busyUntil[lane] = holdTo > time ? holdTo + guard : time + 0.05;
    return true;
  };
  const both = (time, section, holdTo = time) => {
    if (time < busyUntil[0] || time < busyUntil[1]) return;
    add(0, time, section, holdTo, true);
    add(1, time, section, holdTo, true);
  };
  let lane = 0;
  const alternate = (time, section, holdTo, offbeat) => {
    if (add(lane, time, section, holdTo, false, offbeat) || add(1 - lane, time, section, holdTo, false, offbeat)) lane = 1 - notes[notes.length - 1].lane;
  };
  // Las sostenidas duran al menos 0,7 s para que se sientan distintas de un toque.
  const holdBeats = Math.max(1, Math.ceil(0.7 / beat));

  for (let i = 0; i < beats.length; i += step) {
    const t = beats[i];
    let section = bounds.length - 1;
    while (section > 0 && t < bounds[section] - 0.01) section--;
    const slot = Math.round(i / step);
    const bar = slot % 4;
    const phrase = slot % 8;
    const holdEnd = beats[i + holdBeats];
    if (section === 0) {
      if (phrase === 6 && holdEnd) both(t, 0, holdEnd);
      else if (bar % 2 === 0) both(t, 0);
    } else if (section === 1) {
      if (phrase === 7 && holdEnd) alternate(t, 1, holdEnd);
      else alternate(t, 1);
    } else {
      const wild = section === 3;
      if (phrase === 4 && holdEnd) alternate(t, section, holdEnd);
      else if (bar === 0 && (wild || random() < 0.4)) both(t, section);
      else alternate(t, section);
      const next = beats[i + 1];
      if (step === 1 && next && beat / 2 >= 0.17) {
        const half = (t + next) / 2;
        const accent = strengthAt ? strengthAt(half) > 1.2 : bar === 2;
        if (accent && random() < cfg.offbeat * (wild ? 1.4 : 1)) alternate(half, section, half, true);
      }
    }
  }
  notes.sort((a, b) => a.time - b.time || a.lane - b.lane);
  if (fingers) shareWithFingers(notes, cfg, difficulty === 'dificil');
  // La ficha izquierda de cada par sabe con cuál se une, para dibujar la barra.
  notes.forEach((n, i) => {
    if (n.chord && notes[i + 1]?.chord && notes[i + 1].time === n.time) n.link = notes[i + 1].lane;
  });
  const end = notes.reduce((m, n) => Math.max(m, n.end), first);
  return { notes, bounds, approach: cfg.approach, end };
}
