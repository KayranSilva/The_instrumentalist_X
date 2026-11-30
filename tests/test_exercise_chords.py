import json
import sys
import unittest

sys.path.insert(0, "BackEnd")

from exercise import parse_chords, parse_notes  # noqa: E402

SONG = {"meter": "4/4", "pattern": "D-DU-UDU", "levels": ["facil", "medio"], "bars": [{"chord": "C", "bars": 2}, {"chord": "Am", "bars": 1}]}
ONLY_CHORDS = "Exercícios de acordes só estão disponíveis para violão, guitarra, ukulele e piano."


def song(**changes):
    return {**SONG, **changes}


class ParseChordsTest(unittest.TestCase):
    def test_free_valid(self):
        spec, error = parse_chords("chords_free", {"sequence": ["C", "Am"]}, "ukulele")
        self.assertIsNone(error)
        self.assertEqual(spec, {"sequence": ["C", "Am"]})

    def test_flat_rejected(self):
        spec, error = parse_chords("chords_free", {"sequence": ["Bb"]}, "violao")
        self.assertIsNone(spec)
        self.assertEqual(error, "Acorde inválido: Bb.")

    def test_song_valid(self):
        spec, error = parse_chords("chords_song", SONG, "violao")
        self.assertIsNone(error)
        self.assertEqual(spec, SONG)

    def test_song_errors(self):
        self.assertIn("batida", parse_chords("chords_song", song(pattern="--------"), "violao")[1])
        self.assertIsNotNone(parse_chords("chords_song", song(pattern="D-DU-U"), "violao")[1])
        self.assertIsNotNone(parse_chords("chords_song", song(meter="6/8"), "violao")[1])
        self.assertIsNotNone(parse_chords("chords_song", song(levels=[]), "violao")[1])
        self.assertIn("200", parse_chords("chords_song", song(bars=[{"chord": "C", "bars": 201}]), "violao")[1])

    def test_pattern_trailing_newline_rejected(self):
        self.assertIsNotNone(parse_chords("chords_song", song(pattern="D-DU-UDU\n"), "violao")[1])

    def test_free_limit(self):
        error = parse_chords("chords_free", {"sequence": ["C"] * 65}, "violao")[1]
        self.assertIn("64", error)

    def test_unsupported_instrument(self):
        for kind, raw in (("chords_free", {"sequence": ["C"]}), ("chords_song", SONG)):
            self.assertEqual(parse_chords(kind, raw, "violino"), (None, ONLY_CHORDS))

    def test_json_string(self):
        spec, error = parse_chords("chords_free", json.dumps({"sequence": ["G"]}), "piano")
        self.assertIsNone(error)
        self.assertEqual(spec, {"sequence": ["G"]})
        self.assertEqual(parse_chords("chords_free", "{x", "piano"), (None, "Gabarito inválido."))

    def test_empty_and_bad_kind(self):
        self.assertEqual(parse_chords("chords_free", None, "piano")[1], "O gabarito de acordes está vazio.")
        self.assertEqual(parse_chords("notes", {}, "piano")[1], "Tipo de exercício de acordes inválido.")


class ParseNotesTest(unittest.TestCase):
    def test_regression(self):
        self.assertEqual(parse_notes(["C4", "D4"]), (["C4", "D4"], None))


if __name__ == "__main__":
    unittest.main()
