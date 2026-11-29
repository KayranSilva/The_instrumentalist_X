import sys
import unittest

sys.path.insert(0, "tools/ingest")

from chunking import MAX_CHARS, MIN_CHARS, TARGET, build_chunks, chunk_markdown, chunk_pages, is_heading, pack  # noqa: E402

SENT = "A escala maior segue a ordem de tons e semitons e serve de base para a harmonia tonal. "
MUSIC = {"id": "teste", "dominio": "musica", "tipo": "pdf"}
GUIDE = {"id": "guia", "dominio": "plataforma", "tipo": "markdown"}


class HeadingTest(unittest.TestCase):
    def test_detects(self):
        for line in ("CLAVE DE SOL", "Capítulo 2", "PARTE III – MELODIA", "2.1 Escalas maiores"):
            self.assertTrue(is_heading(line), line)

    def test_rejects(self):
        for line in ("A escala maior é formada por tons.", "2/", "Ex.:", "DIVISÍVEL POR DOIS.", "1) MELODIA – É a combinação dos SONS SUCESSIVOS (dados uns após outros)."):
            self.assertFalse(is_heading(line), line)


class ChunkPagesTest(unittest.TestCase):
    def test_never_crosses_pages_and_keeps_page_number(self):
        pages = [(3, SENT * 30), (4, SENT * 5)]
        chunks = chunk_pages(pages)
        self.assertEqual({c["page"] for c in chunks}, {3, 4})
        for c in chunks:
            self.assertLessEqual(len(c["content"]), MAX_CHARS)
        self.assertTrue(all("" != c["content"].strip() for c in chunks))

    def test_size_and_overlap(self):
        chunks = chunk_pages([(1, SENT * 40)])
        self.assertGreater(len(chunks), 2)
        for c in chunks[:-1]:
            self.assertLessEqual(len(c["content"]), TARGET + len(SENT))
        first, second = chunks[0]["content"], chunks[1]["content"]
        self.assertTrue(second[:60] in first, "o trecho seguinte deve começar com o fim do anterior")

    def test_short_tail_is_merged(self):
        units = [(SENT * 13, None), ("Fim curto.", None)]
        chunks = pack(units)
        self.assertGreaterEqual(len(chunks[-1][0]), MIN_CHARS)
        self.assertIn("Fim curto.", chunks[-1][0])

    def test_section_carries_across_pages(self):
        chunks = chunk_pages([(1, "CLAVE DE SOL\n" + SENT * 3), (2, SENT * 3)])
        self.assertEqual(chunks[0]["section"], "CLAVE DE SOL")
        self.assertEqual(chunks[-1]["section"], "CLAVE DE SOL")

    def test_lines_of_paragraph_are_joined(self):
        chunks = chunk_pages([(1, "A escala maior segue a ordem\nde tons e semitons. " + SENT * 2)])
        self.assertIn("a ordem de tons", chunks[0]["content"])


class MarkdownTest(unittest.TestCase):
    MD = "# Guia\n\nIntro do guia que explica tudo.\n\n## XP e nível\n\nConcluir dá +20 XP.\nA cada 100 XP sobe de nível.\n\n## Planos\n\nPagamento simulado."

    def test_one_chunk_per_section(self):
        chunks = chunk_markdown(self.MD)
        self.assertEqual([c["section"] for c in chunks], ["Introdução", "XP e nível", "Planos"])
        self.assertTrue(chunks[1]["content"].startswith("XP e nível. Concluir dá +20 XP. A cada 100 XP"))
        self.assertIsNone(chunks[1]["page"])

    def test_build_chunks_metadata_and_stable_hash(self):
        a = build_chunks(GUIDE, self.MD)
        b = build_chunks(GUIDE, self.MD)
        self.assertEqual([c["content_hash"] for c in a], [c["content_hash"] for c in b])
        self.assertEqual([c["chunk_index"] for c in a], [0, 1, 2])
        self.assertTrue(all(c["dominio"] == "plataforma" and c["source_id"] == "guia" for c in a))
        self.assertEqual(len({c["content_hash"] for c in a}), 3)

    def test_build_chunks_from_pdf_text(self):
        text = "[[p. 1]]\n" + SENT * 3 + "\n\n[[p. 2 ignorada]]\n\n[[p. 3]]\n" + SENT * 2
        chunks = build_chunks(MUSIC, text)
        self.assertEqual([c["page"] for c in chunks], [1, 3])


if __name__ == "__main__":
    unittest.main()
