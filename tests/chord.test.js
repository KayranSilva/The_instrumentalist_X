const test = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load");

const C = load(
  ["pitch", "exercise-score", "chord-theory", "chord"],
  "{ chromaAt, classifyChord, missingTones, detectStrums, detectStrumsAsync, detectChordSegments, detectChordSegmentsAsync, midiToFrequency, nameToMidi, CHORD_QUALITIES }",
);
const RATE = 44100;
// Valores criados no contexto do vm têm outro protótipo: copia para comparar.
const plain = (value) => JSON.parse(JSON.stringify(value));

/** Gerador pseudoaleatório determinístico (LCG) em [-1, 1). */
function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state / 4294967296) * 2 - 1;
  };
}

/** Corda dedilhada por Karplus-Strong: média de 2 amostras (perde agudos a cada volta,
 *  como a corda real) + passa-tudo de 1ª ordem para a afinação fracionária. */
function pluck(out, midi, time, seconds, amplitude, random) {
  const period = RATE / C.midiToFrequency(midi); // atraso total = N + 0,5 (média) + d (passa-tudo)
  let delay = Math.floor(period - 0.5);
  let d = period - 0.5 - delay;
  if (d < 0.1) { delay -= 1; d += 1; }
  const a = (1 - d) / (1 + d);
  const start = Math.round(time * RATE);
  const length = Math.min(Math.round(seconds * RATE), out.length - start);
  if (length <= 0) return;
  const line = new Float32Array(length + delay + 2);
  // Excitação: triângulo com o pico a 1/5 da corda (ponto de palheta) + ruído
  // suavizado em 1/8 do período (os harmônicos caem com o número do harmônico,
  // como na corda real: a corda grave quase não tem agudos), sem DC.
  const smooth = Math.max(1, Math.round((delay + 1) / 8));
  const noise = new Float32Array(delay + 1 + smooth);
  for (let i = 0; i < noise.length; i += 1) noise[i] = random();
  let mean = 0;
  for (let i = 0; i <= delay; i += 1) {
    const x = i / (delay + 1);
    let n = 0;
    for (let j = 0; j < smooth; j += 1) n += noise[i + j];
    line[i] = (x < 0.2 ? x / 0.2 : (1 - x) / 0.8) + (0.3 * n) / Math.sqrt(smooth);
    mean += line[i];
  }
  mean /= delay + 1;
  for (let i = 0; i <= delay; i += 1) line[i] -= mean;
  const decay = Math.exp((Math.log(0.25) * period) / RATE); // perda extra por volta: ¼ da amplitude por segundo (T60 ≈ 2,5 s)
  let previousX = 0;
  for (let n = delay + 1; n < line.length; n += 1) {
    const x = decay * 0.5 * (line[n - delay] + line[n - delay - 1]);
    line[n] = a * x + previousX - a * line[n - 1];
    previousX = x;
  }
  const fade = Math.round(0.005 * RATE);
  for (let i = 0; i < length; i += 1) {
    const release = i > length - fade ? (length - i) / fade : 1;
    out[start + i] += amplitude * release * line[i];
  }
}

const GUITAR_TUNING = [40, 45, 50, 55, 59, 64]; // E2 A2 D3 G3 B3 E4
const UKULELE_TUNING = [67, 60, 64, 69];        // G4 C4 E4 A4 (reentrante)
const GUITAR_SHAPES = {
  C: "x32010",
  G: "320003",
  D: "xx0232",
  Am: "x02210",
  Em: "022000",
  F: "133211",
};
const UKULELE_SHAPES = { C: "0003", G: "0232", Am: "2000", F: "2010" };

/** "x32010" → MIDI de cada corda tocada, na ordem das cordas (grave → aguda no violão). */
function shapeNotes(shape, tuning) {
  const notes = [];
  shape.split("").forEach((fret, i) => { if (fret !== "x") notes.push(tuning[i] + Number(fret)); });
  return notes;
}

/** Batida: as cordas começam defasadas de gapMs, na ordem da direção. */
function strum(out, notes, time, direction, { gapMs = 10, seconds = 1, amplitude = 0.25, seed = 1 } = {}) {
  const random = makeRandom(seed);
  const order = direction === "up" ? notes.slice().reverse() : notes;
  order.forEach((midi, i) => pluck(out, midi, time + (i * gapMs) / 1000, seconds, amplitude, random));
}

/** Várias batidas seguidas: cada corda soa até ser tocada de novo (como no violão de verdade). */
function strumPattern(out, notes, events, { gapMs = 10, amplitude = 0.25 } = {}) {
  const starts = events.map(({ time, direction }) => notes.map((_, s) => {
    const order = direction === "up" ? notes.length - 1 - s : s;
    return time + (order * gapMs) / 1000;
  }));
  events.forEach((_, e) => {
    const random = makeRandom(e + 7);
    notes.forEach((midi, s) => {
      const end = e + 1 < events.length ? starts[e + 1][s] + 0.003 : out.length / RATE;
      pluck(out, midi, starts[e][s], end - starts[e][s], amplitude, random);
    });
  });
}

/** Piano: senoides com 3 harmônicos, ataque curto e decaimento exponencial. */
function pianoChord(out, notes, time, seconds, amplitude = 0.2) {
  const start = Math.round(time * RATE);
  const length = Math.min(Math.round(seconds * RATE), out.length - start);
  notes.forEach((midi) => {
    const f = C.midiToFrequency(midi);
    for (let i = 0; i < length; i += 1) {
      const t = i / RATE;
      const release = Math.min(1, (length - i) / (0.01 * RATE));
      const envelope = Math.min(1, t / 0.005, release) * Math.exp(-t * 1.5);
      const w = 2 * Math.PI * f * t;
      out[start + i] += amplitude * envelope * (Math.sin(w) + 0.5 * Math.sin(2 * w) + 0.25 * Math.sin(3 * w));
    }
  });
}

const buffer = (seconds) => new Float32Array(Math.round(seconds * RATE));

function guitarChord(name, seconds = 1.2) {
  const out = buffer(seconds);
  strum(out, shapeNotes(GUITAR_SHAPES[name], GUITAR_TUNING), 0.05, "down", { seconds });
  return out;
}

test("piano: as 9 qualidades com tônica C e com tônica A", () => {
  const qualities = Object.keys(C.CHORD_QUALITIES);
  assert.equal(qualities.length, 9);
  [["C", 60], ["A", 57]].forEach(([root, midi]) => {
    qualities.forEach((quality) => {
      const notes = C.CHORD_QUALITIES[quality].map((interval) => midi + interval);
      const out = buffer(1.2);
      pianoChord(out, notes, 0.05, 1.1);
      const result = C.classifyChord(C.chromaAt(out, RATE, 0.1, 1.1, "piano"));
      assert.equal(result.chord, root + quality, `${root + quality}: veio ${result.chord} (${result.score.toFixed(3)})`);
    });
  });
});

test("violão: C, G, D, Am, Em, F", () => {
  Object.keys(GUITAR_SHAPES).forEach((name) => {
    const result = C.classifyChord(C.chromaAt(guitarChord(name), RATE, 0.1, 1.1, "violao"));
    assert.equal(result.chord, name, `${name}: veio ${result.chord} (${result.score.toFixed(3)})`);
  });
});

test("guitarra usa a mesma faixa: G reconhecido", () => {
  assert.equal(C.classifyChord(C.chromaAt(guitarChord("G"), RATE, 0.1, 1.1, "guitarra")).chord, "G");
});

test("ukulele: C (0003), G (0232), Am (2000), F (2010)", () => {
  Object.keys(UKULELE_SHAPES).forEach((name) => {
    const out = buffer(1.2);
    strum(out, shapeNotes(UKULELE_SHAPES[name], UKULELE_TUNING), 0.05, "down", { seconds: 1.15 });
    const result = C.classifyChord(C.chromaAt(out, RATE, 0.1, 1.1, "ukulele"));
    assert.equal(result.chord, name, `${name}: veio ${result.chord} (${result.score.toFixed(3)})`);
  });
});

test("Cmaj7: o acorde do gabarito (C) vence por preferência; sem preferência, Cmaj7", () => {
  const out = buffer(1.2);
  pianoChord(out, [60, 64, 67, 71], 0.05, 1.1);
  const chroma = C.chromaAt(out, RATE, 0.1, 1.1, "piano");
  assert.equal(C.classifyChord(chroma, "C").chord, "C");
  assert.equal(C.classifyChord(chroma).chord, "Cmaj7");
  // A preferência não transforma um acorde distante no do gabarito.
  assert.equal(C.classifyChord(chroma, "Am").chord, "Cmaj7");
});

test("missingTones: C sem as cordas que soam Mi → contém E; C completo → []", () => {
  const out = buffer(1.2);
  // x32010 sem a corda Ré (E3) e sem a Mi aguda (E4): x3x01x.
  strum(out, shapeNotes("x3x01x", GUITAR_TUNING), 0.05, "down", { seconds: 1.15 });
  const missing = Array.from(C.missingTones(C.chromaAt(out, RATE, 0.1, 1.1, "violao"), "C"));
  assert.ok(missing.indexOf("E") >= 0, `faltando: ${missing.join(",")}`);
  assert.deepEqual(plain(C.missingTones(C.chromaAt(guitarChord("C"), RATE, 0.1, 1.1, "violao"), "C")), []);
});

test("8 batidas a 120 BPM em colcheias: tempos ±15 ms e direção ↓↑ alternada", () => {
  const notes = shapeNotes(GUITAR_SHAPES.G, GUITAR_TUNING);
  const out = buffer(2.8);
  const expected = [];
  for (let i = 0; i < 8; i += 1) expected.push({ time: 0.4 + i * 0.25, direction: i % 2 === 0 ? "down" : "up" });
  strumPattern(out, notes, expected);
  const strums = C.detectStrums(out, RATE, "violao");
  assert.equal(strums.length, 8, `tempos: ${strums.map((s) => s.time.toFixed(3)).join(" ")}`);
  let right = 0;
  strums.forEach((s, i) => {
    assert.ok(Math.abs(s.time - expected[i].time) <= 0.015, `batida ${i + 1}: ${s.time.toFixed(3)} vs ${expected[i].time}`);
    assert.ok(s.strength > 0 && s.strength <= 1);
    if (s.direction === expected[i].direction && s.directionConfidence >= 0.6) right += 1;
  });
  assert.ok(right >= 7, `direções certas: ${right}/8 — ${strums.map((s) => `${s.direction}:${s.directionConfidence.toFixed(2)}`).join(" ")}`);
  assert.equal(Math.max(...strums.map((s) => s.strength)), 1);
});

test("detectStrumsAsync dá o mesmo resultado que detectStrums e informa o progresso", async () => {
  const out = buffer(2.8);
  const events = [];
  for (let i = 0; i < 8; i += 1) events.push({ time: 0.4 + i * 0.25, direction: i % 2 === 0 ? "down" : "up" });
  strumPattern(out, shapeNotes(GUITAR_SHAPES.G, GUITAR_TUNING), events);
  const progress = [];
  const strums = await C.detectStrumsAsync(out, RATE, "violao", (fraction) => progress.push(fraction));
  assert.deepEqual(plain(strums), plain(C.detectStrums(out, RATE, "violao")));
  assert.equal(strums.length, 8);
  assert.ok(progress.length > 0);
  assert.equal(progress[progress.length - 1], 1);
  progress.forEach((fraction, i) => assert.ok(fraction >= 0 && fraction <= 1 && (i === 0 || fraction >= progress[i - 1])));
});

test("ukulele: batidas ↓↑ detectadas, sem direção (afinação reentrante)", () => {
  const notes = shapeNotes(UKULELE_SHAPES.C, UKULELE_TUNING);
  const out = buffer(1.6);
  strumPattern(out, notes, [0, 1, 2, 3].map((i) => ({ time: 0.3 + i * 0.25, direction: i % 2 ? "up" : "down" })));
  const strums = C.detectStrums(out, RATE, "ukulele");
  assert.equal(strums.length, 4);
  strums.forEach((s, i) => {
    assert.ok(Math.abs(s.time - (0.3 + i * 0.25)) <= 0.015);
    assert.equal(s.direction, null);
    assert.equal(s.directionConfidence, 0);
  });
});

test("batida lenta (20 ms por corda, ~100 ms no total) ↓ e ↑ → uma batida só", () => {
  Object.keys(GUITAR_SHAPES).forEach((name) => {
    ["down", "up"].forEach((direction) => {
      const out = buffer(1.5);
      strumPattern(out, shapeNotes(GUITAR_SHAPES[name], GUITAR_TUNING), [{ time: 0.3, direction }], { gapMs: 20 });
      const strums = C.detectStrums(out, RATE, "violao");
      assert.equal(strums.length, 1, `${name} ${direction}: ${strums.map((s) => s.time.toFixed(3)).join(" ")}`);
      assert.ok(Math.abs(strums[0].time - 0.3) <= 0.015, `${name} ${direction}: ${strums[0].time.toFixed(3)}`);
    });
  });
});

test("8 colcheias a 180 BPM (10 ms por corda) → 8 batidas", () => {
  const step = 30 / 180;
  const events = [];
  for (let i = 0; i < 8; i += 1) events.push({ time: 0.4 + i * step, direction: i % 2 === 0 ? "down" : "up" });
  const out = buffer(0.4 + 8 * step + 0.5);
  strumPattern(out, shapeNotes(GUITAR_SHAPES.G, GUITAR_TUNING), events);
  const strums = C.detectStrums(out, RATE, "violao");
  assert.equal(strums.length, 8, `tempos: ${strums.map((s) => s.time.toFixed(3)).join(" ")}`);
  strums.forEach((s, i) => assert.ok(Math.abs(s.time - events[i].time) <= 0.015, `batida ${i + 1}: ${s.time.toFixed(3)} vs ${events[i].time.toFixed(3)}`));
});

test("piano: batidas sem direção", () => {
  const out = buffer(2.4);
  for (let i = 0; i < 8; i += 1) pianoChord(out, [60, 64, 67], 0.3 + i * 0.25, 0.24);
  const strums = C.detectStrums(out, RATE, "piano");
  assert.equal(strums.length, 8);
  strums.forEach((s) => {
    assert.equal(s.direction, null);
    assert.equal(s.directionConfidence, 0);
  });
});

test("ruído branco 0,05: nenhuma batida e nenhum acorde", () => {
  const random = makeRandom(99);
  const out = buffer(3);
  for (let i = 0; i < out.length; i += 1) out[i] = 0.05 * random();
  assert.deepEqual(plain(C.detectStrums(out, RATE, "violao")), []);
  assert.deepEqual(plain(C.detectChordSegments(out, RATE, "violao")), []);
});

function sequenceRecording() {
  const out = buffer(5.2);
  const c = shapeNotes(GUITAR_SHAPES.C, GUITAR_TUNING);
  const g = shapeNotes(GUITAR_SHAPES.G, GUITAR_TUNING);
  strum(out, c, 0.1, "down", { seconds: 1.5, seed: 11 });
  strum(out, c, 2.0, "down", { seconds: 1.5, seed: 12 }); // 0,4 s de silêncio antes
  strum(out, g, 3.5, "down", { seconds: 1.5, seed: 13 });
  return out;
}

test("sequência C · silêncio · C G → três trechos", () => {
  const segments = C.detectChordSegments(sequenceRecording(), RATE, "violao");
  assert.deepEqual(plain(segments.map((s) => s.chord)), ["C", "C", "G"]);
  segments.forEach((s) => {
    assert.ok(s.end - s.start >= 0.25);
    assert.equal(s.chroma.length, 12);
    assert.ok(s.score >= 0.6);
  });
  assert.ok(segments[0].end <= 2.0 && segments[1].start >= 1.6, `${segments[0].end} / ${segments[1].start}`);
});

test("detectChordSegmentsAsync dá o mesmo resultado e informa o progresso", async () => {
  const samples = sequenceRecording();
  const progress = [];
  const segments = await C.detectChordSegmentsAsync(samples, RATE, "violao", (fraction) => progress.push(fraction));
  assert.deepEqual(plain(segments), plain(C.detectChordSegments(samples, RATE, "violao")));
  assert.ok(progress.length > 0);
  assert.equal(progress[progress.length - 1], 1);
});

test("silêncio: cromagrama zerado e nenhum acorde", () => {
  const chroma = Array.from(C.chromaAt(buffer(2), RATE, 0, 2, "violao"));
  assert.deepEqual(chroma, new Array(12).fill(0));
  assert.equal(C.classifyChord(chroma).chord, null);
  assert.deepEqual(plain(C.detectStrums(buffer(2), RATE, "violao")), []);
  assert.deepEqual(plain(C.detectChordSegments(buffer(2), RATE, "violao")), []);
});
