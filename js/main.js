import { analyzeBeats, beatGrid, fitTaps, median } from './beat.js';
import { buildChart, isFinger } from './chart.js';
import { Engine, grade } from './engine.js';
import { Commentator, finalPhrase } from './phrases.js';
import { Renderer } from './render.js';
import { BufferSource, ClockSource, clap, decodeSong, liveliestStart, releaseAudio, renderDemo, unlockAudio } from './audio.js';
import { LOCAL_TRACKS, downloadTrack, searchTracks } from './search.js';

const $ = (id) => document.getElementById(id);
const choice = (name) => document.querySelector(`input[name=${name}]:checked`).value;
const EXTERNAL_SECONDS = { short: 45, long: 100 };
const SHORT_SECONDS = 60;
const LEAD_IN = 2.4;
const TAPS_NEEDED = 12;

const renderer = new Renderer($('stage'));
let screen = 'home';
let song = null; // { track, audio?: {buffer, beats, bpm, strengthAt}, kind: audio | clock }
let source = null;
let round = null; // partida en curso
let job = 0; // descarta respuestas de pedidos viejos

// ---------- Pantallas ----------
function show(name) {
  screen = name;
  for (const el of document.querySelectorAll('.screen')) el.hidden = el.id !== name && !(name === 'paused' && el.id === 'play');
  if (name !== 'loading') $('toast').hidden = true;
}

let toastTimer;
function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => ($('toast').hidden = true), 6000);
}

let cancelLoading = () => {};
async function withLoading(text, back, task) {
  const id = ++job;
  const abort = new AbortController();
  cancelLoading = () => {
    job++;
    abort.abort();
    show(back);
  };
  $('loading-text').textContent = text;
  show('loading');
  try {
    return { value: await task(abort.signal), current: id === job };
  } catch (error) {
    if (id === job) {
      show(back);
      toast(error instanceof TypeError ? 'No hay conexión. Probá de nuevo.' : error.message);
    }
    return { current: false };
  }
}

$('cancel').addEventListener('click', () => cancelLoading());

document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-go]');
  if (!target) return;
  job++;
  stopRound();
  if (target.dataset.go === 'search') openSearch();
  else show(target.dataset.go);
});

// ---------- Elegir canción ----------
function openSearch() {
  show('search');
  if (!$('results').childElementCount) runSearch('');
}

let searchId = 0;
async function runSearch(query) {
  const id = ++searchId;
  const status = $('search-status');
  status.textContent = 'Buscando...';
  $('results').replaceChildren();
  let tracks;
  let message;
  try {
    tracks = await searchTracks(query);
    message = query ? '' : 'Lo más escuchado del mes en Audius';
    if (!tracks.length) {
      tracks = LOCAL_TRACKS;
      message = 'No encontré nada con ese nombre. Audius tiene artistas independientes: probá con un género, o con una de estas.';
    }
  } catch (error) {
    tracks = LOCAL_TRACKS;
    message = error.message;
  }
  if (id !== searchId) return;
  status.textContent = message;
  $('results').append(...tracks.map(resultRow));
}

// Algunas portadas de Audius no cargan: en ese caso va el ícono del juego.
function setCover(img, src) {
  img.onerror = () => {
    img.onerror = null;
    img.src = 'icon.svg';
  };
  img.src = src || 'icon.svg';
}

function resultRow(track) {
  const li = document.createElement('li');
  const button = document.createElement('button');
  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  setCover(img, track.cover);
  const text = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = track.title;
  const artist = document.createElement('span');
  artist.textContent = track.artist;
  text.append(title, artist);
  button.append(img, text);
  button.addEventListener('click', () => pickTrack(track));
  li.append(button);
  return li;
}

$('search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const query = $('query').value.trim();
  $('query').blur();
  runSearch(query);
});

async function pickTrack(track) {
  unlockAudio();
  const { value, current } = await withLoading('Bajando la canción...', 'search', async (signal) => {
    const data = await downloadTrack(track, (p) => ($('loading-text').textContent = `Bajando la canción... ${Math.round(p * 100)}%`), signal);
    if (!signal.aborted) $('loading-text').textContent = 'Buscando el ritmo...';
    return decodeSong(data);
  });
  if (current) ready({ kind: 'audio', track, audio: value, back: 'search' });
}

$('file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 60e6) return toast('Ese archivo es muy grande. Probá con uno de menos de 60 MB.');
  unlockAudio();
  const { value, current } = await withLoading('Buscando el ritmo...', 'home', async () => decodeSong(await file.arrayBuffer()));
  const title = file.name.replace(/\.[^.]+$/, '');
  if (current) ready({ kind: 'audio', track: { id: `file:${title}`, title, artist: 'Tu archivo' }, audio: value, back: 'home' });
});

let demoSong = null;
$('demo').addEventListener('click', async () => {
  unlockAudio();
  const { current } = await withLoading('Armando el tema...', 'home', async () => {
    if (demoSong) return;
    const buffer = await renderDemo();
    demoSong = { buffer, ...analyzeBeats(buffer.getChannelData(0), buffer.sampleRate) };
  });
  if (current) ready({ kind: 'audio', track: { id: 'demo', title: 'Perreo del Carpincho', artist: 'Tema del juego' }, audio: demoSong, back: 'home' });
});

$('external-start').addEventListener('click', () => {
  ready({ kind: 'clock', track: { id: 'external', title: 'Tu música', artist: 'Suena en otra app' }, back: 'external' });
});

// ---------- Antes de jugar ----------
function ready(next) {
  song = next;
  const { track } = song;
  $('song-title').textContent = track.title;
  $('song-artist').textContent = track.artist;
  const bpm = song.audio?.bpm;
  $('song-bpm').textContent = bpm ? `${Math.round(bpm)} BPM` : 'El pulso lo marcás vos';
  setCover($('song-cover'), track.cover);
  $('song-credit').hidden = !track.page;
  if (track.page) {
    $('song-credit').href = track.page;
    $('song-credit').textContent = `Escuchar en ${track.source}`;
  }
  $('sync-row').hidden = song.kind !== 'audio';
  show('ready');
}

$('ready-back').addEventListener('click', () => show(song.back));

function updateModeNote() {
  const fingers = choice('body') === 'fingers';
  $('mode-note').textContent = {
    play: fingers
      ? 'Al medio van las nalgas (redondas) y a los costados los dedos (cuadradas). Tocá la columna de cada ficha.'
      : 'Tocá el lado que corresponde cuando la ficha llega al aro. Si es larga, mantené.',
    train: fingers
      ? 'Apretá tus propios glúteos con las fichas redondas, que van solas, y tocá con el dedo las cuadradas.'
      : 'Dejá el celular apoyado y apretá tus propios glúteos cuando caiga cada ficha.',
  }[choice('mode')];
}
for (const group of ['mode', 'body']) $(group).addEventListener('change', updateModeNote);
updateModeNote();

const sync = $('sync');
sync.value = localStorage.getItem('nb:sync') || 0;
const showSync = () => ($('sync-value').textContent = `${sync.value > 0 ? '+' : ''}${sync.value} ms`);
showSync();
sync.addEventListener('input', () => {
  showSync();
  localStorage.setItem('nb:sync', sync.value);
});

$('start').addEventListener('click', () => {
  if (choice('body') === 'butt') return start();
  show('warning');
  $('warning-ok').focus();
});
$('warning-ok').addEventListener('click', start);
$('warning-back').addEventListener('click', () => show('ready'));

async function start() {
  stopRound();
  if (song.kind === 'audio') return startAudio();
  releaseAudio();
  source = new ClockSource();
  calibrate();
}

async function startAudio() {
  const { audio } = song;
  const { duration } = audio.buffer;
  // "Corta" juega el minuto con más ritmo, no el comienzo, que suele ser una intro.
  const from = choice('length') === 'short' && duration > SHORT_SECONDS ? liveliestStart(audio, SHORT_SECONDS) : 0;
  const to = from ? from + SHORT_SECONDS : choice('length') === 'short' ? Math.min(duration, SHORT_SECONDS) : duration;
  const chart = buildChart(audio.beats, {
    difficulty: choice('difficulty'),
    strengthAt: audio.strengthAt,
    from: from + 0.05,
    to: to - 0.5,
    seed: hash(song.track.id),
    fingers: choice('body') === 'fingers',
  });
  source = new BufferSource(audio.buffer, from - LEAD_IN);
  await source.play();
  begin(chart, audio.beats, -Number(sync.value) / 1000);
}

function hash(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
}

// ---------- Marcar el pulso (música que no podemos analizar) ----------
let taps = [];
function calibrate() {
  taps = [];
  paintTaps();
  $('calibrate-note').textContent = 'Seguí el golpe principal con toques parejos.';
  show('calibrate');
}
const paintTaps = () => ($('tap-count').textContent = TAPS_NEEDED - taps.length);

$('calibrate').addEventListener('pointerdown', (e) => {
  if (e.target.closest('.back') || !source) return;
  e.preventDefault();
  const t = eventTime(e);
  if (taps.length && t - taps.at(-1) > 2) taps = []; // se cortó: arranca de nuevo
  if (taps.length && t - taps.at(-1) < 0.15) return;
  taps.push(t);
  paintTaps();
  $('tap-count').classList.remove('hit');
  void $('tap-count').offsetWidth;
  $('tap-count').classList.add('hit');
  if (taps.length < TAPS_NEEDED) return;
  const fit = fitTaps(taps);
  if (!fit || fit.error > 0.09) {
    taps = [];
    paintTaps();
    $('calibrate-note').textContent = 'Salió desparejo. Probá otra vez, siguiendo el bombo.';
    return;
  }
  const from = source.time() + 2.6;
  const to = from + EXTERNAL_SECONDS[choice('length')];
  const beats = beatGrid(fit.phase, fit.period, from, to);
  const chart = buildChart(beats, { difficulty: choice('difficulty'), from, to, seed: hash(song.track.id), fingers: choice('body') === 'fingers' });
  begin(chart, beats, 0);
});

$('calibrate-back').addEventListener('click', () => {
  stopRound();
  show('ready');
});

// ---------- Partida ----------
function begin(chart, beats, shift) {
  const fingers = choice('body') === 'fingers';
  const train = choice('mode') === 'train';
  // Entrenar con dedos es mixto: las nalgas las ponés vos y los dedos se juzgan.
  const auto = train && !fingers;
  const game = new Engine(chart, { auto, autoLanes: train ? [0, 1] : [], adaptive: song.kind !== 'audio', onEvent: onGameEvent });
  game.shift = shift;
  round = { game, chart, beats, fingers, train, comments: new Commentator(), start: source.time(), period: median(beats.slice(1).map((b, i) => b - beats[i])), paused: false, last: performance.now(), beatIndex: 0 };
  renderer.reset(fingers);
  renderer.resize();
  $('coach').classList.remove('gone');
  $('coach').hidden = auto;
  $('coach').innerText = fingers
    ? train
      ? 'Redondas: apretá la cola de verdad\nCuadradas: tocá con el dedo'
      : 'Al medio: nalgas\nA los costados: dedos'
    : 'Mitad izquierda: cachete izquierdo\nMitad derecha: cachete derecho';
  show('play');
  keepAwake();
}

function onGameEvent(e) {
  renderer.event(e);
  const phrase = round.comments.react(e, round.game.combo, isFinger(e.lane), source.time());
  if (phrase) renderer.say(phrase);
  if (e.type === 'judge' && e.kind !== 'miss') {
    if (song.kind === 'audio') clap(e.kind === 'perfect');
    navigator.vibrate?.(e.kind === 'perfect' ? 22 : 12);
  } else if (e.type === 'judge' || e.type === 'drop') navigator.vibrate?.([30, 30, 30]);
}

function stopRound() {
  round = null;
  source?.stop();
  source = null;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}

let wakeLock = null;
async function keepAwake() {
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch {
    wakeLock = null; // ahorro de batería: se juega igual
  }
}

// Convierte el instante real del toque (no el de proceso) a tiempo de canción.
function eventTime(e) {
  const lag = Math.max(0, Math.min(0.1, (performance.now() - e.timeStamp) / 1000));
  return source.time() - lag;
}

const pointers = new Map();
const playZone = $('play');
// Con dedos la pantalla se parte en cuatro columnas, en el mismo orden que la pista.
const laneAt = (x) => {
  const at = x / innerWidth;
  return round.fingers ? [2, 0, 1, 3][Math.min(3, Math.max(0, Math.floor(at * 4)))] : Number(at >= 0.5);
};
const held = (lane) => [...pointers.values()].includes(lane);

playZone.addEventListener('pointerdown', (e) => {
  if (e.target.closest('#pause') || !round || round.paused) return;
  e.preventDefault();
  const lane = laneAt(e.clientX);
  pointers.set(e.pointerId, lane);
  round.game.press(lane, eventTime(e));
  $('coach').classList.add('gone');
});
for (const type of ['pointerup', 'pointercancel']) {
  addEventListener(type, (e) => {
    const lane = pointers.get(e.pointerId);
    if (lane === undefined) return;
    pointers.delete(e.pointerId);
    if (round && !round.paused && !held(lane)) round.game.release(lane, eventTime(e));
  });
}
playZone.addEventListener('contextmenu', (e) => e.preventDefault());
// Safari de iPhone ignora touch-action en algunos gestos: se frena el scroll y el zoom a mano.
playZone.addEventListener('touchstart', (e) => e.target.closest('#pause') || e.preventDefault(), { passive: false });

const KEYS = { ArrowLeft: 0, KeyF: 0, ArrowRight: 1, KeyJ: 1, KeyD: 2, KeyK: 3 };
addEventListener('keydown', (e) => {
  if (screen === 'play' && e.code === 'Escape') return pause();
  if (screen !== 'play' || e.repeat || !(e.code in KEYS)) return;
  e.preventDefault();
  round?.game.press(KEYS[e.code], eventTime(e));
});
addEventListener('keyup', (e) => {
  if (screen === 'play' && e.code in KEYS) round?.game.release(KEYS[e.code], eventTime(e));
});

function pause() {
  if (screen !== 'play' || !round) return;
  round.paused = true;
  source.pause();
  pointers.clear();
  // Si la música suena en otra app no se puede frenar: hay que volver a marcar el pulso.
  $('resume').textContent = song.kind === 'clock' ? 'Volver a marcar el pulso' : 'Seguir';
  show('paused');
}
$('pause').addEventListener('click', pause);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  if (screen === 'play') pause();
});

$('resume').addEventListener('click', async () => {
  if (song.kind === 'clock') {
    round = null;
    return calibrate();
  }
  try {
    await source.play();
  } catch (error) {
    return toast(error.message);
  }
  if (!round) return;
  round.game.releaseAll();
  round.game.holding.fill(null);
  for (const n of round.game.notes) if (n.state === 'holding') n.state = 'hit';
  round.paused = false;
  round.last = performance.now();
  show('play');
  keepAwake();
});
$('restart').addEventListener('click', start);
$('again').addEventListener('click', start);
$('quit').addEventListener('click', () => {
  stopRound();
  show('ready');
});

function finish() {
  const { game, fingers, train } = round;
  stopRound();
  const letter = grade(game.accuracy);
  $('grade').textContent = game.auto ? '10' : letter;
  $('grade-text').textContent = game.auto ? finalPhrase('train') : finalPhrase(letter);
  $('final-score').textContent = game.auto ? `${game.notes.length} apretadas` : `${game.score.toLocaleString('es-AR')} puntos`;
  const key = `nb:best:${song.track.id}:${choice('difficulty')}${fingers ? (train ? ':dedos-entrenar' : ':dedos') : ''}`;
  const best = Number(localStorage.getItem(key) || 0);
  $('best').hidden = game.auto || song.kind === 'clock';
  $('best').textContent = game.score > best ? '¡Récord nuevo!' : `Tu récord: ${best.toLocaleString('es-AR')}`;
  if (!game.auto && song.kind !== 'clock' && game.score > best) localStorage.setItem(key, game.score);
  const stats = { Precisión: `${Math.round(game.accuracy * 100)}%`, 'Combo máximo': game.maxCombo, Perfectos: game.counts.perfect, Errados: game.counts.miss };
  $('stats').hidden = game.auto;
  $('stats').replaceChildren(
    ...Object.entries(stats).map(([k, v]) => {
      const box = document.createElement('div');
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = k;
      dd.textContent = v;
      box.append(dt, dd);
      return box;
    }),
  );
  $('share').onclick = async () => {
    const text = game.auto ? 'Entrené los glúteos con Nalgas Beat. Te toca.' : `Hice ${game.score.toLocaleString('es-AR')} puntos con "${song.track.title}" en Nalgas Beat. A ver si me ganás.`;
    const url = new URL('.', location.href).href;
    try {
      if (navigator.share) await navigator.share({ title: 'Nalgas Beat', text, url });
      else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        toast('Copiado. Pegalo donde quieras.');
      }
    } catch (error) {
      if (error.name !== 'AbortError') toast('No se pudo compartir.');
    }
  };
  show('over');
}

// ---------- Dibujo ----------
const mascot = new Renderer($('mascot'));
const safeTop = () => parseFloat(getComputedStyle($('play')).paddingTop) - 16 || 0;

function frame(now) {
  requestAnimationFrame(frame);
  if (screen === 'home' && $('mascot').clientHeight) {
    const m = mascot;
    if (m.canvas.clientWidth !== m.w || m.canvas.clientHeight !== m.h) m.resize();
    const beat = (now / 1000) * (108 / 60);
    const pulse = m.calm ? 0 : Math.max(0, 1 - (beat % 1) * 3);
    const side = Math.floor(beat) % 2;
    m.squeeze = m.squeeze.map((s, i) => s + ((!m.calm && i === side && beat % 1 < 0.45 ? 1 : 0) - s) * 0.35);
    m.c.clearRect(0, 0, m.w, m.h);
    m.capybara(m.w / 2, m.h - 4, m.h / 86, m.calm ? 0 : now / 1000, pulse, m.squeeze);
  }
  if (!round || round.paused) return;
  const { game, chart, beats, period } = round;
  const dt = Math.min(0.05, (now - round.last) / 1000);
  round.last = now;
  const time = source.time();
  game.update(time);
  while (round.beatIndex < beats.length - 1 && beats[round.beatIndex + 1] + game.shift <= time) round.beatIndex++;
  const since = time - (beats[round.beatIndex] + game.shift);
  const until = (game.noteTime(game.notes[0]) - time) / period;
  renderer.draw(game, time, dt, {
    bounds: chart.bounds,
    approach: chart.approach,
    beats: beats.slice(round.beatIndex, round.beatIndex + 16),
    beatPulse: since >= 0 ? Math.max(0, 1 - since / (period * 0.4)) : 0,
    start: round.start,
    countdown: until > 0 && until <= 3 ? String(Math.ceil(until)) : '',
    safeTop: round.safeTop ??= safeTop(),
  });
  if (time > round.start + 7) $('coach').classList.add('gone');
  if (game.isOver(time)) finish();
}
requestAnimationFrame(frame);
