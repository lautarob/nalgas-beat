// Spotify con PKCE, sin backend. Reproduce con el Web Playback SDK (en esta página) o
// con Spotify Connect (la app oficial del celular). Las dos opciones piden Premium.
import { CONFIG } from './config.js';

const SCOPES = 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state';
const TOKEN_KEY = 'nb:spotify-token';
const PENDING_KEY = 'nb:spotify-pkce';

export const clientId = () => CONFIG.SPOTIFY_CLIENT_ID.trim();
export const redirectUri = () => new URL('.', location.href).href.split(/[?#]/)[0];
const readToken = () => JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
export const isLoggedIn = () => Boolean(clientId() && readToken());
export const logout = () => localStorage.removeItem(TOKEN_KEY);

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const randomString = () => base64url(crypto.getRandomValues(new Uint8Array(48)));

export async function login() {
  const verifier = randomString();
  const state = randomString();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  localStorage.setItem(PENDING_KEY, JSON.stringify({ verifier, state }));
  location.assign(
    `https://accounts.spotify.com/authorize?${new URLSearchParams({
      client_id: clientId(),
      response_type: 'code',
      redirect_uri: redirectUri(),
      scope: SCOPES,
      state,
      code_challenge_method: 'S256',
      code_challenge: base64url(new Uint8Array(digest)),
    })}`,
  );
}

async function requestToken(params) {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: clientId(), ...params }),
  });
  if (!res.ok) {
    if (res.status === 400) logout();
    throw new Error('Spotify rechazó el ingreso. Volvé a conectar la cuenta.');
  }
  const data = await res.json();
  localStorage.setItem(
    TOKEN_KEY,
    JSON.stringify({
      access: data.access_token,
      refresh: data.refresh_token || params.refresh_token,
      expires: Date.now() + (data.expires_in - 60) * 1000,
    }),
  );
}

/** Termina el login si la página volvió de Spotify. Devuelve true si había un regreso. */
export async function handleRedirect() {
  const params = new URLSearchParams(location.search);
  if (!params.has('code') && !params.has('error')) return false;
  history.replaceState(null, '', redirectUri());
  const pending = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
  localStorage.removeItem(PENDING_KEY);
  if (params.has('error')) throw new Error('No se conectó Spotify: cancelaste el permiso.');
  if (!pending || pending.state !== params.get('state')) throw new Error('El ingreso a Spotify venció. Probá otra vez.');
  await requestToken({
    grant_type: 'authorization_code',
    code: params.get('code'),
    redirect_uri: redirectUri(),
    code_verifier: pending.verifier,
  });
  return true;
}

let refreshing = null;
async function accessToken() {
  const token = readToken();
  if (!token) throw new Error('Conectá Spotify de nuevo.');
  if (Date.now() < token.expires) return token.access;
  refreshing ??= requestToken({ grant_type: 'refresh_token', refresh_token: token.refresh }).finally(() => (refreshing = null));
  await refreshing;
  return readToken().access;
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${await accessToken()}`, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  if (res.ok) return res.status === 204 ? null : res.json().catch(() => null);
  const messages = {
    401: 'La sesión de Spotify venció. Conectá de nuevo.',
    403: 'Spotify no lo permite: hace falta Premium y que tu usuario esté habilitado en la app.',
    404: 'No encontré un Spotify abierto. Abrí la app, dale play a algo y volvé.',
    429: 'Spotify pide esperar un rato por exceso de pedidos.',
  };
  if (res.status === 401) logout();
  throw new Error(messages[res.status] || `Spotify respondió con error ${res.status}.`);
}

const toTrack = (t) => ({
  id: `sp:${t.id}`,
  spotifyId: t.id,
  uri: t.uri,
  title: t.name,
  artist: t.artists.map((a) => a.name).join(', '),
  cover: t.album?.images?.at(-1)?.url || '',
  duration: t.duration_ms / 1000,
});

export async function searchSpotify(query) {
  const data = await api(`/search?${new URLSearchParams({ q: query, type: 'track', limit: '10' })}`);
  return data.tracks.items.filter(Boolean).map(toTrack);
}

/** Spotify cerró audio-features para apps nuevas; ReccoBeats da el tempo por ID de Spotify. */
export async function lookupBpm(track) {
  try {
    const res = await fetch(`https://api.reccobeats.com/v1/audio-features?ids=${encodeURIComponent(track.spotifyId)}`, {
      signal: AbortSignal.timeout(5000),
    });
    const { content } = await res.json();
    return content?.[0]?.tempo > 40 ? content[0].tempo : null;
  } catch {
    return null;
  }
}

let sdk = null;
let device = null;

function loadSdk() {
  sdk ??= new Promise((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = () => {
      const player = new window.Spotify.Player({
        name: 'Nalgas Beat',
        getOAuthToken: (cb) => accessToken().then(cb, () => cb('')),
        volume: 0.9,
      });
      for (const type of ['initialization_error', 'authentication_error', 'account_error']) {
        player.addListener(type, () => reject(new Error('Este navegador no puede reproducir Spotify acá. Elegí la app de Spotify.')));
      }
      player.addListener('ready', ({ device_id }) => {
        device = device_id;
        resolve(player);
      });
      player.addListener('not_ready', () => (device = null));
      player.connect();
    };
    const script = document.createElement('script');
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.onerror = () => reject(new Error('No pude cargar el reproductor de Spotify.'));
    document.head.append(script);
    setTimeout(() => reject(new Error('El reproductor de Spotify no respondió. Elegí la app de Spotify.')), 12000);
  });
  sdk.catch(() => (sdk = null));
  return sdk;
}

export const preloadSdk = () => loadSdk().catch(() => {});

async function findAppDevice() {
  const { devices } = await api('/me/player/devices');
  const usable = devices.filter((d) => d.id && !d.is_restricted && d.id !== device);
  const found = usable.find((d) => d.is_active) || usable.find((d) => d.type === 'Smartphone') || usable[0];
  if (!found) throw new Error('No encontré un Spotify abierto. Abrí la app, dale play a algo y volvé.');
  return found.id;
}

/** Fuente de tiempo que maneja Spotify. where: 'app' (Connect) o 'web' (SDK). */
export class SpotifySource {
  constructor(track, where) {
    this.track = track;
    this.where = where;
    this.position = 0;
    this.playing = false;
    this.external = true;
  }

  async play() {
    if (this.where === 'web') {
      const player = await loadSdk();
      player.activateElement();
      this.player = player;
      this.deviceId = device;
    } else this.deviceId = await findAppDevice();
    await api(`/me/player/play?device_id=${encodeURIComponent(this.deviceId)}`, {
      method: 'PUT',
      body: { uris: [this.track.uri], position_ms: Math.max(0, Math.round(this.position * 1000)) },
    });
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const state = await this.#state();
      if (state?.playing && state.position > this.position) {
        this.origin = state.at - state.position;
        this.playing = true;
        return;
      }
    }
    throw new Error('Spotify no arrancó la canción. Probá con la otra opción de reproducción.');
  }

  async #state() {
    const before = performance.now();
    if (this.where === 'web') {
      const s = await this.player.getCurrentState();
      return s && { playing: !s.paused, position: s.position / 1000, at: performance.now() / 1000 };
    }
    const s = await api('/me/player');
    return s?.item && { playing: s.is_playing, position: s.progress_ms / 1000, at: (before + performance.now()) / 2000 };
  }

  time() {
    return this.playing ? performance.now() / 1000 - this.origin : this.position;
  }

  pause() {
    this.position = this.time();
    this.playing = false;
    if (this.deviceId) api(`/me/player/pause?device_id=${encodeURIComponent(this.deviceId)}`, { method: 'PUT' }).catch(() => {});
  }

  stop() {
    if (this.playing) this.pause();
  }
}
