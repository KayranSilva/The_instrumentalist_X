"use strict";
// Editor do gabarito de acordes no painel do professor (sequência livre e
// música). Usado por admin.ts. Depende de chord-theory.js, chord.js,
// metronome.js, exercise-score.js (DIFFICULTIES) e pitch.js (NOTE_NAMES).
const AdminChords = (() => {
    "use strict";
    const DEFAULT_PATTERN = { "4/4": "D-DU-UDU", "3/4": "D-DUDU" };
    const DEFAULT_LEVELS = ["facil", "medio"];
    const QUALITY_LABEL = { "": "maior", m: "menor" };
    const NEXT_STROKE = { D: "U", U: "-", "-": "D" };
    let root = null;
    let options = { instrumentSlug: () => "", onChange: () => undefined };
    let kind = "chords_free";
    let sequence = [];
    let bars = [];
    let meter = "4/4";
    let pattern = DEFAULT_PATTERN["4/4"];
    let levels = DEFAULT_LEVELS.slice();
    let selected = -1;
    let listenCtx = null;
    let listenScheduler = null;
    let listenTimer = 0;
    const esc = AppSession.escapeHtml;
    function el(id) {
        return root.querySelector(`#${id}`);
    }
    function count() {
        return kind === "chords_free" ? sequence.length : bars.length;
    }
    function chordAt(index) {
        return kind === "chords_free" ? sequence[index] : bars[index].chord;
    }
    function setChordAt(index, chord) {
        if (kind === "chords_free")
            sequence[index] = chord;
        else
            bars[index].chord = chord;
    }
    function seconds(value) {
        return String(Math.round(value * 10) / 10).replace(".", ",");
    }
    function patternButtons(value, scope) {
        return [...value].map((stroke, slot) => `<button type="button" class="strum-slot${stroke === "-" ? " is-rest" : ""}" data-${esc(scope)}="${slot}"`
            + ` aria-label="Casa ${slot + 1}: ${stroke === "D" ? "para baixo" : stroke === "U" ? "para cima" : "pausa"}">${esc(patternToArrows(stroke))}</button>`).join("");
    }
    function cycle(value, slot) {
        return value.slice(0, slot) + NEXT_STROKE[value.charAt(slot)] + value.slice(slot + 1);
    }
    function renderChips() {
        const total = count();
        const chips = [];
        for (let index = 0; index < total; index += 1) {
            const bar = kind === "chords_song" ? bars[index] : null;
            const extra = bar
                ? `${bar.bars > 1 ? `<small>×${esc(String(bar.bars))}</small>` : ""}${bar.pattern ? `<small>${esc(patternToArrows(bar.pattern))}</small>` : ""}`
                : "";
            chips.push(`<button type="button" class="note-insert" data-insert="${index}" title="Inserir acorde aqui" aria-label="Inserir acorde antes do acorde ${index + 1}">+</button>`
                + `<span class="note-chip${index === selected ? " is-selected" : ""}">`
                + `<button type="button" class="note-chip-main" data-select="${index}" title="Acorde ${index + 1}: clique para trocar">${esc(chordAt(index))}${extra}</button>`
                + `<button type="button" class="note-chip-remove" data-remove="${index}" aria-label="Remover acorde ${index + 1}">×</button></span>`);
        }
        el("chordChips").innerHTML = chips.join("")
            + `<button type="button" class="note-insert note-insert--end" data-insert="${total}">+ acorde</button>`;
    }
    function renderEditor() {
        const editor = el("chordEditor");
        editor.hidden = selected < 0 || selected >= count();
        if (editor.hidden)
            return;
        const match = /^([A-G]#?)(.*)$/.exec(chordAt(selected)) || ["", "C", ""];
        el("chordEditorIndex").textContent = String(selected + 1);
        const rootSelect = el("chordRoot");
        const qualitySelect = el("chordQuality");
        rootSelect.innerHTML = NOTE_NAMES.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join("");
        qualitySelect.innerHTML = Object.keys(CHORD_QUALITIES)
            .map((quality) => `<option value="${esc(quality)}">${esc(QUALITY_LABEL[quality] || quality)}</option>`).join("");
        rootSelect.value = match[1];
        qualitySelect.value = match[2];
        const song = kind === "chords_song";
        el("chordBarsField").hidden = !song;
        el("chordOwnPattern").hidden = !song;
        const barPattern = el("chordBarPattern");
        barPattern.hidden = !song || !bars[selected].pattern;
        if (!song)
            return;
        el("chordBars").value = String(bars[selected].bars);
        el("chordOwnPattern").textContent = bars[selected].pattern ? "Usar a batida geral" : "Outra batida neste trecho";
        if (bars[selected].pattern)
            barPattern.innerHTML = patternButtons(bars[selected].pattern, "bar-slot");
    }
    function renderCounter() {
        const bpm = DIFFICULTIES[0].bpm;
        const total = count();
        if (!total) {
            el("chordsCounter").textContent = "Nenhum acorde no gabarito ainda. Analise o áudio ou digite os acordes.";
            return;
        }
        if (kind === "chords_free") {
            el("chordsCounter").textContent = `${total} ${total === 1 ? "acorde" : "acordes"} · ${seconds((total * 2 * 60) / bpm)} s no Fácil`;
            return;
        }
        const barCount = bars.reduce((sum, bar) => sum + bar.bars, 0);
        const beats = slotsPerBar(meter) / 2;
        el("chordsCounter").textContent = `${barCount} ${barCount === 1 ? "compasso" : "compassos"} · ${seconds((barCount * beats * 60) / bpm)} s no Fácil`;
    }
    function render() {
        if (!root)
            return;
        const song = kind === "chords_song";
        el("chordSongSettings").hidden = !song;
        el("chordPatternField").hidden = !song;
        if (song) {
            el("chordMeter").value = meter;
            el("chordPattern").innerHTML = patternButtons(pattern, "slot");
            el("chordLevels").querySelectorAll("input[type=checkbox]").forEach((box) => {
                box.checked = levels.indexOf(box.value) >= 0;
            });
        }
        renderChips();
        renderEditor();
        renderCounter();
        const text = el("chordsText");
        text.placeholder = song ? "G*2 C D" : "C Am F G";
        el("chordsTextHint").textContent = song
            ? "Separe por espaço; *2 = 2 compassos (ex.: G*2 C D). Bemóis viram sustenidos. Enter aplica."
            : "Separe por espaço (ex.: C Am F G). Bemóis viram sustenidos (Bb → A#). Enter aplica.";
        if (document.activeElement !== text)
            text.value = song ? formatSongText(bars) : sequence.join(" ");
        const listen = document.getElementById("exerciseListen");
        if (listen)
            listen.disabled = !count();
    }
    function edited() {
        render();
        options.onChange();
    }
    function setTextError(message) {
        el("chordsTextError").textContent = message;
        el("chordsTextError").hidden = !message;
    }
    /** Aplica o campo de texto ao gabarito; devolve a mensagem de erro ou null. */
    function applyText() {
        if (!root)
            return null;
        const text = el("chordsText").value.trim();
        if (kind === "chords_free") {
            const parsed = parseSequenceText(text);
            if (parsed.invalid) {
                const message = `Acorde inválido: "${parsed.invalid}". Use o formato C, Am, F#7, Bbmaj7…`;
                setTextError(message);
                return message;
            }
            if (parsed.chords.join(" ") !== sequence.join(" ")) {
                sequence = parsed.chords;
                selected = -1;
            }
        }
        else {
            const parsed = parseSongText(text);
            if (parsed.invalid) {
                const message = `Trecho inválido: "${parsed.invalid}". Use o formato G*2 C D (acorde e, se quiser, *compassos).`;
                setTextError(message);
                return message;
            }
            if (formatSongText(parsed.bars) !== formatSongText(bars)) {
                // Mantém a batida própria dos trechos que não mudaram de lugar nem de acorde.
                bars = parsed.bars.map((bar, index) => {
                    var _a;
                    return (((_a = bars[index]) === null || _a === void 0 ? void 0 : _a.pattern) && bars[index].chord === bar.chord
                        ? Object.assign(Object.assign({}, bar), { pattern: bars[index].pattern }) : bar);
                });
                selected = -1;
            }
        }
        setTextError("");
        return null;
    }
    function stop() {
        window.clearTimeout(listenTimer);
        listenTimer = 0;
        listenScheduler === null || listenScheduler === void 0 ? void 0 : listenScheduler.stopAll();
        const listen = document.getElementById("exerciseListen");
        if (listen)
            listen.textContent = "▶ Ouvir";
    }
    function listen() {
        if (listenTimer) {
            stop();
            return;
        }
        if (!count())
            return;
        if (!listenCtx) {
            listenCtx = Metronome.createContext();
            listenScheduler = new Metronome.Scheduler(listenCtx);
        }
        if (listenCtx.state === "suspended")
            listenCtx.resume();
        const bpm = DIFFICULTIES[0].bpm;
        const end = kind === "chords_free"
            ? Metronome.playChordSequence(listenScheduler, sequence, bpm)
            : Metronome.playSong(listenScheduler, value().chords, bpm);
        const button = document.getElementById("exerciseListen");
        if (button)
            button.textContent = "■ Parar";
        listenTimer = window.setTimeout(stop, (end - listenCtx.currentTime) * 1000 + 200);
    }
    function clear() {
        sequence = [];
        bars = [];
        meter = "4/4";
        pattern = DEFAULT_PATTERN["4/4"];
        levels = DEFAULT_LEVELS.slice();
        selected = -1;
    }
    function reset() {
        stop();
        clear();
        kind = "chords_free";
        if (root) {
            el("chordsText").value = "";
            setTextError("");
        }
        render();
    }
    function setKind(next) {
        stop();
        clear();
        kind = next;
        if (root) {
            el("chordsText").value = "";
            setTextError("");
        }
        render();
    }
    function load(next, chords) {
        if (next === "notes" || !chords) {
            if (next === "notes")
                reset();
            else
                setKind(next);
            return;
        }
        setKind(next);
        // O gabarito vem do banco (o professor pode gravá-lo direto pelo PostgREST): só entra
        // no editor depois de validado.
        if (validateChordSpec(next, chords)) {
            if (root)
                setTextError("O gabarito salvo está inválido e não pode ser editado; crie um novo.");
            return;
        }
        if (next === "chords_free") {
            sequence = (chords.sequence || []).slice();
        }
        else {
            const song = chords;
            meter = song.meter === "3/4" ? "3/4" : "4/4";
            pattern = song.pattern || DEFAULT_PATTERN[meter];
            levels = (song.levels || DEFAULT_LEVELS).slice();
            bars = (song.bars || []).map((bar) => (bar.pattern ? { chord: bar.chord, bars: bar.bars, pattern: bar.pattern } : { chord: bar.chord, bars: bar.bars }));
        }
        render();
    }
    function value() {
        if (kind === "chords_free")
            return { kind, chords: { sequence: sequence.slice() } };
        return {
            kind,
            chords: {
                meter,
                levels: levels.slice(),
                pattern,
                bars: bars.map((bar) => (bar.pattern ? { chord: bar.chord, bars: bar.bars, pattern: bar.pattern } : { chord: bar.chord, bars: bar.bars })),
            },
        };
    }
    function problem() {
        const textError = applyText();
        if (textError)
            return textError;
        render();
        if (!count())
            return "O exercício está marcado, mas o gabarito está vazio. Analise o áudio ou digite os acordes.";
        return validateChordSpec(kind, value().chords);
    }
    /** Preenche o gabarito com os acordes detectados; devolve quantos foram sugeridos. */
    async function analyze(samples, sampleRate, onProgress) {
        const segments = await detectChordSegmentsAsync(samples, sampleRate, options.instrumentSlug(), onProgress);
        const names = segments.map((segment) => segment.chord).filter((chord) => Boolean(chord));
        if (!names.length)
            return 0;
        stop();
        selected = -1;
        if (kind === "chords_free") {
            sequence = names.slice(0, MAX_FREE_CHORDS);
        }
        else {
            // A batida não é sugerida: exigiria o andamento da música. Cada acorde vira 1 compasso.
            const merged = names.filter((chord, index) => index === 0 || chord !== names[index - 1]);
            bars = merged.slice(0, MAX_SONG_BARS).map((chord) => ({ chord, bars: 1 }));
        }
        setTextError("");
        render();
        return count();
    }
    function bind() {
        el("chordChips").addEventListener("click", (event) => {
            const target = event.target;
            const remove = target.closest("[data-remove]");
            const insert = target.closest("[data-insert]");
            const select = target.closest("[data-select]");
            if (remove) {
                const index = Number(remove.dataset.remove);
                if (kind === "chords_free")
                    sequence.splice(index, 1);
                else
                    bars.splice(index, 1);
                if (selected === index)
                    selected = -1;
                else if (selected > index)
                    selected -= 1;
            }
            else if (insert) {
                const index = Number(insert.dataset.insert);
                const total = count();
                const neighbor = index > 0 ? chordAt(index - 1) : total ? chordAt(0) : "C";
                if (kind === "chords_free")
                    sequence.splice(index, 0, neighbor);
                else
                    bars.splice(index, 0, { chord: neighbor, bars: 1 });
                selected = index;
            }
            else if (select) {
                const index = Number(select.dataset.select);
                selected = selected === index ? -1 : index;
            }
            else {
                return;
            }
            edited();
        });
        const changeChord = () => {
            if (selected < 0 || selected >= count())
                return;
            const chord = normalizeChordName(el("chordRoot").value + el("chordQuality").value);
            if (chord)
                setChordAt(selected, chord);
            edited();
        };
        el("chordRoot").addEventListener("change", changeChord);
        el("chordQuality").addEventListener("change", changeChord);
        el("chordDone").addEventListener("click", () => { selected = -1; render(); });
        el("chordBars").addEventListener("change", () => {
            if (kind !== "chords_song" || !bars[selected])
                return;
            const amount = Math.round(Number(el("chordBars").value));
            bars[selected].bars = Math.min(MAX_SONG_BARS, Math.max(1, Number.isFinite(amount) ? amount : 1));
            edited();
        });
        el("chordOwnPattern").addEventListener("click", () => {
            const bar = bars[selected];
            if (kind !== "chords_song" || !bar)
                return;
            if (bar.pattern)
                delete bar.pattern;
            else
                bar.pattern = pattern;
            edited();
        });
        el("chordBarPattern").addEventListener("click", (event) => {
            const slot = event.target.closest("[data-bar-slot]");
            const bar = bars[selected];
            if (!slot || !bar || !bar.pattern)
                return;
            bar.pattern = cycle(bar.pattern, Number(slot.dataset.barSlot));
            edited();
        });
        el("chordPattern").addEventListener("click", (event) => {
            const slot = event.target.closest("[data-slot]");
            if (!slot)
                return;
            pattern = cycle(pattern, Number(slot.dataset.slot));
            edited();
        });
        el("chordMeter").addEventListener("change", () => {
            meter = el("chordMeter").value === "3/4" ? "3/4" : "4/4";
            const slots = slotsPerBar(meter);
            if (pattern.length !== slots)
                pattern = DEFAULT_PATTERN[meter];
            bars.forEach((bar) => { if (bar.pattern && bar.pattern.length !== slots)
                delete bar.pattern; });
            edited();
        });
        el("chordLevels").addEventListener("change", () => {
            levels = [];
            el("chordLevels").querySelectorAll("input[type=checkbox]").forEach((box) => {
                if (box.checked)
                    levels.push(box.value);
            });
            options.onChange();
        });
        const text = el("chordsText");
        const apply = () => { if (!applyText())
            edited(); };
        text.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                apply();
            }
        });
        text.addEventListener("change", apply);
    }
    function mount(element, opts) {
        root = element;
        options = opts;
        bind();
        render();
    }
    return { mount, setKind, load, value, problem, analyze, listen, stop, reset };
})();
