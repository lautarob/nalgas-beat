// Dibujo del juego en canvas. Todo el arte es propio y se genera por código.
import { SECTIONS, isFinger } from './chart.js';

const INK = '#1c1230';
export const LANES = [
  { main: '#22d3b6', dark: '#0c8f82', floor: '#123a4a', lit: '#1d6a72' },
  { main: '#ff6b57', dark: '#c23a35', floor: '#4a1a3d', lit: '#8c3450' },
  { main: '#a98bff', dark: '#6a48d0', floor: '#2a2560', lit: '#5442a8' },
  { main: '#ffd23f', dark: '#c98a12', floor: '#4d3a22', lit: '#8f6a26' },
];
// Posición de cada carril en la pista, de -1 a 1.
const BUTT_ONLY = [[-1, 0], [0, 1]];
const WITH_FINGERS = [[-0.5, 0], [0, 0.5], [-1, -0.5], [0.5, 1]];
const SKIES = [
  ['#ffc94d', '#ffb52e'],
  ['#8ee05a', '#74cf43'],
  ['#5fb8ff', '#46a3f2'],
  ['#ff7ab8', '#ff5ca4'],
];
const FONT = '"Arial Rounded MT Bold", ui-rounded, "Nunito", system-ui, sans-serif';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.c = canvas.getContext('2d');
    this.reset();
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.w = this.canvas.clientWidth || innerWidth;
    this.h = this.canvas.clientHeight || innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.c.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.cx = this.w / 2;
    this.unit = Math.min(this.w, this.h * 0.56);
    this.horizon = this.h * 0.25;
    this.hitY = this.h * 0.575;
    this.vanish = this.h * 0.17;
  }

  reset(fingers = false) {
    this.lanes = fingers ? WITH_FINGERS : BUTT_ONLY;
    this.trackWidth = fingers ? 0.47 : 0.42; // la mitad, en proporción a la pantalla
    this.discSize = fingers ? 0.108 : 0.155;
    this.particles = [];
    this.verdicts = [];
    this.phrase = null;
    this.squeeze = [0, 0, 0, 0];
    this.flash = [0, 0, 0, 0];
  }

  /** Frase larga: va en el cielo, arriba del horizonte, donde nunca hay fichas. */
  say({ text, color }) {
    this.phrase = { text, color, age: 0 };
  }

  #center(lane) {
    return (this.lanes[lane][0] + this.lanes[lane][1]) / 2;
  }

  event(e) {
    if (e.type === 'judge') {
      const [text, color] = { perfect: ['PERFECTO', '#fff27a'], good: ['BIEN', '#b9ffe9'], miss: ['UY', '#ffb3a8'] }[e.kind];
      if (!e.auto) this.#verdict(e.lane, text, color);
      if (e.kind !== 'miss') this.#burst(e.lane, e.kind === 'perfect' ? 12 : 6);
    } else if (e.type === 'held') this.#burst(e.lane, 14);
  }

  // Un veredicto corto por mano, debajo del aro: ahí las fichas ya pasaron.
  #verdict(lane, text, color) {
    this.verdicts[lane % 2] = { text, color, life: 1 };
  }

  #burst(lane, count) {
    this.flash[lane] = 1;
    const p = this.#project(this.#center(lane), 0);
    for (let i = 0; i < (this.calm ? 3 : count); i++) {
      const a = -Math.PI * Math.random();
      const v = 120 + Math.random() * 230;
      this.particles.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, spin: Math.random() * 6, color: ['#fff', '#ffe04d', LANES[lane].main][i % 3] });
    }
  }

  // x en carriles (-1 a 1), z: 0 en la línea de golpe, 1 en el horizonte.
  #project(x, z) {
    const k = (this.hitY - this.vanish) / (this.horizon - this.vanish) - 1;
    const s = 1 / Math.max(0.35, 1 + k * z);
    return { x: this.cx + x * this.unit * this.trackWidth * s, y: this.vanish + (this.hitY - this.vanish) * s, s };
  }

  #text(text, x, y, size, color, align = 'center', max) {
    const { c } = this;
    c.font = `900 ${size}px ${FONT}`;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.lineWidth = size * 0.26;
    c.strokeStyle = INK;
    c.strokeText(text, x, y, max);
    c.fillStyle = color;
    c.fillText(text, x, y, max);
  }

  #quad(x0, x1, z0, z1, fill) {
    const { c } = this;
    const [a, b, d, e] = [this.#project(x0, z0), this.#project(x1, z0), this.#project(x1, z1), this.#project(x0, z1)];
    c.fillStyle = fill;
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
    c.lineTo(d.x, d.y);
    c.lineTo(e.x, e.y);
    c.fill();
  }

  // Las de dedos son cuadradas y con una mano que señala, para no confundirlas al vuelo.
  #key(lane, z) {
    const { c } = this;
    const p = this.#project(this.#center(lane), z);
    const r = this.unit * this.discSize * p.s;
    const color = LANES[lane];
    c.save();
    c.translate(p.x, p.y);
    c.lineWidth = Math.max(1, r * 0.1);
    c.lineJoin = 'round';
    c.strokeStyle = INK;
    for (const [dy, fill] of [[0.2, color.dark], [-0.06, color.main]]) {
      c.fillStyle = fill;
      c.beginPath();
      c.roundRect(-r * 0.92, r * (dy - 0.6), r * 1.84, r * 1.2, r * 0.26);
      c.fill();
      c.stroke();
    }
    c.fillStyle = '#fff6e6';
    c.beginPath();
    c.roundRect(-r * 0.4, -r * 0.12, r * 0.8, r * 0.52, r * 0.16);
    c.roundRect(-r * 0.4, -r * 0.55, r * 0.27, r * 0.7, r * 0.13);
    c.fill();
    c.restore();
  }

  // Cada ficha es media nalga: cuando caen juntas forman el durazno completo.
  #disc(lane, z) {
    const { c } = this;
    const p = this.#project(this.#center(lane), z);
    const r = this.unit * this.discSize * p.s;
    const color = LANES[lane];
    c.save();
    c.translate(p.x, p.y);
    c.lineWidth = Math.max(1, r * 0.1);
    c.strokeStyle = INK;
    c.fillStyle = color.dark;
    c.beginPath();
    c.ellipse(0, r * 0.12, r, r * 0.56, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = color.main;
    c.beginPath();
    c.ellipse(0, -r * 0.1, r, r * 0.56, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.scale(lane ? 1 : -1, 1);
    c.fillStyle = '#fff6e6';
    c.beginPath();
    c.moveTo(-r * 0.3, -r * 0.42);
    c.bezierCurveTo(r * 0.75, -r * 0.62, r * 0.75, r * 0.3, -r * 0.3, r * 0.2);
    c.quadraticCurveTo(-r * 0.12, -r * 0.1, -r * 0.3, -r * 0.42);
    c.fill();
    c.restore();
  }

  draw(game, time, dt, view) {
    const { c, w, h } = this;
    const { bounds, approach, beatPulse } = view;
    let section = bounds.length - 1;
    while (section > 0 && time < bounds[section] - 0.8) section--;
    this.#sky(SKIES[section], time);

    // Pista
    for (const [lane, [x0, x1]] of this.lanes.entries()) {
      this.#quad(x0, x1, -0.35, 1, LANES[lane].floor);
      const active = game.pressed[lane] || game.holding[lane];
      this.flash[lane] = Math.max(0, this.flash[lane] - dt * 4);
      const glow = Math.max(active ? 0.8 : 0, this.flash[lane]);
      if (glow) {
        c.globalAlpha = glow;
        this.#quad(x0, x1, -0.35, 1, LANES[lane].lit);
        c.globalAlpha = 1;
      }
    }
    this.#quad(-1.09, -1, -0.35, 1, '#fff6e6');
    this.#quad(1, 1.09, -0.35, 1, '#fff6e6');
    this.#quad(-0.012, 0.012, -0.35, 1, '#ffffff88');
    if (this.lanes.length > 2) for (const x of [-0.5, 0.5]) this.#quad(x - 0.006, x + 0.006, -0.35, 1, '#ffffff44');
    for (const b of view.beats) {
      const z = (b + game.shift - time) / approach;
      if (z > 1) break;
      if (z > -0.3) this.#quad(-1, 1, z, z + 0.012, '#ffffff30');
    }

    // Aros de golpe
    for (const lane of this.lanes.keys()) {
      const p = this.#project(this.#center(lane), 0);
      const r = this.unit * (this.discSize + 0.012 + beatPulse * 0.006);
      c.beginPath();
      if (isFinger(lane)) c.roundRect(p.x - r, p.y - r * 0.68, r * 2, r * 1.36, r * 0.3);
      else c.ellipse(p.x, p.y, r, r * (this.lanes.length > 2 ? 0.66 : 0.56), 0, 0, Math.PI * 2);
      c.lineWidth = 9;
      c.strokeStyle = INK;
      c.stroke();
      c.lineWidth = 5;
      c.strokeStyle = this.flash[lane] > 0.1 || game.pressed[lane] ? '#fff' : LANES[lane].main;
      c.stroke();
    }

    // Notas: primero las lejanas
    const visible = game.notes.filter((n) => {
      if (n.state === 'hit' || n.state === 'missed') return n.state === 'missed' && time - game.noteTime(n) < 0.3;
      return (game.noteTime(n) - time) / approach < 1 && (game.noteEnd(n) - time) / approach > -0.2;
    });
    for (const n of visible.reverse()) {
      let z = (game.noteTime(n) - time) / approach;
      if (n.state === 'holding') z = 0;
      c.globalAlpha = n.state === 'missed' || n.state === 'broken' ? 0.35 : Math.min(1, (1 - z) * 6);
      if (n.end > n.time) {
        const x = this.#center(n.lane);
        const half = this.discSize * 1.3;
        const tail = Math.min(1, (game.noteEnd(n) - time) / approach);
        if (tail > z) {
          this.#quad(x - half, x + half, z, tail, LANES[n.lane].main);
          this.#quad(x - half * 0.45, x + half * 0.45, z, tail, '#fff6e6');
        }
      }
      if (n.link !== undefined && n.state === 'pending') this.#quad(this.#center(n.lane), this.#center(n.link), z - 0.012, z + 0.02, '#ffe04d');
      if (isFinger(n.lane)) this.#key(n.lane, z);
      else this.#disc(n.lane, z);
      c.globalAlpha = 1;
    }

    for (const lane of this.lanes.keys()) {
      const target = game.pressed[lane] || game.holding[lane] || this.flash[lane] > 0.55 ? 1 : 0;
      this.squeeze[lane] += (target - this.squeeze[lane]) * Math.min(1, dt * 24);
    }
    this.capybara(this.cx, h * 0.985, this.unit * 0.0105 * Math.min(1, h / 640), time, beatPulse, this.squeeze);
    this.#particles(dt);
    this.#hud(game, section, time, view);
    for (const [side, v] of this.verdicts.entries()) {
      if (!v || (v.life -= dt * 2.2) <= 0) continue;
      c.globalAlpha = Math.min(1, v.life * 3);
      const pop = 1 + Math.max(0, v.life - 0.8);
      this.#text(v.text, this.cx + (side ? 1 : -1) * this.unit * 0.33, this.hitY + this.unit * 0.165, this.unit * 0.046 * pop, v.color);
      c.globalAlpha = 1;
    }
    this.#phrase(dt, view);
    if (view.countdown) this.#text(view.countdown, w / 2, h * 0.37, this.unit * 0.24, '#fff');
  }

  #phrase(dt, view) {
    const p = this.phrase;
    if (!p) return;
    p.age += dt;
    if (p.age > 2.4) {
      this.phrase = null;
      return;
    }
    const { c, w, unit } = this;
    const top = view.safeTop + 22 + unit * 0.235;
    const room = this.horizon - 6 - top;
    const fit = (lines, size) => {
      c.font = `900 ${size}px ${FONT}`;
      return Math.min(size, (size * (w - 44)) / Math.max(...lines.map((l) => c.measureText(l).width)));
    };
    const words = p.text.split(' ');
    const cuts = words.map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]).slice(0, -1);
    const halves = cuts.sort((a, b) => Math.abs(a[0].length - a[1].length) - Math.abs(b[0].length - b[1].length))[0];
    let lines = [p.text];
    let size = fit(lines, Math.min(unit * 0.07, room * 0.75));
    if (halves) {
      const two = fit(halves, Math.min(unit * 0.07, room * 0.42));
      if (two > size) {
        size = two;
        lines = halves;
      }
    }
    const pop = this.calm ? 1 : 1 + Math.max(0, 0.16 - p.age) * 0.9;
    c.globalAlpha = Math.min(1, p.age * 10, (2.4 - p.age) * 4);
    lines.forEach((line, i) => this.#text(line, this.cx, top + room / 2 + (i - (lines.length - 1) / 2) * size * 1.16, size * pop, p.color));
    c.globalAlpha = 1;
  }

  #sky([a, b], time) {
    const { c, w, h } = this;
    c.fillStyle = a;
    c.fillRect(0, 0, w, h);
    c.fillStyle = b;
    const radius = Math.hypot(w, h);
    const spin = this.calm ? 0 : time * 0.06;
    for (let i = 0; i < 14; i++) {
      const ang = spin + (i * Math.PI) / 7;
      c.beginPath();
      c.moveTo(this.cx, this.vanish);
      c.arc(this.cx, this.vanish, radius, ang, ang + Math.PI / 14);
      c.fill();
    }
  }

  #particles(dt) {
    const { c } = this;
    this.particles = this.particles.filter((p) => (p.life -= dt * 1.8) > 0);
    for (const p of this.particles) {
      p.vy += 620 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      c.save();
      c.globalAlpha = Math.min(1, p.life * 2);
      c.translate(p.x, p.y);
      c.rotate(p.spin + p.life * 5);
      c.fillStyle = p.color;
      c.strokeStyle = INK;
      c.lineWidth = 1.5;
      c.fillRect(-5, -5, 10, 10);
      c.strokeRect(-5, -5, 10, 10);
      c.restore();
    }
  }

  #hud(game, section, time, view) {
    const { c, w } = this;
    const top = view.safeTop + 22;
    const left = 18;
    const width = w - 36 - 54;
    const progress = Math.max(0, Math.min(1, (time - view.start) / (game.end - view.start || 1)));
    c.lineCap = 'round';
    for (const [len, color, lw] of [[1, INK, 13], [1, '#fff6e6', 7], [progress, '#ff6b57', 7]]) {
      if (!len) continue;
      c.strokeStyle = color;
      c.lineWidth = lw;
      c.beginPath();
      c.moveTo(left, top);
      c.lineTo(left + width * len, top);
      c.stroke();
    }
    c.lineCap = 'butt';
    const s = SECTIONS[section];
    this.#text(s.title, this.cx, top + this.unit * 0.12, this.unit * 0.088, '#fff', 'center', w - 30);
    this.#text(s.hint, this.cx, top + this.unit * 0.205, this.unit * 0.05, '#ffe04d');
    const y = this.h * 0.335;
    this.#text(String(game.combo), w * 0.13, y, this.unit * 0.115, game.combo >= 30 ? '#ffe04d' : '#fff');
    this.#text('COMBO', w * 0.13, y + this.unit * 0.085, this.unit * 0.037, '#fff');
    this.#text(String(game.score), w * 0.87, y, this.unit * 0.062, '#fff', 'center', w * 0.23);
    this.#text(`x${game.multiplier}`, w * 0.87, y + this.unit * 0.075, this.unit * 0.055, '#ffe04d');
  }

  /** El carpincho protagonista, de espaldas. (x, y) es el piso y k la escala. */
  capybara(x, y, k, time, pulse, [left, right, pointL = 0, pointR = 0]) {
    const { c } = this;
    const sway = this.calm ? 0 : Math.sin(time * 3) * 1.2 + (right - left) * 1.6;
    c.save();
    c.translate(x, y);
    c.scale(k, k);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.strokeStyle = INK;
    c.lineWidth = 1.7;
    const fur = '#a8683a';
    const furDark = '#8a5029';
    const shape = (fill, path) => {
      c.beginPath();
      path();
      c.fillStyle = fill;
      c.fill();
      c.stroke();
    };
    c.fillStyle = '#1c123055';
    c.beginPath();
    c.ellipse(0, -1, 24, 3, 0, 0, Math.PI * 2);
    c.fill();
    // Patas
    for (const s of [-1, 1]) {
      shape(fur, () => c.roundRect(s * 9.5 - 5, -15, 10, 14, 4));
      shape('#fff6e6', () => c.roundRect(s * 10.5 - 7, -5, 14, 5, 2.4));
    }
    c.translate(sway, -pulse * 1.4);
    // Brazos: cuelgan, y se levantan señalando cuando juega ese dedo
    for (const s of [-1, 1]) {
      const q = s < 0 ? left : right;
      const up = s < 0 ? pointL : pointR;
      if (up < 0.4) {
        shape(furDark, () => {
          c.moveTo(s * 14, -49);
          c.quadraticCurveTo(s * (28 - q * 2), -44, s * (25 - q * 4), -28);
          c.quadraticCurveTo(s * (22 - q * 4), -24, s * (19 - q * 3), -28);
          c.quadraticCurveTo(s * 21, -38, s * 13, -40);
        });
        continue;
      }
      shape(furDark, () => c.roundRect(s * 24.5 - 1.7, -77, 3.4, 12, 1.7));
      shape(furDark, () => {
        c.moveTo(s * 13, -50);
        c.quadraticCurveTo(s * 20, -54, s * 20, -67);
        c.quadraticCurveTo(s * 25, -71, s * 29, -66);
        c.quadraticCurveTo(s * 30, -48, s * 14, -39);
      });
    }
    // Torso
    shape(fur, () => {
      c.moveTo(-14, -52);
      c.quadraticCurveTo(-20, -35, -19, -22);
      c.lineTo(19, -22);
      c.quadraticCurveTo(20, -35, 14, -52);
      c.closePath();
    });
    // Musculosa
    shape('#fff6e6', () => {
      c.moveTo(-10, -53);
      c.lineTo(-17.5, -33);
      c.lineTo(17.5, -33);
      c.lineTo(10, -53);
      c.quadraticCurveTo(0, -43, -10, -53);
    });
    c.fillStyle = INK;
    c.font = `900 8px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('10', 0, -39);
    // Orejas y cabeza
    for (const s of [-1, 1]) shape(furDark, () => c.ellipse(s * 9, -72, 3, 3.3, s * 0.4, 0, Math.PI * 2));
    shape(fur, () => c.roundRect(-12, -73, 24, 24, 10));
    shape('#ffe04d', () => {
      c.moveTo(-12, -65);
      c.quadraticCurveTo(0, -62, 12, -65);
      c.lineTo(12, -60);
      c.quadraticCurveTo(0, -57, -12, -60);
      c.closePath();
    });
    // Short: un cachete por lado, que se aplasta al apretar
    for (const s of [-1, 1]) {
      const lane = s < 0 ? 0 : 1;
      const q = s < 0 ? left : right;
      c.save();
      c.translate(s * (10.2 - q * 1.4), -20 - q * 1.8);
      c.scale(1 - q * 0.13, 1 + q * 0.1);
      shape(LANES[lane].main, () => c.ellipse(0, 0, 11.8, 11.6, 0, 0, Math.PI * 2));
      c.strokeStyle = '#ffffffb0';
      c.lineWidth = 1.8;
      c.beginPath();
      c.arc(s * 1.5, -0.5, 7.4, s < 0 ? Math.PI * 1.05 : -Math.PI * 0.45, s < 0 ? Math.PI * 1.45 : -Math.PI * 0.05);
      c.stroke();
      c.restore();
      if (q > 0.35) {
        c.strokeStyle = '#ffe04d';
        c.lineWidth = 2;
        for (const a of [-0.45, 0, 0.45]) {
          c.beginPath();
          c.moveTo(s * (10 + Math.cos(a) * 15), -20 + Math.sin(a) * 15);
          c.lineTo(s * (10 + Math.cos(a) * (18 + q * 3)), -20 + Math.sin(a) * (18 + q * 3));
          c.stroke();
        }
      }
      c.strokeStyle = INK;
      c.lineWidth = 1.7;
    }
    shape('#fff6e6', () => c.roundRect(-18.5, -34, 37, 4.6, 2));
    c.restore();
  }
}
