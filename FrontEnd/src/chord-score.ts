// Avaliação de exercícios de acordes. Funções puras, sem DOM (testadas em
// tests/chord-score.test.js). Depende de chord.js (ChordSegment, missingTones)
// e exercise-score.js (percent, worstStretch), carregados antes.

// ---------- Sequência livre (sem andamento) ----------

type ChordStatus = "ok" | "wrong" | "missing";
type ChordFreeResult = {
  index: number;
  expected: string;
  played: string | null;
  status: ChordStatus;
  missingTones: string[];
};
type ChordFreeReport = {
  total: number;
  correct: number;
  correctPercent: number;
  extras: number;
  results: ChordFreeResult[];
  problems: string[];
  warnings: string[];
  tip: string;
};

/** O segmento conta como o acorde esperado se o rótulo bate ou se, preferindo o esperado,
 *  a classificação o aceita (mesma regra do modo música: C7/Cmaj7 valem quando pede C). */
function chordSegmentMatches(segment: ChordSegment, expected: string): boolean {
  return segment.chord === expected || classifyChord(segment.chroma, expected).chord === expected;
}

/** Alinha por distância de edição (inserção/remoção/troca custam 1). Devolve, para cada
 *  acorde esperado, o índice do segmento tocado correspondente (-1 = faltou) e as sobras. */
function chordScoreAlign(expected: string[], segments: ChordSegment[]): { match: number[]; extras: number } {
  const n = expected.length;
  const m = segments.length;
  const same: boolean[][] = expected.map((name) => segments.map((segment) => chordSegmentMatches(segment, name)));
  const cost: number[][] = [];
  for (let i = 0; i <= n; i += 1) {
    cost.push(new Array(m + 1).fill(0));
    for (let j = 0; j <= m; j += 1) {
      if (i === 0) cost[i][j] = j;
      else if (j === 0) cost[i][j] = i;
      else cost[i][j] = Math.min(
        cost[i - 1][j - 1] + (same[i - 1][j - 1] ? 0 : 1),
        cost[i - 1][j] + 1,
        cost[i][j - 1] + 1,
      );
    }
  }
  const match: number[] = new Array(n).fill(-1);
  let extras = 0;
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && cost[i][j] === cost[i - 1][j - 1] + (same[i - 1][j - 1] ? 0 : 1)) {
      match[i - 1] = j - 1; i -= 1; j -= 1;
    } else if (i > 0 && cost[i][j] === cost[i - 1][j] + 1) {
      i -= 1;
    } else {
      extras += 1; j -= 1;
    }
  }
  return { match, extras };
}

function scoreChordSequence(expected: string[], segments: ChordSegment[]): ChordFreeReport {
  const total = expected.length;
  const { match, extras } = chordScoreAlign(expected, segments);

  const results: ChordFreeResult[] = expected.map((name, index) => {
    if (match[index] < 0) return { index, expected: name, played: null, status: "missing", missingTones: [] };
    const segment = segments[match[index]];
    if (!chordSegmentMatches(segment, name)) return { index, expected: name, played: segment.chord, status: "wrong", missingTones: [] };
    return { index, expected: name, played: name, status: "ok", missingTones: missingTones(segment.chroma, name) };
  });

  const correct = results.filter((result) => result.status === "ok").length;
  const correctPercent = percent(correct, total);

  const problems: string[] = [];
  const warnings: string[] = [];
  results.forEach((result) => {
    const label = `Acorde ${result.index + 1}`;
    if (result.status === "wrong") {
      problems.push(result.played === null
        ? `${label}: não foi reconhecido (esperado ${result.expected}).`
        : `${label}: tocou ${result.played} em vez de ${result.expected}.`);
    }
    else if (result.status === "missing") problems.push(`${label}: faltou ${result.expected}.`);
    else result.missingTones.forEach((tone) => {
      warnings.push(`${label} (${result.expected}): o ${tone} não apareceu. Confira se alguma corda está abafada.`);
    });
  });

  let tip: string;
  if (correctPercent >= 90) {
    tip = "Muito bem! Os acordes saíram certos.";
  } else {
    const counts = new Map<string, number>();
    results.forEach((result) => {
      if (result.status !== "ok") counts.set(result.expected, (counts.get(result.expected) || 0) + 1);
    });
    let focus = "";
    let focusCount = 0;
    counts.forEach((count, name) => { if (count > focusCount) { focus = name; focusCount = count; } });
    tip = `Repita focando no acorde ${focus}.`;
  }

  return { total, correct, correctPercent, extras, results, problems, warnings, tip };
}

// ---------- Modo música (acordes + batida com metrônomo) ----------

type StrumStatus = "ok" | "timing" | "missing";
type StrumResult = {
  bar: number;
  slot: number;
  expected: "D" | "U";
  status: StrumStatus;
  deviationMs: number | null;
  direction: "down" | "up" | null;
};
type BarStatus = "ok" | "wrong" | "missing";
type BarResult = {
  index: number;
  expected: string;
  played: string | null;
  status: BarStatus;
  lateChange: boolean;
  missingTones: string[];
};
type ChordSongReport = {
  totalBars: number;
  correctBars: number;
  chordPercent: number;
  expectedStrums: number;
  onTimeStrums: number;
  extraStrums: number;
  strumPercent: number;
  tendencyMs: number | null;
  tendencyMessage: string | null;
  bars: BarResult[];
  strums: StrumResult[];
  problems: string[];
  warnings: string[];
  tip: string;
};
type ChordSongMatch = { strum: Strum; bar: number; expected: "D" | "U"; deviation: number; chord: string | null; chroma: number[] };

function chordSongMedian(values: number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function scoreChordSong(
  spec: ChordSongSpec,
  strums: Strum[],
  chromaFor: (from: number, to: number) => number[],
  bpm: number,
  startTime: number,
): ChordSongReport {
  const difficulty = difficultyForBpm(bpm);
  const tolerance = difficulty.toleranceMs / 1000;
  const slotDuration = 30 / bpm;
  const slots = slotsPerBar(spec.meter);
  const expandedBars = expandSongBars(spec);
  const totalBars = expandedBars.length;
  const sorted = strums.slice().sort((a, b) => a.time - b.time);

  // Cada batida vai para a casa mais próxima (janela ±½ colcheia).
  const bySlot: Strum[][] = [];
  for (let i = 0; i < totalBars * slots; i += 1) bySlot.push([]);
  sorted.forEach((strum) => {
    const slot = Math.round((strum.time - startTime) / slotDuration);
    if (slot >= 0 && slot < bySlot.length) bySlot[slot].push(strum);
  });

  const matched: ChordSongMatch[] = [];
  const leftovers: Strum[] = [];
  const strumResults: StrumResult[] = [];
  expandedBars.forEach((bar) => {
    for (let k = 0; k < slots; k += 1) {
      const global = bar.index * slots + k;
      const candidates = bySlot[global];
      const symbol = bar.pattern.charAt(k);
      if (symbol !== "D" && symbol !== "U") {
        leftovers.push(...candidates);
        continue;
      }
      const slotTime = startTime + global * slotDuration;
      const byDistance = candidates.slice().sort((a, b) => Math.abs(a.time - slotTime) - Math.abs(b.time - slotTime));
      const chosen = byDistance[0];
      leftovers.push(...byDistance.slice(1));
      if (!chosen) {
        strumResults.push({ bar: bar.index, slot: k, expected: symbol, status: "missing", deviationMs: null, direction: null });
        continue;
      }
      const deviation = chosen.time - slotTime;
      const next = sorted.find((strum) => strum.time > chosen.time);
      const from = chosen.time + 0.03;
      const to = Math.max(from + 0.02, Math.min(next ? next.time : Infinity, chosen.time + 0.35));
      const chroma = chromaFor(from, to);
      const confident = chosen.directionConfidence >= 0.6 && chosen.direction;
      strumResults.push({
        bar: bar.index,
        slot: k,
        expected: symbol,
        status: Math.abs(deviation) <= tolerance ? "ok" : "timing",
        deviationMs: Math.round(deviation * 1000),
        direction: confident ? chosen.direction : null,
      });
      matched.push({ strum: chosen, bar: bar.index, expected: symbol, deviation, chord: classifyChord(chroma, bar.chord).chord, chroma });
    }
  });

  const expectedStrums = strumResults.length;
  const onTimeStrums = strumResults.filter((result) => result.status === "ok").length;
  const timingCount = strumResults.filter((result) => result.status === "timing").length;
  const missingCount = strumResults.filter((result) => result.status === "missing").length;

  const strongLimit = matched.length ? 0.5 * chordSongMedian(matched.map((match) => match.strum.strength)) : 0;
  const extraStrums = leftovers.filter((strum) => strum.strength >= strongLimit).length;
  const strumPercent = percent(onTimeStrums, expectedStrums + extraStrums);

  // Compassos.
  const problems: string[] = [];
  const warnings: string[] = [];
  const bars: BarResult[] = expandedBars.map((bar) => {
    const own = matched.filter((match) => match.bar === bar.index);
    if (!own.length) return { index: bar.index, expected: bar.chord, played: null, status: "missing", lateChange: false, missingTones: [] };
    const names = own.map((match) => match.chord);
    const hits = names.filter((name) => name === bar.chord).length;
    const counts = new Map<string, number>();
    names.forEach((name) => { if (name) counts.set(name, (counts.get(name) || 0) + 1); });
    let common: string | null = null;
    let commonCount = 0;
    counts.forEach((count, name) => { if (count > commonCount) { common = name; commonCount = count; } });

    const previous = bar.index > 0 ? expandedBars[bar.index - 1].chord : null;
    const lateChange = previous !== null && previous !== bar.chord && own.length >= 2
      && names[0] === previous && names.slice(1).every((name) => name === bar.chord);
    if (hits * 2 > own.length || lateChange) {
      const sum: number[] = new Array(12).fill(0);
      own.forEach((match) => match.chroma.forEach((value, i) => { sum[i] += value; }));
      return { index: bar.index, expected: bar.chord, played: bar.chord, status: "ok", lateChange, missingTones: missingTones(sum, bar.chord) };
    }
    return { index: bar.index, expected: bar.chord, played: common, status: "wrong", lateChange: false, missingTones: [] };
  });
  const correctBars = bars.filter((bar) => bar.status === "ok").length;
  const chordPercent = percent(correctBars, totalBars);

  bars.forEach((bar) => {
    const label = `Compasso ${bar.index + 1}`;
    if (bar.status === "wrong") {
      problems.push(bar.played === null
        ? `${label}: o acorde não foi reconhecido (esperado ${bar.expected}).`
        : `${label}: tocou ${bar.played} em vez de ${bar.expected}.`);
    }
    else if (bar.status === "missing") problems.push(`${label}: faltou ${bar.expected}.`);
    else {
      if (bar.lateChange) warnings.push(`Trocou tarde para o ${bar.expected} no compasso ${bar.index + 1}.`);
      bar.missingTones.forEach((tone) => {
        warnings.push(`${label} (${bar.expected}): o ${tone} não apareceu. Confira se alguma corda está abafada.`);
      });
    }
  });

  const parts: string[] = [];
  if (timingCount) parts.push(`${timingCount} ${timingCount === 1 ? "batida fora do tempo" : "batidas fora do tempo"}`);
  if (missingCount) parts.push(`${missingCount} faltando`);
  if (extraStrums) parts.push(`${extraStrums} a mais`);
  if (parts.length) problems.push(`${parts.join(", ")}.`);

  // Tendência de tempo.
  let tendencyMs: number | null = null;
  let tendencyMessage: string | null = null;
  if (matched.length) {
    tendencyMs = Math.round((matched.reduce((sum, match) => sum + match.deviation, 0) / matched.length) * 1000);
    if (Math.abs(tendencyMs) > 40) {
      tendencyMessage = tendencyMs > 0
        ? `Você tende a atrasar (+${tendencyMs} ms).`
        : `Você tende a adiantar (${tendencyMs} ms).`;
    }
  }

  // Direção.
  const confidentMatches = matched.filter((match) => match.strum.directionConfidence >= 0.6 && match.strum.direction);
  if (confidentMatches.filter((match) => match.expected === "U" && match.strum.direction === "down").length >= 2) {
    warnings.push("Nas batidas para cima (↑), parece que você está batendo para baixo.");
  }
  if (confidentMatches.filter((match) => match.expected === "D" && match.strum.direction === "up").length >= 2) {
    warnings.push("Nas batidas para baixo (↓), parece que você está batendo para cima.");
  }

  // Dica.
  const isProblem = (bar: BarResult) => bar.status !== "ok";
  let tip: string;
  const offered = DIFFICULTIES.filter((item) => (spec.levels || []).indexOf(item.id) >= 0);
  const rank = (id: DifficultyId) => DIFFICULTIES.findIndex((item) => item.id === id);
  const lowest = offered.length ? offered[0] : DIFFICULTIES[0];
  const hasHigher = offered.some((item) => rank(item.id) > rank(difficulty.id));
  if (chordPercent >= 90 && strumPercent >= 80) {
    tip = hasHigher ? "Muito bem! Tente o próximo nível." : "Exercício dominado!";
  } else if (chordPercent < 60) {
    const verb = rank(difficulty.id) <= rank(lowest.id) ? "Continue no" : "Volte para o";
    tip = `${verb} ${lowest.label} e foque nos compassos ${worstStretch(bars, isProblem)}.`;
  } else if (strumPercent < 60) {
    tip = "Os acordes estão certos; foque na batida com o metrônomo.";
  } else {
    tip = `Repita focando nos compassos ${worstStretch(bars, isProblem)}.`;
  }

  return {
    totalBars, correctBars, chordPercent, expectedStrums, onTimeStrums, extraStrums, strumPercent,
    tendencyMs, tendencyMessage, bars, strums: strumResults, problems, warnings, tip,
  };
}
