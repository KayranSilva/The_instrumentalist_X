// Exercícios com reconhecimento de áudio (lesson_exercises). As mesmas regras
// de BackEnd/exercise.py e FrontEnd/src/chord-theory.ts (validateChordSpec).
import { api } from "./api";
import { supabase } from "./supabase";

export type ExerciseKind = "notes" | "chords_free" | "chords_song";
export type Meter = "4/4" | "3/4";
export type ChordLevel = "facil" | "medio" | "dificil";

export type SongBar = { chord: string; bars: number; pattern?: string };
export type FreeSpec = { sequence: string[] };
export type SongSpec = { meter: Meter; levels: ChordLevel[]; pattern: string; bars: SongBar[] };

export type Exercise = {
  kind: ExerciseKind;
  notes: string[];
  chords: FreeSpec | SongSpec | null;
  reference_url: string | null;
  title: string;
  instrument_slug: string;
  instrument_name: string;
};

export const KIND_LABEL: Record<ExerciseKind, string> = {
  notes: "Notas",
  chords_free: "Acordes — sequência livre",
  chords_song: "Acordes — música",
};
export const LEVEL_LABEL: Record<ChordLevel, string> = { facil: "Fácil (60 BPM)", medio: "Médio (120 BPM)", dificil: "Difícil (180 BPM)" };
export const CHORD_INSTRUMENTS = ["violao", "guitarra", "ukulele", "piano"];
export const MAX_NOTES = 200;
export const MAX_FREE_CHORDS = 64;
export const MAX_SONG_BARS = 200;

const NOTE = /^(C|C#|D|D#|E|F|F#|G|G#|A|A#|B)[0-8]$/;
const CHORD = /^(C|C#|D|D#|E|F|F#|G|G#|A|A#|B)(m|7|m7|maj7|sus2|sus4|dim|aug)?$/;
const FLAT_TO_SHARP: Record<string, string> = { Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#", Cb: "B", Fb: "E" };

/** IDs das aulas com exercício que o usuário pode ver (RLS: só aulas publicadas). */
export async function exerciseIds(): Promise<Set<string>> {
  const { data, error } = await supabase.from("lesson_exercises").select("content_item_id");
  if (error) return new Set(); // sem a migration de exercícios, segue sem botão
  return new Set((data || []).map((row: { content_item_id: string }) => row.content_item_id));
}

export async function hasExercise(contentId: string): Promise<boolean> {
  const { data, error } = await supabase.from("lesson_exercises").select("content_item_id").eq("content_item_id", contentId).maybeSingle();
  return !error && Boolean(data);
}

// ---------- normalização / validação ----------

/** "db" -> "C#", "bb4" -> "A#4". Mantém o resto como digitado. */
function sharpen(root: string): string {
  const head = root.charAt(0).toUpperCase() + root.slice(1);
  return FLAT_TO_SHARP[head] || head;
}

export function normalizeNote(raw: string): string {
  const match = raw.trim().match(/^([A-Ga-g](?:#|b)?)(\d)$/);
  return match ? `${sharpen(match[1])}${match[2]}` : raw.trim();
}

export function normalizeChord(raw: string): string {
  const match = raw.trim().match(/^([A-Ga-g](?:#|b)?)(.*)$/);
  if (!match) return raw.trim();
  const quality = match[2] === "M7" ? "maj7" : match[2] === "min" ? "m" : match[2];
  return `${sharpen(match[1])}${quality}`;
}

export function splitTokens(text: string): string[] {
  return text.split(/[\s,;]+/).map((item) => item.trim()).filter(Boolean);
}

export function parseNotes(text: string): { notes: string[]; error: string | null } {
  const notes = splitTokens(text).map(normalizeNote);
  if (!notes.length) return { notes, error: "O gabarito precisa ter pelo menos uma nota." };
  if (notes.length > MAX_NOTES) return { notes, error: `O gabarito pode ter no máximo ${MAX_NOTES} notas.` };
  const invalid = notes.find((note) => !NOTE.test(note));
  return { notes, error: invalid ? `Nota inválida: ${invalid}. Use o formato C4, F#3, A#5…` : null };
}

export function parseChordList(text: string): { chords: string[]; error: string | null } {
  const chords = splitTokens(text).map(normalizeChord);
  if (!chords.length) return { chords, error: "Informe pelo menos 1 acorde." };
  if (chords.length > MAX_FREE_CHORDS) return { chords, error: `Use no máximo ${MAX_FREE_CHORDS} acordes.` };
  const invalid = chords.find((chord) => !CHORD.test(chord));
  return { chords, error: invalid ? `Acorde inválido: ${invalid}.` : null };
}

export function patternError(pattern: string, meter: Meter, label = "A batida"): string | null {
  const slots = meter === "3/4" ? 6 : 8;
  if (!/^[DU-]+$/.test(pattern)) return `${label} deve usar só D (para baixo), U (para cima) e - (pausa).`;
  if (pattern.length !== slots) return `${label} precisa ter ${slots} casas no compasso ${meter}.`;
  if (!/[DU]/.test(pattern)) return `${label} precisa ter pelo menos uma batida.`;
  return null;
}

/** Linhas "G 2" ou "G 2 DDUUDUDU" -> compassos da música. */
export function parseSongBars(text: string, meter: Meter): { bars: SongBar[]; error: string | null } {
  const bars: SongBar[] = [];
  let total = 0;
  for (const line of text.split("\n").map((item) => item.trim()).filter(Boolean)) {
    const [rawChord, rawCount = "1", rawPattern] = line.split(/\s+/);
    const chord = normalizeChord(rawChord);
    if (!CHORD.test(chord)) return { bars, error: `Acorde inválido: ${chord}.` };
    const count = Number(rawCount);
    if (!Number.isInteger(count) || count < 1) return { bars, error: `Quantidade de compassos inválida em ${chord}.` };
    const bar: SongBar = { chord, bars: count };
    if (rawPattern) {
      const pattern = rawPattern.toUpperCase();
      const problem = patternError(pattern, meter, `A batida de ${chord}`);
      if (problem) return { bars, error: problem };
      bar.pattern = pattern;
    }
    bars.push(bar);
    total += count;
  }
  if (!bars.length) return { bars, error: "Informe pelo menos 1 acorde." };
  if (total > MAX_SONG_BARS) return { bars, error: `A música pode ter no máximo ${MAX_SONG_BARS} compassos.` };
  return { bars, error: null };
}

// ---------- painel (professor/admin) ----------

export async function getExercise(contentId: string): Promise<Exercise | null> {
  try {
    return await api<Exercise>(`/content/${encodeURIComponent(contentId)}/exercise`);
  } catch (err) {
    if ((err as { status?: number }).status === 404) return null;
    throw err;
  }
}

export type ReferenceMode = "keep" | "main" | "upload";
export type ReferenceFile = { uri: string; name: string; mimeType?: string };

export async function saveExercise(contentId: string, input: {
  kind: ExerciseKind;
  notes?: string[];
  chords?: FreeSpec | SongSpec;
  reference: ReferenceMode;
  file?: ReferenceFile | null;
}): Promise<string> {
  const form = new FormData();
  form.append("kind", input.kind);
  form.append("reference", input.reference);
  if (input.notes) form.append("notes", JSON.stringify(input.notes));
  if (input.chords) form.append("chords", JSON.stringify(input.chords));
  if (input.reference === "upload" && input.file) {
    // No React Native o arquivo vai como { uri, name, type }.
    form.append("resource", { uri: input.file.uri, name: input.file.name, type: input.file.mimeType || "audio/mpeg" } as unknown as Blob);
  }
  const result = await api<{ message?: string }>(`/admin/content/${encodeURIComponent(contentId)}/exercise`, { method: "PUT", form });
  return result.message || "Exercício salvo.";
}

export async function deleteExercise(contentId: string): Promise<void> {
  await api(`/admin/content/${encodeURIComponent(contentId)}/exercise`, { method: "DELETE" });
}
