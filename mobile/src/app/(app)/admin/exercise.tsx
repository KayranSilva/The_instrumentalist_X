import * as DocumentPicker from "expo-document-picker";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { Button, Chips, ErrorState, Field, Loading, Notice } from "@/components/ui";
import { isStoredFile, listContent, type AdminContent } from "@/lib/admin";
import { friendlyError } from "@/lib/errors";
import {
  CHORD_INSTRUMENTS, deleteExercise, getExercise, KIND_LABEL, LEVEL_LABEL, parseChordList, parseNotes, parseSongBars,
  patternError, saveExercise, type ChordLevel, type Exercise, type ExerciseKind, type FreeSpec, type Meter,
  type ReferenceFile, type ReferenceMode, type SongSpec,
} from "@/lib/exercise";
import { colors, radius } from "@/theme";

const AUDIO_TYPES = ["audio/mpeg", "audio/wav", "audio/x-wav", "audio/ogg", "video/mp4", "video/webm", "video/quicktime"];
const LEVELS: ChordLevel[] = ["facil", "medio", "dificil"];

/** Exercício com reconhecimento de áudio de uma aula (gabarito do professor). */
export default function ExerciseEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [lesson, setLesson] = useState<AdminContent | null>(null);
  const [existing, setExisting] = useState<Exercise | null>(null);
  const [loadError, setLoadError] = useState("");
  const [ready, setReady] = useState(false);

  const [kind, setKind] = useState<ExerciseKind>("notes");
  const [notes, setNotes] = useState("");
  const [freeChords, setFreeChords] = useState("");
  const [meter, setMeter] = useState<Meter>("4/4");
  const [levels, setLevels] = useState<ChordLevel[]>(["facil"]);
  const [pattern, setPattern] = useState("D-D-DUDU");
  const [bars, setBars] = useState("");
  const [reference, setReference] = useState<ReferenceMode>("main");
  const [file, setFile] = useState<ReferenceFile | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const item = (await listContent()).find((content) => content.id === id) || null;
      if (!item) { setLoadError("Aula não encontrada."); setReady(true); return; }
      if (item.type !== "aula") { setLoadError("Só aulas podem ter exercício com reconhecimento de áudio."); setReady(true); return; }
      setLesson(item);
      const exercise = await getExercise(id);
      setExisting(exercise);
      if (exercise) {
        setKind(exercise.kind);
        setReference("keep");
        if (exercise.kind === "notes") setNotes(exercise.notes.join(" "));
        if (exercise.kind === "chords_free" && exercise.chords) setFreeChords((exercise.chords as FreeSpec).sequence.join(" "));
        if (exercise.kind === "chords_song" && exercise.chords) {
          const song = exercise.chords as SongSpec;
          setMeter(song.meter);
          setLevels(song.levels);
          setPattern(song.pattern);
          setBars(song.bars.map((bar) => [bar.chord, bar.bars, bar.pattern].filter(Boolean).join(" ")).join("\n"));
        }
      } else {
        setReference(isStoredFile(item.url) ? "main" : "upload");
      }
      setLoadError("");
    } catch (err) {
      setLoadError(friendlyError(err, "Não foi possível carregar o exercício."));
    }
    setReady(true);
  }, [id]);

  useEffect(() => { load(); }, [load]);

  if (!ready) return <Loading />;
  if (loadError || !lesson) return <ErrorState message={loadError || "Aula não encontrada."} onRetry={load} />;

  const chordsAllowed = CHORD_INSTRUMENTS.includes(lesson.instrumentSlug);
  const lessonHasFile = isStoredFile(lesson.url);
  const slots = meter === "3/4" ? 6 : 8;
  const referenceOptions: Array<{ value: ReferenceMode; label: string }> = [
    ...(existing?.reference_url ? [{ value: "keep" as const, label: "Manter o atual" }] : []),
    ...(lessonHasFile ? [{ value: "main" as const, label: "Arquivo da aula" }] : []),
    { value: "upload", label: "Enviar áudio" },
  ];

  async function pick() {
    const result = await DocumentPicker.getDocumentAsync({ type: AUDIO_TYPES, copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    setFile({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType || undefined });
  }

  function toggleLevel(level: ChordLevel) {
    setLevels((current) => current.includes(level) ? current.filter((item) => item !== level) : LEVELS.filter((item) => item === level || current.includes(item)));
  }

  async function save() {
    if (!lesson || saving) return;
    setError("");
    let payload: Parameters<typeof saveExercise>[1];
    if (kind === "notes") {
      const parsed = parseNotes(notes);
      if (parsed.error) { setError(parsed.error); return; }
      payload = { kind, notes: parsed.notes, reference, file };
    } else if (kind === "chords_free") {
      const parsed = parseChordList(freeChords);
      if (parsed.error) { setError(parsed.error); return; }
      payload = { kind, chords: { sequence: parsed.chords }, reference, file };
    } else {
      if (!levels.length) { setError("Escolha pelo menos um nível."); return; }
      const cleanPattern = pattern.trim().toUpperCase();
      const problem = patternError(cleanPattern, meter);
      if (problem) { setError(problem); return; }
      const parsed = parseSongBars(bars, meter);
      if (parsed.error) { setError(parsed.error); return; }
      payload = { kind, chords: { meter, levels, pattern: cleanPattern, bars: parsed.bars }, reference, file };
    }
    if (reference === "upload" && !file) { setError("Envie o áudio de referência."); return; }
    if (kind === "notes" && reference === "main" && !lessonHasFile) { setError("Esta aula usa link: envie um áudio de referência para o exercício."); return; }

    setSaving(true);
    try {
      const message = await saveExercise(lesson.id, payload);
      Alert.alert(message);
      router.back();
    } catch (err) {
      setError(friendlyError(err, "Não foi possível salvar o exercício."));
    }
    setSaving(false);
  }

  function remove() {
    if (!lesson) return;
    Alert.alert("Remover exercício", "O gabarito e o áudio de referência enviado serão apagados.", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Remover", style: "destructive", onPress: async () => {
          try {
            await deleteExercise(lesson.id);
            router.back();
          } catch (err) {
            Alert.alert("Ops", friendlyError(err, "Não foi possível remover o exercício."));
          }
        },
      },
    ]);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen options={{ title: existing ? "Editar exercício" : "Criar exercício" }} />
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 4 }}>
          <Text style={styles.title}>{lesson.title}</Text>
          <Text style={styles.meta}>{lesson.instrument} · o aluno toca com o microfone e recebe um relatório</Text>
        </View>

        <View style={styles.block}>
          <Text style={styles.label}>Tipo de exercício</Text>
          <Chips
            value={kind}
            onChange={setKind}
            options={(Object.keys(KIND_LABEL) as ExerciseKind[])
              .filter((value) => value === "notes" || chordsAllowed)
              .map((value) => ({ value, label: KIND_LABEL[value] }))}
          />
          {!chordsAllowed ? <Text style={styles.meta}>Exercícios de acordes existem só para violão, guitarra, ukulele e piano.</Text> : null}
        </View>

        {kind === "notes" && (
          <Field
            label="Notas do gabarito"
            value={notes}
            onChangeText={setNotes}
            placeholder="Ex.: C4 D4 E4 F4 G4"
            autoCapitalize="characters"
            multiline
            style={{ minHeight: 90, textAlignVertical: "top" }}
          />
        )}
        {kind === "notes" && (
          <Text style={styles.meta}>
            Uma nota por clique do metrônomo, no formato nota + oitava (C4, F#3, Bb2…). Bemóis viram sustenidos automaticamente.
            A análise automática do áudio fica no painel do site.
          </Text>
        )}

        {kind === "chords_free" && (
          <>
            <Field label="Sequência de acordes" value={freeChords} onChangeText={setFreeChords} placeholder="Ex.: C G Am F"
              autoCapitalize="none" multiline style={{ minHeight: 70, textAlignVertical: "top" }} />
            <Text style={styles.meta}>O aluno toca na ordem, no próprio ritmo. Qualidades aceitas: m, 7, m7, maj7, sus2, sus4, dim, aug.</Text>
          </>
        )}

        {kind === "chords_song" && (
          <>
            <View style={styles.block}>
              <Text style={styles.label}>Compasso</Text>
              <Chips value={meter} onChange={setMeter} options={[{ value: "4/4", label: "4/4" }, { value: "3/4", label: "3/4" }]} />
            </View>
            <View style={styles.block}>
              <Text style={styles.label}>Níveis liberados</Text>
              <View style={styles.row}>
                {LEVELS.map((level) => {
                  const selected = levels.includes(level);
                  return (
                    <Pressable key={level} onPress={() => toggleLevel(level)} accessibilityRole="checkbox" accessibilityState={{ checked: selected }}
                      style={[styles.toggle, selected && styles.toggleOn]}>
                      <Text style={[styles.toggleText, selected && { color: colors.white }]}>{LEVEL_LABEL[level]}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            <Field label={`Batida padrão (${slots} casas: D, U ou -)`} value={pattern} onChangeText={setPattern}
              placeholder={meter === "3/4" ? "D-DUDU" : "D-D-DUDU"} autoCapitalize="characters" maxLength={slots} />
            <Field
              label="Acordes e compassos (um por linha)"
              value={bars}
              onChangeText={setBars}
              placeholder={"C 2\nG 2\nAm 1 DDUUDUDU\nF 1"}
              autoCapitalize="none"
              multiline
              style={{ minHeight: 120, textAlignVertical: "top" }}
            />
            <Text style={styles.meta}>Cada linha: acorde, quantos compassos e, se quiser, uma batida própria para ele.</Text>
          </>
        )}

        <View style={styles.block}>
          <Text style={styles.label}>Áudio de referência {kind === "notes" ? "" : "(opcional)"}</Text>
          <Chips value={reference} onChange={setReference} options={referenceOptions} />
          {reference === "upload" && (
            <>
              <Button title={file ? "Trocar áudio" : "Escolher áudio"} variant="secondary" onPress={pick} />
              {file ? <Text style={styles.meta}>Selecionado: {file.name}</Text> : null}
            </>
          )}
        </View>

        {error ? <Notice kind="error">{error}</Notice> : null}
        <Button title="Salvar exercício" onPress={save} loading={saving} />
        {existing ? <Button title="Remover exercício" variant="secondary" onPress={remove} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 40 },
  title: { fontSize: 20, fontWeight: "800", color: colors.ink },
  meta: { color: colors.inkSoft, fontSize: 13, lineHeight: 18 },
  label: { color: colors.ink, fontWeight: "600", fontSize: 14 },
  block: { gap: 8 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  toggle: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.violet300, backgroundColor: colors.white },
  toggleOn: { backgroundColor: colors.violet700, borderColor: colors.violet700 },
  toggleText: { color: colors.violet800, fontWeight: "600" },
});
