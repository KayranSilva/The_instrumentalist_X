const test = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load");

const S = load(
  ["pitch", "exercise-score", "chord-theory", "chord", "chord-score"],
  "{ scoreChordSequence }",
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
  assert.equal(report.results[0].played, "?");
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
