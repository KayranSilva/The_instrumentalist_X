"use strict";
(() => {
    "use strict";
    const stored = AppSession.requireUser();
    if (!stored)
        return;
    const esc = AppSession.escapeHtml;
    const $ = (id) => document.getElementById(id);
    const contentId = new URLSearchParams(window.location.search).get("id") || "";
    const STATUS_LABEL = {
        ok: "certa", octave: "oitava diferente", timing: "fora do tempo", wrong: "errada", missing: "faltou",
    };
    const COUNT_IN = 4;
    const FREE_LISTEN_BPM = 60; // "Ouvir exemplo" da sequência livre: um acorde a cada 2 tempos
    let exercise = null;
    let range = null;
    let difficulty = DIFFICULTIES[0];
    let ctx = null;
    let stream = null;
    let source = null;
    let scheduler = null;
    let micTimer = 0;
    let micAnalyser = null;
    let animation = 0;
    let running = null;
    // Exercícios de acordes (kind ≠ "notes").
    let kind = "notes";
    let levels = DIFFICULTIES;
    let freeSpec = null;
    let songSpec = null;
    let songBars = [];
    // ---------- Telas ----------
    function show(view) {
        $("setupView").hidden = view !== "setup";
        $("runView").hidden = view !== "run";
        $("analyzingView").hidden = view !== "analyzing";
        $("reportView").hidden = view !== "report";
    }
    function unavailable(message) {
        $("loadingView").hidden = true;
        $("exerciseView").hidden = true;
        $("unavailableText").textContent = message;
        $("unavailableView").hidden = false;
    }
    function chipsHtml(notes) {
        return notes.map((note, index) => `<span class="chip" data-index="${index}">${esc(note)}</span>`).join("");
    }
    function highlight(containerId, index) {
        $(containerId).querySelectorAll(".chip").forEach((chip) => {
            chip.classList.toggle("is-current", Number(chip.dataset.index) === index);
        });
    }
    function formatSeconds(seconds) {
        return seconds < 60 ? `${Math.round(seconds)} s` : `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;
    }
    function renderDifficulty() {
        $("difficulty").innerHTML = levels.map((item) => (`<button type="button" class="segment${item.id === difficulty.id ? " active" : ""}" role="radio" aria-checked="${item.id === difficulty.id}" data-difficulty="${item.id}">`
            + `${esc(item.label)}<small>${item.bpm} BPM</small></button>`)).join("");
        if (songSpec) {
            const seconds = (songBars.length * beatsPerBar(songSpec.meter) * 60) / difficulty.bpm;
            const count = songBars.length;
            $("durationInfo").textContent = `${count} ${count === 1 ? "compasso" : "compassos"} · ${songSpec.meter} · ${formatSeconds(seconds)} no ${difficulty.label}`;
        }
        else if (exercise) {
            const seconds = (exercise.notes.length * 60) / difficulty.bpm;
            $("durationInfo").textContent = `${exercise.notes.length} notas · ${formatSeconds(seconds)} no ${difficulty.label}`;
        }
    }
    $("difficulty").addEventListener("click", (event) => {
        const button = event.target.closest("[data-difficulty]");
        const chosen = levels.find((item) => item.id === (button === null || button === void 0 ? void 0 : button.dataset.difficulty));
        if (!chosen)
            return;
        difficulty = chosen;
        renderDifficulty();
    });
    // ---------- Áudio e microfone ----------
    function audio() {
        if (!ctx) {
            ctx = Metronome.createContext();
            scheduler = new Metronome.Scheduler(ctx);
        }
        if (ctx.state === "suspended")
            ctx.resume();
        return ctx;
    }
    function micErrorHtml(error) {
        const name = error instanceof DOMException ? error.name : "";
        if (name === "NotAllowedError" || name === "SecurityError") {
            return "<b>O acesso ao microfone foi bloqueado.</b> Para liberar:"
                + "<ol><li>Clique no ícone de cadeado (ou de microfone) ao lado do endereço do site.</li>"
                + "<li>Em <i>Microfone</i>, escolha <i>Permitir</i>.</li><li>Recarregue a página.</li></ol>";
        }
        if (name === "NotFoundError" || name === "OverconstrainedError") {
            return "Nenhum microfone foi encontrado. Conecte um microfone (ou o fone com microfone) e tente de novo.";
        }
        if (!window.isSecureContext) {
            return "O microfone só funciona em páginas seguras (https:// ou localhost).";
        }
        return "Não foi possível abrir o microfone. Verifique se outro programa não está usando ele e tente de novo.";
    }
    async function openMic() {
        var _a;
        const context = audio();
        if (source)
            return source;
        $("micError").hidden = true;
        try {
            if (!((_a = navigator.mediaDevices) === null || _a === void 0 ? void 0 : _a.getUserMedia))
                throw new Error("unsupported");
            stream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
            });
        }
        catch (error) {
            $("micError").innerHTML = micErrorHtml(error);
            $("micError").hidden = false;
            return null;
        }
        source = context.createMediaStreamSource(stream);
        return source;
    }
    const WORKLET = `
    class RecorderProcessor extends AudioWorkletProcessor {
      constructor() {
        super();
        this.buffer = new Float32Array(4096);
        this.filled = 0;
        this.startTime = 0;
        this.active = true;
        this.port.onmessage = () => { this.flush(); this.active = false; };
      }
      flush() {
        if (!this.filled) return;
        this.port.postMessage({ time: this.startTime, samples: this.buffer.slice(0, this.filled) });
        this.filled = 0;
      }
      process(inputs) {
        const input = inputs[0];
        if (this.active && input && input.length && input[0].length) {
          const length = input[0].length;
          if (this.filled + length > this.buffer.length) this.flush();
          if (!this.filled) this.startTime = currentTime;
          for (let i = 0; i < length; i += 1) {
            let sum = 0;
            for (let c = 0; c < input.length; c += 1) sum += input[c][i];
            this.buffer[this.filled + i] = sum / input.length;
          }
          this.filled += length;
        }
        return this.active;
      }
    }
    registerProcessor("practice-recorder", RecorderProcessor);
  `;
    let workletReady = null;
    function loadWorklet(context) {
        if (!workletReady) {
            workletReady = context.audioWorklet
                ? context.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" })))
                    .then(() => true, () => false)
                : Promise.resolve(false);
        }
        return workletReady;
    }
    /** Grava o microfone em blocos com o horário (do AudioContext) da 1ª amostra. */
    async function startRecorder(context, input) {
        const chunks = [];
        const sink = context.createGain();
        sink.gain.value = 0;
        sink.connect(context.destination);
        if (await loadWorklet(context)) {
            const node = new AudioWorkletNode(context, "practice-recorder", { numberOfOutputs: 1 });
            node.port.onmessage = (event) => { chunks.push(event.data); };
            input.connect(node);
            node.connect(sink);
            return {
                chunks,
                stop() {
                    node.port.postMessage("stop");
                    window.setTimeout(() => { input.disconnect(node); node.disconnect(); sink.disconnect(); }, 200);
                },
            };
        }
        // Navegadores sem AudioWorklet: ScriptProcessor (horário aproximado).
        const processor = context.createScriptProcessor(4096, 1, 1);
        processor.onaudioprocess = (event) => {
            const data = event.inputBuffer.getChannelData(0);
            chunks.push({ time: event.playbackTime - event.inputBuffer.duration, samples: new Float32Array(data) });
        };
        input.connect(processor);
        processor.connect(sink);
        return {
            chunks,
            stop() { input.disconnect(processor); processor.disconnect(); sink.disconnect(); },
        };
    }
    /** Junta os blocos numa única gravação, posicionando cada um pelo horário. */
    function assemble(chunks, sampleRate) {
        if (!chunks.length)
            return { start: 0, samples: new Float32Array(0) };
        const start = chunks[0].time;
        const last = chunks[chunks.length - 1];
        const total = Math.round((last.time - start) * sampleRate) + last.samples.length;
        const samples = new Float32Array(total);
        chunks.forEach((chunk) => {
            const offset = Math.max(0, Math.round((chunk.time - start) * sampleRate));
            samples.set(chunk.samples.subarray(0, Math.max(0, Math.min(chunk.samples.length, total - offset))), offset);
        });
        return { start, samples };
    }
    // ---------- Teste de microfone ----------
    function stopMicTest() {
        window.clearInterval(micTimer);
        micTimer = 0;
        if (micAnalyser) {
            source === null || source === void 0 ? void 0 : source.disconnect(micAnalyser);
            micAnalyser = null;
        }
        $("micTestButton").textContent = "🎤 Testar microfone";
    }
    $("micTestButton").addEventListener("click", async () => {
        if (micTimer) {
            stopMicTest();
            return;
        }
        const input = await openMic();
        if (kind !== "notes") {
            if (input && ctx)
                startChordMicTest(ctx, input);
            return;
        }
        if (!input || !ctx || !range)
            return;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        input.connect(analyser);
        micAnalyser = analyser;
        const buffer = new Float32Array(analyser.fftSize);
        const status = $("micStatus");
        let lastHeard = performance.now();
        $("micTestButton").textContent = "■ Parar teste";
        status.textContent = "Ouvindo… toque uma nota.";
        status.className = "mic-status";
        micTimer = window.setInterval(() => {
            if (!ctx || !range)
                return;
            analyser.getFloatTimeDomainData(buffer);
            const result = detectPitch(buffer, ctx.sampleRate, range);
            $("micMeter").style.width = `${Math.min(100, Math.round(result.rms * 400))}%`;
            if (result.midi !== null) {
                lastHeard = performance.now();
                status.textContent = `Ouvindo: ${midiToName(result.midi)} ✓`;
                status.className = "mic-status is-ok";
            }
            else if (performance.now() - lastHeard > 4000) {
                status.textContent = result.rms < 0.004
                    ? "Não estamos captando som. Confira se o microfone certo está selecionado e aproxime o instrumento."
                    : "Captando som, mas sem uma nota clara. Toque uma nota de cada vez, deixando soar.";
                status.className = "mic-status is-warn";
            }
        }, 100);
    });
    // ---------- Ouvir exemplo ----------
    let listening = 0;
    function stopListening() {
        window.cancelAnimationFrame(listening);
        listening = 0;
        scheduler === null || scheduler === void 0 ? void 0 : scheduler.stopAll();
        highlight("setupChips", -1);
        $("listenButton").textContent = "▶ Ouvir exemplo";
    }
    $("listenButton").addEventListener("click", () => {
        if (listening) {
            stopListening();
            return;
        }
        if (!exercise)
            return;
        const context = audio();
        const start = context.currentTime + 0.15;
        let end;
        let beat; // duração de cada ficha
        if (songSpec) {
            end = Metronome.playSong(scheduler, songSpec, difficulty.bpm, start);
            beat = (beatsPerBar(songSpec.meter) * 60) / difficulty.bpm;
        }
        else if (freeSpec) {
            end = Metronome.playChordSequence(scheduler, freeSpec.sequence, FREE_LISTEN_BPM, start);
            beat = (2 * 60) / FREE_LISTEN_BPM;
        }
        else {
            end = Metronome.playNotes(scheduler, exercise.notes, difficulty.bpm, start);
            beat = 60 / difficulty.bpm;
        }
        $("listenButton").textContent = "■ Parar";
        const step = () => {
            if (context.currentTime >= end) {
                stopListening();
                return;
            }
            highlight("setupChips", Math.floor((context.currentTime - start) / beat));
            listening = window.requestAnimationFrame(step);
        };
        listening = window.requestAnimationFrame(step);
    });
    // ---------- Execução ----------
    async function begin() {
        if (!exercise || running)
            return;
        stopListening();
        stopMicTest();
        const input = await openMic();
        if (!input || !ctx || !scheduler)
            return;
        const context = ctx;
        const recorder = await startRecorder(context, input);
        const notes = exercise.notes;
        const beat = 60 / difficulty.bpm;
        const countStart = context.currentTime + 0.4;
        const start = countStart + COUNT_IN * beat;
        const end = start + notes.length * beat; // última nota + 1 tempo
        const clickTimes = [
            ...Metronome.clicks(scheduler, countStart, COUNT_IN, difficulty.bpm),
            ...Metronome.clicks(scheduler, start, notes.length, difficulty.bpm),
        ];
        running = { start, end, clickTimes, recorder };
        $("runChips").innerHTML = chipsHtml(notes);
        $("runInfo").textContent = `${difficulty.label} · ${difficulty.bpm} BPM · toque uma nota a cada clique`;
        show("run");
        const countdown = $("countdown");
        const step = () => {
            if (!running)
                return;
            const now = context.currentTime;
            if (now < start) {
                const count = Math.floor((now - countStart) / beat) + 1;
                countdown.className = "countdown";
                countdown.textContent = count >= 1 ? String(count) : "Prepare-se";
                highlight("runChips", -1);
            }
            else {
                countdown.className = "countdown is-playing";
                countdown.textContent = "Toque!";
                highlight("runChips", Math.min(notes.length - 1, Math.floor((now - start) / beat + 0.5)));
            }
            if (now >= end) {
                finish();
                return;
            }
            animation = window.requestAnimationFrame(step);
        };
        animation = window.requestAnimationFrame(step);
    }
    async function finish() {
        if (!running || !ctx || !exercise || !range)
            return;
        const { start, end, clickTimes, recorder } = running;
        const stoppedEarly = ctx.currentTime < start;
        const activeSeconds = Math.max(0, Math.floor(Math.min(ctx.currentTime, end) - start));
        running = null;
        window.cancelAnimationFrame(animation);
        scheduler === null || scheduler === void 0 ? void 0 : scheduler.stopAll();
        recorder.stop();
        if (stoppedEarly) {
            show("setup");
            return;
        }
        show("analyzing");
        await new Promise((resolve) => window.setTimeout(resolve, 250)); // último bloco do gravador
        const sampleRate = ctx.sampleRate;
        const recording = assemble(recorder.chunks, sampleRate);
        const latency = (ctx.baseLatency || 0) + (ctx.outputLatency || 0);
        const detected = await detectNotesAsync(recording.samples, sampleRate, range);
        const played = detected
            .map((note) => (Object.assign(Object.assign({}, note), { time: note.time + recording.start - latency })))
            // Clique do metrônomo vazando no microfone: curto e logo após um clique.
            .filter((note) => !(note.duration < 0.08 && clickTimes.some((click) => note.time - click >= 0 && note.time - click <= 0.04)));
        await renderReport(scoreAttempt(exercise.notes, played, difficulty.bpm, start), activeSeconds);
    }
    function beginAny() {
        if (kind === "chords_free")
            beginFree();
        else if (kind === "chords_song")
            beginSong();
        else
            begin();
    }
    $("startButton").addEventListener("click", () => { beginAny(); });
    $("stopButton").addEventListener("click", () => {
        if (kind === "chords_free")
            finishFree(true);
        else if (kind === "chords_song")
            finishSong();
        else
            finish();
    });
    // ---------- Relatório ----------
    async function renderReport(report, activeSeconds) {
        $("scoreCorrect").textContent = `${report.correctPercent}%`;
        $("scoreCorrectDetail").textContent = `${report.correct} de ${report.total} notas`;
        $("scoreOnTime").textContent = report.correct ? `${report.onTimePercent}%` : "—";
        $("scoreOnTimeDetail").textContent = report.correct ? `${report.onTime} de ${report.correct} notas certas` : "nenhuma nota certa";
        $("mainTip").textContent = report.tip;
        const notices = [];
        if (report.octaveMessage)
            notices.push(`<p class="notice notice--octave">🔵 ${esc(report.octaveMessage)}</p>`);
        if (report.tendencyMessage)
            notices.push(`<p class="notice">⏱ ${esc(report.tendencyMessage)}</p>`);
        if (report.extras)
            notices.push(`<p class="notice">➕ ${report.extras} ${report.extras === 1 ? "nota a mais" : "notas a mais"} do que o exercício pede.</p>`);
        report.octaveNotes.forEach((note) => notices.push(`<p class="notice notice--octave">${esc(note)}</p>`));
        notices.push('<p class="notice practice-award" id="practiceAward" role="status">Registrando sua prática…</p>');
        $("notices").innerHTML = notices.join("");
        $("reportChips").innerHTML = report.results.map((result) => {
            const detail = result.status === "missing" ? "—"
                : result.played && result.played !== result.expected ? result.played
                    : result.deviationMs !== null ? `${result.deviationMs > 0 ? "+" : ""}${result.deviationMs} ms` : "";
            return `<span class="chip chip--${result.status}" title="Nota ${result.index + 1}: ${esc(STATUS_LABEL[result.status])}">`
                + `${esc(result.expected)}<small>${esc(detail)}</small></span>`;
        }).join("");
        $("problemsBlock").hidden = !report.problems.length;
        $("problems").innerHTML = report.problems.map((problem) => `<li>${esc(problem)}</li>`).join("");
        show("report");
        await postPractice(activeSeconds, report.correctPercent, report.onTimePercent);
    }
    /** Registra a prática (XP). Escreve o resultado em #practiceAward. */
    async function postPractice(activeSeconds, accuracy, onTime) {
        const awardStatus = $("practiceAward");
        try {
            const award = await AppSession.api(`/content/${encodeURIComponent(contentId)}/practice`, {
                method: "POST",
                json: {
                    duration_seconds: Math.round(activeSeconds),
                    accuracy_percent: Math.round(accuracy),
                    on_time_percent: Math.round(onTime),
                },
            });
            awardStatus.textContent = award.message;
            awardStatus.classList.toggle("is-success", award.xp_awarded > 0);
        }
        catch (error) {
            if (error instanceof AppApiError && error.status === 401)
                return;
            awardStatus.textContent = "Seu relatório está pronto, mas não foi possível registrar o XP. Tente novamente mais tarde.";
            awardStatus.classList.add("is-error");
        }
    }
    $("retryButton").addEventListener("click", () => { beginAny(); });
    $("changeButton").addEventListener("click", () => { show("setup"); });
    window.addEventListener("pagehide", () => {
        stream === null || stream === void 0 ? void 0 : stream.getTracks().forEach((track) => track.stop());
        ctx === null || ctx === void 0 ? void 0 : ctx.close();
    });
    // ---------- Exercícios de acordes ----------
    const FREE_TEXT = "Toque os acordes na ordem, no seu ritmo. Clique em Parar quando terminar.";
    const FREE_MAX_SECONDS = 180; // a gravação livre para sozinha depois disso
    const FREE_QUIET_SECONDS = 4; // …ou depois de tanto tempo abaixo do piso, contado após o 1º ataque
    const FREE_NO_ATTACK_SECONDS = 15; // nenhum ataque desde o início: para e mostra o relatório (0%)
    const FREE_RISE_DB = 6; // subida de RMS que conta como ataque (marcador aproximado)
    const FREE_REFRACTORY = 0.6; // segundos entre dois ataques
    const FREE_MIN_RMS = 0.004; // piso absoluto (mesmo do teste de microfone)
    const FREE_FLOOR_RATIO = 0.05; // piso relativo ao maior RMS ouvido (~ -26 dB)
    const CHORD_STATUS_LABEL = { ok: "certo", wrong: "errado", missing: "faltou" };
    const STRUM_STATUS_LABEL = { ok: "no tempo", timing: "fora do tempo", missing: "faltou" };
    let freeRun = null;
    function beatsPerBar(meter) {
        return meter === "3/4" ? 3 : 4;
    }
    function barChipsHtml() {
        return songBars.map((bar) => (`<span class="chip chip--bar" data-index="${bar.index}" title="Compasso ${bar.index + 1}">${esc(bar.chord)}`
            + `<small class="strum-pattern">${esc(patternToArrows(bar.pattern))}</small></span>`)).join("");
    }
    function setAnalyzing(fraction) {
        $("analyzingText").textContent = `Analisando sua execução… ${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;
    }
    function median(values) {
        if (!values.length)
            return 0;
        const sorted = values.slice().sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }
    function initChords(data) {
        document.title = `The Instrumentalist — Praticar: ${data.title}`;
        $("exerciseTitle").textContent = data.title;
        $("exerciseKicker").textContent = `Praticar acordes com microfone · ${data.instrument_name}`;
        $("micStatus").textContent = "Toque um acorde para ver se ele é reconhecido.";
        $("setupChips").setAttribute("aria-label", "Acordes do exercício");
        $("runChips").setAttribute("aria-label", "Acordes do exercício");
        const closing = " No final, veja seu relatório e ganhe XP pela prática válida. O áudio não é enviado nem armazenado.";
        if (kind === "chords_free") {
            freeSpec = data.chords;
            const count = freeSpec.sequence.length;
            $("exerciseMeta").textContent = FREE_TEXT + closing;
            $("difficultyStep").hidden = true;
            $("exerciseStepTitle").textContent = "1. Conheça o exercício";
            $("micStepTitle").textContent = "2. Teste o microfone";
            $("setupChips").innerHTML = chipsHtml(freeSpec.sequence);
            $("durationInfo").textContent = `${count} ${count === 1 ? "acorde" : "acordes"} · no seu ritmo`;
            $("changeButton").textContent = "Voltar";
        }
        else {
            const spec = data.chords;
            songSpec = spec;
            songBars = expandSongBars(spec);
            levels = DIFFICULTIES.filter((item) => spec.levels.indexOf(item.id) >= 0);
            difficulty = levels[0];
            $("difficulty").style.gridTemplateColumns = `repeat(${levels.length}, 1fr)`;
            $("exerciseMeta").textContent = "Toque cada compasso com a batida indicada (↓ para baixo, ↑ para cima, · sem tocar), "
                + "seguindo o metrônomo depois da contagem de 1 compasso." + closing;
            $("setupChips").innerHTML = barChipsHtml();
            renderDifficulty();
        }
        $("loadingView").hidden = true;
        $("exerciseView").hidden = false;
        show("setup");
    }
    // Teste de microfone: mostra o acorde ouvido.
    function startChordMicTest(context, input) {
        if (!exercise)
            return;
        const slug = exercise.instrument_slug;
        const analyser = context.createAnalyser();
        analyser.fftSize = 8192;
        input.connect(analyser);
        micAnalyser = analyser;
        const buffer = new Float32Array(analyser.fftSize);
        const status = $("micStatus");
        let lastHeard = performance.now();
        $("micTestButton").textContent = "■ Parar teste";
        status.textContent = "Ouvindo… toque um acorde.";
        status.className = "mic-status";
        micTimer = window.setInterval(() => {
            analyser.getFloatTimeDomainData(buffer);
            const rate = context.sampleRate;
            const rms = frameRms(buffer, 0, buffer.length);
            $("micMeter").style.width = `${Math.min(100, Math.round(rms * 400))}%`;
            const result = classifyChord(chromaAt(buffer, rate, 0, buffer.length / rate, slug));
            if (result.chord) {
                lastHeard = performance.now();
                status.textContent = `Ouvindo: ${result.chord} ✓`;
                status.className = "mic-status is-ok";
            }
            else if (performance.now() - lastHeard > 4000) {
                status.textContent = rms < 0.004
                    ? "Não estamos captando som. Confira se o microfone certo está selecionado e aproxime o instrumento."
                    : "Captando som, mas sem um acorde claro. Toque o acorde inteiro e deixe soar.";
                status.className = "mic-status is-warn";
            }
        }, 250);
    }
    // ----- Sequência livre -----
    async function beginFree() {
        if (!exercise || !freeSpec || freeRun)
            return;
        stopListening();
        stopMicTest();
        const input = await openMic();
        if (!input || !ctx)
            return;
        const context = ctx;
        const recorder = await startRecorder(context, input);
        const analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        input.connect(analyser);
        const buffer = new Float32Array(analyser.fftSize);
        const sequence = freeSpec.sequence;
        const run = { start: context.currentTime, recorder, input, analyser, timer: 0, firstAttack: null };
        freeRun = run;
        $("runChips").innerHTML = chipsHtml(sequence);
        $("runInfo").textContent = FREE_TEXT;
        const countdown = $("countdown");
        countdown.className = "countdown is-playing";
        countdown.textContent = "Pode começar a tocar.";
        highlight("runChips", 0);
        show("run");
        const recent = []; // dB dos últimos ~200 ms
        let attacks = 0;
        let lastAttack = -Infinity;
        let peak = 0;
        let quietSince = run.start;
        run.timer = window.setInterval(() => {
            if (freeRun !== run)
                return;
            const now = context.currentTime;
            analyser.getFloatTimeDomainData(buffer);
            const rms = frameRms(buffer, 0, buffer.length);
            const db = 20 * Math.log10(Math.max(rms, 1e-6));
            const low = recent.length ? Math.min(...recent) : db;
            recent.push(db);
            if (recent.length > 4)
                recent.shift();
            if (rms >= FREE_MIN_RMS && db - low >= FREE_RISE_DB && now - lastAttack >= FREE_REFRACTORY) {
                attacks += 1;
                lastAttack = now;
                if (run.firstAttack === null) {
                    run.firstAttack = now;
                    countdown.textContent = "Toque!";
                }
                highlight("runChips", Math.min(sequence.length - 1, attacks - 1));
            }
            peak = Math.max(peak, rms);
            if (now === lastAttack || rms >= Math.max(FREE_MIN_RMS, peak * FREE_FLOOR_RATIO))
                quietSince = now;
            // O silêncio só conta depois do 1º ataque; sem nenhum ataque, para em FREE_NO_ATTACK_SECONDS.
            const quietTooLong = run.firstAttack !== null && now - quietSince >= FREE_QUIET_SECONDS;
            const neverPlayed = run.firstAttack === null && now - run.start >= FREE_NO_ATTACK_SECONDS;
            if (quietTooLong || neverPlayed || now - run.start >= FREE_MAX_SECONDS)
                finishFree(false);
        }, 50);
    }
    async function finishFree(byUser) {
        const run = freeRun;
        if (!run || !ctx || !exercise || !freeSpec)
            return;
        freeRun = null;
        window.clearInterval(run.timer);
        run.input.disconnect(run.analyser);
        run.recorder.stop();
        const activeSeconds = Math.max(0, Math.floor(ctx.currentTime - run.start));
        // Parar antes de tocar qualquer coisa: volta à configuração, sem relatório.
        if (byUser && run.firstAttack === null) {
            show("setup");
            return;
        }
        show("analyzing");
        setAnalyzing(0);
        await new Promise((resolve) => window.setTimeout(resolve, 250)); // último bloco do gravador
        const sampleRate = ctx.sampleRate;
        const recording = assemble(run.recorder.chunks, sampleRate);
        const segments = await detectChordSegmentsAsync(recording.samples, sampleRate, exercise.instrument_slug, setAnalyzing);
        await renderFreeReport(scoreChordSequence(freeSpec.sequence, segments), activeSeconds);
    }
    // ----- Modo música -----
    async function beginSong() {
        if (!exercise || !songSpec || running)
            return;
        stopListening();
        stopMicTest();
        const input = await openMic();
        if (!input || !ctx || !scheduler)
            return;
        const context = ctx;
        const recorder = await startRecorder(context, input);
        const perBar = beatsPerBar(songSpec.meter);
        const bpm = difficulty.bpm;
        const beat = 60 / bpm;
        const barSeconds = perBar * beat;
        const countStart = context.currentTime + 0.4;
        const start = countStart + perBar * beat;
        const end = start + songBars.length * barSeconds + beat; // último compasso + 1 tempo
        const clickTimes = [
            ...Metronome.clicks(scheduler, countStart, perBar, bpm, perBar),
            ...Metronome.clicks(scheduler, start, songBars.length * perBar, bpm, perBar),
        ];
        running = { start, end, clickTimes, recorder };
        $("runChips").innerHTML = barChipsHtml();
        $("runInfo").textContent = `${difficulty.label} · ${bpm} BPM · ${songSpec.meter} · siga a batida de cada compasso`;
        show("run");
        const countdown = $("countdown");
        const step = () => {
            if (!running)
                return;
            const now = context.currentTime;
            if (now < start) {
                const count = Math.floor((now - countStart) / beat) + 1;
                countdown.className = "countdown";
                countdown.textContent = count >= 1 ? String(count) : "Prepare-se";
                highlight("runChips", -1);
            }
            else {
                countdown.className = "countdown is-playing";
                countdown.textContent = "Toque!";
                highlight("runChips", Math.min(songBars.length - 1, Math.floor((now - start) / barSeconds)));
            }
            if (now >= end) {
                finishSong();
                return;
            }
            animation = window.requestAnimationFrame(step);
        };
        animation = window.requestAnimationFrame(step);
    }
    async function finishSong() {
        if (!running || !ctx || !exercise || !songSpec)
            return;
        const { start, end, clickTimes, recorder } = running;
        const spec = songSpec;
        const bpm = difficulty.bpm;
        const stoppedEarly = ctx.currentTime < start;
        const activeSeconds = Math.max(0, Math.floor(Math.min(ctx.currentTime, end) - start));
        running = null;
        window.cancelAnimationFrame(animation);
        scheduler === null || scheduler === void 0 ? void 0 : scheduler.stopAll();
        recorder.stop();
        if (stoppedEarly) {
            show("setup");
            return;
        }
        show("analyzing");
        setAnalyzing(0);
        await new Promise((resolve) => window.setTimeout(resolve, 250)); // último bloco do gravador
        const sampleRate = ctx.sampleRate;
        const slug = exercise.instrument_slug;
        const recording = assemble(recorder.chunks, sampleRate);
        const latency = (ctx.baseLatency || 0) + (ctx.outputLatency || 0);
        // Horário no AudioContext = horário na gravação + offset (como no exercício de notas).
        const offset = recording.start - latency;
        const detected = (await detectStrumsAsync(recording.samples, sampleRate, slug, setAnalyzing))
            .map((strum) => (Object.assign(Object.assign({}, strum), { time: strum.time + offset })));
        const typical = median(detected.map((strum) => strum.strength));
        // Clique do metrônomo vazando no microfone: fraco e logo após um clique.
        const strums = detected.filter((strum) => !(strum.strength < 0.3 * typical && clickTimes.some((click) => strum.time - click >= 0 && strum.time - click <= 0.04)));
        const samples = recording.samples;
        const report = scoreChordSong(spec, strums, (from, to) => chromaAt(samples, sampleRate, from - offset, to - offset, slug), bpm, start);
        await renderSongReport(report, activeSeconds);
    }
    // ----- Relatórios de acordes -----
    function prepareChordReport(chipsTitle, song) {
        $("scoreCorrectLabel").textContent = "Acordes certos";
        $("scoreOnTimeLabel").textContent = "Batidas no tempo";
        $("scoreOnTimeCard").hidden = !song;
        $("scoreGrid").classList.toggle("score-grid--single", !song);
        $("reportChipsTitle").textContent = chipsTitle;
        $("noteLegend").hidden = true;
        $("chordLegend").hidden = false;
        $("chordLegend").querySelectorAll(".legend-song").forEach((item) => { item.hidden = !song; });
    }
    function chordNotices(lines) {
        lines.push('<p class="notice practice-award" id="practiceAward" role="status">Registrando sua prática…</p>');
        $("notices").innerHTML = lines.join("");
    }
    function renderProblems(problems) {
        $("problemsBlock").hidden = !problems.length;
        $("problems").innerHTML = problems.map((problem) => `<li>${esc(problem)}</li>`).join("");
    }
    async function renderFreeReport(report, activeSeconds) {
        prepareChordReport("Acorde a acorde", false);
        $("scoreCorrect").textContent = `${report.correctPercent}%`;
        $("scoreCorrectDetail").textContent = `${report.correct} de ${report.total} ${report.total === 1 ? "acorde" : "acordes"}`;
        $("mainTip").textContent = report.tip;
        const notices = [];
        if (report.extras) {
            notices.push(`<p class="notice">➕ ${report.extras} ${report.extras === 1 ? "acorde a mais" : "acordes a mais"} do que o exercício pede (não conta contra você).</p>`);
        }
        report.warnings.forEach((warning) => notices.push(`<p class="notice notice--warn">⚠ ${esc(warning)}</p>`));
        chordNotices(notices);
        $("reportChips").innerHTML = report.results.map((result) => {
            const detail = result.status === "missing" ? "—" : result.status === "wrong" ? (result.played || "não reconhecido") : "";
            return `<span class="chip chip--${result.status}" title="Acorde ${result.index + 1}: ${esc(CHORD_STATUS_LABEL[result.status])}">`
                + `${esc(result.expected)}<small>${esc(detail)}</small></span>`;
        }).join("");
        renderProblems(report.problems);
        show("report");
        await postPractice(activeSeconds, report.correctPercent, report.correctPercent);
    }
    async function renderSongReport(report, activeSeconds) {
        prepareChordReport("Compasso a compasso", true);
        $("scoreCorrect").textContent = `${report.chordPercent}%`;
        $("scoreCorrectDetail").textContent = `${report.correctBars} de ${report.totalBars} ${report.totalBars === 1 ? "compasso" : "compassos"}`;
        $("scoreOnTime").textContent = `${report.strumPercent}%`;
        $("scoreOnTimeDetail").textContent = `${report.onTimeStrums} de ${report.expectedStrums} batidas`
            + (report.extraStrums ? ` · ${report.extraStrums} a mais` : "");
        $("mainTip").textContent = report.tip;
        const notices = [];
        if (report.tendencyMessage)
            notices.push(`<p class="notice">⏱ ${esc(report.tendencyMessage)}</p>`);
        report.warnings.forEach((warning) => notices.push(`<p class="notice notice--warn">⚠ ${esc(warning)}</p>`));
        chordNotices(notices);
        $("reportChips").innerHTML = report.bars.map((bar) => {
            const pattern = songBars[bar.index] ? songBars[bar.index].pattern : "";
            const strums = report.strums.filter((strum) => strum.bar === bar.index);
            const grid = [...pattern].map((symbol, slot) => {
                const arrow = esc(patternToArrows(symbol));
                const strum = strums.find((item) => item.slot === slot);
                if (!strum)
                    return `<i class="strum">${arrow}</i>`;
                const deviation = strum.deviationMs !== null ? ` (${strum.deviationMs > 0 ? "+" : ""}${strum.deviationMs} ms)` : "";
                return `<i class="strum strum--${strum.status}" title="${esc(STRUM_STATUS_LABEL[strum.status] + deviation)}">${arrow}</i>`;
            }).join("");
            const detail = bar.status === "missing" ? "—"
                : bar.status === "wrong" ? (bar.played || "não reconhecido")
                    : bar.lateChange ? "troca tarde" : "";
            return `<span class="chip chip--bar chip--${bar.status}" title="Compasso ${bar.index + 1}: ${esc(CHORD_STATUS_LABEL[bar.status])}">`
                + `${esc(bar.expected)}<small>${esc(detail)}</small><small class="strum-pattern">${grid}</small></span>`;
        }).join("");
        renderProblems(report.problems);
        show("report");
        await postPractice(activeSeconds, report.chordPercent, report.strumPercent);
    }
    // ---------- Início ----------
    async function init() {
        if (!contentId) {
            unavailable("Nenhuma aula foi informada.");
            return;
        }
        try {
            exercise = await AppSession.api(`/content/${encodeURIComponent(contentId)}/exercise`);
        }
        catch (error) {
            if (error instanceof AppApiError && error.status === 401)
                return;
            unavailable(error instanceof Error ? error.message : "Não foi possível carregar o exercício.");
            return;
        }
        kind = exercise.kind === "chords_free" || exercise.kind === "chords_song" ? exercise.kind : "notes";
        if (kind !== "notes") {
            if (!supportsChords(exercise.instrument_slug) || validateChordSpec(kind, exercise.chords) !== null) {
                unavailable("Este instrumento ainda não tem prática com acordes.");
                return;
            }
        }
        else {
            range = instrumentRange(exercise.instrument_slug);
            if (!range || !exercise.notes.length) {
                unavailable("Este instrumento ainda não tem prática com microfone.");
                return;
            }
        }
        if (!window.AudioContext && !window.webkitAudioContext) {
            unavailable("Seu navegador não suporta gravação de áudio. Use o Chrome ou o Firefox no computador.");
            return;
        }
        if (kind !== "notes") {
            initChords(exercise);
            return;
        }
        document.title = `The Instrumentalist — Praticar: ${exercise.title}`;
        $("exerciseTitle").textContent = exercise.title;
        $("exerciseKicker").textContent = `Praticar com microfone · ${exercise.instrument_name}`;
        $("exerciseMeta").textContent = "Toque uma nota por clique do metrônomo. No final, veja seu relatório e ganhe XP pela prática válida. O áudio não é enviado nem armazenado.";
        $("setupChips").innerHTML = chipsHtml(exercise.notes);
        renderDifficulty();
        $("loadingView").hidden = true;
        $("exerciseView").hidden = false;
        show("setup");
    }
    init();
})();
