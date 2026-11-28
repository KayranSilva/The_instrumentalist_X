# Reconhecimento de acordes e batida — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar dois tipos de exercício de áudio — sequência livre de acordes e música (acordes + batida) — para violão, guitarra, ukulele e piano, sem quebrar o exercício de notas.

**Architecture:** Mesmo padrão do exercício de notas: um `lesson_exercises` ganha `kind` + `chords`; detecção (`chord.ts`) e avaliação (`chord-score.ts`) são funções puras em TS, sem dependências, carregadas como scripts globais e testadas no Node via `tests/load.js`; `admin-chords.ts` concentra o editor do professor; `practice.ts` ramifica por `kind`; o backend Python só valida e grava.

**Tech Stack:** TypeScript 5.9 (`module: none`, um `.js` por arquivo), Web Audio, `node --test`, Python 3 stdlib (`unittest`), Supabase/Postgres (SQL migration).

**Spec:** `docs/superpowers/specs/2026-11-28-reconhecimento-acordes-design.md` (ler junto; este plano argumenta a partir dele).

> **Sem git:** a pasta não é um repositório git. Onde um plano normal teria "commit", este tem **Checkpoint**: rodar `npm test` (e os testes Python, quando houver) e só seguir com tudo verde. Se o dono iniciar um repositório, cada checkpoint vira um commit.

## Global Constraints

- Nada de framework, bundler ou biblioteca externa no front; a análise de áudio roda no navegador; o backend só repassa o token ao Supabase.
- Exercícios de notas existentes (dados, telas, `tests/pitch.test.js`, `tests/exercise-score.test.js`) continuam funcionando sem mudança de comportamento.
- Instrumentos com acordes: `violao`, `guitarra`, `ukulele`, `piano`. Violino e canto só notas; bateria e composição sem exercício.
- Vocabulário: tônicas `C C# D D# E F F# G G# A A# B` × qualidades `"" m 7 m7 maj7 sus2 sus4 dim aug`. Gravado só com sustenido; bemol aceito na digitação e convertido. Sem baixo invertido.
- Regex de acorde (front e back idênticos): `^(C|C#|D|D#|E|F|F#|G|G#|A|A#|B)(m|7|m7|maj7|sus2|sus4|dim|aug)?$`.
- Compasso `4/4` (8 casas de colcheia) ou `3/4` (6 casas). Casa = `D` (↓), `U` (↑) ou `-` (pausa) no armazenamento; interface mostra `↓ ↑ ·`. Pelo menos uma batida por padrão.
- Limites: 1–64 acordes no modo livre; 1–200 compassos no total no modo música.
- Níveis: os de `DIFFICULTIES` (Fácil 60 / Médio 120 / Difícil 180 BPM em semínima; tolerância ±150/100/70 ms). Modo música oferece só os níveis em `levels` (padrão `["facil","medio"]`, mínimo 1).
- Direção da batida e nota fraca do acorde são **avisos**: nunca entram em porcentagem.
- Batida a mais = ataque **forte** em casa `-`: entra no denominador de "batidas no tempo". Ataques fracos são ignorados.
- Troca atrasada: só a 1ª batida do compasso no acorde antigo → compasso certo + aviso; maioria das batidas no acorde antigo → compasso errado.
- XP: `accuracy_percent` = % de compassos (música) ou acordes (livre) certos; `on_time_percent` = % de batidas no tempo (música) ou igual a `accuracy_percent` (livre). Banco de XP não muda.
- Textos da interface em português, mesmo tom do exercício de notas.

## Review Focus

1. **Gravação muito curta ou silêncio total** (aluno clica Parar logo, microfone mudo): relatório com 0% e dica, sem exceção, sem divisão por zero. → teste em Task 4 e Task 5.
2. **Exercício salvo como acorde num instrumento que depois muda para violino** (ou dado antigo inválido no banco): a tela do aluno mostra "Este instrumento ainda não tem prática com acordes." em vez de quebrar; o backend recusa salvar. → teste em Task 2 (Python) e verificação manual em Task 8.
3. **Exercício de notas antigo** (linha sem `kind` preenchido pelo cliente, `chords = null`): `GET` continua devolvendo `kind: "notes"` e a tela atual. → teste em Task 2.
4. **Padrão de batida só com pausas ou com tamanho errado para o compasso** (`"--------"`, 6 casas em 4/4): recusado no front e no back com mensagem clara. → testes em Task 1 e Task 2.
5. **Aluno que bate em todas as colcheias num padrão com pausas**: não chega a 80% de batidas no tempo (não ganha bônus). → teste em Task 5.

---

### Task 0: Corrigir para onde o build compila (problema pré-existente)

Hoje `tsconfig.json` compila para `FrontEnd/*.js`, mas todas as páginas carregam `FrontEnd/js/*.js`. `FrontEnd/js/practice.js` e `FrontEnd/js/home.js` estão desatualizados (sem o XP da prática). Sem esta correção, nada do que for feito aparece no navegador.

**Files:**
- Modify: `tsconfig.json` (`outDir`)
- Modify: `tests/load.js:9`
- Delete: `FrontEnd/admin-plans.js`, `FrontEnd/admin.js`, `FrontEnd/exercise-score.js`, `FrontEnd/home.js`, `FrontEnd/metronome.js`, `FrontEnd/pitch.js`, `FrontEnd/plans.js`, `FrontEnd/practice.js`, `FrontEnd/register.js`, `FrontEnd/reset.js`, `FrontEnd/script.js`, `FrontEnd/session.js` (saídas compiladas antigas na raiz de `FrontEnd/`, não referenciadas por nenhum HTML)

**Interfaces:**
- Produces: `npm run build` escreve em `FrontEnd/js/<nome>.js`; `load(names, expr)` lê de `FrontEnd/js/<nome>.js`.

- [ ] **Step 1:** Em `tsconfig.json`, `"outDir": "FrontEnd/js"`. Em `tests/load.js`, o caminho passa a `path.join(__dirname, "..", "FrontEnd", "js", \`${name}.js\`)`.
- [ ] **Step 2:** Rodar `npm test`. Esperado: todos os testes atuais passam.
- [ ] **Step 3:** Confirmar que `FrontEnd/js/practice.js` agora contém `award_practice_xp`/`/practice` (`grep -c "/practice" FrontEnd/js/practice.js` ≥ 1). Apagar os 12 `.js` listados da raiz de `FrontEnd/` (os `.js` sem `.ts` em `FrontEnd/js/` — `community.js`, `landing.js`, `profile.js` — ficam).
- [ ] **Step 4:** No README, seção Frontend: "cada arquivo compila para `FrontEnd/js/<nome>.js`, usado pelo HTML".
- [ ] **Checkpoint:** `npm test` verde.

---

### Task 1: Teoria de acordes (`chord-theory.ts`)

Funções puras compartilhadas por detecção, avaliação, painel e tela do aluno.

**Files:**
- Create: `FrontEnd/src/chord-theory.ts`
- Test: `tests/chord-theory.test.js`

**Interfaces:**
- Consumes: `NOTE_NAMES` de `pitch.ts`; tipo `DifficultyId` de `exercise-score.ts` (tipos são globais com `module: none`).
- Produces (globais):
  ```ts
  type ExerciseKind = "notes" | "chords_free" | "chords_song";
  type ChordMeter = "4/4" | "3/4";
  type SongBar = { chord: string; bars: number; pattern?: string };
  type ChordFreeSpec = { sequence: string[] };
  type ChordSongSpec = { meter: ChordMeter; levels: DifficultyId[]; pattern: string; bars: SongBar[] };
  type ExpandedBar = { index: number; chord: string; pattern: string };
  const CHORD_INSTRUMENTS: string[];               // ["violao","guitarra","ukulele","piano"]
  const CHORD_QUALITIES: Record<string, number[]>; // ""→[0,4,7] m→[0,3,7] 7→[0,4,7,10] m7→[0,3,7,10] maj7→[0,4,7,11] sus2→[0,2,7] sus4→[0,5,7] dim→[0,3,6] aug→[0,4,8]
  const CHORD_NAME_PATTERN: RegExp;
  function supportsChords(slug: string): boolean;
  function normalizeChordName(input: string): string | null; // "Bb"→"A#", "Dbm7"→"C#m7", "Am"→"Am", "dbm7"→null (tônica maiúscula), "H"→null
  function chordPitchClasses(name: string): number[] | null; // "C"→[0,4,7]; "A#m"→[10,1,5]
  function chordToneNames(name: string): string[];           // "C"→["C","E","G"]
  function parseSequenceText(text: string): { chords: string[]; invalid: string | null };
  function parseSongText(text: string): { bars: SongBar[]; invalid: string | null }; // "G*2 C D" → [{G,2},{C,1},{D,1}]
  function formatSongText(bars: SongBar[]): string;          // inverso: "G*2 C D"
  function slotsPerBar(meter: ChordMeter): number;           // 8 | 6
  function patternToArrows(pattern: string): string;         // "D-DU-UDU" → "↓·↓↑·↑↓↑"
  function expandSongBars(spec: ChordSongSpec): ExpandedBar[]; // um item por compasso, com o padrão efetivo
  function validateChordSpec(kind: ExerciseKind, spec: unknown): string | null; // null = válido; senão mensagem em português
  ```

- [ ] **Step 1: Escrever `tests/chord-theory.test.js`** (carregar com `load(["pitch", "exercise-score", "chord-theory"], "{ ... }")`), com:
  - `normalizeChordName`: `"Bb"→"A#"`, `"Ebm"→"D#m"`, `"Gbmaj7"→"F#maj7"`, `"C#7"→"C#7"`, `" Am "→"Am"`, `"Cb"→null`, `"Cm9"→null`, `"C/G"→null`, `""→null`.
  - `chordPitchClasses("C")` = `[0,4,7]`; `("A#m")` = `[10,1,5]`; `("Bdim")` = `[11,2,5]`; `("Xyz")` = `null`.
  - `chordToneNames("G7")` = `["G","B","D","F"]`.
  - `parseSequenceText("C  Am bb G")` → `{ chords: ["C","Am","A#","G"], invalid: null }`; `("C Hm")` → `invalid: "Hm"`.
  - `parseSongText("G*2 C D")` → bars `[{chord:"G",bars:2},{chord:"C",bars:1},{chord:"D",bars:1}]`; `("G*0")` → `invalid: "G*0"`; `formatSongText` do resultado = `"G*2 C D"`.
  - `patternToArrows("D-DU-UDU")` = `"↓·↓↑·↑↓↑"`.
  - `expandSongBars({ meter:"4/4", levels:["facil"], pattern:"D-DU-UDU", bars:[{chord:"G",bars:2},{chord:"C",bars:1,pattern:"D-D-D-D-"}] })` → 3 itens; `[2].pattern === "D-D-D-D-"`; `[1].chord === "G"`.
  - `validateChordSpec`: livre válido → `null`; livre com 65 acordes → mensagem contendo `"64"`; música com `pattern: "--------"` → mensagem; com `pattern` de 6 casas em `4/4` → mensagem; total de compassos 201 → mensagem contendo `"200"`; `levels: []` → mensagem; `levels: ["turbo"]` → mensagem; `meter: "6/8"` → mensagem.
- [ ] **Step 2:** `npm test` → falha (arquivo `chord-theory.js` não existe).
- [ ] **Step 3:** Implementar `FrontEnd/src/chord-theory.ts` com as assinaturas acima. Bemóis aceitos: `Db Eb Gb Ab Bb` (outros → `null`). Tônica exige maiúscula; qualidade é comparada exatamente.
- [ ] **Step 4:** `npm test` → passa.
- [ ] **Checkpoint.**

---

### Task 2: Banco e backend

**Files:**
- Create: `supabase/migrations/20261128000000_lesson_exercises_chords.sql`
- Modify: `BackEnd/exercise.py` (`parse_notes` fica; novas `parse_chords`, `_load`, `get_exercise`, `save_exercise`)
- Test: `tests/test_exercise_chords.py`

**Interfaces:**
- Consumes: formato de Task 1 (mesmos limites e regex).
- Produces:
  - `GET /content/<id>/exercise` → campos atuais + `kind: "notes"|"chords_free"|"chords_song"` + `chords: dict | None`.
  - `PUT /admin/content/<id>/exercise` aceita `kind` (padrão `"notes"`) e `chords` (JSON). Para `kind != "notes"`: `notes` gravado `null`, referência opcional.
  - Python: `parse_chords(kind: str, raw: Any, instrument_slug: str) -> Tuple[Optional[Dict[str, Any]], Optional[str]]`; `CHORD_INSTRUMENTS = {"violao","guitarra","ukulele","piano"}`.

- [ ] **Step 1: Migration.** `alter table public.lesson_exercises`: `add column kind text not null default 'notes' check (kind in ('notes','chords_free','chords_song'))`, `add column chords jsonb`, `alter column notes drop not null`; trocar o `check` de `notes` por um que aceite `null`; novo `check ((kind = 'notes' and notes is not null) or (kind <> 'notes' and chords is not null and jsonb_typeof(chords) = 'object'))`. Comentário no topo no estilo das outras migrations. RLS não muda. Adicionar a migration à lista do README.
- [ ] **Step 2: Escrever `tests/test_exercise_chords.py`** (`unittest`; `sys.path.insert(0, "BackEnd")`; importar só `parse_chords` e `parse_notes` — o módulo importa `supabase_client`, que só lê `.env`, sem rede). Casos:
  - livre válido `{"sequence": ["C","Am"]}` em `ukulele` → spec igual, erro `None`.
  - acorde com bemol `"Bb"` → erro (o backend só aceita a forma normalizada).
  - `chords_song` válido em `violao` com `meter "4/4"`, `pattern "D-DU-UDU"`, `levels ["facil","medio"]` → ok.
  - pattern `"--------"` → erro; pattern de 6 casas em 4/4 → erro; `meter "6/8"` → erro; `levels []` → erro; 201 compassos → erro contendo `"200"`; 65 acordes → erro contendo `"64"`.
  - qualquer kind de acorde em `violino` → erro `"Exercícios de acordes só estão disponíveis para violão, guitarra, ukulele e piano."`.
  - `chords` como string JSON é aceito (igual a `parse_notes`).
  - `parse_notes` continua aceitando `["C4","D4"]` (regressão).
- [ ] **Step 3:** `python -m unittest tests/test_exercise_chords.py -v` → falha (`parse_chords` não existe).
- [ ] **Step 4: Implementar** `parse_chords` (mesmas mensagens de erro que `validateChordSpec`, ver Task 1) e ajustar:
  - `_load`: `select` de `lesson_exercises` inclui `kind,chords`.
  - `get_exercise`: devolve `kind` (padrão `"notes"` se ausente) e `chords`.
  - `save_exercise`: lê `kind` do payload (inválido → 400 `"Tipo de exercício inválido."`); se `notes`, fluxo atual intacto; se acorde, valida com `parse_chords(kind, payload.get("chords"), instrument_slug)` usando `item["instruments"]["slug"]`, grava `{"kind", "chords", "notes": None, ...}`, e quando não há referência (aula com link, sem upload) grava `reference_asset_id: None` em vez de devolver o erro "envie um áudio de referência". Mensagem de sucesso: `"Gabarito salvo (N acordes)."` ou `"Gabarito salvo (N compassos)."`.
- [ ] **Step 5:** `python -m unittest tests/test_exercise_chords.py -v` → passa. Adicionar ao `package.json` o script `"test:py": "python -m unittest discover -s tests -p \"test_*.py\""` e citar no README.
- [ ] **Checkpoint:** `npm test` e `npm run test:py` verdes.

---

### Task 3: Detecção (`chord.ts`)

**Files:**
- Create: `FrontEnd/src/chord.ts`
- Test: `tests/chord.test.js`

**Interfaces:**
- Consumes: `INSTRUMENT_RANGES`, `midiToFrequency`, `decimate`, `NOTE_NAMES` (pitch.ts); `chordPitchClasses`, `chordToneNames`, `CHORD_QUALITIES` (Task 1).
- Produces:
  ```ts
  type Strum = { time: number; strength: number; direction: "down" | "up" | null; directionConfidence: number };
  type ChordSegment = { chord: string | null; start: number; end: number; score: number; chroma: number[] };
  function chromaAt(samples: Float32Array, sampleRate: number, from: number, to: number, slug: string): number[]; // 12 valores, máx = 1 (tudo 0 se silêncio)
  function classifyChord(chroma: number[], prefer?: string): { chord: string | null; score: number };
  function missingTones(chroma: number[], chord: string): string[];     // nomes das notas do acorde com energia < 0,25 × a mais forte delas
  function detectStrums(samples: Float32Array, sampleRate: number, slug: string): Strum[];
  function detectChordSegments(samples: Float32Array, sampleRate: number, slug: string): ChordSegment[];
  function detectChordSegmentsAsync(samples: Float32Array, sampleRate: number, slug: string, onProgress?: (fraction: number) => void): Promise<ChordSegment[]>;
  ```

Abordagem (o que a assinatura não decide):
- FFT radix-2 própria (sem dependências). Cromagrama: sinal decimado para ~11 kHz, janela Hann de 4096, salto ~46 ms; cada bin dentro da faixa do instrumento soma magnitude na classe de nota `round(12·log2(f/440)+69) mod 12`; normaliza pelo máximo.
- `classifyChord`: similaridade de cosseno com modelos binários (tônica com peso 1,5) de todo o vocabulário; `score < 0,6` → `chord: null`. `prefer` vence se ficar a até 0,03 do melhor (resolve C × Cmaj7 a favor do gabarito).
- `detectStrums`: fluxo espectral (janela 1024, salto ~5,8 ms em ~22 kHz), pico com limiar adaptativo (mediana móvel + fração) e período refratário de 60 ms; `strength` = altura do pico normalizada pelo maior da gravação. Direção: instante em que a energia de banda grave (< 350 Hz) e aguda (> 1200 Hz) passa 50% do seu pico nos 40 ms após o ataque; grave antes → `"down"`, aguda antes → `"up"`; `directionConfidence = min(1, |Δt| / 8 ms)`. Piano → `direction: null`, confiança 0.
- `detectChordSegments`: acorde por quadro de cromagrama → filtro de moda de 5 → trechos ≥ 250 ms; trecho do mesmo acorde é dividido quando há silêncio ≥ 200 ms entre ataques (permite `C C` na sequência). `chroma` = média do trecho.

- [ ] **Step 1: Escrever `tests/chord.test.js`.** Síntese no teste: Karplus-Strong para cordas (violão E2 A2 D3 G3 B3 E4 com desenhos abertos; ukulele G4 C4 E4 A4), senoides com 3 harmônicos para piano; `strum(notes, time, direction, gapMs=10)` defasa o início das cordas. Casos:
  - Para cada uma das 9 qualidades com tônica C e com tônica A (piano), `classifyChord(chromaAt(...)).chord` = o nome esperado.
  - Violão: C, G, D, Am, Em, F (desenhos abertos/pestana) → reconhecidos.
  - Ukulele: C (0003), G (0232), Am (2000), F (2010) → reconhecidos.
  - `classifyChord(chromaDeCmaj7, "C")` → `"C"` (preferência); sem `prefer` → `"Cmaj7"`.
  - C sem a corda do Mi → `missingTones(chroma, "C")` contém `"E"`; C completo → `[]`.
  - 8 batidas a 120 BPM em colcheia (0,25 s) → 8 `Strum` com `time` a ±15 ms; ↓ alternado com ↑ no violão → `direction` certa em ≥ 7 de 8 com `directionConfidence ≥ 0,6`.
  - Piano → todas as `direction === null`.
  - Ruído branco 0,05 → `detectStrums` = `[]` e `detectChordSegments` = `[]`.
  - Sequência C (1,5 s) silêncio 0,4 s C (1,5 s) G (1,5 s) → segmentos `["C","C","G"]`.
  - Silêncio puro de 2 s → `chromaAt` tudo 0 e `classifyChord` → `chord: null`.
- [ ] **Step 2:** `npm test` → falha.
- [ ] **Step 3:** Implementar `chord.ts`. Ajustar limiares até passar; anotar os valores finais numa constante `CHORD_SETTINGS` no topo, como `PITCH_SETTINGS`.
- [ ] **Step 4:** `npm test` → passa (inclusive os testes antigos).
- [ ] **Checkpoint.**

---

### Task 4: Avaliação da sequência livre (`chord-score.ts`, parte 1)

**Files:**
- Create: `FrontEnd/src/chord-score.ts`
- Modify: `FrontEnd/src/exercise-score.ts` — `worstStretch` passa a genérica: `function worstStretch<T>(results: T[], isProblem: (r: T) => boolean): string` (sem mudança de comportamento)
- Test: `tests/chord-score.test.js`

**Interfaces:**
- Consumes: `ChordSegment`, `missingTones` (Task 3), `worstStretch`, `percent` (exercise-score.ts).
- Produces:
  ```ts
  type ChordStatus = "ok" | "wrong" | "missing";
  type ChordFreeResult = { index: number; expected: string; played: string | null; status: ChordStatus; missingTones: string[] };
  type ChordFreeReport = { total: number; correct: number; correctPercent: number; extras: number;
    results: ChordFreeResult[]; problems: string[]; warnings: string[]; tip: string };
  function scoreChordSequence(expected: string[], segments: ChordSegment[]): ChordFreeReport;
  ```

- [ ] **Step 1: Escrever testes** (segmentos montados à mão; `chroma` com 1 nas notas do acorde tocado):
  - perfeita `["C","Am","F","G"]` → `correctPercent 100`, `extras 0`, `problems []`, `tip "Muito bem! Todos os acordes saíram certos."`.
  - pulou `Am` → `results[1].status "missing"`, os outros `"ok"` (alinhamento não desliza), `problems` contém `"Acorde 2: faltou Am."`.
  - trocou `F` por `Dm` → `results[2]` `{status:"wrong", played:"Dm"}`, problema `"Acorde 3: tocou Dm em vez de F."`.
  - um `G` a mais no fim → `extras 1`, `correctPercent 100`.
  - C sem Mi (chroma do Mi = 0) → status `"ok"`, `missingTones ["E"]`, `warnings` contém `"Acorde 1 (C): o E não apareceu. Confira se alguma corda está abafada."`.
  - segmento com `chord: null` conta como tocado errado (`played: "?"`).
  - `segments []` → `correctPercent 0`, todos `"missing"`, sem exceção; `tip` = `"Repita focando no acorde C."` (o primeiro com problema).
  - < 90% → `tip "Repita focando no acorde X."` onde X é o acorde esperado com mais problemas (empate: o primeiro).
- [ ] **Step 2:** `npm test` → falha.
- [ ] **Step 3:** Implementar com alinhamento por distância de edição (custo 1 para inserção/remoção/troca, 0 para igual) e reconstrução do caminho; trocas → `"wrong"`, remoções → `"missing"`, inserções → `extras`. `missingTones` só para `"ok"`.
- [ ] **Step 4:** `npm test` → passa.
- [ ] **Checkpoint.**

---

### Task 5: Avaliação do modo música (`chord-score.ts`, parte 2)

**Files:**
- Modify: `FrontEnd/src/chord-score.ts`
- Test: `tests/chord-score.test.js`

**Interfaces:**
- Consumes: `ChordSongSpec`, `expandSongBars`, `slotsPerBar` (Task 1); `Strum`, `classifyChord`, `missingTones` (Task 3); `difficultyForBpm`, `percent`, `worstStretch`.
- Produces:
  ```ts
  type StrumStatus = "ok" | "timing" | "missing";
  type StrumResult = { bar: number; slot: number; expected: "D" | "U"; status: StrumStatus; deviationMs: number | null; direction: "down" | "up" | null };
  type BarStatus = "ok" | "wrong" | "missing";
  type BarResult = { index: number; expected: string; played: string | null; status: BarStatus; lateChange: boolean; missingTones: string[] };
  type ChordSongReport = { totalBars: number; correctBars: number; chordPercent: number;
    expectedStrums: number; onTimeStrums: number; extraStrums: number; strumPercent: number;
    tendencyMs: number | null; tendencyMessage: string | null;
    bars: BarResult[]; strums: StrumResult[]; problems: string[]; warnings: string[]; tip: string };
  function scoreChordSong(spec: ChordSongSpec, strums: Strum[], chromaFor: (from: number, to: number) => number[], bpm: number, startTime: number): ChordSongReport;
  ```

Regras (do spec, valores fixos):
- Casa `k` do compasso `b` em `startTime + (b·slotsPerBar + k)·(30/bpm)` (colcheia = meia semínima).
- Cada batida detectada vai para a casa mais próxima (janela ±½ colcheia). Casa `D`/`U`: a mais próxima no tempo vale; status `ok` se |desvio| ≤ tolerância do nível, senão `timing`; sem batida → `missing`. Batidas restantes e as em casa `-` são **extras se fortes**: `strength ≥ 0,5 ×` mediana das forças das batidas casadas (sem casadas → todas fortes).
- `strumPercent = percent(onTime, expectedStrums + extraStrums)`.
- Acorde de cada batida casada (`ok`/`timing`): `classifyChord(chromaFor(t + 0,03, min(próxima batida, t + 0,35)), esperadoDoCompasso).chord`.
- Compasso: sem batida casada → `missing`; maioria das batidas = esperado → `ok`; se o acorde mudou em relação ao compasso anterior, a 1ª batida soou o acorde anterior e todas as outras o esperado → `ok` com `lateChange: true`; caso contrário → `wrong` (`played` = acorde mais frequente).
- `chordPercent = percent(compassos ok, totalBars)`.
- Tendência: média dos desvios das batidas casadas; mensagem igual à do exercício de notas se |média| > 40 ms.
- Direção: só batidas com `directionConfidence ≥ 0,6` e `direction` não nula; se ≥ 2 batidas esperadas `U` vieram `down` → aviso `"Nas batidas para cima (↑), parece que você está batendo para baixo."`; espelho para `D`.
- Textos: problema de compasso `"Compasso 3: tocou Am em vez de C."`, `"Compasso 3: faltou C."`; aviso de troca `"Trocou tarde para o G no compasso 5."`; batidas: um resumo `"N batidas fora do tempo, M faltando, K a mais."` (só partes não nulas).
- Dica: chord ≥ 90 e strum ≥ 80 → `"Muito bem! Tente o próximo nível."` (Difícil: `"Exercício dominado!"`); chord < 60 → `"Continue no Fácil e foque nos compassos X–Y."` (Fácil) / `"Volte para o Fácil e foque nos compassos X–Y."`; strum < 60 → `"Os acordes estão certos; foque na batida com o metrônomo."`; senão `"Repita focando nos compassos X–Y."` (`worstStretch` sobre `bars`).

- [ ] **Step 1: Escrever testes** (batidas e `chromaFor` falsos montados no teste; spec 4/4, padrão `D-DU-UDU`, `G*2 C D`, 120 BPM):
  - perfeita → `chordPercent 100`, `strumPercent 100`, `extraStrums 0`, tip `"Muito bem! Tente o próximo nível."`.
  - todas as batidas +200 ms no Médio → `strumPercent 0`, todos `timing`, `tendencyMessage` começa com `"Você tende a atrasar"`.
  - compasso 3 (C) com só a 1ª batida em G → `bars[2].status "ok"`, `lateChange true`, aviso `"Trocou tarde para o C no compasso 3."`.
  - compasso 3 com 3 das 5 batidas em G → `bars[2].status "wrong"`, `played "G"`.
  - batida forte na casa 1 (pausa) do compasso 1 → `extraStrums 1`, `strumPercent = percent(20, 21)`.
  - batida fraca (strength 0,1 com mediana 1) numa pausa → `extraStrums 0`.
  - bater todas as 8 colcheias em todos os compassos → `strumPercent < 80`.
  - todas as `U` com `direction "down"` e confiança 0,9 → aviso de direção presente, `chordPercent` e `strumPercent` iguais aos da execução perfeita.
  - `strums []` → `chordPercent 0`, `strumPercent 0`, todos os compassos `missing`, sem exceção.
  - 3/4 com padrão `D-DUDU` → `expectedStrums` = 5 × compassos.
- [ ] **Step 2:** `npm test` → falha.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test` → passa.
- [ ] **Checkpoint.**

---

### Task 6: Síntese para "Ouvir" (`metronome.ts`)

**Files:**
- Modify: `FrontEnd/src/metronome.ts`

**Interfaces:**
- Consumes: `chordPitchClasses`, `expandSongBars`, `slotsPerBar` (Task 1).
- Produces (no objeto `Metronome`):
  ```ts
  strum(scheduler, chord: string, time: number, direction: "D" | "U", duration: number): void;
  playChordSequence(scheduler, chords: string[], bpm: number, startAt?: number): number; // 1 acorde ↓ a cada 2 tempos; devolve o fim
  playSong(scheduler, spec: ChordSongSpec, bpm: number, startAt?: number): number;      // segue o padrão de cada compasso; devolve o fim
  ```
  e `clicks(..., accentEvery)` passa a ser usado com 4 ou 3.

- [ ] **Step 1:** Implementar. Voicing: tônica entre MIDI 48–59, demais notas do acorde em ordem crescente acima dela (uma oitava); `strum` agenda cada nota com `Scheduler.tone`, defasadas 12 ms (↓ grave→agudo, ↑ agudo→grave; ↑ com ganho 0,7). Sem teste automatizado (Web Audio); `npm run typecheck` deve passar.
- [ ] **Checkpoint:** `npm test` verde.

---

### Task 7: Painel do professor (`admin-chords.ts`, `admin.ts`, `admin.html`)

**Files:**
- Create: `FrontEnd/src/admin-chords.ts`
- Modify: `FrontEnd/src/admin.ts` (seção "Exercício com reconhecimento de áudio", ~linhas 296–620), `FrontEnd/admin.html:80-90` (markup), `FrontEnd/css/admin.css`
- Modify: `admin.html` scripts: incluir `js/chord-theory.js`, `js/chord.js`, `js/chord-score.js` (depois de `exercise-score.js`) e `js/admin-chords.js` (antes de `admin.js`)

**Interfaces:**
- Consumes: Tasks 1, 3, 6; endpoints de Task 2.
- Produces:
  ```ts
  const AdminChords: {
    mount(root: HTMLElement, opts: { instrumentSlug: () => string; onChange: () => void }): void;
    setKind(kind: "chords_free" | "chords_song"): void;
    load(kind: ExerciseKind, chords: ChordFreeSpec | ChordSongSpec | null): void;
    value(): { kind: "chords_free" | "chords_song"; chords: ChordFreeSpec | ChordSongSpec };
    problem(): string | null;        // usa validateChordSpec
    analyze(samples: Float32Array, sampleRate: number, onProgress: (f: number) => void): Promise<number>; // nº de acordes sugeridos
    listen(): void; stop(): void; reset(): void;
  };
  ```

- [ ] **Step 1: Markup.** Dentro de `#exerciseBody`, um `<select id="exerciseKind">` com `Notas` / `Acordes — sequência livre` / `Acordes — música` (as duas opções de acorde só aparecem quando `supportsChords(instrumento)`), o bloco atual de notas em `#notesEditor`, e `#chordsEditor` com: campo de texto (`C Am F G` ou `G*2 C D`), fichas, seletor de compasso, grade de batida (8/6 botões que alternam `↓ ↑ ·`), checkboxes de níveis (Fácil e Médio marcados), botão "Outra batida neste trecho" por ficha de compasso, contador `"N acordes · X s no Fácil"` / `"N compassos · X s no Fácil"`. "Analisar" e "▶ Ouvir" atuais são reaproveitados conforme o tipo.
- [ ] **Step 2: `admin-chords.ts`.** Fichas iguais às de notas (clicar troca o acorde por um `<select>` tônica + qualidade, `×` apaga, `+` insere). Texto e fichas ficam sincronizados como em `notesText`. `analyze`: `detectChordSegmentsAsync` → livre: sequência dos acordes não nulos (máx. 64); música: acordes consecutivos iguais unidos, 1 compasso cada (máx. 200), padrão inalterado. **A batida não é sugerida pela análise** (exige o andamento da música, que o professor não informou); o feedback diz `"N acordes sugeridos. Ajuste os compassos e a batida antes de salvar."`.
- [ ] **Step 3: `admin.ts`.** `exerciseActive`/`updateExerciseBox` consideram `#exerciseKind`; para acordes, o campo de áudio de referência deixa de ser obrigatório (rótulo sem `*`, dica `"Opcional: envie um áudio só tocando os acordes para usar Analisar acordes."`). `exerciseProblem` delega a `AdminChords.problem()`. `syncExercise` envia `kind` e `chords` (JSON) no `PUT`; com `kind = "notes"`, payload atual. `loadExercise` lê `kind`/`chords` do `GET` e chama `AdminChords.load`. O botão Analisar chama `AdminChords.analyze` quando o tipo é de acorde (mesma confirmação antes de substituir). Trocar de tipo com gabarito preenchido pede confirmação `"Trocar o tipo apaga o gabarito atual. Continuar?"`. Trocar o instrumento para um sem acordes volta o tipo para Notas.
- [ ] **Step 4:** `npm test` e `npm run typecheck` verdes.
- [ ] **Step 5: Verificação manual** (`python BackEnd/login.py`, painel): criar aula de ukulele com link, tipo "sequência livre", digitar `C G Am F`, salvar sem áudio → sucesso `"Gabarito salvo (4 acordes)."`; reabrir em Editar → fichas carregadas; mudar para violino → tipo volta para Notas; aula de violão tipo música `G*2 C D`, batida `↓·↓↑·↑↓↑`, ▶ Ouvir toca a batida; padrão só com `·` → erro ao salvar.
- [ ] **Checkpoint.**

---

### Task 8: Tela do aluno (`practice.ts`, `practice.html`)

**Files:**
- Modify: `FrontEnd/src/practice.ts`, `FrontEnd/practice.html` (novos blocos de relatório e scripts `js/chord-theory.js`, `js/chord.js`, `js/chord-score.js` após `exercise-score.js`), `FrontEnd/css/practice.css`

**Interfaces:**
- Consumes: Tasks 1, 3, 4, 5, 6; `GET /content/<id>/exercise` com `kind`/`chords`; `POST /content/<id>/practice` (inalterado).
- Produces: nada para outras tasks.

- [ ] **Step 1: Carregamento.** `ExerciseData` ganha `kind` e `chords`. `kind = "notes"` → fluxo atual sem nenhuma mudança. Acorde com `!supportsChords(slug)` ou `chords` inválido (`validateChordSpec`) → `unavailable("Este instrumento ainda não tem prática com acordes.")`.
- [ ] **Step 2: Teste de microfone de acorde.** `AnalyserNode` com `fftSize 8192`; a cada ~250 ms `classifyChord(chromaAt(buffer…))` → `"Ouvindo: G ✓"` quando há acorde, senão a dica atual de "nada captado".
- [ ] **Step 3: Sequência livre.** Setup sem níveis nem metrônomo; texto `"Toque os acordes na ordem, no seu ritmo. Clique em Parar quando terminar."`. Ao começar: grava com o gravador atual; marcador avança uma ficha a cada subida de RMS ≥ 6 dB com refratário de 600 ms (aproximado). Para com Parar, após 4 s com RMS abaixo do piso depois do primeiro ataque, ou após 180 s. Depois: `detectChordSegmentsAsync` → `scoreChordSequence` → relatório (fichas coloridas `ok/wrong/missing`, problemas, avisos, "N acordes a mais"). XP: `accuracy_percent = on_time_percent = correctPercent`, `duration_seconds` = tempo gravado.
- [ ] **Step 4: Modo música.** Níveis: só os de `chords.levels`. Fichas por compasso com `patternToArrows`. ▶ Ouvir exemplo → `Metronome.playSong`. Contagem de 1 compasso (4 ou 3 cliques, `accentEvery` = tempos do compasso), metrônomo pelos compassos, marcador por compasso, fim = último compasso + 1 tempo. Depois: `detectStrums` (tempos deslocados pela latência, como hoje; batidas a 0–40 ms após um clique com `strength < 0,3 ×` mediana descartadas) → `scoreChordSong(spec, strums, (a,b) => chromaAt(gravação, rate, a - offset, b - offset, slug), bpm, start)` → relatório (acordes certos %, batidas no tempo %, tendência, avisos de troca e direção, problemas por compasso, fichas por compasso). XP: `accuracy_percent = chordPercent`, `on_time_percent = strumPercent`.
- [ ] **Step 5:** `npm test` e `npm run typecheck` verdes.
- [ ] **Step 6: Verificação manual** em Chrome e Firefox, `http://localhost:8001`, com fone: as duas aulas de Task 7 (ukulele livre; violão música no Fácil e no Médio); clicar Parar logo após começar → volta à configuração sem erro; silêncio total na sequência livre → para sozinho em ~4 s, relatório 0%; exercício de notas antigo → idêntico ao de antes. Depois, a aula *Jack Tequila* do professor (áudio real) — anotar os acertos e erros da detecção no fim do spec, em "Riscos conhecidos", para decidir se os parâmetros de `CHORD_SETTINGS` precisam de ajuste.
- [ ] **Step 7:** README: seção "Exercícios de acordes" (como o professor cadastra cada tipo, como o aluno pratica, limitações: direção é estimativa; análise sugere só os acordes).
- [ ] **Checkpoint final:** `npm test`, `npm run test:py`, `npm run typecheck` verdes.
