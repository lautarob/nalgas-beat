import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeBeats, fitTaps, beatGrid } from '../js/beat.js';
import { buildChart, DIFFICULTIES, isFinger } from '../js/chart.js';
import { Engine } from '../js/engine.js';
import { Commentator, FINALS, PHRASES, PhraseBag } from '../js/phrases.js';
import { isPlayable } from '../js/search.js';

const RATE = 44100;
function drums(bpm, start, seconds) {
  const out = new Float32Array(RATE * seconds);
  const hit = (t, freq, decay, noise, gain) => {
    const s = Math.round(t * RATE);
    for (let i = 0; i < RATE * 0.2 && s + i < out.length; i++) {
      const e = Math.exp(-i / (RATE * decay)) * gain;
      out[s + i] += e * (noise ? Math.random() * 2 - 1 : Math.sin((2 * Math.PI * freq * i) / RATE));
    }
  };
  const p = 60 / bpm;
  for (let k = 0; start + k * p < seconds - 0.3; k++) {
    hit(start + k * p, 60, 0.07, false, 0.9);
    if (k % 2) hit(start + k * p, 0, 0.04, true, 0.4);
    hit(start + (k + 0.5) * p, 0, 0.01, true, 0.15);
  }
  return out;
}

for (const [bpm, start] of [[92, 0.3], [105, 0.71], [128, 0.2], [140, 0.5]]) {
  test(`detecta ${bpm} BPM y ubica los beats`, () => {
    const r = analyzeBeats(drums(bpm, start, 30), RATE);
    assert.ok(Math.abs(r.bpm - bpm) < 1, `bpm ${r.bpm}`);
    const p = 60 / bpm;
    const errors = r.beats.slice(2, -2).map((b) => {
      const x = (b - start) / p;
      return (x - Math.round(x)) * p;
    });
    const mean = errors.reduce((a, b) => a + b, 0) / errors.length;
    const worst = Math.max(...errors.map(Math.abs));
    assert.ok(worst < 0.03, `peor error ${worst.toFixed(3)} s, medio ${mean.toFixed(3)} s`);
  });
}

test('silencio y audio corto dan error claro', () => {
  assert.throws(() => analyzeBeats(new Float32Array(RATE * 10), RATE), /ritmo/);
  assert.throws(() => analyzeBeats(new Float32Array(RATE), RATE), /corto/);
});

test('los toques parejos dan tempo y fase', () => {
  const jitter = [0.01, -0.015, 0.02, 0, -0.01, 0.012, -0.02, 0.005];
  const fit = fitTaps(jitter.map((j, i) => 3 + i * 0.5 + j));
  assert.ok(Math.abs(fit.bpm - 120) < 1.5);
  assert.ok(Math.abs(fit.phase - 3) < 0.02);
  assert.equal(fitTaps([1, 2]), null);
});

test('un toque salteado no rompe el ajuste', () => {
  const fit = fitTaps([0, 0.5, 1, 2, 2.5, 3].map((t) => t + 1));
  assert.ok(Math.abs(fit.phase - 1) < 0.001);
});

test('solo se ofrecen canciones que se pueden reproducir', () => {
  const ok = { is_streamable: true, access: { stream: true }, is_stream_gated: false, duration: 200 };
  assert.ok(isPlayable(ok));
  for (const bad of [{ is_streamable: false }, { access: { stream: false } }, { is_stream_gated: true }, { is_unlisted: true }, { allowed_api_keys: ['x'] }, { duration: 3000 }]) {
    assert.ok(!isPlayable({ ...ok, ...bad }), JSON.stringify(bad));
  }
});

for (const difficulty of Object.keys(DIFFICULTIES)) {
  for (const bpm of [70, 100, 128, 174]) {
    test(`patrón ${difficulty} a ${bpm} BPM se puede tocar`, () => {
      const { notes, end } = buildChart(beatGrid(0.4, 60 / bpm, 0, 60), { difficulty, to: 58 });
      assert.ok(notes.length > 15);
      assert.ok(end <= 58);
      assert.deepEqual([...new Set(notes.map((n) => n.section))], [0, 1, 2, 3]);
      assert.ok(notes.some((n) => n.end > n.time));
      for (const lane of [0, 1]) {
        const own = notes.filter((n) => n.lane === lane);
        for (let i = 1; i < own.length; i++) assert.ok(own[i].time - own[i - 1].end > 0.15, 'notas pegadas en un carril');
      }
    });
  }
}

test('juicio: perfect, good, miss, combo y sostenidas', () => {
  const chart = {
    end: 5,
    notes: [
      { time: 1, end: 1, lane: 0 },
      { time: 2, end: 2, lane: 1 },
      { time: 3, end: 4, lane: 0 },
      { time: 5, end: 5, lane: 1 },
    ],
  };
  const events = [];
  const g = new Engine(chart, { onEvent: (e) => events.push(e.kind || e.type) });
  g.press(0, 1.02);
  g.release(0, 1.1);
  g.press(1, 2.1);
  g.release(1, 2.2);
  g.press(0, 3);
  g.update(4.01);
  g.update(5.3);
  assert.deepEqual(g.counts, { perfect: 2, good: 1, miss: 1 });
  assert.equal(g.maxCombo, 3);
  assert.equal(g.combo, 0);
  assert.ok(events.includes('held'));
  assert.ok(g.isOver(6.3));
});

test('modo entrenamiento juega solo y no falla', () => {
  const g = new Engine(buildChart(beatGrid(0, 0.5, 0, 40)), { auto: true });
  for (let t = 0; t < 42; t += 1 / 60) g.update(t);
  assert.equal(g.counts.miss, 0);
  assert.equal(g.accuracy, 1);
});

test('la corrección adaptativa absorbe un desfasaje constante', () => {
  const g = new Engine(buildChart(beatGrid(0, 0.6, 0, 60)), { adaptive: true });
  const input = g.notes.flatMap((n) => [
    { t: n.time + 0.08, run: (t) => g.press(n.lane, t) },
    { t: n.end + 0.11, run: (t) => g.release(n.lane, t) },
  ]);
  for (const { t, run } of input.sort((a, b) => a.t - b.t)) {
    g.update(t);
    run(t);
  }
  assert.ok(Math.abs(g.shift - 0.08) < 0.02, `shift ${g.shift}`);
  assert.equal(g.counts.miss, 0);
});

for (const difficulty of Object.keys(DIFFICULTIES)) {
  test(`culo y dedos en ${difficulty}: reparte las notas sin cambiar el ritmo`, () => {
    for (const bpm of [80, 105, 128, 174]) {
      const beats = beatGrid(0.4, 60 / bpm, 0, 90);
      const butt = buildChart(beats, { difficulty }).notes;
      const { notes } = buildChart(beats, { difficulty, fingers: true });
      assert.ok(butt.every((n) => !isFinger(n.lane)), 'solo culo no usa dedos');
      assert.deepEqual(notes.map((n) => [n.time, n.end, n.lane % 2]), butt.map((n) => [n.time, n.end, n.lane]));
      const share = notes.filter((n) => isFinger(n.lane)).length / notes.length;
      assert.ok(share > 0.2 && share < 0.65, `dedos ${share.toFixed(2)} a ${bpm}`);
      assert.ok(notes.every((n) => n.end === n.time || !isFinger(n.lane)), 'las sostenidas son de nalga');
      for (const section of [0, 1, 2, 3]) {
        const kinds = new Set(notes.filter((n) => n.section === section).map((n) => isFinger(n.lane)));
        assert.equal(kinds.size, 2, `el tramo ${section} mezcla nalgas y dedos`);
      }
    }
  });
}

test('más dificultad da más dedos', () => {
  const share = (difficulty) => {
    const { notes } = buildChart(beatGrid(0, 0.5, 0, 120), { difficulty, fingers: true });
    return notes.filter((n) => isFinger(n.lane)).length / notes.length;
  };
  assert.ok(share('facil') < share('dificil'));
});

test('entrenar con dedos: las nalgas van solas y solo puntúan los dedos', () => {
  const chart = { end: 3, notes: [{ time: 1, end: 1, lane: 0 }, { time: 2, end: 2, lane: 3 }, { time: 3, end: 3, lane: 2 }] };
  const g = new Engine(chart, { autoLanes: [0, 1] });
  g.press(0, 0.95);
  g.update(1.01);
  assert.equal(g.score, 0);
  assert.equal(g.notes[0].state, 'hit');
  g.press(3, 2);
  g.release(3, 2.1);
  g.update(3.5);
  assert.deepEqual(g.counts, { perfect: 1, good: 0, miss: 1 });
});

test('hay más de 40 frases, todas distintas y cortas', () => {
  const all = [...Object.values(PHRASES), ...Object.values(FINALS)].flat();
  assert.ok(Object.values(PHRASES).flat().length >= 40);
  assert.equal(new Set(all).size, all.length);
  for (const p of all) assert.ok(p.length <= 42, p);
});

test('las frases no se repiten seguidas y se agotan antes de volver', () => {
  const bag = new PhraseBag({ a: ['1', '2', '3'] });
  const said = Array.from({ length: 300 }, () => bag.next('a'));
  for (let i = 1; i < said.length; i++) assert.notEqual(said[i], said[i - 1]);
  assert.equal(new Set(said.slice(0, 3)).size, 3);
});

test('el relator reacciona a lo que pasa sin atropellarse', () => {
  const c = new Commentator(() => 0.99);
  const from = (kind, said) => assert.ok(PHRASES[kind].includes(said?.text), `${kind}: ${said?.text}`);
  const hit = { type: 'judge', kind: 'perfect', lane: 0 };
  from('perfect', c.react(hit, 1, false, 0));
  assert.equal(c.react(hit, 2, false, 1), null);
  from('combo', c.react(hit, 10, false, 2));
  from('comboLost', c.react({ type: 'judge', kind: 'miss', lane: 0 }, 0, false, 5));
  from('miss', c.react({ type: 'judge', kind: 'miss', lane: 0 }, 0, false, 9));
  from('drop', c.react({ type: 'drop', lane: 0 }, 0, false, 13));
  from('streak', c.react(hit, 50, false, 20));
});
