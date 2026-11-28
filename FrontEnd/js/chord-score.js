"use strict";
// Avaliação de exercícios de acordes. Funções puras, sem DOM (testadas em
// tests/chord-score.test.js). Depende de chord.js (ChordSegment, missingTones)
// e exercise-score.js (percent, worstStretch), carregados antes.
/** Alinha por distância de edição (inserção/remoção/troca custam 1). Devolve, para cada
 *  acorde esperado, o índice do segmento tocado correspondente (-1 = faltou) e as sobras. */
function chordScoreAlign(expected, playedNames) {
    const n = expected.length;
    const m = playedNames.length;
    const cost = [];
    for (let i = 0; i <= n; i += 1) {
        cost.push(new Array(m + 1).fill(0));
        for (let j = 0; j <= m; j += 1) {
            if (i === 0)
                cost[i][j] = j;
            else if (j === 0)
                cost[i][j] = i;
            else
                cost[i][j] = Math.min(cost[i - 1][j - 1] + (expected[i - 1] === playedNames[j - 1] ? 0 : 1), cost[i - 1][j] + 1, cost[i][j - 1] + 1);
        }
    }
    const match = new Array(n).fill(-1);
    let extras = 0;
    let i = n;
    let j = m;
    while (i > 0 || j > 0) {
        if (i > 0 && j > 0 && cost[i][j] === cost[i - 1][j - 1] + (expected[i - 1] === playedNames[j - 1] ? 0 : 1)) {
            match[i - 1] = j - 1;
            i -= 1;
            j -= 1;
        }
        else if (i > 0 && cost[i][j] === cost[i - 1][j] + 1) {
            i -= 1;
        }
        else {
            extras += 1;
            j -= 1;
        }
    }
    return { match, extras };
}
function scoreChordSequence(expected, segments) {
    const total = expected.length;
    const { match, extras } = chordScoreAlign(expected, segments.map((segment) => segment.chord || "?"));
    const results = expected.map((name, index) => {
        if (match[index] < 0)
            return { index, expected: name, played: null, status: "missing", missingTones: [] };
        const segment = segments[match[index]];
        const played = segment.chord || "?";
        if (played !== name)
            return { index, expected: name, played, status: "wrong", missingTones: [] };
        return { index, expected: name, played, status: "ok", missingTones: missingTones(segment.chroma, name) };
    });
    const correct = results.filter((result) => result.status === "ok").length;
    const correctPercent = percent(correct, total);
    const problems = [];
    const warnings = [];
    results.forEach((result) => {
        const label = `Acorde ${result.index + 1}`;
        if (result.status === "wrong")
            problems.push(`${label}: tocou ${result.played} em vez de ${result.expected}.`);
        else if (result.status === "missing")
            problems.push(`${label}: faltou ${result.expected}.`);
        else
            result.missingTones.forEach((tone) => {
                warnings.push(`${label} (${result.expected}): o ${tone} não apareceu. Confira se alguma corda está abafada.`);
            });
    });
    let tip;
    if (correctPercent >= 90) {
        tip = "Muito bem! Os acordes saíram certos.";
    }
    else {
        const counts = new Map();
        results.forEach((result) => {
            if (result.status !== "ok")
                counts.set(result.expected, (counts.get(result.expected) || 0) + 1);
        });
        let focus = "";
        let focusCount = 0;
        counts.forEach((count, name) => { if (count > focusCount) {
            focus = name;
            focusCount = count;
        } });
        tip = `Repita focando no acorde ${focus}.`;
    }
    return { total, correct, correctPercent, extras, results, problems, warnings, tip };
}
