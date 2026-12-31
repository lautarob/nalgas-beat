// Reglas del juego: juicio de toques, puntaje y combo. No dibuja ni suena.
export const PERFECT = 0.065;
export const GOOD = 0.14;

export class Engine {
  constructor(chart, { auto = false, autoLanes = [], adaptive = false, onEvent = () => {} } = {}) {
    this.notes = chart.notes.map((n) => ({ ...n, state: 'pending' }));
    this.end = chart.end;
    this.auto = auto;
    // Carriles que se tocan solos: todos al entrenar, o solo las nalgas en el modo mixto.
    this.autoLanes = auto ? [0, 1, 2, 3] : autoLanes;
    this.adaptive = adaptive;
    this.onEvent = onEvent;
    this.shift = 0; // corrección fina aprendida de los toques (música de otra app)
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.counts = { perfect: 0, good: 0, miss: 0 };
    this.holding = [null, null, null, null];
    this.pressed = [false, false, false, false];
  }

  get multiplier() {
    return Math.min(4, 1 + Math.floor(this.combo / 10));
  }

  get accuracy() {
    const total = this.counts.perfect + this.counts.good + this.counts.miss;
    return total ? (this.counts.perfect + this.counts.good * 0.6) / total : 0;
  }

  noteTime(note) {
    return note.time + this.shift;
  }

  noteEnd(note) {
    return note.end + this.shift;
  }

  // Lo que juega solo no suma puntos, salvo en el entrenamiento completo.
  #counts(note) {
    return this.auto || !this.autoLanes.includes(note.lane);
  }

  #judge(kind, note) {
    const event = { type: 'judge', kind, lane: note.lane, hold: note.end > note.time };
    if (!this.#counts(note)) return this.onEvent({ ...event, auto: true });
    this.counts[kind]++;
    if (kind === 'miss') this.combo = 0;
    else {
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.score += (kind === 'perfect' ? 100 : 60) * this.multiplier;
    }
    this.onEvent(event);
  }

  press(lane, time) {
    if (this.autoLanes.includes(lane)) return;
    this.pressed[lane] = true;
    let best = null;
    for (const n of this.notes) {
      const d = this.noteTime(n) - time;
      if (d > GOOD) break;
      if (n.lane !== lane || n.state !== 'pending' || d < -GOOD) continue;
      if (!best || Math.abs(d) < Math.abs(this.noteTime(best) - time)) best = n;
    }
    if (!best) {
      this.onEvent({ type: 'empty', lane });
      return;
    }
    const error = time - this.noteTime(best);
    if (this.adaptive) this.shift = Math.max(-0.35, Math.min(0.35, this.shift + error * 0.12));
    this.#start(best, Math.abs(error) <= PERFECT ? 'perfect' : 'good');
  }

  #start(note, kind) {
    const hold = note.end > note.time;
    note.state = hold ? 'holding' : 'hit';
    if (hold) {
      this.holding[note.lane] = note;
      note.scoredTo = note.time;
    }
    this.#judge(kind, note);
  }

  release(lane, time) {
    this.pressed[lane] = false;
    const note = this.holding[lane];
    if (!note || this.autoLanes.includes(lane)) return;
    if (time >= this.noteEnd(note) - 0.18) this.#finish(note);
    else {
      note.state = 'broken';
      this.holding[lane] = null;
      this.combo = 0;
      this.onEvent({ type: 'drop', lane });
    }
  }

  #finish(note) {
    note.state = 'hit';
    this.holding[note.lane] = null;
    const counts = this.#counts(note);
    if (counts) this.score += 50 * this.multiplier;
    this.onEvent({ type: 'held', lane: note.lane, auto: !counts });
  }

  update(time) {
    for (const n of this.notes) {
      if (this.noteTime(n) > time) break;
      if (n.state !== 'pending') continue;
      if (this.autoLanes.includes(n.lane)) this.#start(n, 'perfect');
      else if (time - this.noteTime(n) > GOOD) {
        n.state = 'missed';
        this.#judge('miss', n);
      }
    }
    for (const note of this.holding) {
      if (!note) continue;
      const t = Math.min(time, this.noteEnd(note)) - this.shift;
      const ticks = Math.floor((t - note.scoredTo) / 0.1);
      if (ticks > 0) {
        note.scoredTo += ticks * 0.1;
        if (this.#counts(note)) this.score += ticks * 5 * this.multiplier;
      }
      if (time >= this.noteEnd(note)) this.#finish(note);
    }
  }

  releaseAll() {
    this.pressed = [false, false, false, false];
  }

  isOver(time) {
    return time > this.end + this.shift + 1.2;
  }
}

export function grade(accuracy) {
  if (accuracy >= 0.95) return 'S';
  if (accuracy >= 0.85) return 'A';
  if (accuracy >= 0.7) return 'B';
  if (accuracy >= 0.5) return 'C';
  return 'D';
}
