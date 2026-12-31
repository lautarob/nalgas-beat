// Buscador sin login: catálogo público de Deezer con previews de 30 s que permiten CORS.
// La API solo habla JSONP, así que corre en un iframe aislado: ese script ajeno nunca
// llega a tocar la página ni el token de Spotify.
function jsonp(url, timeout = 9000) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.hidden = true;
    const src = `${url}${url.includes('?') ? '&' : '?'}output=jsonp&callback=cb`;
    frame.srcdoc = `<script>function cb(d){parent.postMessage({ok:1,d:d},'*')}<\/script><script src="${src.replaceAll('&', '&amp;').replaceAll('"', '%22')}" onerror="parent.postMessage({ok:0},'*')"><\/script>`;
    const finish = (fn, value) => {
      clearTimeout(timer);
      removeEventListener('message', onMessage);
      frame.remove();
      fn(value);
    };
    const onMessage = (e) => {
      if (e.source !== frame.contentWindow) return;
      if (e.data?.ok && e.data.d && !e.data.d.error) finish(resolve, e.data.d);
      else finish(reject, new Error('El buscador no respondió bien. Probá de nuevo.'));
    };
    const timer = setTimeout(() => finish(reject, new Error('El buscador tardó demasiado. Revisá la conexión.')), timeout);
    addEventListener('message', onMessage);
    document.body.append(frame);
  });
}

const https = (u) => (typeof u === 'string' && u.startsWith('https://') ? u : '');

function toTrack(t) {
  return {
    id: `dz:${t.id}`,
    title: String(t.title_short || t.title),
    artist: String(t.artist?.name || ''),
    cover: https(t.album?.cover_medium),
    preview: https(t.preview),
  };
}

export async function searchTracks(query) {
  const url = query
    ? `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=25`
    : 'https://api.deezer.com/chart/0/tracks?limit=25';
  const { data = [] } = await jsonp(url);
  return data.map(toTrack).filter((t) => t.preview);
}

export async function downloadPreview(track) {
  const res = await fetch(track.preview);
  if (!res.ok) throw new Error('No pude bajar esa canción. Volvé a buscarla.');
  return res.arrayBuffer();
}
