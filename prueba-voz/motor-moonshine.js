/* Segundo motor, en prueba: Moonshine Streaming en español (modelos MIT del 24-08-2026) con Moonshine para la web 0.1.6 (MIT).
   NO usa el español antiguo del catálogo del paquete (licencia no comercial): baja los archivos nuevos por su dirección.
   Mismo trato que motor-whisper.js: recibe PCM a 16 kHz y devuelve texto. Necesita la página aislada (ver sw.js). */
const PAQUETE = new URL('moonshine-0.1.6/', self.location.href).href;   // de la publicación oficial v0.1.6 en GitHub: el paquete de npm con el mismo número no acepta los modelos nuevos
const CARPETA = t => 'https://download.moonshine.ai/model/' + t + '-streaming-es/quantized_26_08_24/';
const ARCHIVOS = ['frontend.model.ort', 'frontend.weights.ort', 'encoder.ort', 'adapter.ort', 'cross_kv.ort', 'decoder_kv.ort', 'streaming_config.json', 'tokenizer.bin'];
const PESO = { small: 121800392, tiny: 32316573 };   // suma de Content-Length, medida el 27-12-2026
let actual = null;

// Descarga propia (la del paquete no muestra avance dentro de cada archivo). Lo bajado queda guardado en el teléfono.
async function bajar(base, modelo, avisar) {
  let c = null; try { c = await caches.open('voz_prueba_moonshine'); } catch { }
  const files = {}; let suma = 0, bajados = 0;
  for (const a of ARCHIVOS) {
    const hay = c && await c.match(base + a);
    if (hay) { files[a] = new Uint8Array(await hay.arrayBuffer()); suma += files[a].length; continue; }
    const r = await fetch(base + a); if (!r.ok) throw new Error('No se pudo descargar ' + a + ' (' + r.status + ')');
    const partes = [], l = r.body.getReader(); let n = 0;
    for (;;) { const { done, value } = await l.read(); if (done) break; partes.push(value); n += value.length; avisar({ tipo: 'descarga', bytes: suma + n, total: PESO[modelo], guardado: false }); }
    const largo = +r.headers.get('content-length'); if (largo && !r.headers.get('content-encoding') && largo !== n) throw new Error('La descarga llegó incompleta');
    const u = files[a] = new Uint8Array(await new Blob(partes).arrayBuffer()); suma += n; bajados++;
    if (c) try { await c.put(base + a, new Response(u)); } catch { }   // sin espacio: funciona igual, pero habrá que bajarlo de nuevo
  }
  return { files, guardado: !bajados };
}

async function cargar(m, avisar) {
  if (actual && actual.modelo === m.modelo) return actual;
  if (!self.crossOriginIsolated) throw new Error('Moonshine no funciona en este navegador. Recarga la página o elige C. Whisper mediano.');
  if (actual) { actual.t.close(); actual = null; }
  const t0 = performance.now(), base = CARPETA(m.modelo);
  const { files, guardado } = await bajar(base, m.modelo, avisar);
  const { Transcriber, ModelArch } = await import(PAQUETE + 'index.js');
  const t = await Transcriber.load({ files, modelArch: m.modelo === 'small' ? ModelArch.SmallStreaming : ModelArch.TinyStreaming });
  actual = { modelo: m.modelo, t, info: { motor: 'moonshine', pesoBytes: PESO[m.modelo], yaEstaba: guardado, cargaMs: Math.round(performance.now() - t0), hilos: navigator.hardwareConcurrency } };
  return actual;
}
let cola = Promise.resolve();
self.onmessage = ({ data: m }) => {
  cola = cola.then(async () => {
    const avisar = x => self.postMessage({ id: m.id, ...x });
    try {
      const c = await cargar(m, avisar);
      if (m.accion === 'preparar') { avisar({ tipo: 'fin', r: c.info }); return; }
      avisar({ tipo: 'transcribiendo', info: c.info });
      c.t.setKeyterms(m.terminos || []);
      const t0 = performance.now(), r = c.t.transcribe(m.pcm, { sampleRate: 16000 });
      avisar({ tipo: 'fin', r: { texto: r.lines.map(l => l.text.trim()).filter(Boolean).join(' '), transcribirMs: Math.round(performance.now() - t0), ...c.info } });
    } catch (e) { avisar({ tipo: 'error', motivo: String(e && e.message || e) }); }
  });
};
