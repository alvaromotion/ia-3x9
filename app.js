/* IArnold — agente sobre la app «Rutina en casa» (V03). El modelo propone; motor.js decide.
   Lógica tomada de la V02 (_v02_interfaz_propia/app.js); ahora pinta en la pestaña #v-ia
   y cada rutina armada queda en «Hoy» (st.ia de la app, vía window.RUTINA). */
{
  const P = window.IARNOLD_POOL, M = window.IARNOLD_MOTOR, perfil = P.PERFIL_EJEMPLO;
  const R = window.RUTINA;
  const C = window.claude;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const idx = Object.fromEntries(P.EJERCICIOS.map(e => [e.id, e]));
  const nomImpl = id => P.IMPLEMENTOS.find(i => i.id === id)?.nombre || id;
  const KEY = 'iarnold.registro.v1';
  const SIN_CLAUDE = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled'];
  const CASA_PAUTA = ['kettlebell', 'barra_z'];     // implementos de la pauta del kinesiólogo (ficticia)
  const MODO_LOCAL = 'Modo sin Claude: IArnold responde con textos fijos y el motor arma igual.';

  let E;                       // estado de la conversación (se guarda con hot.snapshot)
  let sample = null, sinClaude = false, dict = null, tts = null, db = null, uid = null;
  let sesiones = [], usarLocal = false, ocupado = false, ctrl = null, cola = Promise.resolve();
  let panelAbierto = false;
  const KEY_CAM = 'iarnold.cambios.v1';   // V05: cambios de la pauta (registro aparte: no son rutinas)
  let cambiosReg = [];

  /* ---------- Texto normalizado (sin tildes) ---------- */
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/pesas? rusas?/g, 'kettlebell');

  /* ---------- Render del chat ---------- */
  function aviso(t) { $('iaAviso').textContent = t || (sinClaude ? MODO_LOCAL : ''); }

  function notasHTML(n) {
    const li = [];
    (n.descartes || []).forEach(d => li.push('El motor sacó <b>' + esc(d.nombre) + '</b>: ' + esc(d.motivo)));
    (n.fuera || []).forEach(d => li.push('Salió de la rutina <b>' + esc(d.nombre) + '</b>: ' + esc(d.motivo)));
    (n.avisos || []).forEach(a => li.push(esc(a)));
    if (n.resumen) li.push(esc(n.resumen));
    return li.length ? '<ul class="note">' + li.map(x => '<li>' + x + '</li>').join('') + '</ul>' : '';
  }

  function abajo() {
    if (panelAbierto) { const b = $('iaPBody'); b.scrollTop = b.scrollHeight; return; }
    if (R.cur === 'ia') window.scrollTo(0, document.body.scrollHeight);
  }

  function renderLog() {
    $('iaLog').innerHTML = E.ui.map((m, i) => {
      if (m.who === 'u') return '<div class="box yo">' + esc(m.t) + '</div>';
      let h = '<div class="box"><b class="who">IArnold</b>' + esc(m.t) + notasHTML(m.n || {});
      if (m.pend && i === E.ui.length - 1 && E.pendientes) {
        h += '<p class="note">Reconocí: ' + esc(E.pendientes.map(nomImpl).join(', ')) + (E.reemplazar ? ' (solo eso: lo de casa no está aquí)' : '') + '. ¿Lo confirmas?</p>' +
          '<div class="seg"><button class="go" data-c="si">Sí, confirmo</button><button class="ghost" data-c="no">No</button></div>';
      }
      if (m.hoy) h += '<div class="seg"><button data-c="hoy">Ver en Hoy</button></div>';
      if (m.retry && i === E.ui.length - 1) h += '<div class="seg"><button data-c="retry">Reintentar</button></div>';
      return h + '</div>';
    }).join('');
    const conf = M.confirmadosValidos(P, E.confirmados);
    $('iaImpl').textContent = 'Implementos confirmados: ' + conf.map(nomImpl).join(', ') + '.';
    abajo();
  }

  function renderReg() {
    const donde = usarLocal ? 'queda solo en este navegador' : (uid ? 'guardado en tu cuenta' : 'cargando…');
    if (!sesiones.length) { $('iaReg').textContent = 'Registro: sin rutinas todavía (' + donde + ').'; return; }
    const a = M.avance(sesiones, new Date());
    $('iaReg').textContent = 'Registro: ' + sesiones.length + (sesiones.length > 1 ? ' rutinas armadas' : ' rutina armada') + ' · adherencia ' + (a.adherencia ?? 0) + ' % · ' + donde + '.';
  }

  function render() { renderLog(); renderReg(); }

  /* ---------- Registro (db con respaldo local) ---------- */
  function leerLocal() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } }
  function escribirLocal() { try { localStorage.setItem(KEY, JSON.stringify(sesiones)); } catch { } }
  function pasarALocal() {
    if (usarLocal) return;
    usarLocal = true;
    const loc = leerLocal(); loc.forEach(s => { if (s && s.tipo !== 'cambio' && !sesiones.some(x => x.id === s.id)) sesiones.push(s); });
    escribirLocal(); renderReg();
  }
  function guardar(ses) {
    const i = sesiones.findIndex(s => s.id === ses.id);
    if (i < 0) sesiones.push(ses); else sesiones[i] = ses;
    const copia = JSON.parse(JSON.stringify(ses));
    cola = cola.then(async () => {
      if (!usarLocal && db && uid) {
        try { await db.doc('data/users/' + uid + '/' + copia.id).set(copia); return; } catch { pasarALocal(); }
      }
      escribirLocal();
    });
    renderReg();
  }
  // V05: un cambio de la pauta va en su propio documento (tipo 'cambio'), con su propio respaldo local:
  // si la base lo rechaza, no pasa todo el registro a local.
  function guardarCambio(doc) {
    cambiosReg.push(doc);
    const copia = JSON.parse(JSON.stringify(doc));
    const local = () => { try { const l = JSON.parse(localStorage.getItem(KEY_CAM) || '[]'); l.push(copia); localStorage.setItem(KEY_CAM, JSON.stringify(l.slice(-200))); } catch { } };
    cola = cola.then(async () => {
      if (!usarLocal && db && uid) { try { await db.doc('data/users/' + uid + '/' + copia.id).set(copia); return; } catch { } }
      local();
    });
  }
  async function cargarRegistro() {
    const t = new Promise(r => setTimeout(() => r('t'), 10000));
    try {
      const r = await Promise.race([(async () => {
        const [d, u] = await Promise.all([C?.use?.('db') ?? null, C?.use?.('user') ?? null]);
        if (!d || !u) return null;
        const id = await u.id(); if (!id) return null;
        const snap = await d.collection('data/users/' + id).get();
        return { d, id, docs: snap.docs.map(x => x.data()) };
      })(), t]);
      if (r && r !== 't') {
        db = r.d; uid = r.id;
        r.docs.forEach(s => {
          if (s && s.tipo === 'cambio') { if (!cambiosReg.some(x => x.id === s.id)) cambiosReg.push(s); return; }   // V05: no es una rutina
          if (!sesiones.some(x => x.id === s.id)) sesiones.push(JSON.parse(JSON.stringify(s)));
        });
        renderReg(); return;
      }
    } catch { }
    pasarALocal();
  }

  // V10: memoria de lo ya usado para que el motor rote el relleno. Sale del registro de rutinas
  // (iarnold.registro.v1): ids de las últimas 6 rutinas, de la más antigua a la más reciente.
  function usadosPrevios() {
    return sesiones.filter(s => s && s.tipo !== 'cambio' && Array.isArray(s.items))
      .sort((a, b) => String(a.creada).localeCompare(String(b.creada))).slice(-6)
      .flatMap(s => s.items.map(i => i && i.id).filter(id => typeof id === 'string'));
  }

  function nuevaSesion(r) {
    const ses = {
      id: 's' + Date.now(), creada: new Date().toISOString(), foco: r.focos || [], minutosPedidos: r.minutosPedidos, minutosEstimados: r.minutosEstimados,
      implementos: M.confirmadosValidos(P, E.confirmados), items: r.bloques.flatMap(b => b.items.map(it => ({ id: it.id, series: it.series, hecho: false, hechoEn: null })))
    };
    E.sesion = ses; guardar(ses);
    return ses;
  }
  function marcarSesion(id, hecho) {
    const ses = sesiones.find(s => s.id === id); if (!ses) return;
    const t = hecho ? new Date().toISOString() : null;
    ses.items.forEach(i => { i.hecho = hecho; i.hechoEn = t; });
    if (E.sesion && E.sesion.id === id) E.sesion = ses;
    guardar(ses);
  }

  /* ---------- La rutina en «Hoy» (st.ia de la app) ---------- */
  const NOM_FOCO = { pecho: 'pecho', hombros: 'hombros', espalda: 'espalda', piernas: 'piernas', gluteos: 'glúteos', core: 'core', brazos: 'brazos', cardio: 'cardio', cuerpo_completo: 'cuerpo completo' };
  function enPalabras(focos) {
    const f = (focos || []).map(x => NOM_FOCO[x] || x);
    if (!f.length) return 'Rutina a tu medida';
    const t = f.length > 1 ? f.slice(0, -1).join(', ') + ' y ' + f[f.length - 1] : f[0];
    return t[0].toUpperCase() + t.slice(1);
  }
  function base(e) { return e.trabajo.r ? String(Math.round((e.trabajo.r[0] + e.trabajo.r[1]) / 2)) : e.trabajo.s + ' s'; }
  // Dosis como la app: principal «4 × 10», «3 × 30 s», «3 × 10 / lado»; calentamiento y calma «10», «30 s / lado».
  // Si en calentamiento o calma todos llevan las mismas vueltas, van en la pauta del bloque; si no, en la dosis.
  const rango = xs => { const d = [...new Set(xs)].sort((x, y) => x - y); return d.length > 1 ? d[0] + '–' + d[d.length - 1] : String(d[0]); };
  const pareja = b => new Set(b.items.map(it => it.series)).size === 1;
  function dosis(e, series, conSeries) {
    const b = base(e) + (e.uni ? ' / lado' : '');
    return conSeries ? series + ' × ' + b : b;
  }
  const minDe = items => Math.max(1, Math.round(items.reduce((s, it) => s + M.duracion(idx[it.id], it.series), 0) / 60));
  function pauta(b, principal) {
    if (principal) return rango(b.items.map(it => it.series)) + ' series · ' + rango(b.items.map(it => idx[it.id].descanso)) + ' s de descanso';
    const n = b.items[0].series, vueltas = pareja(b) && n > 1 ? ' · ' + n + ' vueltas' : '';
    return minDe(b.items) + ' min' + vueltas + (b.nombre === 'Calentamiento' ? ', sin pausa' : '');
  }
  function ponerEnHoy(r, ses) {
    let impl = M.confirmadosValidos(P, E.confirmados).filter(i => i !== 'peso_corporal').map(nomImpl).map(x => x[0].toLowerCase() + x.slice(1));
    if (!impl.length) impl = ['peso corporal'];
    const conImpl = impl.length > 1 ? impl.slice(0, -1).join(', ') + ' y ' + impl[impl.length - 1] : impl[0];
    R.st.ia = {
      foco: r.focos || [], titulo: enPalabras(r.focos), minutosPedidos: r.minutosPedidos, minutosEstimados: r.minutosEstimados,
      texto: 'Unos ' + r.minutosEstimados + ' minutos' + (r.minutosEstimados !== r.minutosPedidos ? ' (pediste ' + r.minutosPedidos + ')' : '') + '. Con ' + conImpl + ', respetando tu hombro.',
      bloques: r.bloques.filter(b => b.items.length).map(b => {
        const principal = b.nombre === 'Bloque principal';
        const conSeries = it => principal || (!pareja(b) && it.series > 1);
        return { t: b.nombre, p: pauta(b, principal), items: b.items.map(it => [it.id, dosis(idx[it.id], it.series, conSeries(it))]) };
      }),
      creada: new Date().toISOString(), sesionId: ses.id
    };
    R.save(); if (R.cur === 'hoy') R.renderHoy();
  }
  function sacarDeHoy() { if (R.st.ia) { R.st.ia = null; R.save(); if (R.cur === 'hoy') R.renderHoy(); } }

  /* ---------- Conversación ---------- */
  function decir(t) { if (tts && $('iaVoz').checked && t) tts.speak(t.slice(0, 2000), { language: 'es' }).catch(() => { }); }

  function ponerRutina(r, notas) {
    if (!r) return false;
    notas.descartes = r.descartes; notas.avisos = (r.avisos || []).slice();
    if (r.ok) {
      E.rutina = r;
      ponerEnHoy(r, nuevaSesion(r));
      notas.resumen = 'El motor armó ' + r.minutosEstimados + ' min de ' + r.minutosPedidos + ' pedidos. Tu rutina quedó en Hoy.';
      return true;
    }
    // Sin rutina nueva: si la de Hoy ya no calza con lo que tienes, sale de Hoy.
    const ia = R.st.ia;
    if (ia) {
      const rv = M.revalidar(P, perfil, E.confirmados, { bloques: ia.bloques.map(b => ({ items: b.items.map(([id]) => ({ id })) })) });
      if (rv.fuera.length) { sacarDeHoy(); notas.avisos.push('Saqué de Hoy la rutina anterior porque ya no calza con lo que tienes: Hoy vuelve a la pauta de tu kinesiólogo.'); }
    }
    return false;
  }

  // Quita lo negado («no hay kettlebell ni barra Z, hay…», «sin banco») antes de buscar implementos.
  const sinNegados = t => norm(t).replace(/\b(no hay|no tengo|no traje|sin|ni)\b[^,.;:]*?(?=[,.;:]|\bhay\b|\btengo\b|$)/g, ' ');
  function implLocal(t) {
    t = sinNegados(t);
    const mapa = { mat: /\bmat\b|colchoneta/, mancuernas: /mancuerna|pesas sueltas|dumbbell/, kettlebell: /kettlebell|\bkb\b/, barra_z: /barra z\b|barra con discos|\bdiscos\b/, banda: /banda|elastic|\bligas?\b|\bgomas?\b/, banco: /\bbanco|\bbanca\b/, barra_dominadas: /dominada/, cuerda: /cuerda/, silla: /silla/,
      // V10 tanda B: gimnasio y plaza, parque u hotel
      maquinas: /maquina/, polea: /polea/, barra_olimpica: /barra olimpica|\brack\b|\bjaula\b|landmine/, barras_plaza: /\bbarras\b|paralela|calistenia|barra baja/, trx: /\btrx\b|\banillas?\b|suspension/, escalon: /escalon|escalera|cajon|\bstep\b/,
      // V14: implementos nuevos (y «landmine» arriba, en barra olímpica)
      balon_medicinal: /balon(es)? medicinal|pelotas? medicinal|medicine ball|slam ?ball|wall ?ball/, pelota_suiza: /pelotas? suizas?|balon(es)? suizos?|fit ?ball|swiss ball|(pelota|balon) de (pilates|yoga|ejercicio)|esferodinamia/, rueda_abdominal: /\bruedas?\b|ab ?wheel|rodillo abdominal/,
      // V15: máquinas de cardio, una por implemento; «máquinas de cardio» marca las 3 más comunes (la persona confirma)
      bicicleta_estatica: /bicicleta|\bbicis?\b|spinning|cicloergometro|maquinas? de cardio/, trotadora: /trotadora|caminadora|cintas? (de|para) (correr|trotar|caminar)|treadmill|maquinas? de cardio/, eliptica: /eliptica|elliptical|maquinas? de cardio/,
      maquina_remo: /maquinas? (de|para) rem(o|ar)\b|remoergometro|ergometro de remo|\browers?\b|concept ?2/, escaladora: /escaladora|stepper|stair ?master|stairmill/,
      // V15 (v22): cuerdas de batalla (no son la cuerda de saltar), rodillo de espuma (no el rodillo abdominal) y disco suelto
      cuerdas_batalla: /\bcuerdas? (de batalla|navales?|de combate)\b|battle ?ropes?/, rodillo: /foam ?roller|\brodillos?\b(?! abdominal)/, disco: /\bdisco\b|\bdiscos? (de peso|de pesas|sueltos?)\b|\bplates?\b/ };
    // V10: «barra olímpica con discos» no es barra Z; «barra(s) de dominadas» no son barras de plaza.
    const texto = { barra_z: /barras? olimpicas?|\brack\b|\bjaula\b|discos olimpicos/.test(t) && !/barra z\b/.test(t) ? '' : t.replace(/\bdiscos? (de peso|de pesas|sueltos?)\b/g, ' '), barras_plaza: t.replace(/\bbarras? (de |para )?(hacer )?(las )?dominadas?\b/g, ' '),
      // V15: «máquina de remo», «máquinas de cardio» o «máquina elíptica» no son máquinas guiadas de fuerza
      maquinas: t.replace(/\bmaquinas? (de |para )?(remo|remar|cardio|correr|trotar|caminar|eliptica|escaladora|trotadora|caminadora|spinning)\b/g, ' '),
      cuerda: t.replace(/\bcuerdas? (de batalla|navales?|de combate)\b|battle ?ropes?/g, ' ') };
    return Object.keys(mapa).filter(k => mapa[k].test(texto[k] !== undefined ? texto[k] : t));
  }
  // Fuera de casa (o «solo»): lo que nombra reemplaza a lo confirmado.
  const reemplaza = t => /\bsolo\b|estoy en|hotel|gimnasio|\bgym\b|parque|plaza|oficina|edificio|de viaje|fuera de casa|sali de casa|no tengo (la|mis|las)/.test(norm(t));
  const volviCasa = t => {
    const n = norm(t);
    if (/\bno (estoy|ando|sigo)\b|sali de casa|fuera de casa|lejos de casa/.test(n) || implLocal(t).length) return false; // «no estoy en casa…» no es volver
    return /volvi a (la )?casa|de vuelta en (la )?casa|ya estoy en (la )?casa|llegue a (la )?casa|estoy en (la )?casa|regrese a (la )?casa/.test(n);
  };

  // Ejercicios contraindicados que la persona nombra: por el NOMBRE del ejercicio, no por el id.
  const VACIAS = new Set(['de', 'con', 'a', 'la', 'el', 'una', 'un', 'en', 'sin', 'del', 'y', 'al', 'por', 'las', 'los']);
  const ALIAS_PROHIBIDO = {
    ohp: /press (de )?hombros?|overhead|press (por )?sobre la cabeza/,
    // V10: «dominadas» a secas es pedido prohibido; «barra de dominadas» es un implemento y no cuenta.
    pullup: { test: t => /\bdominadas?\b/.test(t.replace(/\bbarras? (de |para )?(hacer )?(las )?dominadas?\b/g, ' ')) }
  };
  function prohibidosEn(texto) {
    const t = norm(texto), conf = P.IMPLEMENTOS.map(i => i.id); // el motivo que importa es la restricción, no el implemento
    const bloq = (perfil.restricciones || []).flatMap(r => P.RESTRICCIONES[r]?.bloquea || []);
    return P.EJERCICIOS.filter(e => e.contra.some(x => bloq.includes(x))).filter(e => {
      const pal = norm(e.nombre).split(/\s+/).filter(w => !VACIAS.has(w)).slice(0, 2);
      return pal.every(w => new RegExp('\\b' + w + '\\b').test(t)) || (ALIAS_PROHIBIDO[e.id] && ALIAS_PROHIBIDO[e.id].test(t));
    }).map(e => ({ id: e.id, nombre: e.nombre, motivo: M.motivoRechazo(P, perfil, conf, e) || 'choca con la restricción del perfil' }));
  }

  function intencion(texto) {
    const int = M.intencionLocal(texto);
    if (!int.minutos && int.foco.length) { const m = norm(texto).match(/\b(\d{2,3})\b(?!\s*(kg|kilo))/); if (m && +m[1] >= 10 && +m[1] <= 180) int.minutos = +m[1]; }
    return int;
  }

  function volverACasa() {
    E.confirmados = CASA_PAUTA.slice(); E.pendientes = null; E.rutina = null; E.ultimaIntencion = null;
    sacarDeHoy();
    E.ui.push({ who: 'a', t: '¡De vuelta en la base, recluta! Hoy vuelve a la pauta de tu kinesiólogo: rotación A-B-C con kettlebell, barra Z y peso corporal.', hoy: true });
  }

  /* ---------- V05: cambiar un ejercicio del circuito de hoy ---------- */
  const ORD = { primer: 1, primero: 1, segundo: 2, tercer: 3, tercero: 3, cuarto: 4, quinto: 5, sexto: 6, septimo: 7, octavo: 8 };
  const NUM = { uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 };
  const DOLOR = /duel\w*|dolor\w*|adolorid\w*|molest\w*|resentid\w*|lesion\w*|lastim\w*|danad\w*|\bmal[oa]?\b|\bsentid[oa]\b/;
  // Frases sobre la zona adolorida: se quitan antes de leer el foco («uno de piernas que no cargue el hombro»).
  const FRASE_ZONA = [
    /\b(que )?(no|sin) (me )?(carg|us|toqu|trabaj|involucr|molest|exij|ocup)\w*( (el|los|mi|mis))? hombros?\b/g,
    /\b(me )?(duel|molest)\w*( (el|los|mi|mis))? hombros?\b/g,
    /\bhombros? (adolorid|resentid|lesionad|molest)\w*/g,
    /\b(dolor|molestia|lesion)\w* (de|en|del) (el |los |mi )?hombros?\b/g
  ];
  const palabras = nombre => norm(nombre).split(/\s+/).filter(w => !VACIAS.has(w));
  const tiene = (t, ws) => ws.every(w => new RegExp('\\b' + w + '\\b').test(t));
  // Ejercicio nombrado: nombre completo, o sus dos primeras palabras útiles, o su primera palabra si es única en el pool.
  function nombrado(t, ids) {
    const prim = {}; P.EJERCICIOS.forEach(e => { const w = palabras(e.nombre)[0]; prim[w] = (prim[w] || 0) + 1; });
    let mejor = null, nota = 0;
    ids.forEach(id => {
      const e = idx[id]; if (!e) return;
      const ws = palabras(e.nombre);
      const n = tiene(t, ws) ? 3 + ws.length : tiene(t, ws.slice(0, 2)) ? 2 : (prim[ws[0]] === 1 && ws[0].length > 3 && tiene(t, [ws[0]])) || (ALIAS_PROHIBIDO[id] && ALIAS_PROHIBIDO[id].test(t)) ? 1 : 0;
      if (n > nota) { mejor = id; nota = n; }
    });
    return mejor;
  }
  function zonasEn(t) { return /hombro/.test(t) && (DOLOR.test(t) || /\b(no|sin) (me )?(carg|us|toqu|trabaj)\w*( (el|los|mi|mis))? hombro/.test(t)) ? ['hombro'] : []; }
  // Devuelve {posicion, actual, foco, nuevo, zonas} o null si el texto no pide cambiar un ejercicio.
  function pedidoCambio(texto) {
    const t = norm(texto).replace(/por favor/g, ' ');
    const v = t.match(/\b(cambi|reemplaz|sustitu)\w*/); if (!v) return null;
    const tras = t.slice(v.index + v[0].length);
    const corte = tras.search(/\bpor\b/);
    const izq = corte < 0 ? tras : tras.slice(0, corte), der = corte < 0 ? '' : tras.slice(corte + 3);
    let posicion = null;
    const o = izq.match(/\b(primer|primero|segundo|tercer|tercero|cuarto|quinto|sexto|septimo|octavo|ultimo)\b/);
    if (o) posicion = o[1] === 'ultimo' ? 'ultimo' : ORD[o[1]];
    else {
      const n = izq.match(/\b(?:el|ejercicio|numero|nro|n°|#)\s*(?:numero\s*)?([1-9])\b(?!\s*(min|minutos|kg|kilos|hora|horas|series|rondas))/);
      const w = izq.match(/\b(?:ejercicio|numero)\s+(uno|dos|tres|cuatro|cinco|seis)\b/);
      if (n) posicion = +n[1]; else if (w) posicion = NUM[w[1]];
    }
    const todos = R.todos();
    const actual = posicion === null ? nombrado(izq, todos) : null;
    if (posicion === null && !actual && !/\b(ejercicio|circuito)\b/.test(izq)) return null;   // «cambié de lugar…»: no es un cambio de ejercicio
    const zonas = zonasEn(t);
    // El foco sale solo de la primera cláusula tras «por»: «…por uno de piernas porque tengo el hombro malo» → piernas.
    let d = der.split(/[,;.:!?]|\bporque\b|\bya que\b|\bpues\b|\bpero\b/)[0]; FRASE_ZONA.forEach(re => { d = d.replace(re, ' '); });
    const foco = M.intencionLocal(d).foco;
    const nuevo = d.trim() ? nombrado(d, P.EJERCICIOS.map(e => e.id)) : null;
    return { posicion, actual, foco, nuevo, zonas };
  }
  const volverPauta = t => /\b(vuelv\w*|volver|volvamos|regres\w*) a la pauta\b|\bdeshac\w* (el |los |ese |este )?cambios?\b|\bdeshaz (el |los |ese |este )?cambios?\b|\b(dejalo|dejala|deja|ponlo|vuelve|volver) (todo )?como estaba\b|\bcomo estaba antes\b/.test(norm(t));

  /* ---------- V07: tolerancia del parser a lo que entrega el reconocimiento de voz ---------- */
  // Vale para todo lo que se envía (campo de la pestaña IArnold, panel y capa de Hoy). Se lee el texto tal cual y
  // su versión limpia; la limpia solo se usa si entiende más (lo que ya se entendía se sigue entendiendo igual).
  const ORD_N = ['', 'primero', 'segundo', 'tercero', 'cuarto', 'quinto', 'sexto', 'septimo', 'octavo'];
  const PON = '(?:pon|ponme|poneme|pone|ponle|coloca|colocame|mete|meteme|dame|agrega|agregame)';
  const VERBOS = ['cambia', 'cambiame', 'cambiar', 'cambias', 'cambie', 'cambio', 'cambialo', 'reemplaza', 'reemplazame', 'reemplazar', 'reemplazalo', 'sustituye', 'sustituir', 'sustituyelo', 'sacame', 'quitame', 'ponme', 'intercambia'];
  const GRUPOS = ['pecho', 'hombros', 'espalda', 'piernas', 'gluteos', 'core', 'brazos', 'cardio', 'pierna', 'gluteo', 'abdominales', 'abdomen', 'pectorales', 'dorsales', 'biceps', 'triceps', 'cuadriceps', 'isquios', 'pantorrillas', 'gemelos'];
  // Palabras comunes que se parecen a las del vocabulario y NO se corrigen («segundos» no es «segundo», «hecho» no es «pecho»).
  const PROTEGIDAS = 'segundos minutos minuto hecho hecha texto media medio horas rutina rutinas lugar gimnasio hotel banco banda bandas mancuernas mancuerna kettlebell adolorido adolorida amaneci amanecio puedes puede quiero tengo tienes estoy porque favor gracias ahora despues mejor otro otra alguno alguna ejercicios cambios series rondas vuelta vueltas parque plaza oficina casa sonido musica pauta deshaz deshacer vuelve volver dejalo estaba hombro hombros molesta duele dolor lesion cargue carga cargar mismo misma nuevo nueva tambien entonces quiero quieres hacer haces tiempo cuerpo completo semana manana tarde noche vamos listo bueno siguiente anterior primera segunda tercera quita quitar sacar ponle poneme coloca colocame meteme agrega agregame guata cuarta quinta sexta septima octava ultima penultima cuanto cuanta cuantos cuantas terreno sentido techo corre corte combina combinar cabia sacale sacalo circulo respaldo pierdes nombre nombres hombre hombres manda marca menos menor mejora quieto quietos trabajo suele habia borra'.split(' ');
  let VOCAB = null;
  function vocab() {
    if (VOCAB) return VOCAB;
    const v = new Set([...VERBOS, ...GRUPOS, ...Object.keys(ORD), 'ultimo', 'penultimo', 'ejercicio', 'circuito', 'numero']);
    P.EJERCICIOS.forEach(e => palabras(e.nombre).forEach(w => v.add(w)));
    VOCAB = { v: [...v].filter(w => w.length >= 5), todo: new Set([...v, ...PROTEGIDAS]) };
    return VOCAB;
  }
  function dist(a, b, max) {   // Levenshtein con corte
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let menor = i;
      for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); menor = Math.min(menor, cur[j]); }
      if (menor > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  function corregir(w) {   // palabra ≥ 5 letras fuera del vocabulario con un único vecino cercano
    const V = vocab();
    if (w.length < 5 || V.todo.has(w) || V.todo.has(w.replace(/e?s$/, '')) || V.todo.has(w + 's')) return w;
    const max = w.length >= 8 ? 2 : 1;
    const cerca = V.v.filter(x => dist(w, x, max) <= max);
    return cerca.length === 1 ? cerca[0] : w;
  }
  function limpiar(texto) {
    let t = norm(texto);
    t = t.replace(/[¿¡"“”«»()[\]*_]/g, ' ').replace(/\s+/g, ' ').trim();
    t = t.replace(/\b([1-8])\s*\.?\s*[º°ª]/g, (m, n) => ORD_N[+n]).replace(/\b([1-8])(?:ro|do|to|vo|mo|er|no)\b/g, (m, n) => ORD_N[+n]);
    t = t.replace(/\bn\s*[º°]\s*(?=\d)/g, 'numero ').replace(/\bnro\.?\s*(?=\d)/g, 'numero ');
    t = t.replace(/[a-zñ]{5,}/g, corregir);
    t = t.replace(/\bremplaz/g, 'reemplaz').replace(/\bintercambi/g, 'cambi').replace(/\bsubstitu/g, 'sustitu');
    t = t.replace(/\b(el|al|del)\s+(?:(?:ejercicio|numero)\s+)+(uno|dos|tres|cuatro|cinco|seis)\b/g, (m, a, w) => a + ' ' + ORD_N[NUM[w]])
      .replace(/\b(el|al|del)\s+(uno|dos|tres|cuatro|cinco|seis)\b(?!\s*(?:min|minutos|kg|kilos|horas?|series|rondas|veces|segundos))/g, (m, a, w) => a + ' ' + ORD_N[NUM[w]]);
    const n = R.circuito().length;
    if (n >= 2) t = t.replace(/\bpenultimo\b/g, ORD_N[n - 1] || 'penultimo');
    if (n % 2 === 1) t = t.replace(/\b(?:el|al)\s+(?:ejercicio\s+)?(?:de\s+al|del|de\s+en|de)\s+medio\b/g, 'el ' + ORD_N[(n + 1) / 2]);
    else if (n === 0) t = t.replace(/\b(?:el|al)\s+(?:ejercicio\s+)?(?:de\s+al|del|de\s+en|de)\s+medio\b/g, 'el primero');
    // «x uno de…», «para / pa / a / con uno de…» → «por uno de…»
    t = t.replace(/\s(?:x|para|pa|a|con)\s+(?=(?:uno|una|1|otro|otra|algo|alguno|alguna)\b)/g, ' por ').replace(/\sx\s+(?=(?:el|la|un)\b)/g, ' por ');
    // «pon(me) X en vez / en lugar del Y» y «en vez / en lugar del Y pon(me) X» → «cambia el Y por X»
    const art = a => a === 'de la' ? 'la ' : a === 'de' ? '' : 'el ';
    t = t.replace(new RegExp('\\b' + PON + '\\s+(.+?)\\s+en\\s+(?:vez|lugar)\\s+(del|de la|de)\\s+(.+)$'), (m, x, a, y) => 'cambia ' + art(a) + y + ' por ' + x);
    t = t.replace(new RegExp('\\ben\\s+(?:vez|lugar)\\s+(del|de la|de)\\s+(.+?)\\s*,?\\s+(?:y\\s+)?' + PON + '\\s+(.+)$'), (m, a, y, x) => 'cambia ' + art(a) + y + ' por ' + x);
    // «saca(me) / quita(me) el Y (y) pon(me) X» → «cambia el Y por X»; «saca el Y» → «cambia el Y»
    t = t.replace(new RegExp('\\b(?:sacame|saca|sacar|quitame|quita|quitar)\\s+(.+?)\\s*,?\\s+(?:y\\s+)?' + PON + '\\s+(.+)$'), (m, y, x) => 'cambia ' + y + ' por ' + x);
    t = t.replace(/\b(?:sacame|saca|quitame|quita)\b/g, 'cambia');
    // «el segundo cámbialo por X» → «cambia el segundo por X»
    t = t.replace(/^(.+?)\s*,?\s*\b(?:cambi|reemplaz|sustitu)\w*?(?:melo|mela|lo|la)\b/, (m, y) => 'cambia ' + y);
    // Sinónimos de grupo que el motor no conoce (los demás ya los lee intencionLocal).
    t = t.replace(/\b(?:isquios?|isquiotibiales|pantorrillas?|gemelos|cuadriceps)\b/g, 'piernas');
    return t.replace(/\s+/g, ' ').trim();
  }
  const info = pc => (pc.foco.length ? 2 : 0) + (pc.nuevo ? 2 : 0) + (pc.posicion !== null || pc.actual ? 1 : 0);
  // Lo que se entiende sin Claude: {tipo:'cambio', pc} | {tipo:'pauta'} | {tipo:'preguntar', t} | null
  function entender(texto) {
    const a = pedidoCambio(texto), l = limpiar(texto), b = l !== norm(texto).trim() ? pedidoCambio(l) : null;
    if (a || b) return { tipo: 'cambio', pc: b && (!a || info(b) > info(a)) ? b : a };
    if (volverPauta(texto) || volverPauta(l)) return { tipo: 'pauta' };
    const n = R.circuito().length;
    if (n && n % 2 === 0 && /\b(cambi|reemplaz|sustitu)\w*/.test(l) && /\b(?:el|al)\s+(?:ejercicio\s+)?(?:de\s+al|del|de\s+en|de)\s+medio\b/.test(l))
      return { tipo: 'preguntar', t: 'Hoy el circuito tiene ' + n + ' ejercicios, así que no hay uno al medio. ¿Cuál cambio? Dímelo con el número, por ejemplo: “cambia el ' + ORD_N[n / 2] + ' por uno de piernas”.' };
    return null;
  }

  const ORDINAL = ['', 'primer', 'segundo', 'tercer', 'cuarto', 'quinto', 'sexto', 'séptimo', 'octavo'];
  const NOM_MUS = { pecho: 'pecho', hombros: 'hombros', espalda: 'espalda', piernas: 'piernas', gluteos: 'glúteos', core: 'core', brazos: 'brazos', triceps: 'tríceps', cardio: 'cardio', cadera: 'cadera' };
  const yLista = xs => xs.length > 1 ? xs.slice(0, -1).join(', ') + ' y ' + xs[xs.length - 1] : (xs[0] || '');
  function hoyActual() { return { circuito: R.circuito(), todos: R.todos() }; }
  function zonasDelDia(nuevas) {   // la zona adolorida vale todo el día (decisión V05)
    const d = R.today();
    const prev = E.zonasHoy && E.zonasHoy.d === d ? E.zonasHoy.z : [];
    const z = [...new Set([...prev, ...(nuevas || [])])];
    if (z.length) E.zonasHoy = { d, z };
    return z;
  }
  // Ejecuta un pedido de cambio (del parser local o de Claude). Devuelve el texto que dijo IArnold.
  let ultimo = null;   // V07: el último cambio decidido (para la respuesta corta de la capa)
  function hacerCambio(pedido, animo) {
    const zonas = zonasDelDia(pedido.zonas);
    const hoy = hoyActual();
    const r = M.reemplazar(P, perfil, E.confirmados, hoy, Object.assign({}, pedido, { zonas }));
    ultimo = { ok: r.ok, pos: r.pos, de: r.de, a: r.a, motivo: r.motivo, dos: null };
    if (!r.ok) {
      let t = 'Negativo, recluta: no cambié nada. ' + r.motivo;
      if (!hoy.circuito.length) t += ' Hoy toca ' + (R.clave() === 'R' ? 'descanso' : 'el Día C, que es un EMOM con cierre, sin circuito') + '.';
      E.ui.push({ who: 'a', t }); return t;
    }
    const e = idx[r.a], ia = R.st.ia && R.st.ia.bloques ? R.st.ia : null;
    let dos = R.base()[r.pos - 1][1];
    const pref = ia && /^\s*(\d+)\s*×\s*/.exec(dos || '');
    dos = (pref ? pref[1] + ' × ' : '') + base(e) + (e.uni ? ' / lado' : '');
    R.cambiar(r.pos, r.a, dos); ultimo.dos = dos;
    const mus = e.musculos.filter(m => NOM_MUS[m]).map(m => NOM_MUS[m]);
    const impl = e.implementos.length ? 'con ' + yLista(e.implementos.map(nomImpl).map(x => x[0].toLowerCase() + x.slice(1))) : 'solo con tu peso corporal';
    let t = (animo ? animo.replace(/\s+$/, '') + ' ' : '¡Misión aceptada! ') +
      'Cambié el ' + (ORDINAL[r.pos] || r.pos + '.º') + ' ejercicio del circuito: ' + (idx[r.de]?.nombre || r.de) + ' → ' + e.nombre + ' (' + dos + '). ' +
      'Trabaja ' + yLista(mus) + ', ' + impl + (zonas.includes('hombro') ? ', y no carga el hombro' : '') + '. ' +
      'Es solo por hoy: la pauta de tu kinesiólogo queda igual. Para deshacerlo, dime “vuelve a la pauta”.';
    if (r.otros.length) t += ' Ojo: hoy también cargan el hombro: ' + yLista(r.otros.map(o => o.nombre)) + '. ¿Quieres que cambie alguno? No los toco sin que me lo pidas.';
    E.ui.push({ who: 'a', t, hoy: true });
    // Registro de uso
    const cambio = { en: new Date().toISOString(), pos: r.pos, de: r.de, a: r.a, zonas, clave: R.clave() };
    const ses = ia && sesiones.find(s => s.id === ia.sesionId);
    if (ses) { ses.cambios = (ses.cambios || []).concat(cambio); if (E.sesion && E.sesion.id === ses.id) E.sesion = ses; guardar(ses); }
    else guardarCambio(Object.assign({ id: 'c' + Date.now(), tipo: 'cambio', creada: cambio.en, fecha: R.today() }, cambio));
    return t;
  }
  function deshacerCambio() {
    const h = R.deshacerCambios();
    let t;
    if (h) {
      const ns = Object.values(h).map(c => idx[c.de]?.nombre || c.de);
      t = 'Hecho: volviste a la pauta. ' + yLista(ns) + (ns.length > 1 ? ' vuelven' : ' vuelve') + ' a su lugar en Hoy.';
      guardarCambio({ id: 'c' + Date.now(), tipo: 'cambio', creada: new Date().toISOString(), fecha: R.today(), deshecho: true, clave: R.clave() });
    } else if (R.st.ia) t = 'Hoy no hay cambios que deshacer. Lo que ves en Hoy es una rutina que armé yo: para volver a la rotación de tu kinesiólogo, toca «Volver a la rotación» al final de Hoy.';
    else t = 'Ya estás en la pauta de tu kinesiólogo: hoy no hay cambios.';
    E.ui.push({ who: 'a', t, hoy: !!h });
    return t;
  }

  function turnoLocal(texto) {
    const notas = {};
    const imp = implLocal(texto), conf = M.confirmadosValidos(P, E.confirmados);
    const nuevos = imp.filter(i => !conf.includes(i));
    const int = intencion(texto);
    const prohibidos = prohibidosEn(texto);
    if (prohibidos.length) { E.ui.push({ who: 'a', t: 'Negativo, recluta. Eso no entra en tu rutina: lo dicen las reglas de tu evaluación, y ni yo me las salto. Si quieres cambiarlas, conversa con tu kinesiólogo.', n: { descartes: prohibidos } }); return; }
    const hayIntencion = int.minutos || int.foco.length;
    if (hayIntencion) E.ultimaIntencion = { accion: 'armar', intencion: { foco: int.foco.length ? int.foco : ['cuerpo_completo'], minutos: int.minutos }, ejercicios: [] };
    const reemp = imp.length > 0 && reemplaza(texto);
    const cambia = reemp && (imp.length !== conf.filter(i => i !== 'peso_corporal').length || nuevos.length);
    if (nuevos.length || cambia) {
      E.pendientes = imp; E.reemplazar = reemp;
      E.ui.push({ who: 'a', t: '¡Inventario a la vista, recluta! Antes de armar, confirma lo que tienes.', pend: true }); return;
    }
    if (hayIntencion) {
      const ok = ponerRutina(M.armar(P, perfil, E.confirmados, E.ultimaIntencion, { usados: usadosPrevios() }), notas);
      E.ui.push({ who: 'a', t: ok ? '¡Misión aceptada! Operación sudor en marcha con lo que tienes.' : 'Alto ahí: con lo que tienes no armo eso sin romper las reglas.', n: notas, hoy: ok }); return;
    }
    E.ui.push({ who: 'a', t: 'Estoy en modo sin Claude: entiendo dónde estás, tus implementos, grupos musculares y minutos. Dime, por ejemplo: «estoy en el gimnasio del hotel, hay mancuernas, banco y banda» y después «hombros y pecho, 45 minutos».' });
  }

  async function turnoClaude(texto, oculto) {
    E.chat.push({ role: 'user', content: texto });
    const hist = E.chat.slice(-16); while (hist.length && hist[0].role !== 'user') hist.shift();
    const msgs = [{ role: 'user', content: M.prompt(P, perfil, Object.assign({}, E, { hoy: R.circuito() })) }, { role: 'assistant', content: 'Listo.' }, ...hist];
    ctrl = new AbortController();
    let resp;
    try { resp = await sample.json(msgs, { modelTier: 'quick', cache: false, signal: ctrl.signal }); }
    catch (e) { E.chat.pop(); throw e; }
    const res = M.aplicarRespuesta(P, perfil, Object.assign({}, E, { usados: usadosPrevios() }), resp);
    const notas = {};
    if (resp && resp.accion === 'armar' && resp.intencion) E.ultimaIntencion = { accion: 'armar', intencion: resp.intencion, ejercicios: Array.isArray(resp.ejercicios) ? resp.ejercicios : [] };
    const t = res.texto || '¡Recibido!';
    E.chat.push({ role: 'assistant', content: t });
    if (oculto && !res.rutina && E.ultimaIntencion) res.rutina = M.armar(P, perfil, E.confirmados, E.ultimaIntencion, { usados: usadosPrevios() }); // tras confirmar: nunca vuelve a pedir confirmación
    if (res.pendientes && !oculto) { E.pendientes = res.pendientes; E.reemplazar = res.reemplazar; E.ui.push({ who: 'a', t, pend: true }); }
    else if (res.cambio && !oculto) { decir(hacerCambio(res.cambio, res.texto)); return; }   // V05: el motor elige el ejercicio
    else { const ok = ponerRutina(res.rutina, notas); E.ui.push({ who: 'a', t, n: notas, hoy: ok }); }
    decir(t);
  }

  async function enviar(texto, mostrar = true) {
    texto = texto.trim(); if (!texto || ocupado) return;
    ocupado = true; $('iaEnviar').disabled = true; aviso('');
    if (mostrar) E.ui.push({ who: 'u', t: texto });
    E.pendientes = null; renderLog();
    try {
      const en = mostrar ? entender(texto) : null;   // V07: con tolerancia a lo que entrega el reconocimiento de voz
      if (en && en.tipo === 'cambio') { const t = hacerCambio(en.pc); if (sample && !sinClaude) E.chat.push({ role: 'user', content: texto }, { role: 'assistant', content: t }); decir(t); }
      else if (en && en.tipo === 'pauta') { const t = deshacerCambio(); if (sample && !sinClaude) E.chat.push({ role: 'user', content: texto }, { role: 'assistant', content: t }); }
      else if (en && en.tipo === 'preguntar') { E.ui.push({ who: 'a', t: en.t }); if (sample && !sinClaude) E.chat.push({ role: 'user', content: texto }, { role: 'assistant', content: en.t }); }
      else if (mostrar && volviCasa(texto)) { volverACasa(); if (sample && !sinClaude) E.chat.push({ role: 'user', content: texto }, { role: 'assistant', content: 'De vuelta en casa: vuelve la pauta.' }); }
      else if (sample && !sinClaude) await turnoClaude(texto, !mostrar); else turnoLocal(texto);
    } catch (e) {
      const c = e && e.code;
      if (!c || SIN_CLAUDE.includes(c)) { sinClaude = true; aviso('Sigo en modo sin Claude: IArnold responde con textos fijos y el motor arma igual.'); turnoLocal(texto); }
      else if (c === 'refused') { if (mostrar) E.ui.pop(); aviso('Claude no respondió a eso. Prueba con otra frase.'); }
      else { E.reintento = texto; E.ui.push({ who: 'a', t: c === 'rate_limited' ? 'Demasiadas órdenes seguidas. Espera un momento y reintenta.' : 'Se cortó la comunicación con la base. Reintenta cuando quieras.', retry: true }); }
    }
    ocupado = false; $('iaEnviar').disabled = false; render();
  }

  async function confirmar(si) {
    const pend = E.pendientes || []; E.pendientes = null;
    if (!si) { E.ui.push({ who: 'u', t: 'No, eso no es lo que tengo.' }); E.ui.push({ who: 'a', t: 'Entendido. Dime o muéstrame lo que sí tienes.' }); if (sample && !sinClaude) E.chat.push({ role: 'user', content: 'No confirmo esos implementos.' }, { role: 'assistant', content: 'Entendido.' }); render(); return; }
    const conf = M.confirmadosValidos(P, E.confirmados);
    E.confirmados = E.reemplazar ? pend.slice() : [...new Set([...conf, ...pend])];
    E.ui.push({ who: 'u', t: 'Sí, confirmo: ' + pend.map(nomImpl).join(', ') + '.' });
    const notas = {};
    if (E.rutina) { const rv = M.revalidar(P, perfil, E.confirmados, E.rutina); if (rv.fuera.length) notas.fuera = rv.fuera; }
    if (notas.fuera) E.ui.push({ who: 'a', t: 'Cambio de terreno. Reviso la rutina con lo que tienes ahora.', n: notas });
    if (!E.ultimaIntencion) {
      if (notas.fuera) sacarDeHoy();
      E.ui.push({ who: 'a', t: '¡Arsenal registrado! Ahora dime qué quieres trabajar y cuánto tiempo tienes.' }); render(); return;
    }
    if (sample && !sinClaude) await enviar('Confirmé mis implementos: ' + E.confirmados.join(', ') + '. Arma la rutina de nuevo con lo mismo que pedí.', false);
    else { const n2 = {}; const ok = ponerRutina(M.armar(P, perfil, E.confirmados, E.ultimaIntencion, { usados: usadosPrevios() }), n2); E.ui.push({ who: 'a', t: ok ? '¡Misión aceptada! Rutina rearmada con tu arsenal.' : 'Con este arsenal no alcanzo a armar lo que pediste.', n: n2, hoy: ok }); render(); }
  }

  async function fotos(files) {
    files = [...files].filter(f => f.type.startsWith('image/')); if (!files.length || ocupado) return;
    E.ui.push({ who: 'u', t: 'Envié ' + files.length + (files.length > 1 ? ' fotos' : ' foto') + ' de mis implementos.' });
    let puede = false;
    if (sample && !sinClaude) { try { puede = !!(await sample.limits())?.images; } catch { puede = true; } }
    if (!puede) { E.ui.push({ who: 'a', t: 'Sin Claude no puedo mirar fotos. Escríbeme qué implementos tienes.' }); render(); return; }
    ocupado = true; $('iaEnviar').disabled = true; aviso('IArnold está mirando las fotos…'); renderLog();
    try {
      const dt = new DataTransfer(); files.forEach(f => dt.items.add(f));
      const r = await sample.json(M.promptFoto(P), { images: dt.files, modelTier: 'default', cache: false, signal: (ctrl = new AbortController()).signal });
      const ids = M.filtrarReconocidos(P, r && r.implementos_reconocidos);
      const t = (r && typeof r.texto === 'string' ? r.texto.slice(0, 600) : '') || (ids.length ? 'Esto es lo que veo.' : 'No reconozco implementos de mi lista en esas fotos.');
      E.chat.push({ role: 'user', content: 'Te mostré fotos de mis implementos.' }, { role: 'assistant', content: t + ' Reconocí: ' + (ids.join(', ') || 'nada') + '.' });
      if (ids.length) { E.pendientes = ids; E.reemplazar = false; E.ui.push({ who: 'a', t, pend: true }); }
      else E.ui.push({ who: 'a', t });
      decir(t);
    } catch (e) {
      const c = e && e.code;
      if (SIN_CLAUDE.includes(c)) sinClaude = true;
      E.ui.push({ who: 'a', t: c === 'refused' ? 'No puedo revisar esas fotos. Escríbeme qué tienes.' : 'No pude mirar las fotos. Escríbeme qué implementos tienes o prueba otra foto.' });
    }
    aviso(''); ocupado = false; $('iaEnviar').disabled = false; render();
  }

  /* ---------- Eventos ---------- */
  $('iaF').addEventListener('submit', ev => {
    ev.preventDefault();
    // V08b: si se envía mientras todavía graba, el dictado en curso se guarda aquí (cortarDictado() hace que onend/onState no lo guarden).
    if (rec && rec.__txt) dicPend = guardarDic(nuevaDic({ donde: 'IArnold', motor: 'Chrome', final: rec.__txt, resultados: rec.__res, error: rec.__e || null, app: '(sin enviar)' }));
    else if (!rec && escuchando && dicClaude.join('')) { dicPend = guardarDic(nuevaDic({ donde: 'IArnold', motor: 'Claude', final: dicClaude.join(' ').trim(), resultados: dicClaude.map(t => ({ n: 1, a: [{ t, c: null }] })), app: '(sin enviar)' })); dicClaude = []; }
    if (escuchando || rec) cortarDictado(); const t = $('iaTxt').value; $('iaTxt').value = '';
    // V08: si el texto vino de un dictado, se anota en su entrada qué se envió, qué entendió el parser y qué respondió IArnold.
    const idp = dicPend; dicPend = null;
    const pi = idp && t.trim() && !ocupado ? parserInfo(t, entender(t)) : null, n0 = E.ui.length;
    enviar(t).then(() => { if (pi) tocarDic(idp, e => { e.enviado = t.trim(); e.parser = pi; const m = E.ui.slice(n0).reverse().find(x => x.who === 'a'); e.app = m ? m.t.slice(0, 400) : '(sin respuesta)'; }); });
  });
  $('iaLog').addEventListener('click', ev => {
    const b = ev.target.closest('button[data-c]'); if (!b) return;
    if (b.dataset.c === 'hoy') { if (panelAbierto) cerrarPanel(); else R.show('hoy'); return; }
    if (b.dataset.c === 'retry') { const t = E.reintento; E.ui.pop(); E.ui.pop(); enviar(t); }
    else confirmar(b.dataset.c === 'si');
  });
  $('iaFotoB').addEventListener('click', () => $('iaFoto').click());
  $('iaFoto').addEventListener('change', ev => { fotos(ev.target.files); ev.target.value = ''; });
  const zona = $('v-ia');
  zona.addEventListener('dragover', ev => ev.preventDefault());
  zona.addEventListener('drop', ev => { ev.preventDefault(); fotos(ev.dataTransfer.files); });
  document.querySelector('nav').addEventListener('click', ev => { const b = ev.target.closest('button'); if (b && b.dataset.v === 'ia') renderLog(); });

  // La app avisa cuando se termina, se deshace o se deja la rutina de IArnold en Hoy.
  document.addEventListener('iarnold:hecha', ev => {
    const ia = ev.detail || {}; if (ia.sesionId) marcarSesion(ia.sesionId, true);
    E.ui.push({ who: 'a', t: '¡Misión cumplida, recluta! Registré la sesión. Hoy vuelve a la pauta de tu kinesiólogo.' }); renderLog();
  });
  document.addEventListener('iarnold:deshecha', ev => { const ia = ev.detail || {}; if (ia.sesionId) marcarSesion(ia.sesionId, false); });
  document.addEventListener('iarnold:rotacion', () => {
    E.rutina = null; E.ultimaIntencion = null;
    E.ui.push({ who: 'a', t: 'Entendido: volviste a la pauta de tu kinesiólogo. Cuando cambies de terreno, aquí estoy.' }); renderLog();
  });

  /* ---------- V05: botón flotante en Hoy y panel con el mismo chat ---------- */
  // El panel no copia el chat: mueve los mismos nodos (mismos id y listeners) y al cerrar los devuelve a #v-ia.
  const MOVER = ['iaAviso', 'iaLog', 'iaF', 'iaVozW'];
  let scrollAntes = 0, foco0 = null;
  function syncFab() { $('iaFab').hidden = panelAbierto || !$('v-hoy').classList.contains('on'); }
  function ajustarPanel() {
    const vv = window.visualViewport, pn = $('iaPanel');
    if (!panelAbierto) return;
    if (vv) { pn.style.height = vv.height + 'px'; pn.style.top = vv.offsetTop + 'px'; }
    abajo();
  }
  function abrirPanel() {
    if (panelAbierto) return;
    scrollAntes = window.scrollY; foco0 = document.activeElement;
    const body = $('iaPBody'), pn = $('iaPanel');
    body.appendChild($('iaVozW')); body.appendChild($('iaAviso')); body.appendChild($('iaLog'));
    pn.appendChild($('iaF'));
    panelAbierto = true; pn.hidden = false; syncFab();
    document.documentElement.classList.add('lock');
    renderLog(); ajustarPanel();
    pn.focus({ preventScroll: true });
  }
  function cerrarPanel() {
    if (!panelAbierto) return;
    const vIa = $('v-ia'), reg = $('iaReg');
    MOVER.forEach(id => vIa.insertBefore($(id), reg));
    panelAbierto = false; $('iaPanel').hidden = true;
    document.documentElement.classList.remove('lock');
    window.scrollTo(0, scrollAntes);
    syncFab();
    const f = $('iaFab'); (foco0 && foco0.isConnected && foco0 !== document.body ? foco0 : f).focus({ preventScroll: true });
  }
  $('iaCerrar').addEventListener('click', cerrarPanel);
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && panelAbierto) cerrarPanel(); else if (ev.key === 'Escape' && capaOn) cerrarCapa(); });
  new MutationObserver(syncFab).observe($('v-hoy'), { attributes: true, attributeFilter: ['class'] });
  // El temporizador cambia de alto (EMOM, aguantar, textos largos a 360 px): el botón se mantiene sobre él.
  const tCaja = document.querySelector('#timer > div');
  const altoTimer = () => { const h = tCaja.getBoundingClientRect().height; if (h) document.documentElement.style.setProperty('--timerH', Math.ceil(h) + 'px'); };
  if (window.ResizeObserver) { const roTimer = new ResizeObserver(altoTimer); roTimer.observe(tCaja); }
  altoTimer();
  if (window.visualViewport) { visualViewport.addEventListener('resize', ajustarPanel); visualViewport.addEventListener('scroll', ajustarPanel); }
  syncFab();

  /* ---------- Micrófono: siempre a la vista; si no hay dictado, lo dice al tocarlo ---------- */
  // Dentro de Claude: solo el dictado de Claude (el marco bloquea SpeechRecognition y getUserMedia).
  // V06: fuera de Claude (página propia en Chrome), si el navegador tiene SpeechRecognition, se usa ese.
  // Sin ninguno de los dos, el toque pone el foco en el campo para dictar con el teclado del teléfono.
  let dictEstado = C && C.use ? 'cargando' : 'fuera';   // cargando | ok | no | fuera | negado
  let escuchando = false, previo = '', antes = '', cancelado = false, t0 = 0, reloj = null, arrancando = 0;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;   // V06: reconocimiento del navegador en curso
  const MOTIVO = { hidden: 'la página dejó de estar a la vista' };
  // V05: en pantalla táctil no se habla de Windows + H; con mouse sí.
  const TACTIL = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  const TECLADO = TACTIL ? 'Escribe, o usa el micrófono de tu teclado.' : 'Escribe, o usa el micrófono del teclado del celular (en Windows: tecla Windows + H).';
  const DICTA = 'Toca el micrófono de tu teclado y dicta.' + (TACTIL ? '' : ' En Windows: tecla Windows + H.');
  const MIC_MSG = {
    cargando: TACTIL ? 'Claude aún no entrega el dictado (la app del celular no lo hace). ' + DICTA : 'El dictado todavía se está conectando. Prueba de nuevo en unos segundos.',
    no: (TACTIL ? 'La app de Claude del celular no entrega el micrófono a esta página. ' : 'Aquí Claude no da dictado. ') + DICTA,
    fuera: 'Aquí no hay dictado: esta página está abierta fuera de Claude. ' + DICTA,
    negado: 'No diste permiso al micrófono. ' + DICTA
  };
  const ACTIVANDO = 'Activando el micrófono… si aparece un aviso de permiso, acéptalo.';
  function micMsg(t) { $('iaMicMsg').textContent = t || ''; }
  function tic() { const s = Math.floor((Date.now() - t0) / 1000); $('iaRecT').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function grabando(on) {
    escuchando = on; clearInterval(reloj);
    const m = $('iaMic');
    m.classList.toggle('rec', on); m.setAttribute('aria-pressed', String(on)); m.setAttribute('aria-label', on ? 'Terminar el dictado' : 'Dictar');
    $('iaRec').hidden = !on;
    if (on) { micMsg(''); t0 = Date.now(); tic(); reloj = setInterval(tic, 500); }
  }
  function pararVoz() { if (rec) { try { rec.stop(); } catch { } } else if (dict) dict.stop().catch(() => { }); }   // terminar: el texto queda en el campo
  function cortarDictado() {   // deja el campo como esté
    cancelado = true; grabando(false);
    if (rec) { const r = rec; rec = null; try { r.abort(); } catch { } } else if (dict) dict.stop().catch(() => { });
  }
  // V06: reconocimiento del navegador (solo fuera de Claude). Mismo flujo que el dictado de Claude.
  const VOZ_ERR = {
    'no-speech': 'No escuché nada. Toca el micrófono y habla.',
    network: 'Sin conexión: el reconocimiento de voz del navegador necesita internet. ' + TECLADO,
    'audio-capture': 'No encontré un micrófono. ' + DICTA
  };
  function vozNavegador() {
    antes = $('iaTxt').value; previo = antes ? antes + ' ' : ''; cancelado = false;
    const r = new SR(); r.lang = 'es-CL'; r.interimResults = true; r.continuous = true;
    r.__txt = ''; r.__res = [];   // V08: lo que entregó el reconocimiento (para el registro de dictados)
    r.onstart = () => { if (rec === r && !cancelado) grabando(true); };
    r.onresult = ev => {
      if (rec !== r || cancelado) return;
      let t = ''; for (let i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript + ' ';
      r.__txt = t.replace(/\s+/g, ' ').trim(); r.__res = []; for (let i = 0; i < ev.results.length; i++) if (ev.results[i].isFinal) r.__res.push(alts(ev.results[i]));
      const fin = ev.results.length && ev.results[ev.results.length - 1].isFinal;
      $('iaTxt').value = previo + t.replace(/\s+/g, ' ').trim() + (fin ? ' ' : '');
    };
    r.onerror = ev => {
      if (rec !== r) return;
      const c = ev.error; r.__e = c;
      if (c === 'aborted') return;
      if (c === 'not-allowed' || c === 'service-not-allowed') { dictEstado = 'negado'; micMsg(MIC_MSG.negado); $('iaTxt').focus(); return; }
      micMsg(VOZ_ERR[c] || ('No se pudo usar el micrófono (' + c + '). ' + TECLADO));
    };
    r.onend = () => {
      if (rec !== r) return;
      rec = null; grabando(false);
      if ($('iaMicMsg').textContent === ACTIVANDO) micMsg('');
      if (!cancelado && (r.__txt || (r.__e && r.__e !== 'aborted'))) dicPend = guardarDic(nuevaDic({ donde: 'IArnold', motor: 'Chrome', final: r.__txt, resultados: r.__res, error: r.__e || null, app: r.__txt ? '(sin enviar)' : $('iaMicMsg').textContent }));
    };
    rec = r; micMsg(ACTIVANDO);
    try { r.start(); } catch (e) { rec = null; micMsg('No se pudo activar el micrófono. ' + DICTA); $('iaTxt').focus(); }
  }
  $('iaMic').addEventListener('click', () => {
    if (escuchando || rec) { pararVoz(); return; }   // terminar: el texto queda en el campo
    if (dictEstado === 'fuera' && SR) { vozNavegador(); return; }
    if (!dict || dictEstado === 'negado') {
      micMsg(MIC_MSG[dictEstado] || MIC_MSG.no);
      $('iaTxt').focus();   // V06: siempre, también «cargando»: abre el teclado del teléfono para dictar con él
      return;
    }
    if (Date.now() - arrancando < 10000) { micMsg(ACTIVANDO); return; }   // ya se pidió: no lo pide dos veces
    antes = $('iaTxt').value; previo = antes ? antes + ' ' : ''; cancelado = false;
    micMsg(ACTIVANDO); arrancando = Date.now();
    dict.start().catch(e => {
      const c = e && e.code; arrancando = 0;
      if (c === 'not_granted') { dictEstado = 'negado'; micMsg(MIC_MSG.negado); }
      else if (c === 'dismissed') micMsg('No se activó el micrófono. Tócalo de nuevo para intentarlo.');
      else micMsg('No se pudo activar el dictado' + (c ? ' (' + c + ')' : '') + '. ' + TECLADO);
    });
  });
  $('iaRecOk').addEventListener('click', pararVoz);
  $('iaRecX').addEventListener('click', () => { cortarDictado(); $('iaTxt').value = antes; });

  /* ---------- V07: micrófono flotante en Hoy: capa sobre el contenido, sin cambiar de pantalla ---------- */
  // Tocar = empieza a escuchar; tocar de nuevo o 2,5 s de silencio = envía. Solo pedidos de cambio o «vuelve a la pauta»:
  // lo demás NO va a enviar() (turnoLocal reemplazaría toda la rutina de Hoy). Sin voz, abre el panel escrito de siempre.
  const ALTERNATIVAS = 3;   // V07: maxAlternatives del reconocimiento. Sin verificar en teléfono; para volver atrás, poner 1.
  const SILENCIO = 2500, CALMA = 700;
  const NO_ENTENDI = 'No te entendí. Dime, por ejemplo: “cambia el segundo por uno de piernas”.';
  const ESCUCHO = 'Te escucho… toca el micrófono para enviar.';
  let capaOn = false, capaModo = null, capaRec = false, capaFin = false, procesando = false;
  let crudo = [], motorCapa = '', dicActual = null, dicPend = null, dicClaude = [];   // V08: registro de dictados
  let segs = [], parcial = '', previoCapa = '', tSil = null, tCalma = null, tGlobo = null, yGlobo = 0;
  const capa = $('iaCapa'), fab = $('iaFab');
  const nCmp = s => norm(s).replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
  function estadoCapa(t) { $('iaCapaEst').textContent = t || ''; }
  function textoCapa() {   // lo dictado: finales + parcial (si el parcial ya trae lo acumulado, no se repite)
    const fin = segs.map(a => a[0]).join(' ').trim(), p = parcial.trim();
    if (!p) return fin;
    return fin && !nCmp(p).startsWith(nCmp(fin)) ? fin + ' ' + p : p;
  }
  function mostrarTexto(t) { const c = $('iaCapaTxt'); c.textContent = t; c.scrollTop = c.scrollHeight; }
  function hablando(on) {
    clearTimeout(tCalma); capa.classList.toggle('habla', on && capaRec);
    if (on) tCalma = setTimeout(() => capa.classList.remove('habla'), CALMA);
  }
  function capaGrabando(on) {
    capaRec = on; escuchando = on;
    fab.classList.toggle('rec', on); capa.classList.toggle('rec', on);
    fab.setAttribute('aria-label', on ? 'Terminar y enviar' : 'Pídeme intercambiar un ejercicio');
    if (on) estadoCapa(ESCUCHO); else { capa.classList.remove('habla'); clearTimeout(tSil); }
  }
  function responder(t, deshacer) {
    $('iaCapaRespT').textContent = t; $('iaCapaResp').hidden = !t; $('iaDeshacer').hidden = !deshacer;
  }
  function abrirCapa() {
    ocultarGlobo();
    if (!capaOn) { capaOn = true; capa.hidden = false; fab.classList.add('capa'); }
  }
  function cerrarCapa() {
    if (!capaOn) return;
    capaFin = true; clearTimeout(tSil);
    if (capaModo === 'sr' && rec) { const r = rec; rec = null; try { r.abort(); } catch { } }
    else if (capaModo === 'dict' && dict) { cancelado = true; dict.stop().catch(() => { }); }
    capaGrabando(false); capaModo = null;
    if (dicActual) { despues(dicActual, 'Cerrar'); dicActual = null; }
    capaOn = false; capa.hidden = true; fab.classList.remove('capa');
    fab.focus({ preventScroll: true });   // Hoy queda en el mismo scroll
  }
  function nuevaEscucha() { segs = []; crudo = []; parcial = ''; previoCapa = ''; capaFin = false; mostrarTexto(''); responder(''); dicActual = null; $('iaMal').hidden = true; }
  const vozCapa = () => (dictEstado === 'fuera' && !!SR) || (dictEstado === 'ok' && !!dict);
  function sinVoz(msg) {   // salida escrita: el panel de siempre con el campo y el aviso
    if (capaOn) cerrarCapa();
    abrirPanel(); micMsg(msg || MIC_MSG[dictEstado] || MIC_MSG.no); $('iaTxt').focus();
  }
  function trasResultado() {
    mostrarTexto(textoCapa()); hablando(true);
    clearTimeout(tSil); if (textoCapa()) tSil = setTimeout(terminarCapa, SILENCIO);   // silencio = envía
  }
  // Mismo camino de llamada que vozNavegador: dentro del toque, sin esperas antes de start().
  function escucharCapa() {
    if (rec || escuchando || procesando) return;   // un solo reconocimiento a la vez
    if (dictEstado === 'ok' && dict) {
      capaModo = 'dict'; cancelado = false; motorCapa = 'Claude';
      dict.start().catch(e => {
        const c = e && e.code;
        if (c === 'not_granted') { dictEstado = 'negado'; sinVoz(MIC_MSG.negado); }
        else if (capaOn) { capaGrabando(false); estadoCapa(c === 'dismissed' ? 'No se activó el micrófono. Tócalo de nuevo para intentarlo.' : 'No se pudo activar el dictado' + (c ? ' (' + c + ')' : '') + '.'); }
      });
      abrirCapa(); nuevaEscucha(); estadoCapa(ACTIVANDO); return;
    }
    motorCapa = 'Chrome';
    const r = new SR(); r.lang = 'es-CL'; r.interimResults = true; r.continuous = true; r.maxAlternatives = ALTERNATIVAS;
    r.onstart = () => { if (rec === r) capaGrabando(true); };
    r.onsoundstart = r.onspeechstart = () => { if (rec === r) hablando(true); };
    r.onsoundend = r.onspeechend = () => { if (rec === r) { clearTimeout(tCalma); capa.classList.remove('habla'); } };
    r.onresult = ev => {
      if (rec !== r) return;
      const fin = [], cr = []; let p = '';
      for (let i = 0; i < ev.results.length; i++) {
        const x = ev.results[i];
        if (!x.isFinal) { p += x[0].transcript + ' '; continue; }
        const as = []; for (let j = 0; j < x.length; j++) if (x[j] && x[j].transcript && x[j].transcript.trim()) as.push(x[j].transcript.trim());
        if (!as.length) continue;
        const ya = fin.map(a => a[0]).join(' ');
        if (fin.length && nCmp(as[0]).startsWith(nCmp(ya))) { fin.length = 0; cr.length = 0; }   // Android: finales acumulados → reemplaza
        fin.push(as); cr.push(alts(x));   // V08: cada final con todas sus alternativas y su confianza, tal como llegaron
      }
      segs = fin; crudo = cr; parcial = p.replace(/\s+/g, ' ').trim(); trasResultado();
    };
    r.onerror = ev => {
      if (rec !== r) return;
      const c = ev.error; r.__err = c;
      if (c === 'aborted') return;
      if (c === 'not-allowed' || c === 'service-not-allowed') { rec = null; capaGrabando(false); dictEstado = 'negado'; sinVoz(MIC_MSG.negado); return; }
      if (c === 'network' || c === 'audio-capture') { rec = null; capaGrabando(false); sinVoz(VOZ_ERR[c]); return; }
      estadoCapa(c === 'no-speech' ? 'No escuché nada. Toca el micrófono y habla.' : 'No se pudo usar el micrófono (' + c + ').');
    };
    r.onend = () => {
      if (rec !== r) return;
      rec = null; capaGrabando(false);
      if (r.__err && !textoCapa()) { const m = $('iaCapaEst').textContent; estadoCapa(''); capaFin = true; responder(m || 'No escuché nada. Toca «Otra vez» y habla.'); regCapa({ error: r.__err, app: m || 'No escuché nada.' }); return; }
      procesarCapa();
    };
    rec = r; capaModo = 'sr';
    try { r.start(); } catch (e) { rec = null; sinVoz('No se pudo activar el micrófono. ' + DICTA); return; }
    abrirCapa(); nuevaEscucha(); estadoCapa(ACTIVANDO);
  }
  function terminarCapa() {   // tocar de nuevo o silencio: el texto se procesa al terminar (onend / onState)
    clearTimeout(tSil);
    if (capaModo === 'sr' && rec) { try { rec.stop(); } catch { } }
    else if (capaModo === 'dict' && dict) dict.stop().catch(() => { });
  }
  // Opciones a probar: la mejor transcripción y, si el parser no la entiende, unas pocas con las alternativas.
  function opciones() {
    const base = segs.map(a => a[0]), out = [];
    const junta = xs => [...xs, parcial].join(' ').replace(/\s+/g, ' ').trim();
    out.push(textoCapa());
    segs.forEach((a, i) => a.slice(1).forEach(alt => { const xs = base.slice(); xs[i] = alt; out.push(junta(xs)); }));
    for (let j = 1; j < ALTERNATIVAS; j++) if (segs.some(a => a[j])) out.push(junta(segs.map(a => a[j] || a[0])));
    return [...new Set(out.filter(Boolean))].slice(0, 12);
  }
  const ORD_CORTO = n => n + '.º';
  async function procesarCapa() {
    if (capaFin || !capaOn) return;
    capaFin = true; estadoCapa('');
    const ops = opciones();
    if (!ops.length) { responder('No escuché nada. Toca «Otra vez» y habla.'); regCapa({ app: 'No escuché nada.' }); return; }
    // Se queda con la opción que el parser entiende mejor (un cambio con grupo o ejercicio gana a uno sin ellos); empate: la primera.
    let elegido = ops[0], en = null, nota = -1;
    for (const o of ops) {
      const x = entender(o), n = !x ? -1 : x.tipo === 'cambio' ? 10 + info(x.pc) : 5;
      if (n > nota) { elegido = o; en = x; nota = n; }
    }
    mostrarTexto(elegido);
    const reg = x => regCapa(Object.assign({ elegido, parser: parserInfo(elegido, en) }, x));   // V08
    if (!en) { responder(NO_ENTENDI); reg({ app: 'No entendió: no cambió nada.' }); return; }
    if (en.tipo === 'preguntar') { responder(en.t); reg({ app: en.t }); return; }
    if (ocupado) { const t = 'IArnold está respondiendo otro mensaje. Toca «Otra vez» en un momento.'; responder(t); reg({ app: t }); return; }
    procesando = true; ultimo = null; estadoCapa('IArnold está en eso…');
    try { await enviar(elegido); } finally { procesando = false; estadoCapa(''); }
    let resp, des = false;
    if (en.tipo === 'pauta') { const m = E.ui[E.ui.length - 1]; resp = m && m.who === 'a' ? m.t : 'Listo.'; }
    else if (ultimo && ultimo.ok) { resp = 'Cambié el ' + ORD_CORTO(ultimo.pos) + ': ' + (idx[ultimo.de]?.nombre || ultimo.de) + ' → ' + (idx[ultimo.a]?.nombre || ultimo.a) + ' (' + ultimo.dos + '). Solo por hoy.'; des = true; }
    else resp = 'No cambié nada. ' + (ultimo && ultimo.motivo ? ultimo.motivo : '');
    reg({ app: resp });
    if (!capaOn) return;
    responder(resp, des); if (des) verCambio();
  }
  // Deja la fila cambiada arriba, sobre la parte transparente de la capa.
  function verCambio() {
    const nom = ultimo && idx[ultimo.a] ? idx[ultimo.a].nombre : '';
    const fs = [...document.querySelectorAll('#v-hoy .row .cam')].map(c => c.closest('.row'));
    const f = fs.find(x => x.querySelector('.nm').firstChild.textContent.trim() === nom) || fs.pop();
    if (f) window.scrollTo(0, Math.max(0, f.getBoundingClientRect().top + window.scrollY - 96));
  }
  async function deshacerCapa() {
    if (procesando || ocupado) return;
    procesando = true; const id = dicActual;
    try { await enviar('vuelve a la pauta'); } finally { procesando = false; }
    const m = E.ui[E.ui.length - 1]; responder(m && m.who === 'a' ? m.t : 'Listo.');
    despues(id, 'Deshacer');
  }
  function tocarFab() {
    ocultarGlobo();
    if (capaRec) { terminarCapa(); return; }   // tocar otra vez = enviar
    if (procesando) return;
    if (vozCapa()) { escucharCapa(); return; }
    sinVoz();
  }
  fab.addEventListener('click', tocarFab);
  $('iaOtraVez').addEventListener('click', () => { if (!capaRec && !procesando) { despues(dicActual, 'Otra vez'); if (vozCapa()) escucharCapa(); else sinVoz(); } });
  $('iaDeshacer').addEventListener('click', deshacerCapa);
  $('iaCapaCerrar').addEventListener('click', cerrarCapa);
  $('iaCapaArriba').addEventListener('click', cerrarCapa);
  // Globo: al entrar a Hoy; se va solo a los 5 s, al tocar cualquier cosa o al hacer scroll. No recibe toques.
  function ocultarGlobo() { clearTimeout(tGlobo); $('iaGlobo').hidden = true; }
  function mostrarGlobo() {
    if (fab.hidden || capaOn || panelAbierto) return;
    $('iaGlobo').hidden = false; yGlobo = window.scrollY;
    clearTimeout(tGlobo); tGlobo = setTimeout(ocultarGlobo, 5000);
  }
  document.addEventListener('pointerdown', ev => { if (!$('iaGlobo').hidden && ev.target !== fab && !fab.contains(ev.target)) ocultarGlobo(); }, true);
  window.addEventListener('scroll', () => { if (!$('iaGlobo').hidden && Math.abs(window.scrollY - yGlobo) > 24) ocultarGlobo(); }, { passive: true });
  // V07b: mientras la lista se desplaza el botón queda translúcido (deja leer lo de atrás); vuelve a sólido al detenerse.
  let tMov; window.addEventListener('scroll', () => { fab.classList.add('mov'); clearTimeout(tMov); tMov = setTimeout(() => fab.classList.remove('mov'), 250); }, { passive: true });
  let enHoy = $('v-hoy').classList.contains('on');
  new MutationObserver(() => { const on = $('v-hoy').classList.contains('on'); if (on && !enHoy) mostrarGlobo(); if (!on) ocultarGlobo(); enHoy = on; }).observe($('v-hoy'), { attributes: true, attributeFilter: ['class'] });
  mostrarGlobo();

  /* ---------- V08: registro de dictados, solo en este teléfono ---------- */
  // Los registros que ya existían no guardan lo dictado: 'iarnold.registro.v1' (rutinas) e 'iarnold.cambios.v1' (cambios) guardan
  // ids, y dentro de Claude van primero a la base de la cuenta. Este va SOLO a localStorage: nunca a la base ni a un servidor.
  const KEY_DIC = 'iarnold.dictados.v1', TOPE_DIC = 150;
  function leerDic() { try { const l = JSON.parse(localStorage.getItem(KEY_DIC) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } }
  function escribirDic(l) { try { localStorage.setItem(KEY_DIC, JSON.stringify(l.slice(-TOPE_DIC))); } catch { } }
  function nuevaDic(x) { return Object.assign({ id: 'd' + Date.now() + Math.floor(Math.random() * 1000), en: new Date().toISOString(), donde: '', motor: '', final: '', resultados: [], error: null, elegido: null, parser: null, app: '', despues: [], mal: false }, x); }
  function guardarDic(e) { const l = leerDic(); l.push(e); escribirDic(l); renderDic(); return e.id; }
  function tocarDic(id, f) { if (!id) return null; const l = leerDic(), e = l.find(x => x.id === id); if (!e) return null; f(e); escribirDic(l); renderDic(); return e; }
  function despues(id, que) { tocarDic(id, e => { e.despues = (e.despues || []).concat(que); }); }
  function alts(x) { const a = []; for (let j = 0; j < x.length; j++) if (x[j]) a.push({ t: String(x[j].transcript || '').trim(), c: typeof x[j].confidence === 'number' ? Math.round(x[j].confidence * 1000) / 1000 : null }); return { n: x.length, a }; }
  function parserInfo(t, en) {
    const l = limpiar(t), p = { limpio: l !== norm(t).trim() ? l : null, tipo: en ? en.tipo : 'no entendió' };
    if (en && en.pc) { const pc = en.pc; Object.assign(p, { posicion: pc.posicion, actual: pc.actual ? idx[pc.actual]?.nombre || pc.actual : null, foco: pc.foco, nuevo: pc.nuevo ? idx[pc.nuevo]?.nombre || pc.nuevo : null, zonas: pc.zonas }); }
    return p;
  }
  function regCapa(x) {
    dicActual = guardarDic(nuevaDic(Object.assign({ donde: 'Hoy', motor: motorCapa, final: textoCapa(), resultados: crudo.length ? crudo.slice() : segs.map(a => ({ n: a.length, a: a.map(t => ({ t, c: null })) })) }, x)));
    pintarMal(false); $('iaMal').hidden = false;
  }
  function pintarMal(on) { const b = $('iaMal'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '✓ Marcado' : 'Lo escribió mal'; }
  $('iaMal').addEventListener('click', () => {
    const e = tocarDic(dicActual, x => { x.mal = !x.mal; x.despues = (x.despues || []).concat(x.mal ? 'Marcó «lo escribió mal»' : 'Quitó la marca'); });
    if (e) pintarMal(e.mal);
  });
  const dd = n => String(n).padStart(2, '0');
  const hora = iso => { const d = new Date(iso); return dd(d.getDate()) + '-' + dd(d.getMonth() + 1) + '-' + d.getFullYear() + ' ' + dd(d.getHours()) + ':' + dd(d.getMinutes()) + ':' + dd(d.getSeconds()); };
  const conf = c => typeof c === 'number' ? c.toFixed(3).replace('.', ',') : 'sin confianza';
  function textoDic() {
    const l = leerDic(), m = l.filter(e => e.mal).length;
    const out = ['Dictados de IArnold: ' + l.length + ' (' + m + ' marcado' + (m === 1 ? '' : 's') + ' «lo escribió mal»). Copiado el ' + hora(new Date().toISOString()) + '.'];
    l.forEach((e, i) => {
      const r = ['', '#' + (i + 1) + ' · ' + hora(e.en) + ' · ' + e.donde + ' · reconocimiento: ' + e.motor + (e.mal ? ' · MARCADO: LO ESCRIBIÓ MAL' : '')];
      r.push('Texto final: «' + (e.final || '') + '»');
      (e.resultados || []).forEach((s, k) => r.push('Final ' + (k + 1) + ' (' + s.n + (s.n === 1 ? ' alternativa' : ' alternativas') + '): ' + s.a.map((a, j) => (j + 1) + ') «' + a.t + '» (' + conf(a.c) + ')').join(' | ')));
      if (e.error) r.push('Error del reconocimiento: ' + e.error);
      if (e.elegido != null && e.elegido !== e.final) r.push('Elegido para el parser: «' + e.elegido + '»');
      if (e.enviado != null) r.push('Enviado: «' + e.enviado + '»');
      const p = e.parser;
      if (p) r.push('Parser: ' + p.tipo + (p.limpio ? ' · leyó «' + p.limpio + '»' : '') + (p.posicion != null ? ' · posición ' + p.posicion : '') + (p.actual ? ' · ejercicio nombrado ' + p.actual : '') + (p.foco && p.foco.length ? ' · foco ' + p.foco.join(', ') : '') + (p.nuevo ? ' · pidió ' + p.nuevo : '') + (p.zonas && p.zonas.length ? ' · zona ' + p.zonas.join(', ') : ''));
      r.push('App: ' + (e.app || '—'));
      r.push('Después: ' + ((e.despues || []).join(', ') || 'nada'));
      out.push(r.join('\n'));
    });
    return out.join('\n');
  }
  function renderDic() {
    const l = leerDic(), m = l.filter(e => e.mal).length;
    $('iaDicN').textContent = l.length ? 'Dictados guardados en este teléfono: ' + l.length + (m ? ' (' + m + (m === 1 ? ' marcado' : ' marcados') + ' «lo escribió mal»)' : '') + '. No salen de aquí hasta que los copias.' : 'Dictados guardados en este teléfono: ninguno todavía.';
    $('iaDicCopiar').disabled = !l.length;
  }
  function dicMsg(t) { $('iaDicMsg').textContent = t || ''; }
  $('iaDicCopiar').addEventListener('click', async () => {
    const t = textoDic(), n = leerDic().length, a = $('iaDicTxt');
    a.value = t; a.hidden = false;
    let ok = false;
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(t); ok = true; } } catch { }
    if (ok) dicMsg('Copiado: ' + n + (n === 1 ? ' dictado' : ' dictados') + '. Pégalo en el chat. Abajo está el mismo texto.');
    else { dicMsg('No pude copiarlo solo. Mantén el dedo sobre el texto de abajo, elige «Seleccionar todo» y «Copiar».'); a.focus(); a.select(); }
  });
  let tVaciar = null;
  $('iaDicVaciar').addEventListener('click', () => {
    const b = $('iaDicVaciar'), n = leerDic().length;
    if (!b.classList.contains('ojo')) {
      if (!n) { dicMsg('No hay dictados que vaciar.'); return; }
      b.classList.add('ojo'); b.textContent = '¿Borrar ' + n + '? Toca otra vez'; clearTimeout(tVaciar);
      tVaciar = setTimeout(() => { b.classList.remove('ojo'); b.textContent = 'Vaciar'; }, 4000); return;
    }
    clearTimeout(tVaciar); b.classList.remove('ojo'); b.textContent = 'Vaciar';
    try { localStorage.removeItem(KEY_DIC); } catch { }
    $('iaDicTxt').hidden = true; $('iaDicTxt').value = ''; renderDic(); dicMsg('Registro de dictados vaciado.');
  });

  /* ---------- Arranque ---------- */
  async function capacidades() {
    if (!C || !C.use) { sinClaude = true; aviso(MODO_LOCAL); dictEstado = 'fuera'; return; }
    C.use('sample').then(s => { sample = s; if (!s) { sinClaude = true; aviso(MODO_LOCAL); } }).catch(() => { sinClaude = true; aviso(MODO_LOCAL); });
    C.use('dictation').then(d => {
      const cargando = $('iaMicMsg').textContent === MIC_MSG.cargando;
      if (!d) { dictEstado = 'no'; if (cargando) micMsg(MIC_MSG.no); return; }
      dict = d; dictEstado = 'ok'; if (cargando) micMsg('Listo: toca el micrófono para dictar.');
      // V07: si el dictado lo abrió la capa de Hoy, el texto va a la capa (sin verificar con el dictado real de Claude).
      d.onPartial(({ text }) => { if (capaModo === 'dict') { if (!capaFin) { parcial = String(text || ''); trasResultado(); } return; } if (!cancelado) $('iaTxt').value = previo + text; });
      d.onFinal(({ text }) => { if (capaModo === 'dict') { if (!capaFin && String(text || '').trim()) { segs.push([String(text).trim()]); parcial = ''; trasResultado(); } return; } if (!cancelado) { previo = previo + text + ' '; $('iaTxt').value = previo; dicClaude.push(String(text || '').trim()); } });
      d.onState(({ state, reason }) => {
        arrancando = 0;
        if (capaModo === 'dict') {
          if (state === 'listening') { if (!capaFin) capaGrabando(true); return; }
          const estaba = capaRec; capaGrabando(false); capaModo = null;
          if (capaFin || dictEstado === 'negado') return;
          if (textoCapa()) procesarCapa();
          else { capaFin = true; const t = estaba ? 'No escuché nada. Toca «Otra vez» y habla.' : 'El dictado se detuvo antes de empezar' + (reason ? ' (' + (MOTIVO[reason] || reason) + ')' : '') + '. Toca «Otra vez».'; responder(t); regCapa({ error: reason || 'sin texto', app: t }); }
          return;
        }
        if (state === 'listening') { if (!cancelado) { grabando(true); dicClaude = []; } return; }
        const estaba = escuchando; grabando(false);
        if (estaba && !cancelado && dicClaude.join('')) { const f = dicClaude.join(' ').trim(); dicPend = guardarDic(nuevaDic({ donde: 'IArnold', motor: 'Claude', final: f, resultados: dicClaude.map(t => ({ n: 1, a: [{ t, c: null }] })), app: '(sin enviar)' })); dicClaude = []; }
        if (dictEstado === 'negado') return;
        if (cancelado || reason === 'stopped' || reason === 'viewer_stopped' || !reason) { if ($('iaMicMsg').textContent === ACTIVANDO) micMsg(''); }
        else micMsg('El dictado se detuvo' + (estaba ? '' : ' antes de empezar') + ' (' + (MOTIVO[reason] || reason) + '). Toca el micrófono para seguir.');
      });
    }).catch(() => { dictEstado = 'no'; if ($('iaMicMsg').textContent === MIC_MSG.cargando) micMsg(MIC_MSG.no); });
    C.use('tts').then(t => { if (t) { tts = t; $('iaVozW').hidden = false; } }).catch(() => { });
  }

  function start(data) {
    E = Object.assign({ confirmados: CASA_PAUTA.slice(), pendientes: null, reemplazar: false, rutina: null, sesion: null, chat: [], ui: [], ultimaIntencion: null, reintento: null }, data || {});
    if (!E.ui.length) E.ui.push({ who: 'a', t: '¡Reportándome para el servicio! Soy IArnold. En Hoy tienes la pauta de tu kinesiólogo. Si cambias de lugar, de implementos o de grupo muscular, cuéntame dónde estás, qué hay (o sube una foto), qué quieres trabajar y cuánto tiempo tienes. Las reglas de tu evaluación mandan: ni yo me las salto.' });
    const rs = (perfil.restricciones || []).map(r => P.RESTRICCIONES[r]?.nombre).filter(Boolean).join('; ');
    $('iaPerfil').textContent = perfil.etiqueta + ' · ' + rs;
    if (E.sesion && !sesiones.some(s => s.id === E.sesion.id)) sesiones.push(E.sesion);
    C?.hot?.snapshot?.(() => E);
    render(); renderDic(); capacidades(); cargarRegistro();
  }

  C?.hot?.ready ? C.hot.ready(start) : start(C?.hot?.data ?? {});
}
