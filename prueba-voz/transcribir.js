/* PASO «AUDIO A TEXTO». La página solo llama a audioATexto(blob, opciones, avisar).
   Para enchufar otro motor basta con agregar una entrada en MOTORES: recibe el archivo de audio tal cual y devuelve { texto, … }. */
(function (root) {
  const BASE = document.currentScript.src;
  // Un trabajador por motor. Al cambiar de motor se cierra el anterior, para soltar su memoria.
  let w = null, cual = null, n = 0; const esperas = {};
  function trabajador(archivo) {
    if (w && cual === archivo) return w;
    if (w) w.terminate();
    cual = archivo; w = new Worker(new URL(archivo, BASE).href, { type: 'module' });
    w.onmessage = ({ data }) => { const e = esperas[data.id]; if (!e) return; if (data.tipo === 'fin') { delete esperas[data.id]; e.ok(data.r); } else if (data.tipo === 'error') { delete esperas[data.id]; e.no(new Error(data.motivo)); } else e.avisar(data); };
    w.onerror = ev => { const m = ev.message || 'No se pudo cargar el transcriptor. Revisa la conexión.'; Object.keys(esperas).forEach(k => { esperas[k].no(new Error(m)); delete esperas[k]; }); w = null; };
    return w;
  }
  function pedir(archivo, m, avisar, transferir) { return new Promise((ok, no) => { m.id = ++n; esperas[m.id] = { ok, no, avisar: avisar || (() => { }) }; trabajador(archivo).postMessage(m, transferir || []); }); }

  // Cualquier audio que el navegador sepa abrir → un canal a 16 kHz.
  async function aPCM(blob) {
    const b = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer());
    const x = new Float32Array(b.length);
    for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) x[i] += d[i] / b.numberOfChannels; }
    return x;
  }
  function volumen(x) {   // el tramo de 0,1 s más fuerte, en dB
    let max = 0; for (let i = 0; i + 1600 <= x.length; i += 1600) { let s = 0; for (let j = i; j < i + 1600; j++) s += x[j] * x[j]; max = Math.max(max, s / 1600); }
    return max ? Math.round(10 * Math.log10(max)) : -120;
  }

  const enElTelefono = archivo => ({
    preparar: (o, avisar) => pedir(archivo, { accion: 'preparar', ...o }, avisar),
    async transcribir(blob, o, avisar) {
      const pcm = await aPCM(blob), audioS = Math.round(pcm.length / 1600) / 10, db = volumen(pcm);
      if (db < -50) return { texto: '', audioS, volumenDb: db, sinVoz: true };   // con silencio, Whisper inventa texto
      return { audioS, volumenDb: db, ...await pedir(archivo, { accion: 'transcribir', pcm, ...o }, avisar, [pcm.buffer]) };
    }
  });
  const MOTORES = { whisper: enElTelefono('motor-whisper.js'), moonshine: enElTelefono('motor-moonshine.js') };
  root.audioATexto = (blob, o, avisar) => { const { motor = 'whisper', ...r } = o; return MOTORES[motor].transcribir(blob, r, avisar); };
  root.prepararMotor = (o, avisar) => { const { motor = 'whisper', ...r } = o; return MOTORES[motor].preparar(r, avisar); };
})(window);
