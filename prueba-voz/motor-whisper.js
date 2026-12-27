/* Trabajador (Worker de módulo) que corre Whisper dentro del navegador. No conoce la pantalla.
   Recibe PCM mono a 16 kHz (Float32Array); devuelve texto. La voz no sale de aquí: solo se BAJAN la biblioteca y el modelo.
   Biblioteca: @huggingface/transformers 4.3.2 (Apache-2.0), desde jsDelivr. Modelos: onnx-community/whisper-* (OpenAI Whisper), con revisión fija. */
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';

env.allowLocalModels = false;

const REVISION = {
  tiny: 'ff4177021cc41f7db950912b73ea4fdf7d01d8e7',
  base: '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',
  small: '36050c46d777d46dc4b5f43f6d90574fc38f8732'
};
let actual = null;   // { clave, asr, info }

/* Chip gráfico: 4 bits en las dos partes. Midió igual que 16 bits, pesa menos y no exige que el chip soporte 16 bits (el ejemplo oficial whisper-webgpu
   advierte que fp16 está roto en el decodificador). Procesador: 8 bits, el valor por defecto de la biblioteca. */
async function plan(donde) {
  let gpu = null; if (donde !== 'wasm' && navigator.gpu) try { gpu = await navigator.gpu.requestAdapter(); } catch { }
  if (gpu) return { device: 'webgpu', dtype: { encoder_model: 'q4', decoder_model_merged: 'q4' } };
  if (donde === 'webgpu') throw new Error('Este navegador no ofrece el chip gráfico.');
  return { device: 'wasm', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' } };
}
// ¿Estaban ya guardados en el teléfono los dos archivos grandes de ESTE modelo y ESTA precisión?
const SUFIJO = { fp32: '', fp16: '_fp16', q8: '_quantized', q4: '_q4' };
async function enCache(id, dtype) {
  try { const c = await caches.open(env.cacheKey), u = (await c.keys()).map(r => r.url); return Object.entries(dtype).every(([a, d]) => u.some(x => x.includes('/' + id + '/') && x.endsWith('/' + a + SUFIJO[d] + '.onnx'))); } catch { return false; }
}

async function cargar(o, avisar) {
  const p = o.dtype ? { device: o.donde, dtype: o.dtype } : await plan(o.donde);
  const clave = JSON.stringify([o.modelo, p]);
  if (actual && actual.clave === clave) return actual;
  if (actual) { try { await actual.asr.dispose(); } catch { } actual = null; }
  const id = 'onnx-community/whisper-' + o.modelo, antes = await enCache(id, p.dtype), pesos = {}, t0 = performance.now();
  const asr = await pipeline('automatic-speech-recognition', id, {
    revision: REVISION[o.modelo], device: p.device, dtype: p.dtype,
    progress_callback: x => {
      if (x.status !== 'progress' || !x.file) return;
      pesos[x.file] = [x.loaded || 0, x.total || 0];
      const s = Object.values(pesos).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
      avisar({ tipo: 'descarga', bytes: s[0], total: s[1], guardado: antes });
    }
  });
  const bytes = Object.values(pesos).reduce((a, b) => a + b[0], 0);
  actual = { clave, asr, info: { motor: p.device, precision: p.dtype, pesoBytes: bytes, yaEstaba: antes, cargaMs: Math.round(performance.now() - t0), hilos: p.device === 'wasm' ? (self.crossOriginIsolated ? env.backends.onnx.wasm.numThreads || 1 : 1) : null } };
  return actual;
}

/* Comienzo que recibe el decodificador. Pista de vocabulario: Whisper acepta un texto previo (<|startofprev|> …) que lo inclina hacia esas palabras. */
function comienzo(asr, pista) {
  const id = x => asr.tokenizer.encode(x, { add_special_tokens: false }).map(Number);
  return [...(pista ? [...id('<|startofprev|>'), ...id(' ' + pista)] : []), ...id('<|startoftranscript|>'), ...id('<|es|>'), ...id('<|transcribe|>'), ...id('<|notimestamps|>')];
}
// Whisper escucha de a 30 s. Un audio más largo se corta en el instante más callado entre los 20 y los 29 s, para no partir palabras.
function trozos(x) {
  const S = 16000, V = 3200, r = [];
  while (x.length > 29.5 * S) {
    let mejor = 20 * S, min = Infinity;
    for (let i = 20 * S; i + V <= 29 * S; i += V / 4) { let e = 0; for (let j = i; j < i + V; j++) e += x[j] * x[j]; if (e < min) { min = e; mejor = i + V / 2; } }
    r.push(x.subarray(0, mejor)); x = x.subarray(mejor);
  }
  r.push(x); return r;
}

async function transcribir(m, avisar) {
  const c = await cargar(m, avisar), t0 = performance.now(), ini = comienzo(c.asr, m.pista), partes = [];
  avisar({ tipo: 'transcribiendo', info: c.info });
  for (const x of trozos(m.pcm)) {
    const { input_features } = await c.asr.processor(x);
    const out = await c.asr.model.generate({ inputs: input_features, decoder_input_ids: ini, max_new_tokens: 220 });
    partes.push(c.asr.tokenizer.decode(out[0].tolist().map(Number).slice(ini.length), { skip_special_tokens: true }).trim());
  }
  return { texto: partes.filter(Boolean).join(' '), transcribirMs: Math.round(performance.now() - t0), ...c.info };
}

let cola = Promise.resolve();
self.onmessage = ({ data: m }) => {
  cola = cola.then(async () => {
    const avisar = x => self.postMessage({ id: m.id, ...x });
    const hacer = o => o.accion === 'preparar' ? cargar(o, avisar).then(c => c.info) : transcribir(o, avisar);
    try {
      let r;
      try { r = await hacer(m); }
      catch (e) {   // en Auto, si la vía gráfica falla se sigue con la compatible
        if (m.donde !== 'auto' || !navigator.gpu) throw e;
        avisar({ tipo: 'respaldo', motivo: String(e && e.message || e) });
        r = { ...await hacer({ ...m, donde: 'wasm' }), respaldo: String(e && e.message || e).slice(0, 300) };
      }
      avisar({ tipo: 'fin', r });
    } catch (e) { avisar({ tipo: 'error', motivo: String(e && e.message || e) }); }
  });
};
