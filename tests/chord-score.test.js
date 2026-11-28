const test = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load");

const S = load(
  ["pitch", "exercise-score", "chord-theory", "chord", "chord-score"],
  "{ scoreChordSequence, scoreChordSong }",
);
const plain = (value) => JSON.parse(JSON.stringify(value));

const PITCHES = {
  C: [0, 4, 7], Am: [9, 0, 4], F: [5, 9, 0], G: [7, 11, 2], Dm: [2, 5, 9],
};

function segment(chord, index, zeroPitchClasses = []) {
  const chroma = new Array(12).fill(0);
  (PITCHES[chord] || [0]).forEach((pc) => { chroma[pc] = zeroPitchClasses.includes(pc) ? 0 : 1; });
  return { chord, start: index, end: index + 0.8, score: 0.9, chroma };
}
const play = (names) => names.map((name, i) => segment(name, i));

test("sequência perfeita", () => {
  const report = S.scoreChordSequence(["C", "Am", "F", "G"], play(["C", "Am", "F", "G"]));
  assert.equal(report.correctPercent, 100);
  assert.equal(report.extras, 0);
  assert.deepEqual(plain(report.problems), []);
  assert.equal(report.tip, "Muito bem! Os acordes saíram certos.");
});

test("acorde pulado não desliza o alinhamento", () => {
  const report = S.scoreChordSequence(["C", "Am", "F", "G"], play(["C", "F", "G"]));
  assert.deepEqual(report.results.map((r) => r.status), ["ok", "missing", "ok", "ok"]);
  assert.ok(report.problems.includes("Acorde 2: faltou Am."));
});

test("acorde trocado", () => {
  const report = S.scoreChordSequence(["C", "Am", "F", "G"], play(["C", "Am", "Dm", "G"]));
  assert.equal(report.results[2].status, "wrong");
  assert.equal(report.results[2].played, "Dm");
  assert.ok(report.problems.includes("Acorde 3: tocou Dm em vez de F."));
});

test("acorde a mais no fim", () => {
  const report = S.scoreChordSequence(["C", "Am", "F", "G"], play(["C", "Am", "F", "G", "G"]));
  assert.equal(report.extras, 1);
  assert.equal(report.correctPercent, 100);
});

test("nota ausente do acorde vira aviso", () => {
  const report = S.scoreChordSequence(["C"], [segment("C", 0, [4])]);
  assert.equal(report.results[0].status, "ok");
  assert.deepEqual(plain(report.results[0].missingTones), ["E"]);
  assert.ok(report.warnings.includes("Acorde 1 (C): o E não apareceu. Confira se alguma corda está abafada."));
});

test("segmento sem nome conta como errado", () => {
  const seg = { chord: null, start: 0, end: 1, score: 0, chroma: new Array(12).fill(0) };
  const report = S.scoreChordSequence(["C"], [seg]);
  assert.equal(report.results[0].status, "wrong");
  assert.equal(report.results[0].played, null);
  assert.ok(report.problems.includes("Acorde 1: não foi reconhecido (esperado C)."));
  assert.ok(!report.problems.some((p) => p.includes("?")));
});

test("sequência livre aceita variação próxima do esperado (Cmaj7 quando pede C)", () => {
  // Cmaj7 como sai de um instrumento real: a sétima (B) mais fraca. Sem preferência é Cmaj7.
  const chroma = new Array(12).fill(0);
  chroma[0] = 1; chroma[4] = 1; chroma[7] = 1; chroma[11] = 0.5;
  const report = S.scoreChordSequence(["C"], [{ chord: "Cmaj7", start: 0, end: 1, score: 0.9, chroma }]);
  assert.equal(report.results[0].status, "ok");
  assert.equal(report.correctPercent, 100);
});

test("sem segmentos", () => {
  const report = S.scoreChordSequence(["C", "Am"], []);
  assert.equal(report.correctPercent, 0);
  assert.deepEqual(report.results.map((r) => r.status), ["missing", "missing"]);
  assert.equal(report.tip, "Repita focando no acorde C.");
});

test("abaixo de 90% foca no acorde com mais problemas", () => {
  const report = S.scoreChordSequence(["C", "Am", "F", "Am"], play(["C", "G", "F", "G"]));
  assert.equal(report.tip, "Repita focando no acorde Am.");
});

// ---------- Modo música ----------

const SONG_PITCHES = { ...PITCHES, D: [2, 6, 9] };
function chromaOf(chord) {
  const chroma = new Array(12).fill(0);
  SONG_PITCHES[chord].forEach((pc) => { chroma[pc] = 1; });
  return chroma;
}
const SPEC = {
  meter: "4/4", levels: ["medio"], pattern: "D-DU-UDU",
  bars: [{ chord: "G", bars: 2 }, { chord: "C", bars: 1 }, { chord: "D", bars: 1 }],
};
const CHORDS = ["G", "G", "C", "D"];
const BPM = 120;
const SLOT = 30 / BPM;

/** Execução: uma batida por casa esperada. `tweak(strum, bar, slot)` pode alterar/remover (null). */
function run(spec, chords, tweak, extra = []) {
  const slots = spec.meter === "3/4" ? 6 : 8;
  const strums = [];
  chords.forEach((chord, bar) => {
    spec.pattern.split("").forEach((ch, slot) => {
      if (ch === "-") return;
      let strum = {
        time: 1 + (bar * slots + slot) * SLOT, strength: 1, chord,
        direction: ch === "D" ? "down" : "up", directionConfidence: 0.9, bar, slot,
      };
      if (tweak) strum = tweak(strum, bar, slot);
      if (strum) strums.push(strum);
    });
  });
  extra.forEach((s) => strums.push({ strength: 1, chord: "G", direction: null, directionConfidence: 0, ...s }));
  strums.sort((a, b) => a.time - b.time);
  const chromaFor = (from) => {
    const found = strums.find((s) => Math.abs(s.time + 0.03 - from) < 1e-6);
    return chromaOf(found ? found.chord : "G");
  };
  const plainStrums = strums.map(({ time, strength, direction, directionConfidence }) => ({ time, strength, direction, directionConfidence }));
  return { strums: plainStrums, chromaFor };
}
const score = (r, spec = SPEC) => S.scoreChordSong(spec, r.strums, r.chromaFor, BPM, 1);

test("música: execução perfeita", () => {
  const spec = { ...SPEC, levels: ["medio", "dificil"] };
  const report = score(run(spec, CHORDS), spec);
  assert.equal(report.totalBars, 4);
  assert.equal(report.chordPercent, 100);
  assert.equal(report.strumPercent, 100);
  assert.equal(report.expectedStrums, 24);
  assert.equal(report.extraStrums, 0);
  assert.equal(report.tip, "Muito bem! Tente o próximo nível.");
  assert.deepEqual(plain(report.problems), []);
});

test("música: perfeito no Médio sem Difícil oferecido → dominado", () => {
  const spec = { ...SPEC, levels: ["facil", "medio"] };
  const report = score(run(spec, CHORDS), spec);
  assert.equal(report.tip, "Exercício dominado!");
});

test("música: acordes < 60% com Fácil não oferecido → volta para o Médio", () => {
  const spec = { ...SPEC, levels: ["medio", "dificil"] };
  const r = run(spec, ["C", "C", "G", "G"]);
  const report = S.scoreChordSong(spec, r.strums, r.chromaFor, 180, 1);
  assert.ok(report.chordPercent < 60);
  assert.ok(report.tip.includes("Médio"), report.tip);
  assert.ok(report.tip.startsWith("Volte para o Médio e foque nos compassos"), report.tip);
});

test("música: acordes < 60% no nível mais baixo oferecido → continue nele", () => {
  const spec = { ...SPEC, levels: ["medio", "dificil"] };
  const r = run(spec, ["C", "C", "G", "G"]);
  const report = score(r, spec);
  assert.ok(report.tip.startsWith("Continue no Médio e foque nos compassos"), report.tip);
});

test("música: compasso sem acorde reconhecido", () => {
  const r = run(SPEC, CHORDS);
  const silent = (from) => (from > 1 + 16 * SLOT && from < 1 + 24 * SLOT ? new Array(12).fill(0) : r.chromaFor(from));
  const report = S.scoreChordSong(SPEC, r.strums, silent, BPM, 1);
  assert.equal(report.bars[2].status, "wrong");
  assert.equal(report.bars[2].played, null);
  assert.ok(report.problems.includes("Compasso 3: o acorde não foi reconhecido (esperado C)."));
});

test("música: batidas atrasadas além da tolerância", () => {
  const report = score(run(SPEC, CHORDS, (s) => ({ ...s, time: s.time + 0.12 })));
  assert.equal(report.strumPercent, 0);
  assert.ok(report.strums.every((s) => s.status === "timing"));
  assert.ok(report.tendencyMessage.startsWith("Você tende a atrasar"));
});

test("música: troca tardia do acorde", () => {
  const report = score(run(SPEC, CHORDS, (s, bar, slot) => (bar === 2 && slot === 0 ? { ...s, chord: "G" } : s)));
  assert.equal(report.bars[2].status, "ok");
  assert.equal(report.bars[2].lateChange, true);
  assert.ok(report.warnings.includes("Trocou tarde para o C no compasso 3."));
});

test("música: compasso errado", () => {
  const report = score(run(SPEC, CHORDS, (s, bar) => (bar === 2 && s.slot <= 5 ? { ...s, chord: "G" } : s)));
  assert.equal(report.bars[2].status, "wrong");
  assert.equal(report.bars[2].played, "G");
  assert.ok(report.problems.includes("Compasso 3: tocou G em vez de C."));
});

test("música: batida forte numa pausa é extra", () => {
  const report = score(run(SPEC, CHORDS, null, [{ time: 1 + 1 * SLOT }]));
  assert.equal(report.extraStrums, 1);
  assert.equal(report.strumPercent, 96);
});

test("música: batida fraca numa pausa não conta", () => {
  const report = score(run(SPEC, CHORDS, null, [{ time: 1 + 1 * SLOT, strength: 0.1 }]));
  assert.equal(report.extraStrums, 0);
  assert.equal(report.strumPercent, 100);
});

test("música: bater todas as colcheias", () => {
  const all = { ...SPEC, pattern: "DUDUDUDU" };
  const report = score(run(all, CHORDS), SPEC);
  assert.ok(report.strumPercent < 80);
});

test("música: direção invertida só avisa", () => {
  const perfect = score(run(SPEC, CHORDS));
  const report = score(run(SPEC, CHORDS, (s) => (s.direction === "up" ? { ...s, direction: "down" } : s)));
  assert.ok(report.warnings.includes("Nas batidas para cima (↑), parece que você está batendo para baixo."));
  assert.equal(report.chordPercent, perfect.chordPercent);
  assert.equal(report.strumPercent, perfect.strumPercent);
});

test("música: sem batidas", () => {
  const report = S.scoreChordSong(SPEC, [], () => new Array(12).fill(0), BPM, 1);
  assert.equal(report.chordPercent, 0);
  assert.equal(report.strumPercent, 0);
  assert.ok(report.bars.every((b) => b.status === "missing"));
  assert.ok(report.problems.includes("Compasso 1: faltou G."));
});

test("música: 3/4", () => {
  const spec = { meter: "3/4", levels: ["medio"], pattern: "D-DUDU", bars: [{ chord: "C", bars: 2 }, { chord: "G", bars: 1 }] };
  const r = run(spec, ["C", "C", "G"]);
  const report = S.scoreChordSong(spec, r.strums, r.chromaFor, BPM, 1);
  assert.equal(report.expectedStrums, 15);
  assert.equal(report.strumPercent, 100);
});
