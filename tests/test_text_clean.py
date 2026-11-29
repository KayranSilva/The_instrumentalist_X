import sys
import unittest

sys.path.insert(0, "tools/ingest")

from text_clean import (  # noqa: E402
    clean_pages,
    dehyphenate,
    normalize,
    page_quality,
    parse_pages,
    render_pages,
    strip_page_numbers,
    strip_repeated_lines,
)

LONG = "A escala maior é formada por tons e semitons na ordem tom, tom, semitom, tom, tom, tom, semitom. " * 2


class NormalizeTest(unittest.TestCase):
    def test_ligatures_invisible_and_spaces(self):
        self.assertEqual(normalize("ﬁgura­  de som​\r\n\n\n\nfim"), "figura de som\n\nfim")

    def test_removes_music_font_glyphs(self):
        self.assertEqual(normalize("Feira de Mangaio\n\n \nfim"), "Feira de Mangaio\n\n\nfim".replace("\n\n\n", "\n\n"))

    def test_nfc(self):
        self.assertEqual(normalize("média"), "média")


class DehyphenateTest(unittest.TestCase):
    def test_joins_broken_word(self):
        self.assertEqual(dehyphenate("harmo-\nnia"), "harmonia")

    def test_keeps_clitic(self):
        self.assertEqual(dehyphenate("é preciso fazê-\nlo devagar"), "é preciso fazê-lo devagar")


class PageNumbersTest(unittest.TestCase):
    def test_removes_number_only_lines(self):
        text = "Texto\n12\n- 3 -\nPágina 4 de 80\n5/80\nOutro 12 texto"
        self.assertEqual(strip_page_numbers(text), "Texto\nOutro 12 texto")


class RepeatedLinesTest(unittest.TestCase):
    def test_removes_header_seen_on_most_pages(self):
        pages = [f"Apostila de Teoria\nconteúdo {i} único\nRealCursos.Net todos os direitos reservados" for i in range(6)]
        cleaned = strip_repeated_lines(pages)
        for i, page in enumerate(cleaned):
            self.assertNotIn("Apostila de Teoria", page)
            self.assertNotIn("RealCursos", page)
            self.assertIn(f"conteúdo {i} único", page)

    def test_keeps_lines_that_differ_only_by_number(self):
        pages = [f"Exercício {i}\nToque a escala de dó maior." if i % 2 else f"Exercício {i}\nCante a nota lá." for i in range(6)]
        cleaned = strip_repeated_lines(pages)
        for i, page in enumerate(cleaned):
            self.assertIn(f"Exercício {i}", page)

    def test_short_documents_untouched(self):
        pages = ["Cabeçalho\na", "Cabeçalho\nb"]
        self.assertEqual(strip_repeated_lines(pages), pages)


class QualityTest(unittest.TestCase):
    def test_good_page(self):
        self.assertEqual(page_quality(LONG), (True, None))

    def test_short_page(self):
        ok, reason = page_quality("Figura 3")
        self.assertFalse(ok)
        self.assertIn("pouco texto", reason)

    def test_cid_garbage(self):
        ok, reason = page_quality("(cid:12)(cid:13) " * 30)
        self.assertFalse(ok)
        self.assertIn("corrompidos", reason)

    def test_chord_chart_rejected(self):
        page = "Sivuca e Glorinha Gadelha\nFeira de Mangaio\n" + "E7\nAm\nBm7(♭5)F\nE7\nAm\nDm7\nG7\nCG7Dm7\n" * 12
        ok, reason = page_quality(page)
        self.assertFalse(ok)

    def test_notation_residue_rejected(self):
        ok, _ = page_quality("&\n?\n42 ..\nŒ ! œ œ\nq = 97 %\n˙\n! œ œ# œ œ œ œ œ\nA m E7/B\n" * 6)
        self.assertFalse(ok)

    def test_table_of_contents_kept(self):
        toc = "SUMÁRIO\n" + "\n".join(f"Compositor Nome{i} Sobrenome ........ {i * 3}" for i in range(40))
        self.assertEqual(page_quality(toc), (True, None))

    def test_symbols_only(self):
        ok, _ = page_quality("| 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 |")
        self.assertFalse(ok)


class RoundTripTest(unittest.TestCase):
    def test_render_and_parse_keep_page_numbers(self):
        pages = clean_pages([LONG, "Figura", "Segunda " + LONG])
        text = render_pages(pages)
        self.assertIn("[[p. 2 ignorada]]", text)
        parsed = parse_pages(text)
        self.assertEqual([p for p, _ in parsed], [1, 3])
        self.assertTrue(parsed[1][1].startswith("Segunda"))


if __name__ == "__main__":
    unittest.main()
