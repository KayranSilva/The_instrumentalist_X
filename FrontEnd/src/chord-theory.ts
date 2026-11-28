// Teoria de acordes: dados e funções puras, sem DOM. Compartilhada pela
// detecção (chord.ts), avaliação (chord-score.ts), painel e tela do aluno.
// Depende de NOTE_NAMES (pitch.ts) e DifficultyId (exercise-score.ts).

type ExerciseKind = "notes" | "chords_free" | "chords_song";
type ChordMeter = "4/4" | "3/4";
type SongBar = { chord: string; bars: number; pattern?: string };
type ChordFreeSpec = { sequence: string[] };
type ChordSongSpec = { meter: ChordMeter; levels: DifficultyId[]; pattern: string; bars: SongBar[] };
type ExpandedBar = { index: number; chord: string; pattern: string };

/** Instrumentos que têm exercício de acordes. */
const CHORD_INSTRUMENTS = ["violao", "guitarra", "ukulele", "piano"];

/** Qualidade do acorde → semitons a partir da tônica. */
const CHORD_QUALITIES: Record<string, number[]> = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  "7": [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
};

const CHORD_NAME_PATTERN = /^(C|C#|D|D#|E|F|F#|G|G#|A|A#|B)(m|7|m7|maj7|sus2|sus4|dim|aug)?$/;
const FLAT_TO_SHARP: Record<string, string> = { Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#" };
const MAX_FREE_CHORDS = 64;
const MAX_SONG_BARS = 200;
const CHORD_LEVELS = ["facil", "medio", "dificil"];

function supportsChords(slug: string): boolean {
  return CHORD_INSTRUMENTS.indexOf(slug) >= 0;
}

/** Aceita bemol na digitação e devolve a grafia com sustenido; null se inválido. */
function normalizeChordName(input: string): string | null {
  const match = /^([A-G][#b]?)(.*)$/.exec(String(input).trim());
  if (!match) return null;
  const root = FLAT_TO_SHARP[match[1]] || match[1];
  if (NOTE_NAMES.indexOf(root) < 0) return null;
  if (!Object.prototype.hasOwnProperty.call(CHORD_QUALITIES, match[2])) return null;
  return root + match[2];
}

/** Classes de altura (0–11) do acorde, começando pela tônica. */
function chordPitchClasses(name: string): number[] | null {
  const match = CHORD_NAME_PATTERN.exec(name);
  if (!match) return null;
  const root = NOTE_NAMES.indexOf(match[1]);
  return CHORD_QUALITIES[match[2] || ""].map((interval) => (root + interval) % 12);
}

function chordToneNames(name: string): string[] {
  const classes = chordPitchClasses(name);
  return classes ? classes.map((pc) => NOTE_NAMES[pc]) : [];
}

/** Na digitação em lote, a tônica pode vir em minúscula ("bb" = Bb). */
function capitalizeRoot(token: string): string {
  return token.charAt(0).toUpperCase() + token.slice(1);
}

function parseSequenceText(text: string): { chords: string[]; invalid: string | null } {
  const chords: string[] = [];
  const tokens = text.split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    const chord = normalizeChordName(capitalizeRoot(token));
    if (!chord) return { chords, invalid: token };
    chords.push(chord);
  }
  return { chords, invalid: null };
}

/** "G*2 C D" → [{G,2},{C,1},{D,1}]. */
function parseSongText(text: string): { bars: SongBar[]; invalid: string | null } {
  const bars: SongBar[] = [];
  const tokens = text.split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    const star = token.indexOf("*");
    const chord = normalizeChordName(capitalizeRoot(star < 0 ? token : token.slice(0, star)));
    const countText = star < 0 ? "1" : token.slice(star + 1);
    const count = /^\d+$/.test(countText) ? Number(countText) : 0;
    if (!chord || count < 1) return { bars, invalid: token };
    bars.push({ chord, bars: count });
  }
  return { bars, invalid: null };
}

function formatSongText(bars: SongBar[]): string {
  return bars.map((bar) => (bar.bars > 1 ? `${bar.chord}*${bar.bars}` : bar.chord)).join(" ");
}

/** Casas (colcheias) por compasso. */
function slotsPerBar(meter: ChordMeter): number {
  return meter === "3/4" ? 6 : 8;
}

/** "D-DU-UDU" (gravação) → "↓·↓↑·↑↓↑" (tela). */
function patternToArrows(pattern: string): string {
  return pattern.replace(/D/g, "↓").replace(/U/g, "↑").replace(/-/g, "·");
}

/** Um item por compasso, já com o padrão efetivo (o do item ou o do exercício). */
function expandSongBars(spec: ChordSongSpec): ExpandedBar[] {
  const out: ExpandedBar[] = [];
  spec.bars.forEach((bar) => {
    for (let i = 0; i < bar.bars; i += 1) {
      out.push({ index: out.length, chord: bar.chord, pattern: bar.pattern || spec.pattern });
    }
  });
  return out;
}

/** Mensagem de erro do padrão de batida, ou null se estiver certo. */
function patternError(pattern: unknown, meter: ChordMeter, label: string): string | null {
  const slots = slotsPerBar(meter);
  if (typeof pattern !== "string" || !/^[DU-]+$/.test(pattern)) {
    return `${label} deve usar só D (para baixo), U (para cima) e - (pausa).`;
  }
  if (pattern.length !== slots) {
    return `${label} precisa ter ${slots} casas no compasso ${meter}.`;
  }
  if (pattern.indexOf("D") < 0 && pattern.indexOf("U") < 0) {
    return `${label} precisa ter pelo menos uma batida.`;
  }
  return null;
}

/** null = válido; senão, mensagem em português para o professor. */
function validateChordSpec(kind: ExerciseKind, spec: unknown): string | null {
  if (kind !== "chords_free" && kind !== "chords_song") return "Tipo de exercício de acordes inválido.";
  if (!spec || typeof spec !== "object") return "O gabarito de acordes está vazio.";

  if (kind === "chords_free") {
    const sequence = (spec as ChordFreeSpec).sequence;
    if (!Array.isArray(sequence) || sequence.length < 1) return "Informe pelo menos 1 acorde.";
    if (sequence.length > MAX_FREE_CHORDS) return `Use no máximo ${MAX_FREE_CHORDS} acordes.`;
    for (const chord of sequence) {
      if (typeof chord !== "string") return "Acorde inválido.";
      if (!CHORD_NAME_PATTERN.test(chord)) return `Acorde inválido: ${chord}.`;
    }
    return null;
  }

  const song = spec as ChordSongSpec;
  if (song.meter !== "4/4" && song.meter !== "3/4") return "O compasso deve ser 4/4 ou 3/4.";
  if (!Array.isArray(song.levels) || song.levels.length < 1) return "Escolha pelo menos um nível.";
  for (const level of song.levels) {
    if (typeof level !== "string") return "Nível inválido.";
    if (CHORD_LEVELS.indexOf(level) < 0) return `Nível inválido: ${level}.`;
  }
  const defaultError = patternError(song.pattern, song.meter, "A batida");
  if (defaultError) return defaultError;
  if (!Array.isArray(song.bars) || song.bars.length < 1) return "Informe pelo menos 1 acorde.";
  let total = 0;
  for (const bar of song.bars) {
    if (!bar || typeof bar.chord !== "string") return "Acorde inválido.";
    if (!CHORD_NAME_PATTERN.test(bar.chord)) return `Acorde inválido: ${bar.chord}.`;
    if (!Number.isInteger(bar.bars) || bar.bars < 1) return `Quantidade de compassos inválida em ${bar.chord}.`;
    if (bar.pattern !== undefined) {
      const barError = patternError(bar.pattern, song.meter, `A batida de ${bar.chord}`);
      if (barError) return barError;
    }
    total += bar.bars;
  }
  if (total > MAX_SONG_BARS) return `A música pode ter no máximo ${MAX_SONG_BARS} compassos.`;
  return null;
}
