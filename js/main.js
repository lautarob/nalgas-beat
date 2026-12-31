import { analyzeBeats, beatGrid, fitTaps, median } from './beat.js';
import { buildChart } from './chart.js';
import { Engine, grade } from './engine.js';
import { Renderer } from './render.js';
import { BufferSource, ClockSource, clap, decodeSong, extendSong, releaseAudio, renderDemo, unlockAudio } from './audio.js';
import { downloadPreview, searchTracks } from './search.js';
import * as spotify from './spotify.js';

const $ = (id) => document.getElementById(id);
const choice = (name) => document.querySelector(`input[name=${name}]:checked`).value;
const EXTERNAL_SECONDS = { short: 45, long: 100 };

const renderer = new Renderer($('stage'));
let screen = 'home';
let song = null; // { track, audio?: {buffer, beats, bpm, strengthAt}, kind: audio | clock | spotify }
let source = null;
let round = null; // partida en curso
let searchMode = 'free';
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

async function withLoading(text, back, task) {
  const id = ++job;
  $('loading-text').textContent = text;
  show('loading');
  try {
    return { value: await task(), current: id === job };
  } catch (error) {
    if (id === job) {
      show(back);
      toast(error instanceof TypeError ? 'No hay conexión. Probá de nuevo.' : error.message);
    }
    return { current: false };
  }
}

document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-go]');
  if (!target) return;
  job++;
  stopRound();
  if (target.dataset.go === 'search') openSearch('free');
  else show(target.dataset.go);
});

// ---------- Elegir canción ----------
function openSearch(mode) {
  searchMode = mode;
  $('search-title').textContent = mode === 'spotify' ? 'Buscar en Spotify' : 'Elegí una canción';
  $('results').replaceChildren();
  $('query').value = '';
  show('search');
  if (mode === 'free') runSearch('');
  else $('search-status').textContent = 'Escribí un tema o artista.';
}

let searchId = 0;
async function runSearch(query) {
  const id = ++searchId;
  const status = $('search-status');
  status.textContent = 'Buscando...';
  $('results').replaceChildren();
  try {
    const tracks = await (searchMode === 'spotify' ? spotify.searchSpotify(query) : searchTracks(query));
    if (id !== searchId) return;
    status.textContent = tracks.length ? (query ? '' : 'Lo más escuchado ahora') : 'No encontré nada con ese nombre.';
    $('results').append(...tracks.map(resultRow));
  } catch (error) {
    if (id === searchId) status.textContent = error instanceof TypeError ? 'No hay conexión. Probá de nuevo.' : error.message;
  }
}

function resultRow(track) {
  const li = document.createElement('li');
  const button = document.createElement('button');
  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  if (track.cover) img.src = track.cover;
  const text = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = track.title;
  const artist = document.createElement('span');
  artist.textContent = track.artist;
  text.append(title, artist);
  button.append(img, text);
  button.addEventListener('click', () => (track.spotifyId ? pickSpotify(track) : pickFree(track)));
  li.append(button);
  return li;
}

$('search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const query = $('query').value.trim();
  $('query').blur();
  if (query || searchMode === 'free') runSearch(query);
});

async function pickFree(track) {
  unlockAudio();
  const { value, current } = await withLoading('Buscando el ritmo...', 'search', async () => decodeSong(await downloadPreview(track)));
  if (current) ready({ kind: 'audio', track, audio: value, back: 'search', loop: true });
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

async function pickSpotify(track) {
  const { value, current } = await withLoading('Buscando el tempo...', 'search', () => spotify.lookupBpm(track));
  if (current) ready({ kind: 'spotify', track, bpm: value, back: 'search' });
}

// ---------- Antes de jugar ----------
function ready(next) {
  song = next;
  const { track } = song;
  $('song-title').textContent = track.title;
  $('song-artist').textContent = track.artist;
  const bpm = song.audio?.bpm || song.bpm;
  $('song-bpm').textContent = bpm ? `${Math.round(bpm)} BPM` : 'El pulso lo marcás vos';
  $('song-cover').hidden = !track.cover;
  if (track.cover) $('song-cover').src = track.cover;
  $('where').hidden = song.kind !== 'spotify';
  $('sync-row').hidden = song.kind !== 'audio';
  show('ready');
}

$('ready-back').addEventListener('click', () => show(song.back));

function updateModeNote() {
  $('mode-note').textContent =
    choice('mode') === 'train'
      ? 'Dejá el celular apoyado y apretá tus propios glúteos cuando caiga cada ficha.'
      : 'Tocá el lado que corresponde cuando la ficha llega al aro. Si es larga, mantené.';
}
$('mode').addEventListener('change', updateModeNote);
updateModeNote();

const sync = $('sync');
sync.value = localStorage.getItem('nb:sync') || 0;
const showSync = () => ($('sync-value').textContent = `${sync.value > 0 ? '+' : ''}${sync.value} ms`);
showSync();
sync.addEventListener('input', () => {
  showSync();
  localStorage.setItem('nb:sync', sync.value);
});

$('start').addEventListener('click', start);

async function start() {
  stopRound();
  if (song.kind === 'audio') return startAudio();
  releaseAudio();
  if (song.kind === 'clock') {
    source = new ClockSource();
    return calibrate();
  }
  source = new spotify.SpotifySource(song.track, choice('where'));
  const { current } = await withLoading('Arrancando Spotify...', 'ready', () => source.play());
  if (current) calibrate();
}

async function startAudio() {
  let audio = song.audio;
  const long = choice('length') === 'long';
  if (long && song.loop) audio = song.extended ??= extendSong(song.audio);
  const { duration } = audio.buffer;
  const limit = long ? duration : Math.min(duration, song.loop ? 30 : 60);
  const chart = buildChart(audio.beats, {
    difficulty: choice('difficulty'),
    strengthAt: audio.strengthAt,
    from: 0.05,
    to: limit - 0.5,
    seed: hash(song.track.id),
  });
  source = new BufferSource(audio.buffer);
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
  $('calibrate-note').textContent = song.bpm
    ? 'Con 8 toques seguidos alcanza: ya sé el tempo, falta saber dónde cae.'
    : 'Seguí el golpe principal con toques parejos.';
  show('calibrate');
}
const tapsNeeded = () => (song.bpm ? 8 : 12);
const paintTaps = () => ($('tap-count').textContent = tapsNeeded() - taps.length);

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
  if (taps.length < tapsNeeded()) return;
  const fit = fitTaps(taps, song.bpm);
  if (!fit || fit.error > 0.09) {
    taps = [];
    paintTaps();
    $('calibrate-note').textContent = 'Salió desparejo. Probá otra vez, siguiendo el bombo.';
    return;
  }
  const from = source.time() + 2.6;
  const maxEnd = song.track.duration ? song.track.duration - 2 : Infinity;
  const to = Math.min(maxEnd, from + EXTERNAL_SECONDS[choice('length')]);
  const beats = beatGrid(fit.phase, fit.period, from, to);
  const chart = buildChart(beats, { difficulty: choice('difficulty'), from, to, seed: hash(song.track.id) });
  if (!chart.notes.length) {
    source.stop();
    show('ready');
    return toast('Queda muy poco de la canción. Empezala de nuevo.');
  }
  begin(chart, beats, 0);
});

$('calibrate-back').addEventListener('click', () => {
  stopRound();
  show('ready');
});

// ---------- Partida ----------
function begin(chart, beats, shift) {
  const auto = choice('mode') === 'train';
  const game = new Engine(chart, { auto, adaptive: song.kind !== 'audio', onEvent: onGameEvent });
  game.shift = shift;
  round = { game, chart, beats, start: source.time(), period: median(beats.slice(1).map((b, i) => b - beats[i])), paused: false, last: performance.now(), beatIndex: 0 };
  renderer.reset();
  renderer.resize();
  $('coach').classList.remove('gone');
  $('coach').hidden = auto;
  show('play');
  keepAwake();
}

function onGameEvent(e) {
  renderer.event(e);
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
const held = (lane) => [...pointers.values()].includes(lane);

playZone.addEventListener('pointerdown', (e) => {
  if (e.target.closest('#pause') || !round || round.paused) return;
  e.preventDefault();
  const lane = e.clientX < innerWidth / 2 ? 0 : 1;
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

const KEYS = { ArrowLeft: 0, KeyF: 0, ArrowRight: 1, KeyJ: 1 };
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
  round.game.holding = [null, null];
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
  const { game } = round;
  stopRound();
  const result = grade(game.accuracy);
  $('grade').textContent = game.auto ? '10' : result.letter;
  $('grade-text').textContent = game.auto ? 'Entrenamiento cumplido' : result.text;
  $('final-score').textContent = game.auto ? `${game.notes.length} apretadas` : `${game.score.toLocaleString('es-AR')} puntos`;
  const key = `nb:best:${song.track.id}:${choice('difficulty')}`;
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
    const url = spotify.redirectUri();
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

// ---------- Spotify (aparece solo si hay Client ID) ----------
function paintSpotify() {
  $('spotify-home').hidden = !spotify.clientId();
  $('spotify-home').textContent = spotify.isLoggedIn() ? 'Buscar en Spotify' : 'Conectar Spotify';
}
$('spotify-home').addEventListener('click', () => {
  if (spotify.isLoggedIn()) openSearch('spotify');
  else spotify.login().catch((e) => toast(e.message));
});
$('where').addEventListener('change', () => choice('where') === 'web' && spotify.preloadSdk());
paintSpotify();
if (spotify.clientId()) {
  spotify
    .handleRedirect()
    .then((back) => {
      paintSpotify();
      if (back) openSearch('spotify');
    })
    .catch((e) => toast(e.message));
}
