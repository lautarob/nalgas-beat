// Lo que grita la tribuna mientras jugás. Humor de cola, apto para todo público.
export const PHRASES = {
  perfect: [
    'Cola de acero',
    'Esa nalga tiene calle',
    'Firme como rulo de estatua',
    'Cachete de exportación',
    'Eso es cola con título habilitante',
    'Ni el jean te aguanta',
    'Cola nivel Dios',
    'Más duro que pan de ayer',
    'Glúteo con obra social',
    'Con esa cola abrís nueces',
  ],
  good: [
    'Apretá la rosca más',
    'Zafó, pero con lo justo',
    'Le falta media vuelta de tuerca',
    'Va queriendo, va queriendo',
    'Metele, que está medio gelatina',
    'Un poquito más de ajuste ahí atrás',
    'Está al dente, falta un hervor',
  ],
  hold: ['Aguantá, que no hay baño', 'Cerrá la canilla y sostené', 'Bancá la compuerta', 'Apretá como en el bondi', 'No aflojes ni para estornudar'],
  held: ['Cerró hermético', 'No pasa ni el aire', 'Tapa a rosca, sellado de fábrica', 'Aguante de colectivero', 'Eso es cierre centralizado'],
  drop: ['Se aflojó el marrón', 'Se te fue la rosca', 'Perdió presión la caldera', 'Se venció el elástico', 'Ojo, que hay fuga'],
  miss: [
    'Se te escapó el ritmo, no otra cosa',
    'Esa cola está de paro',
    'Flojo de papeles y de cachetes',
    'Cachete dormido, despertalo',
    'Pasó de largo como el 60',
    'Tenés la cola en modo avión',
    'Eso sonó a silla de plástico',
    'Le erraste feo, hermano',
  ],
  combo: ['Arrancó el motor de atrás', 'Se prendió la parrilla', 'Esa cola viene embalada', 'Agarró envión el cachetaje', 'Va como piña el cachete'],
  streak: [
    'Esa cola paga ganancias',
    'Declarala patrimonio nacional',
    'Llamen a los bomberos, arde el banco',
    'Pará, que rajás la baldosa',
    'El carpincho llora de emoción',
    'Con esa cola se arregla el dólar',
  ],
  comboLost: ['Venías bárbaro y se pinchó', 'Se desinfló el flotador', 'Se cayó la estantería', 'Tanto apretar para esto', 'Se cortó la mayonesa', 'Aflojaste justo ahora, campeón'],
  finger: ['Dedos de pianista, cola de granito', 'Ese dedo labura en blanco', 'Digitás más que un contador', 'Más rápido que vuelto de kiosco', 'Ese dedo cobra horas extra'],
  fingerMiss: ['Dedo de manteca', 'Te temblequeó el índice', 'Ese dedo está de licencia', 'La cola bien, el dedo un desastre'],
};

export const FINALS = {
  S: ['Nalgas de acero inoxidable', 'Con esa cola partís un ladrillo', 'A ese cachete le hacen un monumento'],
  A: ['Cachetes de campeonato', 'Cola lista para el desfile', 'Te falta un pelo para la estatua'],
  B: ['Buen meneo, le sobra un tornillo', 'Cola con garantía de seis meses', 'Aprobado, pero no te sientes todavía'],
  C: ['Falta sentadilla y sobra sillón', 'Esa rosca necesita teflón', 'Medio flan, medio promesa'],
  D: ['Cola de flan con dulce de leche', 'Se aflojó hasta el banquito', 'Ese cachete pide kinesiólogo'],
  train: ['Mañana no te sentás', 'Entrenamiento cumplido, cola agradecida', 'Hoy se duerme boca abajo'],
};

/** Reparte frases de una lista sin repetir hasta agotarla ni decir dos veces seguidas la misma. */
export class PhraseBag {
  constructor(lists, random = Math.random) {
    this.lists = lists;
    this.random = random;
    this.bags = {};
    this.last = null;
  }

  next(kind) {
    if (!this.bags[kind]?.length) {
      const bag = [...this.lists[kind]];
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      if (bag.length > 1 && bag.at(-1) === this.last) bag.unshift(bag.pop());
      this.bags[kind] = bag;
    }
    this.last = this.bags[kind].pop();
    return this.last;
  }
}

const TONES = { good: '#b9ffe9', drop: '#ffd0c7', miss: '#ffd0c7', comboLost: '#ffd0c7', fingerMiss: '#ffd0c7' };

/** Decide cuándo hablar: lo importante enseguida, lo demás cada tanto, para que se llegue a leer. */
export class Commentator {
  constructor(random = Math.random) {
    this.random = random;
    this.bag = new PhraseBag(PHRASES, random);
    this.spokeAt = -Infinity;
    this.rank = 0;
    this.combo = 0;
  }

  /** e: evento del motor; combo: el actual; finger: si fue en un carril de dedos. */
  react(e, combo, finger, time) {
    const previous = this.combo;
    this.combo = combo;
    const [kind, rank] = this.#classify(e, combo, previous, finger);
    if (!kind) return null;
    const quiet = time - this.spokeAt;
    // 3: hito o caída de racha. 2: error o sostenida. 1: comentario de relleno.
    const wait = rank > this.rank ? 0.9 : [0, 4.2, 2.2, 1.6][rank];
    if (quiet < wait) return null;
    this.spokeAt = time;
    this.rank = rank;
    return { text: this.bag.next(kind), color: TONES[kind] || '#fff27a' };
  }

  #classify(e, combo, previous, finger) {
    const broke = combo === 0 && previous >= 10;
    if (e.type === 'drop') return [broke ? 'comboLost' : 'drop', broke ? 3 : 2];
    if (e.type === 'held') return ['held', 2];
    if (e.type !== 'judge') return [null, 0];
    if (e.kind === 'miss') {
      if (broke) return ['comboLost', 3];
      return [finger && this.random() < 0.6 ? 'fingerMiss' : 'miss', 2];
    }
    if (combo > previous && (combo === 10 || combo === 25)) return ['combo', 3];
    if (combo > previous && combo >= 50 && combo % 25 === 0) return ['streak', 3];
    if (e.hold) return ['hold', 2];
    if (finger && this.random() < 0.6) return ['finger', 1];
    return [e.kind, 1];
  }
}

const finals = new PhraseBag(FINALS);
export const finalPhrase = (letter) => finals.next(letter);
