// Detecção de acordes e batidas, sem DOM e sem dependências.
// Carregado depois de pitch.ts (INSTRUMENT_RANGES, midiToFrequency, decimate,
// NOTE_NAMES, frameRms) e de chord-theory.ts (chordPitchClasses,
// chordToneNames, CHORD_QUALITIES). Os testes (tests/chord.test.js) executam
// o .js compilado direto no Node. Para trocar o algoritmo, basta manter as
// assinaturas públicas: chromaAt, classifyChord, missingTones, detectStrums,
// detectChordSegments e detectChordSegmentsAsync.

type Strum = { time: number; strength: number; direction: "down" | "up" | null; directionConfidence: number };
type ChordSegment = { chord: string | null; start: number; end: number; score: number; chroma: number[] };

const CHORD_SETTINGS = {
  // Cromagrama
  chromaRate: 11025,          // taxa alvo depois da decimação
  chromaWindow: 4096,         // ~370 ms a 11 kHz (resolução de ~2,7 Hz)
  chromaHop: 512,             // ~46 ms a 11 kHz
  bassTilt: 0.5,              // peso de cada bin ∝ (fmin/f)^bassTilt: favorece o baixo (tônica)
  silenceRms: 0.002,          // abaixo disso o trecho é silêncio
  // Classificação
  rootWeight: 1.5,            // peso da tônica nos modelos binários
  minScore: 0.6,              // similaridade mínima para dar nome ao acorde
  preferMargin: 0.12,         // o acorde do gabarito vence se ficar até aqui do melhor
  missingRatio: 0.25,         // nota do acorde "faltando" se < 25% da mais forte delas
  // Segmentação
  modeFrames: 5,
  minSegmentSeconds: 0.25,
  splitSilenceSeconds: 0.2,
  segmentSilenceRatio: 0.05,  // quadro em silêncio se o RMS < 5% do maior da gravação
  maxFlatness: 0.65,          // quadro com planura espectral acima disso é ruído (branco ≈ 0,85; acordes ≤ 0,5)
  // Batidas (fluxo espectral)
  fluxRate: 22050,
  fluxWindow: 1024,           // ~46 ms a 22 kHz
  fluxHop: 128,               // ~5,8 ms a 22 kHz
  fluxMedianSeconds: 0.25,    // janela da mediana móvel (total)
  fluxMedianRatio: 2,         // pico precisa ser ≥ 2× a mediana local…
  fluxFraction: 0.1,          // …e ≥ mediana + 10% do maior pico da gravação
  fluxMinLevel: 0.02,         // piso absoluto (fluxo normalizado pela janela)
  refractorySeconds: 0.13,    // uma batida lenta leva até ~100 ms da 1ª à última corda (+ a cauda do fluxo); 180 BPM em colcheias = 167 ms
  takeoverRatio: 2,           // no grupo, um pico > 2× o primeiro passa a ser o ataque
  onsetSearchSeconds: 0.06,   // quanto voltar a partir do pico para achar a borda de subida
  onsetFraction: 0.25,        // borda de subida do fluxo (fração do pico)…
  onsetLead: 0.0153,          // …fica ~15 ms antes do ataque numa janela Hann de 46 ms
  riseRatio: 0.6,             // depois do ataque a energia não pode cair (abafar/soltar a nota não é batida)
  riseSeconds: 0.03,
  // Direção: em que ordem as fundamentais (grave → aguda) começam a soar
  directionWindow: 2048,      // ~93 ms a 22 kHz (resolve E2 × F2 × A2)
  directionHop: 128,
  directionMinHz: 70,         // faixa das fundamentais e 2ºs harmônicos das cordas
  directionMaxHz: 450,
  directionSeconds: 0.06,     // duração máxima considerada de uma batida (6 cordas)
  directionSpanOctaves: 2,    // E2 → E4: converte ms/oitava em Δt entre a corda grave e a aguda
  directionFullSeconds: 0.008, // |Δt| que dá confiança 1
  asyncSliceMs: 30,           // detectStrumsAsync cede a vez à tela a cada ~30 ms
};

// ---------- FFT ----------

type ChordFftTables = { cos: Float64Array; sin: Float64Array; reverse: Uint32Array };
const chordFftCache: Record<number, ChordFftTables> = {};

function chordFftTables(size: number): ChordFftTables {
  const cached = chordFftCache[size];
  if (cached) return cached;
  const half = size / 2;
  const cos = new Float64Array(half);
  const sin = new Float64Array(half);
  for (let i = 0; i < half; i += 1) {
    cos[i] = Math.cos((2 * Math.PI * i) / size);
    sin[i] = -Math.sin((2 * Math.PI * i) / size);
  }
  const bits = Math.round(Math.log2(size));
  const reverse = new Uint32Array(size);
  for (let i = 0; i < size; i += 1) {
    let r = 0;
    for (let b = 0; b < bits; b += 1) r |= ((i >> b) & 1) << (bits - 1 - b);
    reverse[i] = r;
  }
  const tables = { cos, sin, reverse };
  chordFftCache[size] = tables;
  return tables;
}

/** FFT radix-2 iterativa, no lugar. `re.length` precisa ser potência de 2. */
function chordFft(re: Float64Array, im: Float64Array): void {
  const size = re.length;
  const { cos, sin, reverse } = chordFftTables(size);
  for (let i = 0; i < size; i += 1) {
    const j = reverse[i];
    if (j > i) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let length = 2; length <= size; length *= 2) {
    const half = length / 2;
    const step = size / length;
    for (let start = 0; start < size; start += length) {
      for (let k = 0; k < half; k += 1) {
        const wr = cos[k * step];
        const wi = sin[k * step];
        const a = start + k;
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
}

function chordHann(size: number): Float64Array {
  const window = new Float64Array(size);
  for (let i = 0; i < size; i += 1) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  return window;
}

/** FFT de entrada real de tamanho N: uma FFT complexa de N/2 + separação par/ímpar (metade do trabalho). */
type ChordRealFft = {
  size: number;
  window: Float64Array;  // Hann de tamanho N
  re: Float64Array;      // N/2, área de trabalho
  im: Float64Array;
  cos: Float64Array;     // twiddles de N (k < N/2)
  sin: Float64Array;
};
const chordRealFftCache: Record<number, ChordRealFft> = {};

function chordRealFftPlan(size: number): ChordRealFft {
  const cached = chordRealFftCache[size];
  if (cached) return cached;
  const { cos, sin } = chordFftTables(size);
  const plan = {
    size, window: chordHann(size), re: new Float64Array(size / 2), im: new Float64Array(size / 2), cos, sin,
  };
  chordRealFftCache[size] = plan;
  return plan;
}

/**
 * |X(k)| para k em [k0, k1] (k1 < N/2) do quadro com janela Hann que começa
 * na amostra `start` (zeros fora do sinal).
 */
function chordRealSpectrum(data: Float32Array, start: number, plan: ChordRealFft, k0: number, k1: number, out: Float64Array): void {
  const { size, window, re, im, cos, sin } = plan;
  const half = size / 2;
  // Funções globais em variáveis locais: no vm do Node (testes) cada acesso a
  // um global passa por um interceptador e custa ~100× mais dentro do laço.
  const sqrt = Math.sqrt;
  if (start >= 0 && start + size <= data.length) {
    for (let n = 0, i = start; n < half; n += 1, i += 2) {
      re[n] = data[i] * window[2 * n];
      im[n] = data[i + 1] * window[2 * n + 1];
    }
  } else {
    for (let n = 0; n < half; n += 1) {
      const i = start + 2 * n;
      re[n] = i >= 0 && i < data.length ? data[i] * window[2 * n] : 0;
      im[n] = i + 1 >= 0 && i + 1 < data.length ? data[i + 1] * window[2 * n + 1] : 0;
    }
  }
  chordFft(re, im);
  for (let k = k0; k <= k1; k += 1) {
    const j = k === 0 ? 0 : half - k;
    const zr = re[k], zi = im[k], cr = re[j], ci = -im[j];
    const er = (zr + cr) / 2, ei = (zi + ci) / 2;   // parte das amostras pares
    const or = (zi - ci) / 2, oi = (cr - zr) / 2;   // parte das ímpares
    const xr = er + cos[k] * or - sin[k] * oi;
    const xi = ei + cos[k] * oi + sin[k] * or;
    out[k] = sqrt(xr * xr + xi * xi);
  }
}

// ---------- Cromagrama ----------

type ChordChromaPlan = {
  rate: number;
  size: number;
  fft: ChordRealFft;
  firstBin: number;
  lastBin: number;
  pitchClass: Int8Array; // por bin; -1 fora da faixa
  weight: Float64Array;  // por bin
  magnitude: Float64Array;
};
const chordPlanCache: Record<string, ChordChromaPlan> = {};

function chordRange(slug: string): NoteRange {
  return INSTRUMENT_RANGES[slug] || INSTRUMENT_RANGES.piano;
}

function chordDecimation(sampleRate: number, target: number): number {
  return Math.max(1, Math.floor(sampleRate / target));
}

function chordChromaPlan(rate: number, slug: string): ChordChromaPlan {
  const key = `${rate}|${slug}`;
  if (chordPlanCache[key]) return chordPlanCache[key];
  const range = chordRange(slug);
  const size = CHORD_SETTINGS.chromaWindow;
  const low = midiToFrequency(range.min - 0.5);
  const high = Math.min(midiToFrequency(range.max + 0.5), rate / 2);
  const bins = size / 2;
  const pitchClass = new Int8Array(bins).fill(-1);
  const weight = new Float64Array(bins);
  let firstBin = bins;
  let lastBin = 0;
  for (let k = 1; k < bins; k += 1) {
    const f = (k * rate) / size;
    if (f < low || f > high) continue;
    pitchClass[k] = ((Math.round(12 * Math.log2(f / 440) + 69) % 12) + 12) % 12;
    weight[k] = Math.pow(low / f, CHORD_SETTINGS.bassTilt);
    if (k < firstBin) firstBin = k;
    lastBin = k;
  }
  const plan = {
    rate, size, fft: chordRealFftPlan(size), firstBin, lastBin, pitchClass, weight, magnitude: new Float64Array(bins),
  };
  chordPlanCache[key] = plan;
  return plan;
}

/**
 * Soma em `out` (12 classes) a magnitude ponderada do quadro que começa em
 * `start` (com zeros fora do sinal). Devolve a planura espectral da faixa
 * (média geométrica / aritmética das magnitudes): ~0,85 no ruído branco,
 * perto de 0 num acorde.
 */
function chordChromaFrame(data: Float32Array, start: number, plan: ChordChromaPlan, out: Float64Array): number {
  const { fft, pitchClass, weight, firstBin, lastBin } = plan;
  if (lastBin < firstBin) return 1;
  chordRealSpectrum(data, start, fft, firstBin, lastBin, plan.magnitude);
  const log = Math.log; // local: ver chordRealSpectrum
  let logSum = 0;
  let sum = 0;
  let count = 0;
  for (let k = firstBin; k <= lastBin; k += 1) {
    const pc = pitchClass[k];
    if (pc < 0) continue;
    const magnitude = plan.magnitude[k];
    out[pc] += weight[k] * magnitude;
    logSum += log(magnitude + 1e-12);
    sum += magnitude;
    count += 1;
  }
  return count && sum > 0 ? Math.exp(logSum / count) / (sum / count) : 1;
}

function chordNormalize(values: ArrayLike<number>): number[] {
  let max = 0;
  for (let i = 0; i < 12; i += 1) if (values[i] > max) max = values[i];
  const out: number[] = [];
  for (let i = 0; i < 12; i += 1) out.push(max > 0 ? values[i] / max : 0);
  return out;
}

/** Cromagrama médio do trecho [from, to] (segundos): 12 valores, máximo 1; tudo 0 se silêncio. */
function chromaAt(samples: Float32Array, sampleRate: number, from: number, to: number, slug: string): number[] {
  const a = Math.max(0, Math.floor(from * sampleRate));
  const b = Math.min(samples.length, Math.ceil(to * sampleRate));
  if (b - a < 2) return new Array(12).fill(0);
  const factor = chordDecimation(sampleRate, CHORD_SETTINGS.chromaRate);
  const data = decimate(samples.subarray(a, b), factor);
  if (!data.length || frameRms(data, 0, data.length) < CHORD_SETTINGS.silenceRms) return new Array(12).fill(0);
  const plan = chordChromaPlan(sampleRate / factor, slug);
  const sum = new Float64Array(12);
  const last = Math.max(0, data.length - plan.size);
  for (let start = 0; start <= last; start += CHORD_SETTINGS.chromaHop) chordChromaFrame(data, start, plan, sum);
  return chordNormalize(sum);
}

// ---------- Classificação ----------

type ChordTemplate = { name: string; vector: number[]; norm: number };
let chordTemplateCache: ChordTemplate[] | null = null;

function chordTemplateFor(name: string): ChordTemplate | null {
  const classes = chordPitchClasses(name);
  if (!classes) return null;
  const vector = new Array(12).fill(0);
  classes.forEach((pc, i) => { vector[pc] = i === 0 ? CHORD_SETTINGS.rootWeight : 1; });
  return { name, vector, norm: Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) };
}

/** Todo o vocabulário: 12 tônicas × as qualidades de CHORD_QUALITIES (tríades primeiro). */
function chordTemplates(): ChordTemplate[] {
  if (chordTemplateCache) return chordTemplateCache;
  const out: ChordTemplate[] = [];
  NOTE_NAMES.forEach((root) => {
    Object.keys(CHORD_QUALITIES).forEach((quality) => {
      const template = chordTemplateFor(root + quality);
      if (template) out.push(template);
    });
  });
  chordTemplateCache = out;
  return out;
}

function chordSimilarity(chroma: ArrayLike<number>, template: ChordTemplate): number {
  let dot = 0;
  let norm = 0;
  for (let i = 0; i < 12; i += 1) {
    dot += chroma[i] * template.vector[i];
    norm += chroma[i] * chroma[i];
  }
  return norm > 0 ? dot / (Math.sqrt(norm) * template.norm) : 0;
}

/** Acorde mais parecido (cosseno). `prefer` (o do gabarito) vence se ficar a até preferMargin do melhor. */
function classifyChord(chroma: number[], prefer?: string): { chord: string | null; score: number } {
  let best: ChordTemplate | null = null;
  let bestScore = 0;
  chordTemplates().forEach((template) => {
    const score = chordSimilarity(chroma, template);
    if (score > bestScore) { bestScore = score; best = template; }
  });
  let chord: string | null = best ? (best as ChordTemplate).name : null;
  let score = bestScore;
  const preferred = prefer ? chordTemplateFor(prefer) : null;
  if (preferred && preferred.name !== chord) {
    const preferredScore = chordSimilarity(chroma, preferred);
    if (preferredScore >= bestScore - CHORD_SETTINGS.preferMargin) { chord = preferred.name; score = preferredScore; }
  }
  if (score < CHORD_SETTINGS.minScore) return { chord: null, score };
  return { chord, score };
}

/** Notas do acorde com energia < missingRatio × a mais forte delas. */
function missingTones(chroma: number[], chord: string): string[] {
  const classes = chordPitchClasses(chord);
  if (!classes) return [];
  const names = chordToneNames(chord);
  const strongest = Math.max(...classes.map((pc) => chroma[pc] || 0));
  return names.filter((_, i) => !(strongest > 0) || (chroma[classes[i]] || 0) < CHORD_SETTINGS.missingRatio * strongest);
}

// ---------- Batidas ----------

/** Maior valor (0 se vazio) sem espalhar o array em argumentos (gravações longas estouram a pilha). */
function chordMax(values: number[]): number {
  let max = 0;
  for (const value of values) if (value > max) max = value;
  return max;
}

function chordMedian(values: number[]): number {
  const sorted = values.slice().sort((x, y) => x - y);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
}

/** Áreas de trabalho da direção, reaproveitadas entre batidas. */
type ChordSlopeWork = { previous: Float64Array; current: Float64Array; base: Float64Array; mass: Float64Array; moment: Float64Array };
let chordSlopeWorkCache: ChordSlopeWork | null = null;

function chordSlopeWork(bins: number): ChordSlopeWork {
  if (chordSlopeWorkCache && chordSlopeWorkCache.base.length >= bins) return chordSlopeWorkCache;
  chordSlopeWorkCache = {
    previous: new Float64Array(bins), current: new Float64Array(bins),
    base: new Float64Array(bins), mass: new Float64Array(bins), moment: new Float64Array(bins),
  };
  return chordSlopeWorkCache;
}

/**
 * Direção da batida: cada bin da faixa das fundamentais ganha um "instante de
 * chegada" (centro de massa, no tempo, das subidas de magnitude em volta do
 * ataque, descontado o quanto o bin já subia antes); a inclinação ponderada
 * desse instante contra log2(f) diz se o grave chegou antes (↓, positiva) ou
 * depois (↑). Devolve o Δt (s) estimado entre a corda grave e a aguda, ou null.
 */
function chordStrumSlope(data: Float32Array, rate: number, time: number): number | null {
  const S = CHORD_SETTINGS;
  const size = S.directionWindow;
  const step = S.directionHop / rate;
  const k0 = Math.max(1, Math.ceil((S.directionMinHz * size) / rate));
  const k1 = Math.min(size / 2 - 1, Math.floor((S.directionMaxHz * size) / rate));
  const half = size / 2 / rate;
  const from = time - half; // primeiro quadro que já "vê" o ataque
  const to = time + S.directionSeconds + half;
  const fft = chordRealFftPlan(size);
  const work = chordSlopeWork(k1 + 1);
  let { previous, current } = work;
  const { base, mass, moment } = work;
  base.fill(0); mass.fill(0); moment.fill(0);
  let baseCount = 0;
  let frames = 0;
  let first = true;
  for (let c = from - 6 * step; c <= to; c += step) {
    chordRealSpectrum(data, Math.round(c * rate) - size / 2, fft, k0, k1, current);
    if (!first) {
      const before = c < from;
      for (let k = k0; k <= k1; k += 1) {
        const change = current[k] - previous[k];
        const rise = change > 0 ? change : 0;
        if (before) base[k] += rise;
        else { mass[k] += rise; moment[k] += rise * c; }
      }
      if (before) baseCount += 1; else frames += 1;
    }
    first = false;
    const swap = previous; previous = current; current = swap;
  }
  let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let k = k0; k <= k1; k += 1) {
    // Desconta o que o bin já subia antes (batimento das cordas que ainda soam).
    const weight = mass[k] - (baseCount ? (base[k] / baseCount) * frames : 0);
    if (!(weight > 0)) continue;
    const x = Math.log2((k * rate) / size);
    const y = moment[k] / mass[k];
    sw += weight; sx += weight * x; sy += weight * y; sxx += weight * x * x; sxy += weight * x * y;
  }
  if (!(sw > 0)) return null;
  const mx = sx / sw;
  const variance = sxx / sw - mx * mx;
  if (!(variance > 1e-6)) return null;
  const slope = (sxy / sw - mx * (sy / sw)) / variance; // s por oitava
  return slope * S.directionSpanOctaves;
}

/**
 * decimate (pitch.ts) em blocos, para poder ceder a vez entre eles. Cada bloco
 * começa 2·fator amostras antes (aquecimento das duas médias móveis) e as
 * 2 primeiras saídas dele são descartadas: o resultado é o mesmo de uma chamada só.
 */
function* chordDecimateSteps(samples: Float32Array, factor: number, share: number): Generator<number, Float32Array, void> {
  if (factor <= 1) return samples;
  const out = new Float32Array(Math.floor(samples.length / factor));
  const chunk = factor * 65536;
  for (let begin = 0; begin < samples.length; begin += chunk) {
    const from = Math.max(0, begin - 2 * factor);
    const piece = decimate(samples.subarray(from, Math.min(samples.length, begin + chunk)), factor);
    const skip = (begin - from) / factor;
    out.set(piece.subarray(skip), begin / factor);
    yield share * Math.min(1, (begin + chunk) / samples.length);
  }
  return out;
}

/**
 * Todo o trabalho de detectStrums, como gerador: cede o progresso (0–1) a cada
 * bloco de quadros e a cada batida, e devolve as batidas no fim. A versão
 * síncrona e a assíncrona rodam este mesmo código, então o resultado é idêntico.
 */
function* chordStrumSteps(samples: Float32Array, sampleRate: number, slug: string): Generator<number, Strum[], void> {
  const S = CHORD_SETTINGS;
  const factor = chordDecimation(sampleRate, S.fluxRate);
  const data: Float32Array = yield* chordDecimateSteps(samples, factor, 0.05);
  const rate = sampleRate / factor;
  const size = S.fluxWindow;
  const hop = S.fluxHop;
  if (data.length < size) return [];
  const strummed = slug !== "piano" && slug !== "ukulele";
  const fluxShare = strummed ? 0.6 : 1; // fração do progresso gasta no fluxo

  // 1) Fluxo espectral: soma das subidas de magnitude, quadro a quadro, com peso
  //    ∝ frequência (o ataque da palheta é agudo; o batimento entre cordas que
  //    ainda soam é grave e geraria picos falsos).
  const fft = chordRealFftPlan(size);
  const bins = size / 2;
  const binWeight = new Float64Array(bins);
  for (let k = 1; k < bins; k += 1) binWeight[k] = (2 / size) * ((k * rate) / size / 1000); // magnitude ≈ amplitude, × f/1 kHz
  let previous = new Float64Array(bins);
  let current = new Float64Array(bins);
  const flux: number[] = [];
  const centers: number[] = [];
  const totalFrames = Math.floor((data.length - size / 2) / hop) + 1;
  for (let center = 0; center + size / 2 <= data.length; center += hop) {
    chordRealSpectrum(data, center - size / 2, fft, 1, bins - 1, current);
    let value = 0;
    for (let k = 1; k < bins; k += 1) {
      current[k] *= binWeight[k];
      const rise = current[k] - previous[k];
      if (rise > 0) value += rise;
    }
    flux.push(flux.length ? value : 0);
    centers.push(center / rate);
    const swap = previous; previous = current; current = swap;
    if (flux.length % 128 === 0) yield 0.05 + ((fluxShare - 0.05) * flux.length) / totalFrames;
  }

  // 2) Picos acima do limiar adaptativo, com período refratário.
  const radius = Math.max(1, Math.round(((S.fluxMedianSeconds / 2) * rate) / hop));
  const maxFlux = chordMax(flux);
  // `first` = 1º pico do grupo (dá o instante); `height` = o maior (dá a força).
  type Peak = { start: number; first: number; height: number };
  const peaks: Peak[] = [];
  const refractory = Math.round((S.refractorySeconds * rate) / hop);
  for (let k = 1; k < flux.length - 1; k += 1) {
    if (k % 2048 === 0) yield fluxShare;
    if (!(flux[k] > flux[k - 1] && flux[k] >= flux[k + 1])) continue;
    const median = chordMedian(flux.slice(Math.max(0, k - radius), k + radius + 1));
    const threshold = Math.max(median * S.fluxMedianRatio, median + S.fluxFraction * maxFlux, S.fluxMinLevel);
    if (flux[k] < threshold) continue;
    const last = peaks[peaks.length - 1];
    if (last && k - last.start < refractory) {
      // Um pico bem maior no grupo é o ataque de verdade (o anterior era ruído de soltar a nota).
      if (flux[k] > S.takeoverRatio * flux[last.first]) last.first = k;
      last.height = Math.max(last.height, flux[k]);
      continue;
    }
    peaks.push({ start: k, first: k, height: flux[k] });
  }

  // 3) Instante do ataque: borda de subida do fluxo antes do pico (numa janela
  //    Hann, a borda a 25% do pico fica ~15 ms antes do ataque).
  const search = Math.round((S.onsetSearchSeconds * rate) / hop);
  const onsetOf = (peak: Peak): number => {
    const top = flux[peak.first];
    let base = top;
    for (let k = Math.max(0, peak.first - search); k <= peak.first; k += 1) base = Math.min(base, flux[k]);
    const level = base + S.onsetFraction * (top - base);
    let k = peak.first;
    while (k > 0 && k > peak.first - search && flux[k - 1] >= level) k -= 1;
    let time = centers[k];
    if (k > 0 && flux[k] > flux[k - 1]) time = centers[k - 1] + ((level - flux[k - 1]) / (flux[k] - flux[k - 1])) * (centers[k] - centers[k - 1]);
    return Math.max(0, time + S.onsetLead);
  };

  // 4) Só vale como batida se a energia sobe (abafar/soltar a nota também mexe no espectro).
  const rise = Math.round(S.riseSeconds * rate);
  const attacks = peaks.map((peak) => ({ peak, time: onsetOf(peak) })).filter(({ time }) => {
    const at = Math.round(time * rate);
    const after = Math.min(data.length, at + rise);
    if (after - at < 2) return false;
    const before = Math.max(0, at - rise);
    const energyBefore = at - before >= 2 ? frameRms(data, before, at - before) : 0;
    return frameRms(data, at, after - at) >= energyBefore * S.riseRatio;
  });
  if (!attacks.length) return [];

  // 5) Direção (só violão e guitarra): no piano não existe; no ukulele (afinação
  //    reentrante G4 C4 E4 A4) a ordem das cordas não segue a altura.
  const tallest = chordMax(attacks.map(({ peak }) => peak.height));
  const strums: Strum[] = [];
  for (let i = 0; i < attacks.length; i += 1) {
    const { peak, time } = attacks[i];
    let direction: "down" | "up" | null = null;
    let directionConfidence = 0;
    const delta = strummed ? chordStrumSlope(data, rate, time) : null;
    if (delta !== null && delta !== 0) {
      direction = delta > 0 ? "down" : "up";
      directionConfidence = Math.min(1, Math.abs(delta) / S.directionFullSeconds);
    }
    strums.push({ time, strength: peak.height / tallest, direction, directionConfidence });
    if (strummed) yield fluxShare + ((1 - fluxShare) * (i + 1)) / attacks.length;
  }
  return strums;
}

/** Ataques (fluxo espectral) e direção de cada batida. */
function detectStrums(samples: Float32Array, sampleRate: number, slug: string): Strum[] {
  const steps = chordStrumSteps(samples, sampleRate, slug);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** Igual a detectStrums, mas cede a vez à tela a cada ~30 ms e informa o progresso (0–1). */
async function detectStrumsAsync(
  samples: Float32Array, sampleRate: number, slug: string, onProgress?: (fraction: number) => void,
): Promise<Strum[]> {
  const steps = chordStrumSteps(samples, sampleRate, slug);
  let sliceStart = Date.now();
  let step = steps.next();
  while (!step.done) {
    if (Date.now() - sliceStart >= CHORD_SETTINGS.asyncSliceMs) {
      if (onProgress) onProgress(Math.min(1, step.value));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      sliceStart = Date.now();
    }
    step = steps.next();
  }
  if (onProgress) onProgress(1);
  return step.value;
}

// ---------- Trechos de acorde ----------

type ChordFrame = { time: number; rms: number; flatness: number; chroma: number[] };
type ChordAnalysis = { data: Float32Array; plan: ChordChromaPlan; hop: number; total: number };

function chordPrepare(samples: Float32Array, sampleRate: number, slug: string): ChordAnalysis {
  const factor = chordDecimation(sampleRate, CHORD_SETTINGS.chromaRate);
  const data = decimate(samples, factor);
  const plan = chordChromaPlan(sampleRate / factor, slug);
  const hop = CHORD_SETTINGS.chromaHop;
  return { data, plan, hop, total: Math.ceil(data.length / hop) };
}

/** Quadros centrados em k·hop; o RMS é o do salto central (o silêncio fica bem localizado). */
function chordAnalyzeFrames(analysis: ChordAnalysis, from: number, to: number, out: ChordFrame[]): void {
  const { data, plan, hop } = analysis;
  for (let k = from; k < to; k += 1) {
    const center = k * hop;
    const a = Math.max(0, center - hop / 2);
    const length = Math.min(data.length, center + hop / 2) - a;
    const rms = length > 0 ? frameRms(data, a, length) : 0;
    const sum = new Float64Array(12);
    const flatness = chordChromaFrame(data, center - plan.size / 2, plan, sum);
    out.push({ time: center / plan.rate, rms, flatness, chroma: chordNormalize(sum) });
  }
}

/** Filtro de moda (janela ímpar) sobre os nomes de acorde. */
function chordModeFilter(values: Array<string | null>, width: number): Array<string | null> {
  const half = Math.floor(width / 2);
  return values.map((_, index) => {
    const counts = new Map<string | null, number>();
    for (let k = Math.max(0, index - half); k <= Math.min(values.length - 1, index + half); k += 1) {
      counts.set(values[k], (counts.get(values[k]) || 0) + 1);
    }
    let winner = values[index];
    let best = counts.get(winner) || 0;
    counts.forEach((count, value) => { if (count > best) { best = count; winner = value; } });
    return winner;
  });
}

function chordSegmentsFromFrames(frames: ChordFrame[], hopSeconds: number): ChordSegment[] {
  const S = CHORD_SETTINGS;
  if (!frames.length) return [];
  const loudest = chordMax(frames.map((frame) => frame.rms));
  const floor = Math.max(S.silenceRms, loudest * S.segmentSilenceRatio);
  const silent = frames.map((frame) => frame.rms < floor);
  const labels = chordModeFilter(frames.map((frame, k) => (
    silent[k] || frame.flatness > S.maxFlatness ? null : classifyChord(frame.chroma).chord
  )), S.modeFrames);

  // 1) Sequências do mesmo acorde com pelo menos minSegmentSeconds.
  type Run = { chord: string; start: number; end: number };
  const minFrames = Math.max(1, Math.ceil(S.minSegmentSeconds / hopSeconds));
  const runs: Run[] = [];
  for (let i = 0; i < labels.length;) {
    let j = i;
    while (j < labels.length && labels[j] === labels[i]) j += 1;
    const chord = labels[i];
    if (chord !== null && j - i >= minFrames) runs.push({ chord, start: i, end: j });
    i = j;
  }

  // 2) Vizinhas do mesmo acorde se unem, a menos que haja silêncio ≥ splitSilenceSeconds entre elas.
  const splitFrames = Math.ceil(S.splitSilenceSeconds / hopSeconds);
  const merged: Run[] = [];
  runs.forEach((run) => {
    const last = merged[merged.length - 1];
    if (last && last.chord === run.chord) {
      let quiet = 0;
      for (let k = last.end; k < run.start; k += 1) if (silent[k]) quiet += 1;
      if (quiet < splitFrames) { last.end = run.end; return; }
    }
    merged.push({ ...run });
  });

  return merged.map((run) => {
    const sum = new Array(12).fill(0);
    for (let k = run.start; k < run.end; k += 1) {
      if (silent[k]) continue;
      for (let i = 0; i < 12; i += 1) sum[i] += frames[k].chroma[i];
    }
    const chroma = chordNormalize(sum);
    const template = chordTemplateFor(run.chord) as ChordTemplate;
    return {
      chord: run.chord,
      start: Math.max(0, frames[run.start].time - hopSeconds / 2),
      end: frames[run.end - 1].time + hopSeconds / 2,
      score: chordSimilarity(chroma, template),
      chroma,
    };
  });
}

/** Trechos de acorde estável da gravação (modo livre e "Analisar acordes"). */
function detectChordSegments(samples: Float32Array, sampleRate: number, slug: string): ChordSegment[] {
  const analysis = chordPrepare(samples, sampleRate, slug);
  const frames: ChordFrame[] = [];
  chordAnalyzeFrames(analysis, 0, analysis.total, frames);
  return chordSegmentsFromFrames(frames, analysis.hop / analysis.plan.rate);
}

/** Igual a detectChordSegments, mas em blocos, cedendo a vez à tela e informando o progresso (0–1). */
async function detectChordSegmentsAsync(
  samples: Float32Array, sampleRate: number, slug: string, onProgress?: (fraction: number) => void,
): Promise<ChordSegment[]> {
  const analysis = chordPrepare(samples, sampleRate, slug);
  const frames: ChordFrame[] = [];
  const block = 100;
  for (let from = 0; from < analysis.total; from += block) {
    chordAnalyzeFrames(analysis, from, Math.min(analysis.total, from + block), frames);
    if (onProgress) onProgress(Math.min(1, (from + block) / Math.max(1, analysis.total)));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  if (onProgress && !analysis.total) onProgress(1);
  return chordSegmentsFromFrames(frames, analysis.hop / analysis.plan.rate);
}
