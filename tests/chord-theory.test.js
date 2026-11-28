const test = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load");

const T = load(["pitch", "exercise-score", "chord-theory"], "{ normalizeChordName, chordPitchClasses, chordToneNames, parseSequenceText, parseSongText, formatSongText, slotsPerBar, patternToArrows, expandSongBars, validateChordSpec, supportsChords, CHORD_INSTRUMENTS, CHORD_QUALITIES }");
// Valores criados no contexto do vm têm outro protótipo: copia para comparar.
const plain = (value) => JSON.parse(JSON.stringify(value));

test("normalizeChordName converte bemóis e valida o vocabulário", () => {
  assert.equal(T.normalizeChordName("Bb"), "A#");
  assert.equal(T.normalizeChordName("Ebm"), "D#m");
  assert.equal(T.normalizeChordName("Gbmaj7"), "F#maj7");
  assert.equal(T.normalizeChordName("C#7"), "C#7");
  assert.equal(T.normalizeChordName(" Am "), "Am");
  assert.equal(T.normalizeChordName("Cb"), null);
  assert.equal(T.normalizeChordName("Cm9"), null);
  assert.equal(T.normalizeChordName("C/G"), null);
  assert.equal(T.normalizeChordName(""), null);
  assert.equal(T.normalizeChordName("dbm7"), null);
  assert.equal(T.normalizeChordName("H"), null);
});

test("chordPitchClasses e chordToneNames", () => {
  assert.deepEqual(plain(T.chordPitchClasses("C")), [0, 4, 7]);
  assert.deepEqual(plain(T.chordPitchClasses("A#m")), [10, 1, 5]);
  assert.deepEqual(plain(T.chordPitchClasses("Bdim")), [11, 2, 5]);
  assert.equal(T.chordPitchClasses("Xyz"), null);
  assert.deepEqual(plain(T.chordToneNames("G7")), ["G", "B", "D", "F"]);
});

test("supportsChords", () => {
  assert.equal(T.supportsChords("ukulele"), true);
  assert.equal(T.supportsChords("violino"), false);
});

test("parseSequenceText", () => {
  assert.deepEqual(plain(T.parseSequenceText("C  Am bb G")), { chords: ["C", "Am", "A#", "G"], invalid: null });
  assert.equal(T.parseSequenceText("C Hm").invalid, "Hm");
});

test("parseSongText e formatSongText", () => {
  const r = T.parseSongText("G*2 C D");
  assert.deepEqual(plain(r.bars), [{ chord: "G", bars: 2 }, { chord: "C", bars: 1 }, { chord: "D", bars: 1 }]);
  assert.equal(r.invalid, null);
  assert.equal(T.formatSongText(r.bars), "G*2 C D");
  assert.equal(T.parseSongText("G*0").invalid, "G*0");
  assert.equal(T.parseSongText("G*x").invalid, "G*x");
});

test("patternToArrows e slotsPerBar", () => {
  assert.equal(T.patternToArrows("D-DU-UDU"), "↓·↓↑·↑↓↑");
  assert.equal(T.slotsPerBar("4/4"), 8);
  assert.equal(T.slotsPerBar("3/4"), 6);
});

test("expandSongBars", () => {
  const out = T.expandSongBars({ meter: "4/4", levels: ["facil"], pattern: "D-DU-UDU", bars: [{ chord: "G", bars: 2 }, { chord: "C", bars: 1, pattern: "D-D-D-D-" }] });
  assert.equal(out.length, 3);
  assert.equal(out[2].pattern, "D-D-D-D-");
  assert.equal(out[1].chord, "G");
  assert.equal(out[1].pattern, "D-DU-UDU");
  assert.equal(out[2].index, 2);
});

test("validateChordSpec", () => {
  const song = (over) => ({ meter: "4/4", levels: ["facil", "medio"], pattern: "D-DU-UDU", bars: [{ chord: "G", bars: 2 }], ...over });
  assert.equal(T.validateChordSpec("chords_free", { sequence: ["C", "Am"] }), null);
  assert.match(T.validateChordSpec("chords_free", { sequence: Array(65).fill("C") }), /64/);
  assert.ok(T.validateChordSpec("chords_free", { sequence: [] }));
  assert.ok(T.validateChordSpec("chords_free", { sequence: ["Cm9"] }));
  assert.equal(T.validateChordSpec("chords_song", song({})), null);
  assert.ok(T.validateChordSpec("chords_song", song({ pattern: "--------" })));
  assert.ok(T.validateChordSpec("chords_song", song({ pattern: "D-DU-U" })));
  assert.equal(T.validateChordSpec("chords_song", song({ meter: "3/4", pattern: "D-DU-U" })), null);
  assert.match(T.validateChordSpec("chords_song", song({ bars: [{ chord: "G", bars: 201 }] })), /200/);
  assert.ok(T.validateChordSpec("chords_song", song({ levels: [] })));
  assert.ok(T.validateChordSpec("chords_song", song({ levels: ["turbo"] })));
  assert.ok(T.validateChordSpec("chords_song", song({ meter: "6/8" })));
  assert.ok(T.validateChordSpec("chords_song", song({ bars: [{ chord: "G", bars: 1, pattern: "DDD" }] })));
  assert.ok(T.validateChordSpec("notes", {}));
  assert.ok(T.validateChordSpec("chords_free", null));
});

test("validateChordSpec rejeita entradas malformadas", () => {
  const song = (over) => ({ meter: "4/4", levels: ["facil"], pattern: "D-DU-UDU", bars: [{ chord: "G", bars: 2 }], ...over });
  const bad = (spec, re) => {
    const msg = T.validateChordSpec("chords_song", spec);
    assert.ok(msg);
    if (re) assert.match(msg, re);
  };
  bad(song({ pattern: "D-DU-UDX" }));
  bad(song({ pattern: "d-du-udu" }));
  bad(song({ bars: [{ chord: "G", bars: 1.5 }] }));
  bad(song({ bars: [{ chord: "G", bars: 0 }] }));
  bad(song({ bars: "G" }));
  bad(song({ bars: [{ chord: 5, bars: 1 }] }));
  bad(song({ levels: [3] }));
  bad(song({ meter: "3/4", pattern: "D-DU-U", bars: [{ chord: "G", bars: 1, pattern: "D-DU-UDU" }] }));
  bad(song({ bars: [{ chord: "G", bars: 101 }, { chord: "C", bars: 100 }] }), /200/);
  assert.ok(T.validateChordSpec("chords_free", { sequence: "C Am" }));
  assert.equal(T.validateChordSpec("chords_free", { sequence: [5] }), "Acorde inválido.");
});
