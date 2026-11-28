# Exercícios com reconhecimento de acordes e batida — Design

Data: 2026-11-28 · Status: rascunho para aprovação

Amplia o exercício com reconhecimento de áudio (`docs/superpowers/specs/2026-11-07-aula-reconhecimento-audio-design.md`) para **acordes** e **batida**. Bateria é um projeto separado, que vem depois.

## Objetivo e porquê

Hoje o aluno só pratica notas soltas, uma por tempo. As aulas reais de violão, guitarra, ukulele e piano são, em boa parte, sobre **acordes**: aprender os desenhos e tocar músicas com uma batida definida. Exemplos dados pelo dono do projeto:

1. **Aula de acordes de ukulele.** O professor explica os acordes e o aluno toca cada um, na ordem, no próprio ritmo. O sistema confere se o som saiu certo.
2. **Aula de uma música** (exemplo real: *Jack Tequila*). O professor ensina a música e diz na aula qual é a batida. Depois, o aluno toca com metrônomo, em níveis de BPM, e o sistema confere o acorde certo, a troca no tempo certo e a batida.

## Metas, não-metas e anti-metas

**Metas**
- Dois novos tipos de exercício: **sequência livre de acordes** e **música (acordes + batida)**.
- Instrumentos: **violão, guitarra, ukulele e piano**.
- Relatório no fim, no estilo do atual: o que acertou, o que errou e uma dica principal.
- Avisar quando uma nota do acorde não soou (corda abafada) e a provável direção da batida.

**Não-metas (nesta versão)**
- Bateria (projeto separado).
- Acordes em violino, canto e composição. Violino e canto continuam só com notas soltas; composição continua sem exercício.
- Prática no app mobile. O app continua mostrando a aula normalmente.
- Feedback em tempo real durante a execução.
- Avaliar a **direção** da batida (↓/↑) como erro.

**Anti-metas (seria um fracasso mesmo funcionando)**
- Quebrar a estrutura do projeto: nada de framework, bundler ou biblioteca externa no front; a análise de áudio não vai para o servidor; o backend continua só repassando o token ao Supabase.
- Quebrar os exercícios de notas que já existem: dados, telas e testes atuais continuam funcionando sem mudança.
- Punir o aluno por erros que, na prática, são da detecção. Por isso direção e nota fraca são avisos.

## Restrições

- TypeScript em `FrontEnd/src`, compilado com `npm run build` (um `.js` por arquivo, carregado com `<script>`).
- Funções de detecção e avaliação são puras e sem DOM, testadas com `node --test` (padrão de `tests/pitch.test.js`).
- Microfone exige `localhost` ou `https`, Chrome ou Firefox no computador.
- RLS do Supabase decide quem lê e grava; o backend valida o formato.
- O XP da prática (`award_practice_xp`, migration `20261109000000_practice_xp.sql`) continua o mesmo e recebe `accuracy_percent` e `on_time_percent`.

## Abordagens consideradas

| Abordagem | Como | Trade-off | Decisão |
|---|---|---|---|
| **1. Detecção própria em TS** | Cromagrama (energia das 12 classes de nota via FFT) comparado com modelos de acorde; batidas pelo fluxo espectral; direção pela ordem grave→agudo no ataque | Leve, sem dependência, roda em qualquer máquina, testável com sons sintéticos. Pode confundir acordes parecidos (C × Cmaj7) e voicings incomuns | **Escolhida** |
| 2. Modelo de IA no navegador (Basic Pitch / TF.js) | Transcrição polifônica nota a nota, acorde deduzido | Mais preciso para "qual corda não soou", mas é dependência de vários MB, lenta em máquina fraca e foge do padrão sem bibliotecas | Reserva: a interface de `chord.ts` fica isolada para trocar depois, se os testes com áudio real pedirem |
| 3. Análise no servidor Python | Gravação enviada ao backend | Quebra a arquitetura (backend é repasse), adiciona latência, dependências pesadas e envio da voz do aluno | Descartada |

## Decisões tomadas (pelo dono do projeto)

| Tema | Decisão |
|---|---|
| Escopo | Acordes primeiro; bateria em projeto separado |
| Instrumentos | Violão, guitarra, ukulele, piano |
| Modos | Sequência livre (sem tempo) e música (com BPM, nos níveis existentes) |
| "Ritmo certo" na música | Acorde certo + troca no tempo certo + **padrão de batida** |
| Direção da batida (↓/↑) | Só **aviso**, não derruba a porcentagem |
| Gabarito | **Digitado pelo professor** é o caminho principal; **"Analisar acordes"** a partir de áudio é ajuda opcional que sugere para revisão |
| Detecção | Abordagem 1 (própria, em TS, sem dependências) |
| Batida a mais (ataque em casa `·`) | **Conta como erro** no modo música e baixa a % de batidas no tempo. Só contam ataques fortes; fracos (corda ressoando, ruído) são ignorados |
| Troca de acorde atrasada | **Conta como erro**, mas com tolerância: se só a 1ª batida do compasso ainda soa o acorde antigo, é aviso; se boa parte do compasso fica no acorde antigo, o compasso é acorde errado |

## Decisões do redator (podem ser corrigidas)

- **Vocabulário de acordes:** maior, menor, 7, m7, maj7, sus2, sus4, dim, aug, em qualquer uma das 12 tônicas. Cifra americana, só com sustenido na gravação (`C`, `C#m`, `G7`, `F#maj7`, `Asus4`). A interface aceita bemol na digitação e converte (`Bb` → `A#`), mantendo uma grafia por acorde, como no exercício de notas. Baixo invertido (`C/G`) não entra nesta versão.
- **Nota que não soou:** aparece como aviso ("no Dó, o Mi não apareceu, confira a corda abafada"). O acorde ainda conta como certo se for reconhecido. Mesmo raciocínio da direção: a detecção de "nota ausente" não é confiável o bastante para punir.
- **Compasso:** 4/4 e 3/4. A batida é escrita numa grade de **colcheias** (8 casas no 4/4, 6 no 3/4). Cada casa é `↓`, `↑` ou `·` (pausa / sem tocar). Semicolcheias ficam para depois.
- **Níveis de BPM no modo música:** os mesmos três de hoje, Fácil 60 · Médio 120 · Difícil 180, contados em semínima. Como a batida é em colcheia, 180 BPM dá 6 batidas por segundo, e por isso **o professor marca quais níveis o exercício oferece** (padrão: Fácil e Médio).
- **XP:** sem mudança no banco. `accuracy_percent` = % de acordes certos. `on_time_percent` = % de batidas no lugar certo (modo música) ou igual a `accuracy_percent` (modo livre, que não tem tempo).
- **Unidade do "acorde certo" no modo música:** o **compasso**. Um `G*2` são 2 compassos e conta 2 vezes.
- **% de batidas no tempo:** `batidas esperadas no tempo / (batidas esperadas + batidas a mais)`. Batida faltando ou fora da tolerância conta como falha.
- **Acordes a mais no modo livre:** só aparecem no relatório ("N acordes a mais"), sem baixar a %. Ali não há grade de tempo, e um acorde que ressoa pode ser dividido em dois pela detecção.
- **Áudio de referência opcional** nos exercícios de acorde: só é necessário para usar "Analisar acordes". Nos exercícios de notas, a regra atual continua.
- **Fim da sequência livre:** pelo botão **Parar** ou automaticamente após ~4 s sem ataque, depois que o aluno começou a tocar. A gravação não para ao atingir o número de acordes do gabarito, porque uma divisão falsa cortaria o aluno. O marcador nas fichas é aproximado: é atualizado por uma análise leve durante a gravação, e o relatório usa a análise completa no fim.

## 1. Dados

### Migration nova `supabase/migrations/20261128000000_lesson_exercises_chords.sql`

Em `public.lesson_exercises`:
- nova coluna `kind text not null default 'notes' check (kind in ('notes', 'chords_free', 'chords_song'))`;
- nova coluna `chords jsonb null` (o gabarito de acordes; formato abaixo);
- `notes` passa a aceitar `null`; um `check` exige `notes` quando `kind = 'notes'` e `chords` quando é um dos tipos de acorde;
- linhas existentes ficam `kind = 'notes'` sem mudança; RLS atual continua valendo.

### Formato de `chords`

Modo livre:
```json
{ "sequence": ["C", "Am", "F", "G"] }
```

Modo música:
```json
{
  "meter": "4/4",
  "levels": ["facil", "medio"],
  "pattern": "↓·↓↑·↑↓↑",
  "bars": [
    { "chord": "G", "bars": 2 },
    { "chord": "C", "bars": 1, "pattern": "↓·↓·↓·↓·" },
    { "chord": "D", "bars": 1 }
  ]
}
```
- `pattern` padrão do exercício; cada item pode sobrescrevê-lo (trecho com outra batida).
- Limites: 1–64 acordes no modo livre; 1–200 compassos no total no modo música. Padrão com 8 casas no 4/4 e 6 no 3/4, e pelo menos uma batida.
- Por armazenamento, as setas ficam gravadas como `D`/`U`/`-` (ex.: `D-DU-UDU`); a interface mostra `↓ ↑ ·`.

## 2. Backend (`BackEnd/exercise.py`)

- `GET /content/<id>/exercise` passa a devolver `kind` e `chords` além do que já devolve. Exercícios de notas continuam com a resposta atual.
- `PUT /admin/content/<id>/exercise` aceita `kind` + `chords` e valida: regex de acorde (`^(C|C#|D|D#|E|F|F#|G|G#|A|A#|B)(m|7|m7|maj7|sus2|sus4|dim|aug)?$`), limites, compasso, padrão e níveis. Também rejeita acordes em instrumento que não seja violão, guitarra, ukulele ou piano.
- Para `kind` de acorde, o áudio de referência é opcional (`reference_asset_id` pode ficar `null`; sem erro "envie um áudio de referência" em aula com link). Para `kind = 'notes'`, a regra atual continua.
- Rotas e `record_practice` não mudam.

## 3. Detecção (`FrontEnd/src/chord.ts`, novo)

Sem DOM e sem dependências, carregado depois de `pitch.ts` (reaproveita `NOTE_NAMES`, `mixToMono`, decimação). Funções públicas, com as assinaturas isoladas para permitir trocar o algoritmo:

- `detectStrums(samples, sampleRate, instrument) → Strum[]`: `{ time, strength, direction: "down" | "up" | null, directionConfidence }`. O ataque vem do fluxo espectral; a direção, da ordem em que as bandas grave e aguda sobem nos primeiros ~30 ms (no piano, `direction` é sempre `null`).
- `chromaAt(samples, sampleRate, from, to, instrument) → Float32Array(12)`: energia média de cada classe de nota no trecho, limitada à faixa do instrumento.
- `classifyChord(chroma) → { chord, score, missing: string[] }`: compara com os modelos do vocabulário; `missing` lista as notas do **acorde esperado** com energia bem abaixo das outras.
- `detectChordSegments(samples, sampleRate, instrument) → ChordSegment[]`: para o modo livre e para o "Analisar acordes". Segmenta a gravação em trechos de acorde estável (início, fim, acorde, notas fracas).
- `detectChordSegmentsAsync(...)`: igual, em blocos, com progresso (padrão de `detectNotesAsync`).

Faixas por instrumento para o cromagrama: as mesmas de `INSTRUMENT_RANGES`.

## 4. Avaliação (`FrontEnd/src/chord-score.ts`, novo)

### Modo livre — `scoreChordSequence(expected, segments) → ChordFreeReport`
- Alinha a sequência tocada com a esperada por distância de edição. Um acorde pulado ou repetido não desalinha o resto.
- Por acorde: ✅ certo · ⚠️ certo, com nota fraca (aviso) · ❌ errado ("tocou Am em vez de C") · ⚪ faltou. Trechos extras viram "N acordes a mais".
- Dica principal: o acorde com mais problemas, ou "Muito bem!" se ≥ 90% estiverem certos.

### Modo música — `scoreChordSong(exercise, strums, chromaFn, bpm, startTime) → ChordSongReport`
- Grade: cada casa de colcheia de cada compasso tem um tempo esperado. Casas `↓`/`↑` esperam batida; `·` espera silêncio de ataque.
- **Batida:** cada batida esperada casa com a batida detectada mais próxima dentro de ±½ colcheia. A tolerância segue o nível (±150/100/70 ms). Resultados: no tempo · fora do tempo · faltou. Ataques **fortes** detectados em casas `·` contam como **batidas a mais** e entram no denominador de "batidas no tempo"; ataques fracos são ignorados (o limiar de "forte" é relativo à mediana da força das batidas esperadas e fica para calibrar).
- **Acorde:** em cada compasso, classifica o cromagrama das batidas do compasso. Fica certo / errado; nota fraca é aviso. A % de acordes certos é por compasso.
- **Troca:** no compasso em que o acorde muda, se só a 1ª batida ainda soa o acorde antigo e as seguintes já soam o novo, o compasso é certo, com o aviso "trocou tarde para o G no compasso 5". Se a maior parte das batidas do compasso soa o acorde antigo, o compasso é acorde errado.
- **Direção:** para batidas com confiança suficiente e direção diferente da esperada, gera um aviso agrupado ("nas batidas para cima, parece que você está batendo para baixo"). Não entra nas porcentagens.
- Relatório: acordes certos %, batidas no tempo %, tendência de adiantar/atrasar (regra atual), lista de problemas por compasso, avisos e dica principal (mesma ordem de regras do exercício de notas, trocando "notas X–Y" por "compassos X–Y").

## 5. Painel do professor (`admin.ts`, `admin.html`)

A caixa "Exercício com reconhecimento de áudio" do formulário de Aula ganha um seletor **Tipo**: *Notas* (atual) · *Acordes — sequência livre* · *Acordes — música*. Os tipos de acorde só aparecem para violão, guitarra, ukulele e piano.

- **Sequência livre:** campo de texto `C Am F G` + fichas editáveis (clicar troca, `×` apaga, `+` insere), como as de notas.
- **Música:** compasso (4/4 ou 3/4), padrão de batida (8 ou 6 casas clicáveis que alternam `↓ ↑ ·`), níveis oferecidos e a lista de acordes com nº de compassos. O texto rápido aceita `G*2 C D`, onde `*2` significa 2 compassos. Um trecho pode ter outro padrão.
- **▶ Ouvir:** sintetiza os acordes (com a batida, no modo música) a 60 BPM, no padrão de `metronome.ts`.
- **Analisar acordes** (opcional): roda `detectChordSegmentsAsync` sobre o áudio de referência e preenche as fichas para revisão. No modo música, sugere só a ordem dos acordes (1 compasso cada). A batida não é sugerida, porque isso exigiria saber o andamento da música; o professor ajusta compassos e batida. Pede confirmação antes de substituir um gabarito existente, como hoje.
- Contador: "N acordes · X s no Fácil".

## 6. Tela do aluno (`practice.ts`, `practice.html`)

A tela lê `kind` e escolhe o fluxo. Exercícios de notas continuam exatamente como hoje.

- **Sequência livre:** mostra as fichas dos acordes, sem nível nem metrônomo. Botão Começar → o aluno toca, e a ficha atual fica marcada, de forma aproximada, conforme cada acorde estável é detectado (só posição, sem dizer se acertou). Termina com **Parar** ou após ~4 s sem ataque. Depois vem o relatório.
- **Música:** escolha de nível (só os oferecidos); fichas por compasso com a batida desenhada; **▶ Ouvir exemplo**; teste de microfone, que mostra o acorde ouvido ("Ouvindo: G ✓"); contagem de 1 compasso; metrônomo; marcador andando pelos compassos; relatório no fim.
- Mesmas regras de microfone, latência e descarte dos cliques do metrônomo do exercício de notas.
- Ao fim, chama `POST /content/<id>/practice` como hoje, com as porcentagens definidas em *Decisões do redator*.

## 7. Testes

Sem framework novo; `npm test` como hoje.

- `chord.test.js`: acordes sintéticos (soma de cordas sintetizadas por Karplus-Strong nas afinações de violão e ukulele, e senoides para piano) → acorde certo em todo o vocabulário; acorde sem a terça → `missing` com a terça; batidas sintéticas com cordas defasadas grave→agudo / agudo→grave → direção certa; ruído → nenhum acorde nem batida.
- `chord-score.test.js`: sequência livre perfeita, com acorde pulado, trocado e extra (extra não baixa a %); música perfeita; batida atrasada; troca atrasada só na 1ª batida → aviso, compasso certo; troca atrasada na maior parte do compasso → compasso errado; batida forte em casa de pausa → baixa a % de batidas no tempo; batida fraca em casa de pausa → ignorada; bater em todas as colcheias num padrão com pausas → não chega a 80% no tempo; direção trocada → só aviso, porcentagens intactas.
- Testes atuais de notas continuam passando sem mudança.
- Manual: a aula *Jack Tequila* do professor (áudio real) e uma aula de acordes de ukulele, em Chrome e Firefox, com e sem fone. Se a precisão for insuficiente, ajustar os parâmetros ou partir para a abordagem 2 só em `chord.ts`.

## O que fica para quem construir

- Tamanhos de janela FFT, limiares do cromagrama e do fluxo espectral, e o critério de confiança da direção, calibrados com os testes sintéticos e depois com o áudio real.
- Sintetização dos acordes no "Ouvir" (timbre e voicing).
- Layout visual das fichas de compasso e da grade de batida, seguindo o CSS existente (`practice.css`, `admin.css`).
- Divisão interna de `admin.ts` e `practice.ts` se ficarem grandes demais (ex.: extrair `admin-chords.ts`).

## Riscos conhecidos

- Acordes com as mesmas notas principais (C × Cmaj7, Am × C6) se confundem. Mitigação: priorizar o acorde do gabarito quando o score empatar; o professor ainda revisa a análise.
- Ukulele com corda Sol reentrante e náilon tem ataque suave: batidas fracas podem passar sem ser detectadas.
- Microfone de notebook, ruído e violão desafinado degradam o cromagrama. Mitigação: o teste de microfone mostra o acorde ouvido antes de começar.
- 180 BPM com colcheias é exigente para detecção e para o aluno; por isso o professor escolhe os níveis.
