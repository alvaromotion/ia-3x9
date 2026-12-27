/* Pantalla de la prueba de voz. Graba, llama a audioATexto() y guarda los intentos. */
(function () {
  const $ = id => document.getElementById(id), CLAVE = 'iarnold_prueba_voz_v1', EN_CURSO = 'iarnold_prueba_voz_en_curso', TOPE = 60;
  const FRASES = [
    'Hoy tengo una kettlebell de doce kilos y una barra Z.',
    'Cambia el segundo ejercicio por uno con mancuernas de ocho kilos.',
    'Estoy en el parque y solo tengo un TRX.',
    'No tengo barra Z, pero tengo dos mancuernas y una banda elástica.',
    'Hoy no traje la kettlebell, así que hagamos todo con el peso del cuerpo.',
    'Me duele el hombro izquierdo, cámbiame el press militar por otro ejercicio.'
  ];
  // MB medidos. Whisper: [compatible, chip gráfico]
  const MODELOS = {
    'moonshine/small': ['A. Moonshine mediano', 122], 'moonshine/tiny': ['B. Moonshine chico', 32],
    'whisper/base': ['C. Whisper mediano', 80, 145], 'whisper/small': ['D. Whisper grande', 252, 302], 'whisper/tiny': ['E. Whisper chico', 44, 99]
  };
  const mb = b => (b / 1e6).toFixed(0) + ' MB', seg = ms => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
  let intentos = [], ocupado = false, ultimo = null, gpu = false, g = null, aviso = '';
  try { intentos = JSON.parse(localStorage.getItem(CLAVE)) || []; } catch { }
  const guardar = () => { try { localStorage.setItem(CLAVE, JSON.stringify(intentos)); } catch { } };

  /* ---------- Opciones ---------- */
  function pintarModelos() {
    const v = $('modelo').value || (window.crossOriginIsolated ? 'moonshine/small' : 'whisper/base'), d = $('donde').value, rapido = d !== 'wasm' && gpu;
    $('modelo').replaceChildren(...Object.entries(MODELOS).map(([k, m]) => new Option(m[0] + ' (' + (rapido && m[2] || m[1]) + ' MB)', k)));
    $('modelo').value = v; $('filaDonde').hidden = !v.startsWith('whisper');
  }
  $('donde').onchange = $('modelo').onchange = pintarModelos; pintarModelos();
  (async () => { try { gpu = !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch { } pintarModelos(); })();
  $('frase').append(new Option('Lo que yo quiera', ''), ...FRASES.map((f, i) => new Option((i + 1) + '. ' + f, i)));
  $('frase').onchange = () => { const i = $('frase').value; $('leer').textContent = i === '' ? '' : 'Lee en voz alta: «' + FRASES[i] + '»'; };
  const opciones = () => {
    const [motor, modelo] = $('modelo').value.split('/'), si = $('pista').checked;
    return motor === 'moonshine' ? { motor, modelo, terminos: si ? VOCABULARIO.refuerzo : [] } : { motor, modelo, donde: $('donde').value, pista: si ? VOCABULARIO.pista : '' };
  };

  /* ---------- Avance ---------- */
  function decir(t, p) { $('avance').hidden = !t; $('estado').textContent = t || ''; $('barra').hidden = p === undefined; if (p) $('barra').value = p; else if (p === 0) $('barra').value = 0; else $('barra').removeAttribute('value'); }
  const alAvisar = x => {
    if (x.tipo === 'descarga') decir(x.total < 5e6 ? 'Conectando…' : (x.guardado ? 'Abriendo el transcriptor guardado: ' : 'Descargando: ') + mb(x.bytes) + ' de ' + mb(x.total), x.total ? x.bytes / x.total : 0);
    if (x.tipo === 'respaldo') { decir('El modo rápido falló en este equipo. Sigo con el modo compatible…', null); }
    if (x.tipo === 'transcribiendo') decir('Transcribiendo…', null);
  };
  function bloquear(si) { ocupado = si; ['preparar', 'grabar', 'otra', 'archivo', 'modelo', 'donde', 'pista'].forEach(i => $(i).disabled = si); }
  // Si el teléfono se queda sin memoria, Chrome cierra la página sin avisar: esta marca permite contarlo después.
  const marcar = o => { try { o ? localStorage.setItem(EN_CURSO, JSON.stringify(o)) : localStorage.removeItem(EN_CURSO); } catch { } };
  let pantalla = null;
  async function trabajar(o, f) {
    bloquear(true); marcar({ modelo: o.motor + '/' + o.modelo, cuando: new Date().toISOString() });
    try { pantalla = await navigator.wakeLock.request('screen'); } catch { }
    try { return await f(); } finally { marcar(null); bloquear(false); try { if (pantalla) pantalla.release(); } catch { } pantalla = null; }
  }
  const falla = e => /decode/i.test(e.message) ? 'No pude abrir ese audio. Prueba con otro archivo.' : /fetch|network|import|descargar|No se pudo cargar/i.test(e.message) ? 'No se pudo descargar. Revisa la conexión y toca de nuevo.' : 'No resultó: ' + e.message;

  $('preparar').onclick = () => { const o = opciones(); decir('Preparando…', null); trabajar(o, async () => {
    try { const r = await prepararMotor(o, alAvisar); decir('Listo para grabar. ' + (r.yaEstaba ? 'Ya estaba en el teléfono' : 'Descargó ' + mb(r.pesoBytes)) + ' (' + seg(r.cargaMs) + ').'); }
    catch (e) { decir(falla(e)); }
  }); };

  /* ---------- Transcribir ---------- */
  async function procesar(blob, origen, extra) {
    const o = opciones(), i = $('frase').value;
    ultimo = { blob, origen, extra, leida: extra && 'leida' in extra ? extra.leida : i === '' ? null : FRASES[i] };
    const nota = aviso; aviso = '';
    decir('Preparando el audio…', null);
    await trabajar(o, async () => {
      const base = { cuando: new Date().toISOString(), modelo: o.motor + '/' + o.modelo, pedido: o.donde || 'compatible', pista: !!(o.pista || o.terminos && o.terminos.length), aislada: window.crossOriginIsolated, origen, leida: ultimo.leida, mic: extra && extra.mic, nota: nota || undefined, navegador: navigator.userAgent, nucleos: navigator.hardwareConcurrency, memoriaGB: navigator.deviceMemory };
      let it;
      try {
        const r = await audioATexto(blob, o, alAvisar), c = corregirVoz(r.texto);
        it = { ...base, ...r, corregido: c.texto, cambios: c.cambios };
        decir(r.sinVoz ? 'No se oyó ninguna voz. Acércate al micrófono y graba de nuevo.' : '');
      } catch (e) { it = { ...base, error: e.message }; decir(falla(e)); }
      intentos.unshift(it); guardar(); mostrar(it, blob); pintarLista();
    });
  }
  function mostrar(it, blob) {
    $('salida').hidden = false;
    $('crudo').textContent = it.error ? '(error)' : it.texto || '(nada)'; $('corregido').textContent = it.error ? '(error)' : it.corregido || '(nada)';
    $('cambios').replaceChildren(...(it.cambios || []).map(c => Object.assign(document.createElement('li'), { textContent: '«' + c.de + '» → «' + c.a + '»' })));
    if (!it.error && it.texto && !it.cambios.length) $('cambios').append(Object.assign(document.createElement('li'), { textContent: 'Sin cambios' }));
    $('detalle').textContent = it.error || it.sinVoz ? '' : MODELOS[it.modelo][0] + ' · demoró ' + seg(it.transcribirMs) + ' en transcribir ' + String(it.audioS).replace('.', ',') + ' s de audio · ' + (it.motor === 'webgpu' ? 'chip gráfico' : 'procesador');
    const u = URL.createObjectURL(blob); if ($('oir').src) URL.revokeObjectURL($('oir').src);
    $('oir').src = $('bajar').href = u; $('bajar').download = 'prueba-voz-' + it.cuando.slice(0, 19).replace(/[:T]/g, '-') + (/mp4/.test(blob.type) ? '.m4a' : /wav/.test(blob.type) ? '.wav' : '.webm');
    $('salida').scrollIntoView({ block: 'start' });
  }
  $('otra').onclick = () => { if (ultimo && !ocupado) procesar(ultimo.blob, ultimo.origen, { ...ultimo.extra, leida: ultimo.leida }); };
  $('archivo').onchange = () => { const f = $('archivo').files[0]; $('archivo').value = ''; if (f && !ocupado) procesar(f, 'archivo ' + f.name); };

  /* ---------- Micrófono: abierto de principio a fin, una sola grabación ---------- */
  const barras = Array.from({ length: 21 }, () => $('barras').appendChild(document.createElement('i')));
  async function grabar() {
    if (ocupado || g) return;
    if (!navigator.mediaDevices || !window.MediaRecorder) { decir('Este navegador no deja grabar aquí. Abre la página en Chrome.'); return; }
    const este = g = { trozos: [] }; $('grabar').disabled = true; decir('Activando el micrófono…', null);
    try { este.pista = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { g = null; $('grabar').disabled = false; decir(e.name === 'NotAllowedError' ? 'El micrófono está bloqueado. Toca el ícono junto a la dirección, permite el micrófono y graba de nuevo.' : 'No se pudo abrir el micrófono (' + e.name + ').'); return; }
    const t = este.pista.getAudioTracks()[0], s = t.getSettings ? t.getSettings() : {};
    este.mic = { hz: s.sampleRate, ruido: s.noiseSuppression, ganancia: s.autoGainControl, eco: s.echoCancellation };
    t.onmute = () => { este.corte = 'el teléfono silenció el micrófono durante la grabación'; }; t.onended = () => { este.corte = 'el teléfono cerró el micrófono'; fin(true); };
    const r = este.r = new MediaRecorder(este.pista, { audioBitsPerSecond: 96000 });
    r.ondataavailable = e => { if (e.data.size) este.trozos.push(e.data); };
    r.onstop = () => { soltar(este); if (!este.sirve) return; aviso = este.corte || ''; procesar(new Blob(este.trozos, { type: r.mimeType }), 'micrófono', { mic: este.mic }); };
    r.onstart = () => {
      este.t0 = Date.now(); decir(''); $('grabar').hidden = true; $('rec').hidden = false; $('terminar').focus({ preventScroll: true });
      este.ctx = new AudioContext(); const an = este.ctx.createAnalyser(), d = new Uint8Array(an.fftSize = 1024); este.ctx.createMediaStreamSource(este.pista).connect(an);
      const niveles = barras.map(() => 0);
      este.tic = setInterval(() => {
        const n = Math.floor((Date.now() - este.t0) / 1000); $('reloj').textContent = Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
        an.getByteTimeDomainData(d); let m = 0; for (const x of d) m = Math.max(m, Math.abs(x - 128)); niveles.push(m); niveles.shift();
        barras.forEach((b, i) => { b.style.height = 6 + Math.min(48, niveles[i] * 1.1) + 'px'; });
        if (n >= TOPE) { este.corte = 'llegó al tope de ' + TOPE + ' s'; fin(true); }
      }, 90);
    };
    r.start();
  }
  function soltar(x) { clearInterval(x.tic); if (x.ctx) x.ctx.close(); x.pista.getTracks().forEach(t => { t.onended = null; t.stop(); }); if (g === x) g = null; $('rec').hidden = true; $('grabar').hidden = false; $('grabar').disabled = ocupado; }
  function fin(sirve) { if (g && g.r && g.r.state !== 'inactive') { g.sirve = sirve; g.r.stop(); } }
  $('grabar').onclick = grabar; $('terminar').onclick = () => fin(true); $('cancelar').onclick = () => fin(false);
  document.addEventListener('visibilitychange', () => { if (document.hidden && g && g.r) g.corte = 'saliste de la página durante la grabación'; });

  /* ---------- Resultados ---------- */
  const PREC = { q8: '8 bits', q4: '4 bits', fp16: '16 bits', fp32: '32 bits' };
  const hora = c => new Date(c).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'medium' });
  function linea(it, n) {
    const l = ['#' + n + ' · ' + hora(it.cuando) + ' · ' + it.origen, 'Modelo: ' + it.modelo.replace('/', '-') + ' · ' + ({ webgpu: 'chip gráfico', wasm: 'procesador', moonshine: 'procesador' }[it.motor] || it.pedido) + (it.precision ? ' (' + PREC[it.precision.encoder_model] + ' / ' + PREC[it.precision.decoder_model_merged] + ')' : '') + ' · con las palabras de la app: ' + (it.pista ? 'sí' : 'no')];
    if (it.leida) l.push('Frase leída: ' + it.leida);
    if (it.error) l.push('ERROR: ' + it.error);
    else {
      l.push('Crudo: ' + (it.texto || '(nada)'), 'Corregido: ' + (it.corregido || '(nada)'));
      if (it.cambios.length) l.push('Cambios: ' + it.cambios.map(c => c.de + ' → ' + c.a).join('; '));
      if (it.sinVoz) l.push('No se oyó voz');
      else l.push('Audio ' + it.audioS + ' s · transcribir ' + seg(it.transcribirMs) + ' · abrir el modelo ' + seg(it.cargaMs) + (it.yaEstaba ? ' (guardado en el teléfono, ' : ' (con descarga, ') + mb(it.pesoBytes) + ')' + (it.hilos ? ' · hilos: ' + it.hilos : ''));
      l.push('Volumen: ' + it.volumenDb + ' dB' + (it.mic ? ' · micrófono: ' + JSON.stringify(it.mic) : ''));
    }
    if (it.respaldo) l.push('El modo rápido falló: ' + it.respaldo);
    if (it.nota) l.push('Ojo: ' + it.nota);
    return l.join('\n');
  }
  const todo = () => 'PRUEBA DE VOZ · ' + intentos.length + ' intentos\nNavegador: ' + navigator.userAgent + '\nNúcleos: ' + navigator.hardwareConcurrency + ' · memoria: ' + (navigator.deviceMemory || '?') + ' GB · chip gráfico: ' + (gpu ? 'sí' : 'no') + ' · varios hilos: ' + (window.crossOriginIsolated ? 'sí' : 'no') + '\n\n' + intentos.map((it, i) => linea(it, intentos.length - i)).join('\n\n');
  $('copiar').onclick = async () => {
    if (!intentos.length) { $('copiado').textContent = 'Todavía no hay intentos.'; return; }
    const t = todo();
    try { await navigator.clipboard.writeText(t); $('manual').hidden = true; $('copiado').textContent = 'Copiado. Pégalo en el chat.'; }
    catch { $('manual').hidden = false; $('manual').value = t; $('manual').focus(); $('manual').select(); $('copiado').textContent = 'No se pudo copiar solo. Mantén apretado el texto y elige Copiar.'; }
  };
  $('borrar').onclick = () => { if (confirm('¿Borrar los ' + intentos.length + ' intentos guardados?')) { intentos = []; guardar(); pintarLista(); $('copiado').textContent = ''; } };
  function pintarLista() {
    $('borrar').hidden = !intentos.length; $('copiar').textContent = 'Copiar resultados' + (intentos.length ? ' (' + intentos.length + ')' : '');
    $('lista').replaceChildren(...intentos.map(it => { const a = document.createElement('article'), k = document.createElement('p'), t = document.createElement('p'); k.className = 'k'; k.textContent = hora(it.cuando) + ' · ' + MODELOS[it.modelo][0] + (it.transcribirMs ? ' · ' + seg(it.transcribirMs) : ''); t.textContent = it.error ? 'Error: ' + it.error : it.corregido || 'No se oyó voz'; a.append(k, t); return a; }));
  }
  try {   // ¿la vez anterior la página murió trabajando?
    const x = JSON.parse(localStorage.getItem(EN_CURSO)); if (x) { marcar(null); intentos.unshift({ cuando: x.cuando, modelo: x.modelo, pedido: '', origen: 'interrumpido', error: 'la página se cerró o se recargó mientras trabajaba (puede ser falta de memoria)' }); guardar(); decir('La vez anterior la página se cerró mientras trabajaba con ' + MODELOS[x.modelo][0] + '. Prueba con uno más chico.'); }
  } catch { }
  pintarLista();
})();
