/* IArnold — DICTADO CON EL RECONOCIMIENTO DE VOZ DEL NAVEGADOR (V17-C).
   Una «escucha» puede durar varias sesiones del reconocimiento: en Android el navegador corta en la primera pausa
   (ignora `continuous`), así que se abre otra y se sigue sumando. Aquí no hay pantalla ni almacenamiento: app.js decide qué mostrar.
   Corre igual en la página (window.IARNOLD_VOZ) y en node (module.exports). */
(function (root) {
  const TIEMPOS = {
    TRAS_REINICIO: 1500,   // silencio mínimo que se espera después de reabrir el micrófono
    TOPE: 60000,           // una escucha completa
    AVISO: 50000,          // V17-V: cuándo se avisa que queda poco
    FIN: 3000,             // sin `end` después de pedir que termine
    MUDO: 12000,           // sin resultado, error ni `end` después de empezar
    REABRIR: 3000          // sin `start` al reabrir (el permiso ya está dado)
  };
  const VACIAS = 2;        // sesiones seguidas sin una palabra: deja de reabrir
  const PERMISO = ['not-allowed', 'service-not-allowed'];
  const limpio = s => String(s || '').replace(/\s+/g, ' ').trim();
  const cmp = s => limpio(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const contiene = (largo, corto) => { const a = cmp(largo), b = cmp(corto); return !!b && (a === b || a.startsWith(b + ' ')); };   // «el segundo por…» ya trae «el segundo»
  // iPhone y iPad: no se reabre solo (WebKit 321436: puede quedar mudo tras una segunda sesión).
  const esIOS = n => /iP(hone|ad|od)/.test(n.userAgent || '') || (/Mac/.test(n.platform || '') && n.maxTouchPoints > 1);

  function alternativas(x) { const a = []; for (let j = 0; j < x.length; j++) if (x[j]) a.push({ t: limpio(x[j].transcript), c: typeof x[j].confidence === 'number' ? Math.round(x[j].confidence * 1000) / 1000 : null }); return { n: x.length, a }; }
  // Desde qué final `t` repite lo ya dicho (-1: no repite). Un «no», un «sí» o un número sueltos no cuentan, salvo que sean todo lo dicho: «…, no. No tengo barra».
  const repite = (t, segs) => segs.findIndex((x, k) => { const s = segs.slice(k).map(a => a[0]).join(' '); return contiene(t, s) && !(k && INTOCABLE.test(cmp(s))); });
  // Lo que trae UNA sesión: segs = finales (cada uno con sus alternativas), crudo = tal como llegaron, parcial = lo que aún no es final.
  function leer(results) {
    let segs = [], crudo = [], p = '';
    for (let i = 0; i < results.length; i++) {
      const x = results[i];
      if (!x.isFinal) { p += (x[0] ? x[0].transcript : '') + ' '; continue; }
      const c = alternativas(x), as = c.a.map(a => a.t).filter(Boolean);
      if (!as.length) continue;
      const k = repite(as[0], segs); if (k >= 0) { segs = segs.slice(0, k); crudo = crudo.slice(0, k); }   // Android: finales acumulados → reemplaza
      segs.push(as); crudo.push(c);
    }
    p = limpio(p);
    const k = p ? repite(p, segs) : -1; if (k >= 0) segs = segs.slice(0, k);   // el parcial ya trae lo acumulado
    return { segs, crudo, parcial: p };
  }
  const unir = (segs, parcial) => limpio(segs.map(a => a[0]).concat(parcial || '').join(' '));

  /* V17-V: limpieza ligera de lo dictado, antes de mostrarlo: espacios, muletillas sueltas («eh», «mmm»), palabras repetidas seguidas y mayúscula
     inicial. No quita «este» (rompe «cambia este ejercicio») ni toca números, «sí» o negaciones: repetidos pueden querer decir algo. */
  const MULETILLA = /^(?:e+h+|e+h*m{2,}|a*h*m{2,}|h+m+)$/i;
  const INTOCABLE = /^(?:\d.*|no|ni|nunca|jamas|nada|nadie|ningun[oa]?|tampoco|sin|si|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte|treinta|cuarenta|cincuenta|sesenta|media|medio)$/;
  function limpiar(texto, sigue) {   // sigue: va a continuación de otro texto, no lleva mayúscula
    const ps = limpio(texto).split(' '), out = [];
    ps.forEach(w => {
      const pel = w.replace(/^[¿¡"«(]+|[.,;:!?…"»)]+$/g, ''), previa = out[out.length - 1];
      if (MULETILLA.test(pel) && !(previa && /\d$/.test(previa))) return;   // «10 mm» no es una muletilla
      if (previa && cmp(previa) && previa.toLowerCase() === pel.toLowerCase() && !INTOCABLE.test(cmp(pel))) { out[out.length - 1] = previa + w.slice(w.indexOf(pel) + pel.length); return; }
      out.push(w);
    });
    const t = out.join(' ') || limpio(texto);   // si era pura muletilla, no se bota
    return sigue ? t : t.replace(/^([¿¡"«(]*)(\p{Ll})/u, (m, a, l) => a + l.toUpperCase());
  }
  const mismoDicho = (a, b) => cmp(a) === cmp(b);   // iguales salvo mayúsculas, tildes y puntuación

  // Qué se hace con una escucha terminada: 'procesar' | 'conservar' (hay texto, pero la persona decide) | 'negado' | 'escribir' | 'nada'
  function destino(f) {
    if (f.texto) return f.como === 'error' || f.como === 'oculta' ? 'conservar' : 'procesar';
    if (f.como !== 'oculta' && !f.reinicios && PERMISO.includes(f.error)) return 'negado';
    return ['network', 'audio-capture', 'mudo'].includes(f.error) ? 'escribir' : 'nada';
  }
  // Campos del registro de dictados.
  const registro = f => ({ final: f.texto, resultados: f.crudo, error: f.error || null, fin: f.como, reinicios: f.reinicios, ms: f.ms });
  const FIN_TXT = { toque: 'por un toque', silencio: 'por silencio', navegador: 'lo cortó el navegador', error: 'por un error', cancelado: 'cancelado', oculta: 'salió de la página', tope: 'por el máximo de tiempo' };
  function lineaFin(e) {
    if (!e || !e.fin) return '';
    return 'Terminó: ' + (FIN_TXT[e.fin] || e.fin) + (typeof e.reinicios === 'number' ? ' · ' + e.reinicios + (e.reinicios === 1 ? ' reinicio' : ' reinicios') : '') + (typeof e.ms === 'number' ? ' · ' + (e.ms / 1000).toFixed(1).replace('.', ',') + ' s' : '');
  }

  /* o: { SR, alternativas, reinicia, silencio (ms; 0 = no termina por silencio),
          alEstado('escuchando'|'procesando'), alTexto({segs, crudo, parcial, texto}), alVoz(bool), alAviso(segundos que quedan), alFin(f) }
     f: { como, error, texto, segs, crudo, parcial, reinicios, ms }. alFin llega una sola vez y nunca después de cancelar(). */
  function crear(o) {
    let ses = null, vivo = false, acabada = false, como = null, error = null, t0 = 0, reinicios = 0, vacias = 0;
    let previos = [], prevCrudo = [], act = { segs: [], crudo: [], parcial: '' };
    let tSil, tFin, tMudo, tTope, tAviso, tAbrir, silHasta = 0;
    const todos = () => previos.concat(act.segs), texto = () => unir(todos(), act.parcial);
    const datos = () => ({ segs: todos(), crudo: prevCrudo.concat(act.crudo), parcial: act.parcial, texto: texto() });
    const resumen = c => Object.assign(datos(), { como: c, error, reinicios, ms: t0 ? Date.now() - t0 : 0 });
    const relojes = () => [tSil, tFin, tMudo, tTope, tAviso, tAbrir].forEach(clearTimeout);
    function soltar() { const r = ses; ses = null; vivo = false; if (r) try { r.abort(); } catch { } }
    function acabar(c, e) {
      if (acabada) return;
      acabada = true; relojes(); if (e) error = e;
      soltar(); o.alFin(resumen(c));
    }
    function silencio(ms) {
      clearTimeout(tSil); if (!o.silencio || como || !texto()) return;
      silHasta = Date.now() + ms; tSil = setTimeout(() => terminar('silencio'), ms);
    }
    function sesion() {
      const primera = !t0 && !reinicios, r = new o.SR(); let empezo = false, hubo = false;
      r.lang = 'es-CL'; r.interimResults = true; r.continuous = true; r.maxAlternatives = o.alternativas || 1;
      r.onstart = () => {
        if (ses !== r) { try { r.abort(); } catch { } return; }   // se canceló mientras se activaba
        empezo = vivo = true; clearTimeout(tAbrir);
        tMudo = setTimeout(() => acabar(texto() ? 'navegador' : 'error', 'mudo'), TIEMPOS.MUDO);
        if (primera) { t0 = Date.now(); tTope = setTimeout(() => terminar('tope'), TIEMPOS.TOPE); tAviso = setTimeout(() => { if (o.alAviso) o.alAviso((TIEMPOS.TOPE - TIEMPOS.AVISO) / 1000); }, TIEMPOS.AVISO); o.alEstado('escuchando'); }
        else silencio(Math.max(silHasta - Date.now(), TIEMPOS.TRAS_REINICIO));
      };
      const voz = on => () => { if (ses === r && !como) o.alVoz(on); };
      r.onsoundstart = voz(true); r.onsoundend = r.onspeechend = voz(false);
      r.onspeechstart = () => { if (ses !== r || como) return; o.alVoz(true); silencio(o.silencio); };   // volvió a hablar: no cortar antes del primer parcial
      r.onresult = ev => {
        if (ses !== r) return;
        clearTimeout(tMudo); act = leer(ev.results);
        if (act.segs.length || act.parcial) { hubo = true; vacias = 0; }
        o.alTexto(datos()); if (!como) { o.alVoz(true); silencio(o.silencio); }
      };
      r.onerror = ev => {
        if (ses !== r) return;
        const c = ev.error || 'desconocido', hay = !!texto();
        if (hay && !como && c === 'no-speech' && o.reinicia) return;     // una pausa con texto ya dicho: `end` decide si se reabre
        if (como) acabar(hay ? como : 'error', c);                       // ya había pedido terminar
        else if (hay && (c === 'no-speech' || (!primera && !empezo))) acabar('navegador', c);   // calló, o no se pudo reabrir
        else acabar('error', c);
      };
      r.onend = () => {
        if (ses !== r) return;
        [tMudo, tSil, tAbrir].forEach(clearTimeout); ses = null; vivo = false;
        if (como) { acabar(como); return; }
        if (!hubo) vacias++;
        if (!o.reinicia || !texto() || vacias >= VACIAS) { acabar('navegador'); return; }
        previos = todos(); if (act.parcial) previos.push([act.parcial]);   // un parcial que no alcanzó a ser final también cuenta
        prevCrudo = prevCrudo.concat(act.crudo); act = { segs: [], crudo: [], parcial: '' }; reinicios++;
        tAbrir = setTimeout(() => acabar('navegador', 'no reabrió'), TIEMPOS.REABRIR);
        try { sesion(); } catch (e) { acabar('navegador', 'no reabrió'); }
      };
      ses = r; r.start();
    }
    function terminar(c) {   // el texto se entrega en alFin, cuando el navegador cierra (o a los 3 s si no contesta)
      if (acabada || como) return;
      como = c; [tSil, tMudo, tTope, tAviso, tAbrir].forEach(clearTimeout);
      if (!vivo) { acabar(c); return; }
      tFin = setTimeout(() => acabar(c, 'sin respuesta al terminar'), TIEMPOS.FIN);
      o.alEstado('procesando');
      try { ses.stop(); } catch { acabar(c); }
    }
    return {
      iniciar() { try { sesion(); } catch (e) { acabada = true; relojes(); ses = null; throw e; } },   // dentro del toque
      terminar,
      cancelar() { if (acabada) return null; const f = resumen('cancelado'); acabada = true; relojes(); soltar(); return f; },
      ocultar() { if (vivo && !como || reinicios && !como) acabar('oculta'); },   // mientras se activa no: el aviso de permiso puede tapar la página
      texto
    };
  }

  const VOZ = { limpiar, mismoDicho, TIEMPOS, esIOS, leer, unir, destino, registro, lineaFin, crear };
  if (typeof module !== 'undefined' && module.exports) module.exports = VOZ;
  else root.IARNOLD_VOZ = VOZ;
})(typeof window !== 'undefined' ? window : globalThis);
