/* IArnold — agente sobre la app «Rutina en casa» (V03). El modelo propone; motor.js decide.
   Lógica tomada de la V02 (_v02_interfaz_propia/app.js); ahora pinta en la pestaña #v-ia
   y cada rutina armada queda en «Hoy» (st.ia de la app, vía window.RUTINA). */
{
  const P = window.IARNOLD_POOL, M = window.IARNOLD_MOTOR, PF = window.IARNOLD_PERFILES, VOZ = window.IARNOLD_VOZ;
  const R = window.RUTINA; if (M.usarFichas) M.usarFichas(R.EX);   // vuelta G1: qué músculos trabaja cada ejercicio, para «uno de dorsales»
  // V17-B: perfil en uso (el de ejemplo o uno importado). VIS dice qué se muestra: solo el de ejemplo tiene pauta fija, casa y Claude.
  const perfil = R.perfilMotor(), VIS = R.vistas, EV = R.perfil.eval;
  const C = window.claude;
  const perfilHoy = () => Object.assign({}, perfil, { fueraHoy: [...new Set([...R.fuera(), ...dolioHoy()])] });   // V17-A: + lo que hoy dolió (6 o más). Vuelta G1: + lo que dolió con el corte o más, que sigue en Hoy pero no se vuelve a proponer
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const idx = Object.fromEntries(P.EJERCICIOS.map(e => [e.id, e]));
  const nomImpl = id => P.IMPLEMENTOS.find(i => i.id === id)?.nombre || id;
  const KEY = R.claveDe('iarnold.registro.v1');
  const SIN_CLAUDE = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'];
  const CASA_PAUTA = ['kettlebell', 'barra_z'];     // implementos de la pauta del kinesiólogo (ficticia)
  const MODO_LOCAL = 'Modo sin Claude: IArnold responde con textos fijos y arma tu rutina igual.';

  let E;                       // estado de la conversación (se guarda con hot.snapshot)
  let sample = null, sinClaude = false, dict = null, tts = null, db = null, uid = null;
  let sesiones = [], usarLocal = false, ocupado = false, ctrl = null, cola = Promise.resolve();
  let panelAbierto = false, capaOn = false, cambioOn = false;   // V17-V: capaOn: la capa de voz de Hoy; cambioOn: la ventana «Qué cambió»
  const KEY_CAM = R.claveDe('iarnold.cambios.v1');   // V05: cambios de la pauta (registro aparte: no son rutinas)
  let cambiosReg = [];
  const KEY_DOL = R.claveDe('iarnold.dolor.v1');     // V17-A: dolor informado (ejercicio, número, acción, fecha); mismo camino que los cambios
  let doloresReg = [];

  /* ---------- Texto normalizado (sin tildes) ---------- */
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/pesas? rusas?/g, 'kettlebell');

  /* ---------- Render del chat ---------- */
  function aviso(t) { $('iaAviso').textContent = t || (sinClaude ? MODO_LOCAL : ''); }

  const nomReg = g => g.nombre + (g.nota ? ', ' + g.nota : '');   // V17-A: regresión con su nota
  function notasHTML(n) {
    const li = [];
    (n.descartes || []).forEach(d => li.push('IArnold sacó <b>' + esc(d.nombre) + '</b>: ' + esc(d.motivo) + (d.regresion ? '. En su lugar: <b>' + esc(nomReg(d.regresion)) + '</b> (propuesta, por validar)' : '')));
    (n.fuera || []).forEach(d => li.push('Salió de la rutina <b>' + esc(d.nombre) + '</b>: ' + esc(d.motivo)));
    (n.avisos || []).forEach(a => li.push(esc(a)));
    if (n.resumen) li.push(esc(n.resumen));
    return li.length ? '<ul class="note">' + li.map(x => '<li>' + x + '</li>').join('') + '</ul>' : '';
  }

  function abajo() {
    if (panelAbierto) { const b = $('iaPBody'); b.scrollTop = b.scrollHeight; return; }
    if (R.cur === 'ia') window.scrollTo(0, document.body.scrollHeight);
  }

  let nDicho = 0, visto = -1;   // V17-D: mensajes ya anunciados al lector de pantalla y ya vistos en la pestaña
  const ultimaDuda = () => { for (let i = E.ui.length - 1; i >= 0; i--) if (E.ui[i].duda) return i; return -1; };
  // V17-F3: lo que quedó a medias (la pregunta de alarma, un dolor sin ejercicio, «¿Lo confirmas?», «¿La cambio?») sobrevive a recargar: va en st, por perfil.
  const PEND = ['duda', 'dolorPend', 'pendientes', 'reemplazar', 'rearmar', 'ultimaIntencion', 'focoSuelto', 'prop', 'sigue', 'zonaDicha'];
  function guardarPend() {
    let x = null;
    if (E.duda || E.dolorPend || E.pendientes || E.rearmar || E.prop) {
      let i = E.duda ? ultimaDuda() : E.dolorPend && ultimaCon('dolor') >= 0 ? ultimaCon('dolor') : !E.dolorPend && propPend() && ultimaCon('prop') >= 0 ? ultimaCon('prop') : E.ui.length - 1; while (i > 0 && E.ui[i].who !== 'a') i--;
      x = { d: R.today(), m: E.ui[i] || null }; PEND.forEach(k => { x[k] = E[k] ?? null; });
    }
    const t = JSON.stringify(x); if (t === JSON.stringify(R.st.pend || null)) return;
    if (x) R.st.pend = JSON.parse(t); else delete R.st.pend;
    R.save();
  }
  function retomarPend() {
    const x = R.st.pend, obj = o => !!o && typeof o === 'object' && !Array.isArray(o); if (!x) return;
    delete R.st.pend;
    if (!obj(x) || (x.duda && !(obj(x.duda) && typeof x.duda.texto === 'string' && Array.isArray(x.duda.cuales))) || (x.pendientes && !Array.isArray(x.pendientes)) || (x.dolorPend && !obj(x.dolorPend))) { R.save(); return; }
    if (x.d !== R.today()) {   // de otro día: el aviso se anota igual, con el número si alcanzó a decirlo (V17-V2: también sin número)
      const p = x.dolorPend, g = p && M.reglaDolor(p.n); if (p) guardarDolor({ ejercicio: p.id || null, n: g ? p.n : null, accion: g ? (llegaAlCorte({ n: p.n }) ? 'consultar' : g.accion) : null, cambio: null, sinEjercicio: !p.id, fecha: x.d });
      R.save(); return;
    }
    if (!obj(x.m) || typeof x.m.t !== 'string') { R.save(); return; }
    const pl = obj(x.prop) && obj(x.prop.plan) ? x.prop.plan : null, sana = !!pl && x.m.prop === true && typeof pl.tipo === 'string' && Array.isArray(pl.items) && (pl.tipo !== 'pregunta' || (obj(pl.pregunta) && Array.isArray(pl.pregunta.opciones)));
    if (!sana) delete x.prop;   // V18: una propuesta mal guardada se descarta; nunca se aplica
    if (!obj(x.sigue)) delete x.sigue;
    PEND.forEach(k => { if (x[k] !== null && x[k] !== undefined) E[k] = x[k]; });
    E.ui.push(x.m);
  }
  /* V17-V2: la pregunta que quedó sin responder, arriba en Hoy, con sus mismos botones. seg: es de seguridad (señal de alarma o dolor): hasta que se
     conteste no se marcan series ni se termina la sesión (lo impide index.html con st.pend) y ningún otro pedido se hace. */
  const ultimaCon = k => { for (let i = E.ui.length - 1; i >= 0; i--) if (E.ui[i][k]) return i; return -1; };
  function preguntaAbierta() {
    if (R.alarma()) return null;
    if (dudaPend()) return { seg: true, i: ultimaDuda() };
    if (dolorPend()) return { seg: true, i: ultimaCon('dolor'), dolor: true };
    if (propPend() && ultimaCon('prop') >= 0) return { seg: false, i: ultimaCon('prop'), propuesta: E.prop.plan.tipo !== 'pregunta' };   // V18: a la vista, sin bloquear series ni terminar
    const i = E.ui.length - 1, m = E.ui[i]; return m && ((m.pend && E.pendientes) || (m.rearma && E.rearmar)) ? { seg: false, i } : null;
  }
  // V17-V3: toda pregunta de dolor se puede cerrar tocando: el número (si falta) y las salidas. Cada botón manda su texto, por el mismo camino que escribirlo.
  function opcionesDolor(p) {
    const b = t => '<button data-c="dol">' + t + '</button>', cual = !p.id && R.todos().length > 0;
    return (p.n === null ? '<div class="seg num10" role="group" aria-label="Cuánto te duele, del 0 al 10">' + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(b).join('') + '</div>' : '')
      + '<div class="seg sal">' + (cual ? b('No es con un ejercicio') + b('No sé cuál') : '') + b('Ya no me duele') + '</div>';
  }
  function pintarPregunta() {
    const v = $('v-hoy'), x = E ? preguntaAbierta() : null, viejo = $('iaPreg'), nav = document.querySelector('nav [data-v="ia"]');
    nav.classList.toggle('preg', !!x); if (x) nav.setAttribute('aria-label', 'IArnold, te hizo una pregunta sin responder'); else nav.removeAttribute('aria-label');
    if (!x || !E.ui[x.i]) { if (viejo) viejo.remove(); return; }
    const h = '<b class="who">IArnold te ' + (x.propuesta ? 'propuso' : 'preguntó') + ':</b>' + msjHTML(E.ui[x.i], x.i, true) + (x.dolor ? '<div class="seg"><button data-preg="responder">Responder</button></div>' : '') + '<p class="note" id="iaPregNo" role="status"></p>';
    const d = viejo || document.createElement('div'); if (viejo && viejo._h === h) return;
    d.id = 'iaPreg'; d.className = 'box' + (x.seg ? ' seg-si' : ''); d.setAttribute('role', 'region'); d.setAttribute('aria-label', 'Pregunta sin responder'); d.innerHTML = h; d._h = h;
    if (!viejo) v.querySelector('.top').after(d);
  }
  // V17-V: el mensaje i del chat con sus botones. Lo usan el chat y la ventana «Qué cambió» (sinHoy: ahí, ir a Hoy es cerrar).
  function msjHTML(m, i, sinHoy) {
    const iDuda = dudaPend() ? ultimaDuda() : -1;
    let h = esc(m.t) + (m.l && m.l.length ? '<ul class="pl">' + m.l.map(x => '<li' + (x.no ? ' class="no"' : '') + '>' + esc(x.t) + '</li>').join('') + '</ul>' : '') + notasHTML(m.n || {});
    if (m.prop && propPend() && !dudaPend() && !dolorPend() && !R.alarma() && i === ultimaCon('prop')) {   // V18: «Confirmar» o los botones de la pregunta
      const q = E.prop.plan.pregunta, no = t => '<button class="ghost" data-c="propNo">' + t + '</button>';
      h += E.prop.plan.tipo !== 'pregunta' ? '<div class="seg prop"><button class="go" data-c="propSi">Confirmar</button>' + no('No, deja todo igual') + '</div>'
        : '<div class="seg ops">' + q.opciones.map((o, k) => '<button data-c="opc" data-k="' + k + '">' + esc(o.t) + '</button>').join('') + (q.opciones.some(o => /^nada\b/i.test(o.t)) ? '' : no('Nada, deja todo igual')) + '</div>';
    }
    if (m.pend && i === E.ui.length - 1 && E.pendientes) {
      const cuales = esc(E.pendientes.map(nomImpl).join(', '));   // V17-F: puede quedar sin nada, o con menos que antes
      h += '<p class="note">' + (!E.pendientes.length ? 'Trabajarías solo con tu peso corporal' : m.quita ? 'Te quedas con: ' + cuales : 'Reconocí: ' + cuales + (E.reemplazar ? ' (solo eso: lo de casa no está aquí)' : '')) + '. ¿Lo confirmas?</p>' +
        '<div class="seg"><button class="go" data-c="si">Sí, confirmo</button><button class="ghost" data-c="no">No</button></div>';
    }
    if (dolorPend() && !dudaPend() && !R.alarma() && typeof E.dolorPend.sug !== 'number' && i === ultimaCon('dolor')) h += opcionesDolor(E.dolorPend);   // V17-V3
    if (m.esDolor && i === ultimaCon('dolor') && dolorPend()) h += '<div class="seg"><button data-c="esd">Sí, es dolor</button><button data-c="esd">No es dolor</button></div>';   // V17-F5
    if (m.rearma && i === E.ui.length - 1 && E.rearmar) h += '<div class="seg"><button class="go" data-c="rsi">' + (E.rearmar.otroDia ? 'Sí, ármala ahora' : E.rearmar.casa ? 'Sí, sácala' : 'Sí, cámbiala') + '</button><button class="ghost" data-c="rno">' + (E.rearmar.otroDia ? 'No, otro día' : 'No, sigo con esta') + '</button></div>';   // V17-F
    if (i === iDuda) h += '<div class="seg duda"><button data-c="dsi">Sí</button><button data-c="dno">No, sigue</button></div>';   // V17-F3
    if (m.alta && i === E.ui.length - 1 && R.alarma()) h += '<div class="seg"><button data-c="alta">Ya lo consulté</button><button data-c="alta">Fue un malentendido</button></div>';
    // V17-F4: única salida de la pausa: el botón y esta confirmación. Escribir o dictar nunca la quita.
    if (m.confAlta && i === E.ui.length - 1 && R.alarma()) h += '<div class="seg"><button data-c="altano">No, sigo en pausa</button><button data-c="altasi">Sí, quitar la pausa</button></div>';
    if (m.hoy && !sinHoy) h += '<div class="seg"><button data-c="hoy">Ver en Hoy</button></div>';
    if (m.retry && i === E.ui.length - 1) h += '<div class="seg"><button data-c="retry">Reintentar</button></div>';
    return h;
  }
  // V17-V: esperando: se envió y aún no se muestra la respuesta. reaccionando: hay una acción en curso y todavía no sale su ventana.
  let esperando = false, reaccionando = false;
  const VER_ENVIADO = 900;   // lo mínimo que se ve «Enviado ✓ · IArnold está revisando…» antes de la ventana
  function renderLog(quieto) {
    const ui = esperando ? E.ui.slice(0, E.ui.map(m => m.who).lastIndexOf('u') + 1) : E.ui;
    $('iaLog').innerHTML = ui.map((m, i) => m.who === 'u' ? '<div class="box yo">' + esc(m.t) + (m.env === true ? '<small class="env">Enviado ✓</small>' : m.env === false ? '<small class="env mal">No llegó</small>' : '') + '</div>'
      : '<div class="box"><b class="who">IArnold</b>' + msjHTML(m, i) + '</div>').join('') + (esperando || ocupado ? '<p id="iaRevisa" class="yo">IArnold está revisando…</p>' + (ocupado && ctrl ? '<div class="seg yo"><button class="ghost" data-c="parar">Detener</button></div>' : '') : '');   // Detener: solo mientras se espera a Claude
    const conf = M.confirmadosValidos(P, E.confirmados);
    $('iaImpl').textContent = 'Implementos confirmados: ' + conf.map(nomImpl).join(', ') + '.';
    // V17-D: se anuncia solo lo nuevo, no el chat entero.
    const nuevos = [...$('iaLog').children].slice(nDicho).filter(x => !x.classList.contains('yo')); nDicho = ui.length;
    if (nuevos.length) $('iaVivo').textContent = nuevos.map(x => x.textContent).join(' ');
    if (R.cur === 'ia' || panelAbierto) visto = E.ui.length;
    if (quieto !== true) abajo();
    guardarPend(); pintarPregunta();
  }

  function renderReg() {
    const donde = usarLocal ? 'queda solo en este navegador' : (uid ? 'guardado en tu cuenta' : 'cargando…');
    if (!sesiones.length) { $('iaReg').textContent = 'Registro: sin rutinas todavía (' + donde + ').'; return; }
    const a = M.avance(sesiones.filter(s => !s.deshecha), new Date());
    $('iaReg').textContent = 'Registro: ' + sesiones.length + (sesiones.length > 1 ? ' rutinas armadas' : ' rutina armada') + ' · adherencia ' + (a.adherencia ?? 0) + ' %' + (a.seriesMarcadas ? ' · ' + a.seriesMarcadas + (a.seriesMarcadas === 1 ? ' serie marcada' : ' series marcadas') : '') + ' · ' + donde + '.';
  }

  function render() { renderLog(); renderReg(); }

  /* ---------- Registro (db con respaldo local) ---------- */
  // V17-F: lo que no sea una lista de objetos se descarta (datos dañados en el teléfono).
  const listaDe = k => { try { const l = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(l) ? l.filter(x => x && typeof x === 'object') : []; } catch { return []; } };
  // V17-F3: una sesión con los ejercicios dañados se conserva, con lo que se pueda leer.
  function leerLocal() { return listaDe(KEY).map(s => Object.assign(s, { items: (Array.isArray(s.items) ? s.items : []).filter(i => i && typeof i === 'object' && typeof i.id === 'string'), cambios: Array.isArray(s.cambios) ? s.cambios : undefined })); }
  const sinGuardar = () => { if (window.avisoApp) window.avisoApp('Este navegador no está guardando tu avance (modo privado o sin espacio). Si cierras la página, se pierde.'); };
  function escribirLocal() {
    leerLocal().forEach(s => { if (s.id && s.tipo !== 'cambio' && !sesiones.some(x => x.id === s.id)) sesiones.push(s); });   // lo que guardó otra pestaña no se pisa
    try { localStorage.setItem(KEY, JSON.stringify(sesiones)); } catch { sinGuardar(); }
  }
  function pasarALocal() {
    if (usarLocal) return;
    usarLocal = true;
    const loc = leerLocal(); loc.forEach(s => { if (s && s.tipo !== 'cambio' && !sesiones.some(x => x.id === s.id)) sesiones.push(s); });
    escribirLocal(); renderReg();
  }
  const topeBase = p => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('base')), 8000))]);   // si la base no contesta, se guarda en el teléfono
  function guardar(ses) {
    const i = sesiones.findIndex(s => s.id === ses.id);
    if (i < 0) sesiones.push(ses); else sesiones[i] = ses;
    const copia = JSON.parse(JSON.stringify(ses));
    cola = cola.then(async () => {
      if (!usarLocal && db && uid) {
        try { await topeBase(db.doc('data/users/' + uid + '/' + copia.id).set(copia)); return; } catch { pasarALocal(); }
      }
      escribirLocal();
    });
    renderReg();
  }
  // V05: un cambio de la pauta va en su propio documento (tipo 'cambio'), con su propio respaldo local:
  // si la base lo rechaza, no pasa todo el registro a local.
  const guardarCambio = doc => { cambiosReg.push(doc); guardarSuelto(doc, KEY_CAM); };
  const dolSes = [];   // V17-V: lo anotado en esta visita, para «Qué cambió»
  const guardarDolor = x => { dolSes.push({ ejercicio: x.ejercicio, n: x.n }); const doc = Object.assign({ id: 'dl' + Date.now() + '-' + dolSes.length, tipo: 'dolor', creada: new Date().toISOString(), fecha: R.today(), clave: R.clave() }, x); doloresReg.push(doc); guardarSuelto(doc, KEY_DOL); if (doc.accion === 'consultar' && doc.fecha === R.today()) recordarZona(); return doc; };
  // Vuelta G1: con el corte o más, la zona que nombró la conversación queda recordada por hoy (conZona la junta; dolioHoy la usa).
  // z: lo dicho hoy («hombro», «ejercicio:pushup»); e: los ejercicios nombrados por fecha (los siete últimos días con dolor), para no contarlos como hechos ese día.
  const recordarZona = () => {
    const g = R.st.dolio || {}, z = E.zonaDicha || [], hoy = R.today(); if (!z.length) return;
    const e = Object.fromEntries(Object.entries(g.e || {}).sort().slice(-7)), ids = z.filter(x => x.startsWith('ejercicio:')).map(x => x.slice(10)); if (ids.length) e[hoy] = [...new Set([...(e[hoy] || []), ...ids])];
    R.st.dolio = { d: hoy, z: [...new Set([...(g.d === hoy && Array.isArray(g.z) ? g.z : []), ...z])], e }; R.save();
  };
  // V18: el cambio que venía junto con un dolor se confirmó: se completa la misma entrada, no se agrega otra.
  const completarDolor = (doc, x) => { const d = Object.assign({}, doc, x), i = doloresReg.findIndex(y => y.id === doc.id); if (i < 0) doloresReg.push(d); else doloresReg[i] = d; guardarSuelto(d, KEY_DOL); };
  function guardarSuelto(doc, key) {
    const copia = JSON.parse(JSON.stringify(doc));
    const local = () => { try { const l = listaDe(key), i = key === KEY_DOL ? l.findIndex(x => x.id === copia.id) : -1; if (i < 0) l.push(copia); else l[i] = copia; localStorage.setItem(key, JSON.stringify(l.slice(-200))); } catch { sinGuardar(); } };
    cola = cola.then(async () => {
      if (!usarLocal && db && uid) { try { await topeBase(db.doc('data/users/' + uid + '/' + copia.id).set(copia)); return; } catch { } }
      local();
    });
  }
  async function cargarRegistro() {
    if (!VIS.claude) { pasarALocal(); return; }   // V17-B: lo de una persona no va a la base de la cuenta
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
          if (s && s.tipo === 'dolor') { if (!doloresReg.some(x => x.id === s.id)) doloresReg.push(s); return; }   // V17-A: tampoco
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
    return sesiones.filter(s => s && s.tipo !== 'cambio' && !s.deshecha && Array.isArray(s.items))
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
  // V17-D: al marcar una serie, al terminar y al deshacer. ia: la rutina de Hoy, con sus marcas (ia.hechas).
  function marcarSesion(ia, terminada) {
    const ses = ia && sesiones.find(s => s.id === ia.sesionId); if (!ses) return null;
    const antes = JSON.stringify(ses), b = (ia.bloques || []).find(x => x.t === 'Bloque principal');
    M.contarSeries(ses, b ? b.items.map(i => i[0]) : [], ia.hechas, terminada, new Date().toISOString());
    // Un reemplazo puede llevar menos series que el original (su rango es menor): completarlas cuenta como hecho. Los cambios se leen de st: al terminar, la rutina ya salió de Hoy.
    // Valen las marcas del día del cambio: al abrir la app otro día, lo que ya contaba como hecho no se pierde.
    const sc = R.st.cambios, hoy = (sc && (ia.hechas || {})[sc.d]) || {};
    if (b && sc && sc.k === 'IA:' + ia.sesionId) Object.entries(sc.items || {}).forEach(([p, c]) => {
      const it = b.items[p - 1] && ses.items.find(x => x.id === b.items[p - 1][0]), x = /^\s*(\d+)\s*×/.exec(c.r || '');
      if (it && x && !it.hecho && !it.detenido && hoy[p] >= +x[1]) { it.hecho = true; it.hechoEn = new Date().toISOString(); }
    });
    // Vuelta G1: el ejercicio que dolió con el corte o más ese día no cuenta como hecho, tenga o no series marcadas, y sigue en el total. Vale el que estaba en ese puesto; el dolor ya quedó anotado aparte.
    // Si se marcó en varios días, lo completado un día en que no dolió se conserva.
    const puestos = b ? b.items.map(i => i[0]) : [], cam = sc && sc.k === 'IA:' + ia.sesionId && sc.items || {};
    ses.items.forEach(it => {
      const pos = puestos.indexOf(it.id) + 1, c = cam[pos], id = c ? c.a : it.id, tope = c ? parseInt(c.r, 10) || it.series : it.series, llenos = pos ? Object.keys(ia.hechas || {}).filter(d => ia.hechas[d][pos] >= tope) : [];
      if (it.hecho && (consultados([R.today()]).includes(id) || llenos.length && llenos.every(d => consultados([d]).includes(id)))) { it.hecho = false; it.hechoEn = null; }
    });
    if (E.sesion && E.sesion.id === ses.id) E.sesion = ses;
    if (JSON.stringify(ses) !== antes) guardar(ses);
    return ses;
  }

  // V17-F: el registro guarda los ejercicios originales; Hoy, los cambiados. Se llama cada vez que algo sale por dolor, se cambia o se deshace.
  function sincronizarFuera() {
    const ia = R.st.ia, ses = ia && ia.bloques && sesiones.find(s => s.id === ia.sesionId); if (!ses) return;
    if (M.marcarFuera(ses, R.base().map(i => i[0]), R.circuito(), R.fuera())) { if (E.sesion && E.sesion.id === ses.id) E.sesion = ses; guardar(ses); }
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
      texto: 'Unos ' + r.minutosEstimados + ' minutos' + (r.minutosEstimados !== r.minutosPedidos ? ' (pediste ' + r.minutosPedidos + ')' : '') + '. Con ' + conImpl + (VIS.pauta ? ', respetando tu hombro.' : ', respetando tu evaluación.'),
      bloques: r.bloques.filter(b => b.items.length).map(b => {
        const principal = b.nombre === 'Bloque principal';
        const conSeries = it => principal || (!pareja(b) && it.series > 1);
        return { t: b.nombre, p: pauta(b, principal), items: b.items.map(it => [it.id, dosis(idx[it.id], it.series, conSeries(it))]) };
      }),
      creada: new Date().toISOString(), sesionId: ses.id
    };
    delete R.st.dejada; R.olvidar('hoy');   // V17-D: rutina nueva: Hoy parte arriba y ya no se ofrece recuperar la anterior
    R.save(); if (R.cur === 'hoy') R.renderHoy();
  }
  function sacarDeHoy() { if (R.st.ia) { R.st.ia = null; R.olvidar('hoy'); R.save(); if (R.cur === 'hoy') R.renderHoy(); } }

  const guardarImpl = () => {
    if (R.st.dejada) { delete R.st.dejada; R.save(); }   // V17-D: con otros implementos, la rutina que se dejó podría no calzar
    return PF.guardarImplementos(R.almacen, R.perfil.id, M.confirmadosValidos(P, E.confirmados));   // V17-B: sobreviven a recargar, por perfil
  };

  /* ---------- Conversación ---------- */
  // V17-V: el lugar que nombra, para «Qué cambió». Solo se anota al confirmar los implementos de ese lugar.
  const LUGARES = [['gimnasio del hotel', /\b(gimnasio|gym) (de |del )(un |el )?hotel\b/], ['gimnasio', /\b(gimnasio|gym)\b/], ['hotel', /\bhotel\b/], ['parque', /\bparque\b/], ['plaza', /\bplaza\b/], ['oficina', /\boficina\b/], ['edificio', /\bedificio\b/]];
  const lugarDe = t => { const n = norm(t), x = LUGARES.find(l => l[1].test(n)); return x && !/\bno (estoy|ando|voy|fui)\b|\b(ayer|manana)\b/.test(n) ? x[0] : null; };
  function decir(t) { if (tts && $('iaVoz').checked && t) tts.speak(t.slice(0, 2000), { language: 'es' }).catch(() => { }); }

  // V17-F: qué de la rutina que está en Hoy (con sus cambios) ya no calza con lo confirmado. Lee Hoy, no la conversación: sobrevive a recargar.
  function noCalza() { return R.st.ia && R.st.ia.bloques ? M.revalidar(P, perfil, E.confirmados, M.rutinaDeHoy(R.todos(), R.fuera())).fuera : []; }
  const usaFalta = f => 'en tu rutina de hoy, ' + yLista(f.map(x => x.nombre)) + (f.length > 1 ? ' usan' : ' usa') + ' algo que no tienes';   // f: lo que devuelve noCalza
  const sinCalzar = () => { const f = noCalza(); return f.length ? ' Ojo: ' + usaFalta(f) + '. La rutina sigue en Hoy tal como estaba.' : ''; };
  const SIN_ARSENAL = () => 'Con este arsenal no alcanzo a armar lo que pediste.' + sinCalzar();
  const MARCADO = 'Lo que marcaste queda en tu registro.';
  const ESPERA = 'Ya llevas series marcadas en la rutina de hoy. Si armo otra, esta sale de Hoy. ' + MARCADO + ' ¿La cambio?';
  const ESPERA_IA = 'Ya tienes una rutina en Hoy. Si armo otra, esta sale. ¿La cambio?';   // V17-F3: no la pidió con todas sus letras
  // Único lugar por donde una rutina de IArnold entra a Hoy. notas.espera: no la puso, falta que la persona decida.
  function ponerRutina(r, notas, decidido, dudoso) {
    if (!r) return false;
    const fuera = noCalza(), marcas = M.hayMarcas(R.st.ia, R.today());
    if (r.ok && !fuera.length && !decidido && (marcas || (dudoso && R.st.ia && R.st.ia.bloques))) { notas.espera = marcas ? ESPERA : ESPERA_IA; E.rearmar = { d: R.today() }; return false; }   // V17-F
    notas.descartes = r.descartes; notas.avisos = (r.avisos || []).slice();
    const it = E.ultimaIntencion && E.ultimaIntencion.intencion; if (r.ok && it && it.deAntes) notas.avisos.push('No dijiste el tiempo: mantuve los ' + it.minutos + ' minutos de antes.');
    if (r.ok) {
      E.rutina = r; E.rearmar = null;
      ponerEnHoy(r, nuevaSesion(r));
      if (marcas && fuera.length) notas.avisos.push('La rutina anterior salió de Hoy porque ya no calza con lo que tienes. ' + MARCADO);
      notas.resumen = 'Armé ' + r.minutosEstimados + ' min de ' + r.minutosPedidos + ' pedidos. Tu rutina quedó en Hoy.';
      return true;
    }
    // Sin rutina nueva: si la de Hoy ya no calza con lo que tienes, sale de Hoy.
    if (fuera.length) { sacarDeHoy(); notas.avisos.push('Saqué de Hoy la rutina anterior porque ya no calza con lo que tienes' + (VIS.pauta ? ': Hoy vuelve a la pauta de tu kinesiólogo.' : '.') + (marcas ? ' ' + MARCADO : '')); }
    return false;
  }
  // No la cambió (o pasó a otra cosa): lo pedido vuelve a ser lo de la rutina que sigue en Hoy.
  const intencionDeHoy = () => { const ia = R.st.ia; return ia ? { accion: 'armar', intencion: { foco: ia.foco || [], minutos: ia.minutosPedidos }, ejercicios: [] } : null; };
  function soltarRearmar() {
    if (!E.rearmar) return; E.rearmar = null;
    E.ultimaIntencion = intencionDeHoy();
  }
  function decidirRearmar(si) {
    if (!E.rearmar) return;
    E.ui.push({ who: 'u', t: E.rearmar.otroDia ? (si ? 'Sí, ármala ahora.' : 'No, otro día.') : si ? (E.rearmar.casa ? 'Sí, sácala.' : 'Sí, cámbiala.') : 'No, sigo con esta.' });
    if (R.alarma()) { E.rearmar = null; recordarAlarma(); render(); return; }
    if (E.rearmar.casa && si) { E.rearmar = null; volverACasa(true); render(); return; }   // V17-F3
    if (!si && E.rearmar.otroDia) { soltarRearmar(); E.ui.push({ who: 'a', t: 'Entendido: no cambié nada en Hoy. Ese día me la pides y la armo.' }); render(); return; }   // V17-F5
    if (!si || !E.ultimaIntencion) { soltarRearmar(); E.ui.push({ who: 'a', t: 'Entendido: tu rutina sigue en Hoy' + (M.hayMarcas(R.st.ia, R.today()) ? ', con lo que llevas marcado.' : '.'), hoy: true }); render(); return; }
    E.rearmar = null; rutinaOTexto(E.ultimaIntencion, 'Con lo que tienes no alcanzo a armar lo que pediste.', { dicho: E.ui[E.ui.length - 1].t }); render();   // V18: a propuesta, con su lista
  }

  // Quita lo negado («no hay kettlebell ni barra Z, hay…», «sin banco») antes de buscar implementos.
  const sinNegados = t => norm(M.quitarRoto(M.conExcepcion(t))).replace(/\b(no hay|no tengo|no traje|sin|ni)\b[^,.;:]*?(?=[,.;:]|\bhay\b|\btengo\b|\bsolo\b|\bsalvo\b|\bexcepto\b|\bpero\b|\bquiero\b|$)/g, ' ');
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
  const reemplaza = t => /\bsolo\b|estoy en|hotel|gimnasio|\bgym\b|parque|plaza|oficina|edificio|de viaje|fuera de casa|sali de casa|no tengo (la|mis|las)/.test(norm(M.conExcepcion(t)));
  const volviCasa = t => {
    const n = norm(t);
    if (/\bno (estoy|ando|sigo)\b|sali de casa|fuera de casa|lejos de casa/.test(n) || implLocal(t).length || M.sinImplementos(t) === 'todo') return false; // «no estoy en casa…» no es volver
    return /volvi a ((la|mi) )?casa|de vuelta en ((la|mi) )?casa|ya estoy en ((la|mi) )?casa|llegue a ((la|mi) )?casa|estoy en ((la|mi) )?casa|regrese a ((la|mi) )?casa/.test(n);
  };

  // Ejercicios contraindicados que la persona nombra: por el NOMBRE del ejercicio, no por el id.
  const VACIAS = new Set(['de', 'con', 'a', 'la', 'el', 'una', 'un', 'en', 'sin', 'del', 'y', 'al', 'por', 'las', 'los']);
  const ALIAS_PROHIBIDO = {
    ohp: /press (de )?hombros?|overhead|press (por )?sobre la cabeza/,
    // V10: «dominadas» a secas es pedido prohibido; «barra de dominadas» es un implemento y no cuenta.
    pullup: { test: t => /\bdominadas?\b/.test(t.replace(/\bbarras? (de |para )?(hacer )?(las )?dominadas?\b/g, ' ')) }
  };
  // V17-A: bloqueado por una restricción o por el nivel de su patrón. Si la persona nombró completo un ejercicio permitido que
  // comparte esas palabras («sentadilla frontal con barra» y «sentadilla con barra Z»), no se le niega el otro.
  function prohibidosEn(texto) {
    const t = norm(texto).replace(/\bcuerdas? de saltar\b/g, ' '), conf = P.IMPLEMENTOS.map(i => i.id); // V17-B: «cuerda de saltar» es el implemento, no el ejercicio; el motivo que importa es la regla, no el implemento
    const pal = e => norm(e.nombre).split(/\s+/).filter(w => !VACIAS.has(w)), en = (ws, x) => ws.every(w => new RegExp('\\b' + w + '\\b').test(x));
    const alias = e => ALIAS_PROHIBIDO[e.id] && ALIAS_PROHIBIDO[e.id].test(t), motivo = e => M.motivoRechazo(P, perfil, conf, e);
    const nombrados = P.EJERCICIOS.filter(e => en(pal(e).slice(0, 2), t) || alias(e));
    const permitidos = nombrados.filter(e => !motivo(e) && en(pal(e), t));
    return nombrados.filter(e => motivo(e) && (en(pal(e), t) || !permitidos.some(p => en(pal(e).slice(0, 2), norm(p.nombre)) || (alias(e) && ALIAS_PROHIBIDO[e.id].test(norm(p.nombre))))))
      .map(e => ({ id: e.id, nombre: e.nombre, motivo: motivo(e), regresion: M.regresion(P, perfilHoy(), E.confirmados, e.id) }));
  }

  function intencion(texto) {
    const int = M.intencionLocal(M.quitarImplementos(texto).replace(/\b(?:mancuernas?|pesas?|discos?|kettlebells?|barras?) (?:de |con )?\d+(?:(?: y | o |, ?)(?:de )?\d+)*\b/gi, ' '));   // V17-F: «rueda abdominal» no es pedir abdominales
    if (!int.minutos && int.foco.length) { const m = norm(texto).replace(/\b(?:mancuernas?|pesas?|discos?|kettlebells?|barras?) (?:de |con )?\d+(?:(?: y | o |, ?)(?:de )?\d+)*\b/g, ' ').match(/\b(\d{2,3})\b(?!\s*(kg|kilo))/); if (m && +m[1] >= 10 && +m[1] <= 180) int.minutos = +m[1]; }
    return int;
  }
  const pedido = texto => M.pedidoRutina(texto, intencion(texto).minutos);   // V17-F3: ¿pide una rutina, con todas sus letras?

  function volverACasa(decidido, dicho) {
    if (VIS.casa && !decidido && R.st.ia && R.st.ia.bloques) { proponer(planCasa(), { dicho }); return; }   // V18: sacar una rutina de Hoy también se confirma
    if (!VIS.casa) {   // V17-B: la casa de la demo no es la de esta persona: se pregunta
      const tengo = M.confirmadosValidos(P, E.confirmados).filter(i => i !== 'peso_corporal').map(nomImpl);
      E.ui.push({ who: 'a', t: '¡De vuelta en la base, recluta! ' + (tengo.length ? 'Tengo anotado: ' + yLista(tengo) + '. Si ahí tienes otra cosa, dime “solo tengo…” y lo que hay. ' : 'Dime qué implementos tienes ahí; si no hay ninguno, usamos tu peso corporal. ') + 'Después, qué quieres trabajar y cuánto tiempo tienes.' }); return;
    }
    E.confirmados = CASA_PAUTA.slice(); E.lugar = 'tu casa'; guardarImpl(); E.pendientes = null; E.rutina = null; E.ultimaIntencion = null;
    sacarDeHoy();
    E.ui.push({ who: 'a', t: '¡De vuelta en la base, recluta! Hoy vuelve a la pauta de tu kinesiólogo: rotación A-B-C con kettlebell, barra Z y peso corporal.', hoy: true });
  }

  /* ---------- V05: cambiar un ejercicio del circuito de hoy ---------- */
  const ORD = { primer: 1, primero: 1, segundo: 2, tercer: 3, tercero: 3, cuarto: 4, quinto: 5, sexto: 6, septimo: 7, octavo: 8 };
  const NUM = { uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 };
  const DOLOR = /duel\w*|dolor\w*|adolorid\w*|molest\w*|resentid\w*|lesion\w*|lastim\w*|danad\w*|\bmal[oa]?\b|\bsentid[oa]\b|\bdol(?:er(?:(?:se)?(?:me|te|le|les|nos)|se|e|as?|an|emos|ia|ias|ian|iamos)?|i(?:o|a|an|as|amos|ste|mos|eron|(?:er|es)[ae](?:s|n|mos)?|endo(?:(?:se)?(?:me|te|le|les|nos)|se)?|d[oa]s?)?|[ea]mos)\b/;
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
  const volverPauta = t => /^\s*(deshacer|deshaz|deshazlo|deshacelo)( (eso|esto|lo ultimo|por favor))*[\s.!]*$/.test(norm(t)) || /\b(vuelv\w*|volver|volvamos|regres\w*) a la pauta\b|\bdeshac\w* (el |los |ese |este )?cambios?\b|\bdeshaz (el |los |ese |este )?cambios?\b|\b(dejalo|dejala|deja|ponlo|vuelve|volver) (todo )?como estaba\b|\bcomo estaba antes\b/.test(norm(t));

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
  // V17-V2: «cambia el primero y el tercero»: se hace un cambio por mensaje; esto dice qué quedó sin hacer, para avisarlo. null si no quedó nada.
  function loQueFalta(texto, pc) {
    const circ = R.circuito(), t = norm(texto), v = t.match(/\b(cambi|reemplaz|sustitu)\w*/), tras = v ? t.slice(v.index) : '', c = tras.search(/\bpor\b/), falta = [];
    const izq = c < 0 ? tras : tras.slice(0, c), der = c < 0 ? '' : tras.slice(c).split(/\by (?=(?:tambien |ademas )?(?:cambia\w* |reemplaza\w* )?(?:el|la|los|las) )/).slice(1).map(x => x.split(/\bpor\b/)[0]).join(' y ');
    const suyo = pc.posicion === 'ultimo' ? circ.length : pc.posicion || circ.indexOf(pc.actual) + 1, lugares = new Set();
    const trozo = (izq + ' , ' + der).replace(/\b(y|e) (uno|dos|tres|cuatro|cinco|seis|[1-9])\b/g, 'y el ejercicio $2').replace(/\b(ejercicio|numero|el) (uno|dos|tres|cuatro|cinco|seis)\b/g, (m, a, w) => 'el ejercicio ' + NUM[w]);
    const x = marcar(trozo); marcas(x.t).forEach(k => { const n = circ.indexOf(x.id(k)) + 1; if (n) lugares.add(n); });
    [...trozo.matchAll(new RegExp('\\b' + POR_LUGAR + '\\b(?! (?:set|dia|round|intento|vez))', 'g'))].forEach(m => lugares.add(m[0] === 'ultimo' ? circ.length : ORD[m[0]]));
    circ.forEach((id, i) => { const w = palabras(idx[id] ? idx[id].nombre : '')[0] || ''; if (w.length > 3 && circ.filter(y => palabras(idx[y] ? idx[y].nombre : '')[0] === w).length === 1 && new RegExp('\\b(?:el|la|los|las) ' + w + '\\b').test(trozo)) lugares.add(i + 1); });   // V17-V3: por la primera palabra del nombre
    lugares.delete(suyo); if (suyo || pc.posicion) [...lugares].sort((a, b) => a - b).forEach(n => falta.push('el ' + n + '.º'));
    const antes = v ? t.slice(0, v.index) : '', luego = (tras.match(/\b(?:y|ademas|tambien|despues|luego) ((?:quiero|dame|hazme|haz|arma\w*|prepara\w*)\b.*)/) || [])[1] || '';
    if (pedido(antes).pide || (luego && pedido(luego).pide)) falta.push('la rutina que pediste');
    return falta.length ? falta : null;
  }
  const info = pc => (pc.foco.length ? 2 : 0) + (pc.nuevo ? 2 : 0) + (pc.posicion !== null || pc.actual ? 1 : 0);
  // Lo que se entiende sin Claude: {tipo:'cambio', pc} | {tipo:'pauta'} | {tipo:'preguntar', t} | null
  // sigue: la persona ya respondió que no es una señal de alarma; el mensaje se lee sin esa parte (V17-F3).
  /* V17-V3: con una pregunta de dolor abierta, el mensaje ENTERO es una de sus salidas: 'sin' (no es con un ejercicio), 'yano' (ya no duele) o 'nose' (no sabe, o que lo deje). */
  function salidaDolor(texto, pend) {
    let x = norm(texto).replace(/[^a-zñ0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(), via = null;
    const ZONA = '(?: (?:la|el|las|los) (?:espalda|rodillas?|hombros?|cuello|cintura|caderas?|tobillos?|munecas?|codos?|piernas?|brazos?|manos?|pies?|cabeza))?';
    const U = [
      ['sin', /^(?:(?:no (?:es|fue|era) |no )?(?:con |por |en |de )?(?:ningun ejercicio|ninguno|un ejercicio|el ejercicio|los ejercicios)(?: en (?:particular|especial|especifico))?|(?:es |me duele )?(?:algo )?(?:en )?general)(?= |$)/],
      ['yano', new RegExp('^(?:ya (?:no (?:me )?(?:duelen?|molestan?)(?: (?:nada|mas))?' + ZONA + '|(?:se )?(?:me )?(?:paso|quito)|estoy bien)|(?:se )?me (?:paso|quito)|(?:eso )?(?:fue|era) (?:de )?ayer' + (pend.n !== null ? '|no (?:me )?duelen?(?: (?:nada|ya|mas))*' + ZONA : '') + ')(?= |$)')],
      ['nose', /^(?:(?:no (?:lo )?se|nose|ni idea|no tengo idea|no (?:me )?(?:acuerdo|recuerdo)|no sabria(?: decir(?:te|lo)?)?)(?: (?:bien|con|en|cual|cuanto|que ejercicio|es|fue|decirte|la verdad))*|olvida(?:lo|la|te)?(?: (?:eso|de eso))?|da (?:lo mismo|igual)|no importa|dejalo(?: asi)?)(?= |$)/]
    ];
    const rango = { sin: 3, yano: 2, nose: 1 };
    for (let k = 0; x && k < 12; k++) {
      const u = U.map(([v, re]) => [v, x.match(re)]).find(y => y[1]);
      if (u) { if (!via || rango[u[0]] > rango[via]) via = u[0]; x = x.slice(u[1][0].length).trim(); continue; }
      const r = x.match(/^(?:no|bueno|mira|ah|eh|em|pero|y|es que|creo que|la verdad|mejor|gracias|es|si|oye)(?= |$)/); if (!r) return null;
      x = x.slice(r[0].length).trim();
    }
    return x ? null : via;
  }
  // PROVISIONAL (26-12; a ver con el profesional): desde este número, sin señal de alarma, la app no cambia nada en Hoy y manda a consultar. Este es el único lugar del corte.
  const CORTE_DOLOR = 5;
  // ¿Alguno de los números del aviso llega al corte? Un decimal sube al entero siguiente, como en M.reglaDolor.
  const llegaAlCorte = en => [en.n, ...(en.mas || []).map(x => x.n)].some(n => typeof n === 'number' && Math.ceil(n) >= CORTE_DOLOR);
  /* Vuelta G1 (26-12): lo que dolió con el corte o más no vuelve ese día. En el momento Hoy no cambia; esto lo miran las rutinas y los reemplazos que se pidan después (perfilHoy).
     El ejercicio sale del registro (toda vía que anota «consultar»); lo demás que nombró la conversación (otros ejercicios y la zona) queda en st.dolio, por día y por perfil, y sobrevive a recargar. */
  const consultados = fechas => [...new Set([...listaDe(KEY_DOL), ...doloresReg].filter(x => x.accion === 'consultar' && x.ejercicio && fechas.includes(x.fecha)).map(x => x.ejercicio).concat(fechas.flatMap(d => ((R.st.dolio || {}).e || {})[d] || [])))];
  function dolioHoy() { const g = R.st.dolio; return [...consultados([R.today()]), ...(g && g.d === R.today() ? M.idsDeZonas(P, g.z) : [])]; }
  // Lo que nombra un mensaje de dolor: los ejercicios de todo el mensaje, estén o no en Hoy («al hacer burpees me duele…»), y las zonas de la parte del dolor. Ni lo otro que pide ni lo que dice que no duele.
  function zonasDichas(texto) {
    const tr = M.tramoDolor(texto), lee = x => M.dolorDicho(P, x, R.circuito(), [...new Set(R.todos())], n => llegaAlCorte({ n })), ej = z => z.startsWith('ejercicio:');
    return [...lee(texto).filter(ej), ...lee(tr ? tr.dolor : texto).filter(z => !ej(z))];
  }
  // Atiende un mensaje de dolor y recuerda la zona, también si la nombró en un mensaje y el número llegó en otro. No dice ni pregunta nada.
  function conZona(texto, atiende) {
    if (!dolorPend()) E.zonaDicha = null;
    const dichas = [...new Set([...(E.zonaDicha || []), ...zonasDichas(texto)])]; E.zonaDicha = dichas.length ? dichas : null;
    const t = atiende(); if (!dolorPend()) E.zonaDicha = null; return t;
  }
  function entender(texto, sigue) {
    { const n = R.circuito().length; if (n > 1) texto = String(texto).replace(/\b(?:pen[uú]ltimo|antepen[uú]ltimo)\b/gi, m => ORD_N[n - (/^ante/i.test(m) ? 2 : 1)] || m); }   // V17-V2
    // V17-A: primero las señales de alarma. V17-F4: con la rutina en pausa, ningún texto la quita (solo el botón, con confirmación).
    const pausa = R.alarma();
    if (!sigue) {   // V17-F3: «claro» para; «duda» pregunta. V17-F4: con la pregunta abierta, el texto se lee primero como respuesta.
      const abierta = dudaPend(), rd = abierta && !pausa ? M.respuestaDuda(texto) : null;
      if (rd) return { tipo: 'respDuda', si: rd === 'si' };
      const na = M.nivelAlarma(texto);
      if (na.nivel === 'claro') return { tipo: 'alarma', cual: na.cual };
      // V17-F5: con la pregunta abierta, negar otra señal («no me duele el pecho») no la suma.
      const niega = abierta && /^\s*no (?:me (?:duele|molesta|siento|mareo|maree)|tengo|estoy|he|hay)\b(?! (?:nada de )?(?:la |el )?(?:fuerza|sensibilidad|alta|bien)\b)/.test(norm(texto)) && !/\b(?:pero|aunque|sino|y)\b/.test(norm(texto));
      if (!pausa && (abierta || na.nivel)) return { tipo: 'duda', cuales: [...new Set([...(abierta ? abierta.cuales : []), ...(niega ? [] : na.cuales)])] };
    }
    if (pausa) return { tipo: 'pausa', pide: M.pideAlta(texto) };
    const a = pedidoCambio(texto), l = limpiar(texto), b = l !== norm(texto).trim() ? pedidoCambio(l) : null;
    const pend = dolorPend(), habla = M.hablaDeDolor(texto);
    const sale = pend ? salidaDolor(texto, pend) : null;   // V17-V3
    if (sale && typeof pend.sug !== 'number') return { tipo: 'salida', via: sale };
    if (sale === 'yano') return { tipo: 'dolor', id: pend.id, n: pend.sug, pc: null, pos: null, pedido: pend.pedido || null };   // «ese 8, ¿es dolor?» — «ya no me duele»: lo era
    if (pend && typeof pend.sug === 'number') {   // V17-F5: respuesta a «¿ese 8 es dolor?»
      const x = norm(texto).replace(/[^a-zñ ]/g, ' ').replace(/\s+/g, ' ').trim();
      if (/^(?:si|sip|sipo|si po|claro|exacto|eso)?(?: ?(?:es|era|si) (?:de )?dolor| ?me duele)?$/.test(x) && x) return { tipo: 'dolor', id: pend.id, n: pend.sug, pc: null, pos: null, pedido: pend.pedido || null };
      if (/^(?:no|nop|nopo|no po|na)?(?: ?(?:no es|no era|no me) (?:dolor|duele)(?: nada)?| es dolor| me duele(?: nada)?)?(?: ?(?:solo |puro )?(?:es |era )?(?:solo |puro )?(?:esfuerzo|cansancio))?$/.test(x) && x) return { tipo: 'noDolor', pedido: pend.pedido || null };
    }
    {
    const n = R.circuito().length, lejos = norm(texto).match(/\b(?:cambia\w*|reemplaza\w*|sustitu\w*)\b(?:(?!\bpor\b).)*?\b(?:el (?:ejercicio |numero )?|ejercicio |numero )(noveno|decimo|undecimo|duodecimo|(?:ante)?penultimo|\d{2})\b(?! ?(?:min|kg|kilo|seg))/);
    if (lejos && !habla) return { tipo: 'preguntar', t: !n ? 'Hoy no hay ejercicios con número, así que no cambié nada.' : 'No cambié nada: ese lugar no existe. Hoy hay ' + n + (n === 1 ? ' ejercicio con número. Se llama' : ' ejercicios con número, del 1 al ' + n + '. Dime cuál') + (n === 1 ? ' “el primero”.' : ', por ejemplo: “cambia el ' + ORD_N[Math.min(2, n)] + '”.') };   // V17-V2
    }
    if (a || b) {
      const pc = b && (!a || info(b) > info(a)) ? b : a;
      const es = !pend && esfuerzoNumero(texto);   // V17-F5: «cambia el primero el segundo me está matando un 8»
      if (es && !habla) return { tipo: 'esDolor', id: es.id, n: es.n, pedido: restoDe(texto, pc, es.id) };
      if (!habla) { const falta = loQueFalta(texto, pc); return falta ? { tipo: 'cambio', pc, falta } : { tipo: 'cambio', pc }; }
      // V17-A: pidió un cambio y además dijo cuánto le duele: desde CORTE_DOLOR manda la regla de dolor (o si no se sabe cuál es el ejercicio).
      // V17-F5: si el mensaje nombra dos ejercicios o más, el dolor es solo del que su propio tramo nombra; si no está claro, se pregunta. Nunca se adivina.
      const q = queDuele(texto), d = leerDolor(texto, null), pos = pc.posicion === 'ultimo' ? R.circuito().length : pc.posicion;
      const meta = pc.actual || (pos ? R.circuito()[pos - 1] : null), n = d.n !== null ? d.n : (t => t ? leerDolor(t.dolor, null).n : null)(M.tramoDolor(texto));
      const nuevo = M.esAvisoNuevo(pend, habla, n);   // con otro número pendiente, ese no se pierde
      if (q.varios) return { tipo: 'dolor', id: q.varios[0], n, pc: null, pos: null, pedido: restoDe(texto, pc, null), mas: q.varios.slice(1), nuevo };
      if (q.nombra > 1) {
        if (!q.id) return { tipo: 'dolor', id: null, n, pc: null, pos: null, pedido: null, preguntar: true, sinCambio: true, nuevo };
        if (q.id !== meta) return { tipo: 'dolor', id: q.id, n, pc: null, pos: null, pedido: restoDe(texto, pc, q.id), nuevo };
      }
      const id = meta || d.id;
      return llegaAlCorte({ n }) || !id ? { tipo: 'dolor', id, n, pc, nuevo } : { tipo: 'cambio', pc, n };
    }
    const pauta = volverPauta(texto) || volverPauta(l);
    if (pauta && !habla) return { tipo: 'pauta' };
    if (pend || habla) {
      const d = leerDolor(texto, pend);
      const otraCosa = !d.id && (M.intencionLocal(norm(texto).replace(/hace \w+ min\w*/g, ' ')).minutos || implLocal(texto).length || /\b(quiero (hacer|trabajar|entrenar)|arma(me|r)?|hazme|dame)\b/.test(norm(texto)));
      const vago = /\b(no se|nose|mucho|harto|poco|algo|bastante|fuerte|leve|ni idea|cualquiera|ninguno)\b/.test(norm(texto));
      if (pend && !habla && (d.leyo || (vago && !otraCosa))) return { tipo: 'dolor', id: d.id, n: d.n, pc: pend.pc, pos: d.pos, pedido: pend.pedido || null, mas: d.id === pend.id ? pend.mas : null };
      // V17-F: el dolor va primero aunque el mensaje traiga además un pedido; el pedido viaja con él y se atiende (o no) después de la regla.
      if (habla) {
        const p = pauta ? 'vuelve a la pauta' : M.separarPedido(texto), i = p && intencion(p);
        const sirve = p && (pauta || i.minutos || i.foco.length || implLocal(p).length || M.sinImplementos(p) || volviCasa(p));
        const q = queDuele(texto), varios = q.nombra > 1 && !q.varios ? [] : ejerciciosEnDolor(texto);   // V17-F3: «me duelen el primero y el segundo, un 7»
        const cada = q.nombra > 1 ? numerosPorEjercicio(texto) : null;   // «el primero un 8 y el segundo un 3»: cada uno con el suyo; el más alto al final, porque su regla manda sobre lo otro que pidió
        if (cada) return { tipo: 'dolor', id: cada[0].id, n: cada[0].n, pc: null, pos: null, pedido: sirve ? p : null, mas: cada.slice(1), nuevo: M.esAvisoNuevo(pend, habla, d.propio) || d.otro };
        if (varios.length > 1) return { tipo: 'dolor', id: varios[0], n: d.n, pc: null, pos: null, pedido: sirve ? p : null, mas: varios.slice(1), nuevo: M.esAvisoNuevo(pend, habla, d.propio) || d.otro };
        // V17-F5: nombra dos o más y duele uno: el que nombra el tramo del dolor, o se pregunta.
        if (q.nombra > 1) return { tipo: 'dolor', id: q.id, n: d.propio, pc: null, pos: null, pedido: sirve ? p : null, preguntar: !q.id, nuevo: M.esAvisoNuevo(pend, habla, d.propio) || d.otro };
        return { tipo: 'dolor', id: d.id, n: d.n, pc: pend && pend.pc, pos: d.pos, pedido: sirve ? p : (pend && pend.pedido) || null, nuevo: M.esAvisoNuevo(pend, habla, d.propio) || d.otro };
      }
    }
    const es = !pend && !habla && esfuerzoNumero(texto);   // V17-F5: «el tercero un 7», «en el primero estoy en 6»
    if (es) return { tipo: 'esDolor', id: es.id, n: es.n, pedido: null, otro: pedido(texto).pide };
    const n = R.circuito().length;
    if (n && n % 2 === 0 && /\b(cambi|reemplaz|sustitu)\w*/.test(l) && /\b(?:el|al)\s+(?:ejercicio\s+)?(?:de\s+al|del|de\s+en|de)\s+medio\b/.test(l))
      return { tipo: 'preguntar', t: 'Hoy el circuito tiene ' + n + ' ejercicios, así que no hay uno al medio. ¿Cuál cambio? Dímelo con el número, por ejemplo: “cambia el ' + ORD_N[n / 2] + ' por uno de piernas”.' };
    return null;
  }

  /* ---------- V17-A: dolor durante un ejercicio y señales de alarma ---------- */
  function dudaPend() { return E.duda && E.duda.d === R.today() ? E.duda : null; }   // V17-F3
  function dolorPend() { return E.dolorPend && E.dolorPend.d === R.today() ? E.dolorPend : null; }
  // Palabras que no identifican un ejercicio: partes del cuerpo, implementos y relleno.
  const GENERICAS = new Set('pecho hombro hombros espalda baja alta pierna piernas rodilla rodillas cadera gluteo gluteos biceps triceps cuadriceps femoral brazo brazos mano manos pie pies talones codos lado lados cuello peso barra mancuerna mancuernas kettlebell banda banco silla polea maquina disco pared suelo cuerda trx mundo mejor atras hacia frente alto bajo'.split(' '));
  // Posición del circuito que dice el texto, exista o no.
  function posicionEn(t, soloFalta) {
    const o = t.match(/\b(primer|primero|segundo|tercer|tercero|cuarto|quinto|sexto|septimo|octavo|ultimo)\b(?! (set|dia|round|intento))/);
    const c = t.match(/\b(?:ejercicio|numero|nro)\s+(?:numero\s+)?([1-9])\b/) || t.match(/\b(?:el|del|al)\s+([1-9])\b(?!\s*(?:de|sobre|\/)\s*(?:10|diez|dolor))/) || (soloFalta && t.match(/^\D*\b([1-9])\b\D*$/));
    const w = t.match(/\b(?:ejercicio|numero)\s+(uno|dos|tres|cuatro|cinco|seis)\b/) || (soloFalta && t.match(/^(?:el |con el )?(uno|dos|tres|cuatro|cinco|seis)$/));
    return o ? (o[1] === 'ultimo' ? R.circuito().length : ORD[o[1]]) : c ? +c[1] : w ? NUM[w[1]] : null;
  }
  // Qué ejercicio de hoy nombra: por su número en el circuito o por una palabra que hoy solo tenga él.
  function ejercicioEnDolor(texto, soloFalta) {
    const circ = R.circuito(), todos = [...new Set(R.todos())];
    for (const t of [norm(texto), limpiar(texto)]) {
      const pos = posicionEn(t, soloFalta);
      if (pos && circ[pos - 1]) return circ[pos - 1];
      const ws = Object.fromEntries(todos.map(id => [id, palabras(idx[id] ? idx[id].nombre : '')])), cuenta = {};
      Object.values(ws).forEach(l => new Set(l).forEach(x => { cuenta[x] = (cuenta[x] || 0) + 1; }));
      let mejor = null, nota = 0;
      todos.forEach(id => {
        const l = ws[id]; if (!l.length) return;
        const n = tiene(t, l) ? 10 + l.length : tiene(t, l.slice(0, 2)) ? 5 : l.some(x => cuenta[x] === 1 && x.length > 3 && !GENERICAS.has(x) && tiene(t, [x])) ? 1 : 0;
        if (n > nota) { mejor = id; nota = n; }
      });
      if (mejor) return mejor;
    }
    return null;
  }
  /* V17-F5: el mensaje con cada ejercicio nombrado cambiado por una marca: «xej0», «xej1»… (los de Hoy) y «xejx» (uno que hoy no está, un lugar que
     no existe o un nombre que comparten varios). Así se ve qué ejercicio está pegado al dolor. */
  const POR_LUGAR = '(?:primer|primero|segundo|tercer|tercero|cuarto|quinto|sexto|septimo|octavo|ultimo)', XEJ = 'xej(?:\\d+|x)';
  const COMUNES = new Set('paso marcha step golpe golpes ritmo giro avance cuesta llevar levantarse empuje torsion inclinacion extension salto saltos saltar subida subidas bajada cruce cierre pase patada pica rodillas talones intervalos ondas circulos liberacion separacion rotacion postura halo gato'.split(' '));
  function marcar(texto) {
    const circ = R.circuito(), todos = [...new Set(R.todos())], marca = id => ' xej' + (id ? todos.indexOf(id) : 'x') + ' ';
    let t = ' ' + norm(texto).replace(/[¿?¡!"“”«»()]/g, ' ').replace(/[,.;:](?!\d)/g, ' , ').replace(/\s+/g, ' ') + ' ';
    t = t.replace(new RegExp('\\b(?:el )?' + POR_LUGAR + ' (?:no|esta bien)(?= (?:,|un|y|$))|\\bno me duele (?:con )?el ' + POR_LUGAR + '\\b', 'g'), ' ');
    const lugar = n => { const id = circ[n - 1]; return marca(id && todos.includes(id) ? id : null); };
    const prep = a => a === 'del' ? ' de' : a === 'al' ? ' a' : '';
    t = t.replace(new RegExp('\\b(el|del|al) (?:ejercicio )?(' + POR_LUGAR + ')\\b(?: ejercicio)?(?! (?:set|dia|round|intento))', 'g'), (m, a, o) => prep(a) + lugar(o === 'ultimo' ? circ.length : ORD[o]))
      .replace(/\b(?:(el|del|al) )?(?:ejercicio|numero|nro) (?:numero )?([1-9])\b/g, (m, a, n) => prep(a) + lugar(+n)).replace(/\b(el|del|al) ([1-9])\b(?! ?(?:de|sobre|\/) ?(?:10|diez|dolor)|[.\d])/g, (m, a, n) => +n <= circ.length ? prep(a) + lugar(+n) : m);
    // Por nombre: desde la palabra que lo identifica, junto a las demás palabras de ese nombre.
    const ws = todos.map(id => palabras(idx[id] ? idx[id].nombre : '')), cuenta = {}; ws.forEach(l => new Set(l).forEach(x => { cuenta[x] = (cuenta[x] || 0) + 1; }));
    const cabezas = new Set(P.EJERCICIOS.map(e => palabras(e.nombre)[0]).filter(w => w.length > 3 && !GENERICAS.has(w) && !COMUNES.has(w)));
    const ps = t.trim().split(' '), sing = w => w.replace(/s$/, ''), out = [];
    for (let k = 0; k < ps.length; k++) {
      const w = ps[k]; if (/^xej/.test(w)) { out.push(w); continue; }
      let de = ws.findIndex(l => l.some(x => x.length > 3 && cuenta[x] === 1 && !GENERICAS.has(x) && !COMUNES.has(x) && x === w));
      if (de < 0 && cabezas.has(w)) {   // cabeza compartida («press»): el que calce con la palabra siguiente, si es uno solo
        const sig = ps.slice(k + 1, k + 4).filter(x => !VACIAS.has(x))[0], c = ws.map((l, n) => n).filter(n => ws[n].includes(w)), cc = c.filter(n => ws[n].includes(sig));
        de = c.length === 1 ? c[0] : cc.length === 1 ? cc[0] : -2;
      } else if (de < 0 && [...cabezas].some(x => sing(x) === sing(w) && w.length > 4)) de = ws.findIndex(l => sing(l[0]) === sing(w)) >= 0 && ws.filter(l => sing(l[0]) === sing(w)).length === 1 ? ws.findIndex(l => sing(l[0]) === sing(w)) : -2;
      if (de === -1) { out.push(w); continue; }
      const l = de >= 0 ? ws[de] : [].concat(...P.EJERCICIOS.map(e => palabras(e.nombre)).filter(x => sing(x[0]) === sing(w)));
      while (out.length && l.includes(out[out.length - 1])) out.pop();
      let art = ''; if (/^(?:el|la|los|las|del|al)$/.test(out[out.length - 1] || '')) art = prep(out.pop()).trim(); if (art) out.push(art);
      let f = k; for (let m = k + 1; m < ps.length && m < k + 8; m++) { if (l.includes(ps[m])) f = m; else if (!VACIAS.has(ps[m]) || (ps[m] === 'y' && !l.includes(ps[m + 1]))) break; }
      k = f; out.push(de >= 0 ? 'xej' + de : 'xejx');
    }
    // El ejercicio nuevo que pide («por flexiones») no es uno que duela.
    return { t: ' ' + out.join(' ').replace(/\bpor xejx\b/g, 'por otro').replace(/\s+/g, ' ') + ' ', id: m => { const k = m.replace('xej', ''); return k === 'x' ? null : todos[+k]; } };
  }
  const marcas = t => [...new Set(t.match(new RegExp('\\b' + XEJ + '\\b', 'g')) || [])];
  /* Cuál duele: {nombra: cuántos ejercicios distintos, id: el que nombra el tramo del dolor o null, varios: [ids] si dice que duelen dos o más}. */
  function queDuele(texto) {
    const x = [marcar(texto), marcar(limpiar(texto))].reduce((a, b) => marcas(b.t).length > marcas(a.t).length ? b : a), t = x.t, ms = marcas(t);
    const DOL = '(?:duele[ns]?|dolio|dolieron|dolia|molesta[n]?|molesto|molestias?|dolor(?:es)?|adolorid[oa]|arde[n]?|puntadas?|punzadas?|pinchazos?|tiron(?:es)?|pincha|tira)', N = '(?:\\d+(?:[.,]\\d+)?|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)';
    const re = (a, f) => new RegExp(a, f || 'g');
    if (re(DOL + ' (?:con |en )?' + XEJ + ' (?:, )?(?:y|e|,) (?:con |en |tambien )?' + XEJ + '\\b(?! (?:me |esta|se |lo ))', '').test(t) || re(XEJ + ' y ' + XEJ + ' (?:me |ya |tambien )*(?:duelen|molestan)', '').test(t)) {
      const m = re('(?:' + DOL + ' (?:con |en )?)?' + XEJ + '(?: (?:, )?(?:y|e|,) (?:con |en |tambien )?' + XEJ + ')+').exec(t), v = m ? marcas(m[0]) : [];
      if (v.length > 1 && v.every(k => x.id(k))) return { nombra: ms.length, id: null, varios: v.map(x.id) };
    }
    const liga = new Set(), objeto = new Set();
    // «me duele el segundo», «dolor 8 en el segundo», «me duele la rodilla con el segundo».
    for (const m of t.matchAll(re('\\b' + DOL + ' (?:(?:mucho|harto|un poco|bastante|algo) )*(?:' + '(?:(?:un|de|como|es|nivel|fuerte|mucho|harto|ahora|' + N + ') )*(?:(?:en |de )?(?:el|la|los|las|mi) (?!xej)\\w+ (?:izquierd[oa] |derech[oa] )?)?(?:(?:un|de|como|' + N + ') )*(?:con|en|haciendo|al hacer|cuando hago) )?(' + XEJ + ')\\b'))) { liga.add(m[1]); objeto.add(m.index); }
    // «con el segundo siento dolor».
    const MEDIO = '(?:(?:ya|si|me|se|siento|sentia|senti|tengo|tuve|da|dan|dio|dando|un|una|mucho|mucha|harto|harta|como|es|que|hay|esta|estoy|nivel|tambien|ahora|algo|de|poco|empezo|a) )*';
    for (const m of t.matchAll(re('\\b(?:con|en|haciendo|hacer) (' + XEJ + ') (?:, )?' + MEDIO + '(?=(' + DOL + ')\\b)'))) liga.add(m[1]);
    // «el segundo me duele», «el remo me tiene con dolor». No si es el que se cambia («cambia el primero me duele…»), salvo «cambia el primero que me duele».
    for (const m of t.matchAll(re('(\\S*) (' + XEJ + ') ((?:(?:ya|si|me|se|esta|estan|tiene|dejo|deja|da|dan|dio|con|un|una|mucho|harto|hace|hizo|causa|que|tambien|ahora|de|algo|poco|empezo|a|es) )*)(?=(' + DOL + ')\\b)'))) {
      const fin = m.index + m[0].length, cambia = /^(?:cambi|reemplaz|sustitu|saca|quita)/.test(m[1]);
      if (objeto.has(fin) || /^(?:por|de|del|con|en|a|haciendo|hacer|hice|hago|termine)$/.test(m[1]) || (cambia && !/^que /.test(m[3]))) continue;
      liga.add(m[2]);
    }
    // Otro ejercicio que trae su propio número: no se sabe qué quiso decir.
    const otroNum = [...t.matchAll(re('(' + XEJ + ') (?:, )?(?:un|en|como un) ' + N + '\\b(?! ?(?:min|hora|kg|kilo|serie|ronda|rep|x))'))].some(m => !liga.has(m[1]));
    return { nombra: ms.length, id: liga.size === 1 && !otroNum ? x.id([...liga][0]) : null, varios: null };
  }
  // Un ejercicio de Hoy con un número del 0 al 10 y sin palabra de dolor: {id, n} o null. «El segundo me está matando», sin número, es esfuerzo.
  function esfuerzoNumero(texto) {
    const n = M.numeroDolor(texto, { circuito: R.circuito().length }); if (n === null) return null;
    const x = marcar(texto), m = new RegExp('\\b(' + XEJ + ') (?:, )?(?:(?!xej|cambi|reemplaz|por\\b|con\\b|puse|pon|use\\b|uso\\b|hice|hago|llevo|levant|cargo|cargu|voy|quede|serie|ronda|vuelta|falta|quedan|repet|peso|dame|quiero|sub|baj|descans|dura|minuto)\\w+ ){0,5}?(?:un|en|en un|como un|a un|nivel) (?:un )?(?:\\d+(?:[.,]\\d+)?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|cero)\\b(?! ?(?:y|min|hora|kg|kilo|serie|ronda|rep|seg|x|vuelta|veces|dia))').exec(x.t);
    // Sin «un» en medio: «el segundo 8/10», «8 de 10 en el segundo», «un 8 en el segundo». No si cuenta series, repeticiones o peso.
    const m2 = m || /\b(?:hice|hago|hacer|llevo|voy|logre|alcance|sali\w*|complet\w*|series?|rondas?|rep\w*|vueltas?|veces|kilos?|kg|peso|min\w*|seg|segundos)\b/.test(x.t) ? null : new RegExp('\\b(' + XEJ + ') (?:, )?\\d+(?:[.,]\\d+)? ?(?:/|de|sobre) ?(?:10|diez)\\b|(?:\\bun \\d+(?:[.,]\\d+)?|\\b\\d+(?:[.,]\\d+)? ?(?:/|de|sobre) ?(?:10|diez)) (?:en|con) (' + XEJ + ')\\b').exec(x.t);
    const id = m ? x.id(m[1]) : m2 && x.id(m2[1] || m2[2]);
    return id ? { id, n } : null;
  }
  // El cambio que venía junto con el dolor, sin la parte que duele, para hacerlo después.
  function restoDe(texto, pc, duele) {
    const tr = M.tramoDolor(texto), y = tr && tr.resto && pedidoCambio(tr.resto), x = y && marcar(tr.resto);
    if (y && y.posicion === pc.posicion && y.actual === pc.actual && !marcas(x.t).some(k => k === 'xejx' || (duele && x.id(k) === duele))) return tr.resto;
    const que = pc.posicion === 'ultimo' ? 'ultimo' : pc.posicion ? ORD_N[pc.posicion] : pc.actual ? norm(idx[pc.actual].nombre) : null; if (!que) return null;
    const der = (norm(texto).match(/\bpor (.*)/) || ['', ''])[1].split(/[,;.:]|\b(?:y|con|me|en|que|siento|tengo|porque|ya|es|el|la)\b/)[0], foco = M.intencionLocal(der).foco;
    return 'cambia el ' + que + (foco.length ? ' por uno de ' + foco.map(f => f.replace('_', ' ')).join(' y ') : '') + (pc.zonas && pc.zonas.length ? ' que no cargue el hombro' : '');
  }
  // V17-F3: todos los que nombra por su lugar («el primero y el segundo»), salvo el que dice que no («el tercero no»).
  function ejerciciosEnDolor(texto) {
    const O = '(?:primer|primero|segundo|tercer|tercero|cuarto|quinto|sexto|septimo|octavo|ultimo)', tr = M.tramoDolor(texto);
    const t = norm(tr ? tr.dolor : texto).replace(new RegExp('\\b(?:el )?' + O + ' no\\b|\\bno (?:me duele )?(?:con )?el ' + O + '\\b', 'g'), ' '), circ = R.circuito();
    return [...new Set([...t.matchAll(new RegExp('\\b(?:el|al|del) (' + O + ')\\b(?! (?:set|dia|round|intento))', 'g'))].map(m => circ[(m[1] === 'ultimo' ? circ.length : ORD[m[1]]) - 1]).filter(Boolean))];
  }
  // [{id, n}] de menor a mayor si cada ejercicio nombrado trae su propio número; si no, null.
  function numerosPorEjercicio(texto) {
    const O = '(?:primer|primero|segundo|tercer|tercero|cuarto|quinto|sexto|septimo|octavo|ultimo)', circ = R.circuito(), v = {};
    const ps = norm(texto).split(new RegExp('\\b(?=(?:el|al|del) ' + O + '\\b(?! (?:set|dia|round|intento)))')).slice(1);
    const ok = ps.every(x => { const o = x.match(new RegExp(O))[0], id = circ[(o === 'ultimo' ? circ.length : ORD[o]) - 1], n = M.numeroDolor('me duele ' + x, { circuito: circ.length }); if (id && n !== null) v[id] = Math.max(n, v[id] ?? 0); return id && n !== null; });
    const l = Object.keys(v).map(id => ({ id, n: v[id] })).sort((a, b) => a.n - b.n); return ok && l.length > 1 ? l : null;
  }
  // Lo que dice el texto más lo que ya se sabía de la pregunta pendiente. leyo: este texto aportó algo.
  function leerDolor(texto, pend) {
    const falta = pend && pend.n !== null && !pend.id, id = ejercicioEnDolor(texto, falta);
    const n = falta && !M.hablaDeDolor(texto) ? null : M.numeroDolor(texto, { circuito: R.circuito().length, suelto: !!pend });
    // V17-F: nombró una posición que hoy no existe («el tercero», con 2 en el circuito).
    const largo = R.circuito().length, dicha = id || !largo ? null : posicionEn(norm(texto), falta) || posicionEn(limpiar(texto), falta), pos = dicha > largo ? dicha : null;
    if (!pend) return { id, n, pos, propio: n, otro: false, leyo: !!id || n !== null };
    const nada = pend.n === null && /\b(nada|ya no( me)? duele|no me duele|ninguno)\b/.test(norm(texto));
    const otro = id && pend.id && id !== pend.id;
    return { id: id || pend.id, n: n !== null ? n : nada ? 0 : otro ? null : pend.n, pos, propio: n, otro: !!otro, leyo: !!id || n !== null || nada || pos !== null };
  }
  // Aplica la regla validada (M.reglaDolor). Pregunta lo que falte; nunca deriva una molestia.
  let trasDolor = null;   // V17-F: lo otro que pidió en el mismo mensaje, cuando el dolor (0 a 5) permite seguir
  function hacerDolor(en) {
    // V17-V2: el aviso anterior quedó a medias y llega otro: no se olvida. Si el nuevo viene completo se atiende y se vuelve a preguntar por el anterior; si no, quedan como uno, con el número más alto.
    const previo = en.nuevo ? dolorPend() : null;
    if (previo && en.id && M.reglaDolor(en.n)) { const alto = llegaAlCorte({ n: en.n }); E.dolorPend = null; const t = hacerDolor(Object.assign({}, en, { nuevo: false, pedido: alto ? en.pedido || previo.pedido || previo.pc : null })); E.dolorPend = previo; if (alto) guardarParaDespues(null); else if (en.pedido) guardarParaDespues(en.pedido); return t + ' ' + repetirDolor(); }
    if (previo && !en.id && previo.n !== null && en.n !== null) en = Object.assign({}, en, { n: Math.max(previo.n, en.n), preguntar: true });
    const ped = en.pedido || null, hayN = R.circuito().length, corto = en.pos ? 'Hoy el circuito tiene ' + hayN + (hayN === 1 ? ' ejercicio' : ' ejercicios') + '. ' : ''; trasDolor = null;
    const pend = dolorPend(), n = en.n, id = en.id, e = id ? idx[id] : null, nom = e ? (en.mas ? yLista([id, ...en.mas].map(x => idx[x] ? idx[x].nombre : x)) : e.nombre) : null, regla = M.reglaDolor(n);
    const suelto = ' El cambio que habías pedido no lo hice';   // V18-3d: contestó por otro ejercicio, o ya no lo quiere
    const ask = t => {   // V17-V3: a la segunda respuesta que no se entiende, se apunta a los botones
      if (pend && !en.nuevo && pend.n === E.dolorPend.n && pend.id === E.dolorPend.id) E.dolorPend.rep = (pend.rep || 0) + 1;
      if (E.dolorPend.rep > 1) t += TOCA; E.ui.push({ who: 'a', t, dolor: true }); return t;
    };
    const cab = regla ? 'Dolor ' + String(n).replace('.', ',') + ' de 10: ' : '';
    if (!regla) {
      E.dolorPend = { d: R.today(), id, n: null, preg: 0, pc: en.pc || null, pedido: ped, mas: en.mas || null };
      return ask('Alto un momento. ' + corto + (id || !R.todos().length ? '¿Cuánto te duele' + (nom ? ' con ' + nom : '') + ', del 0 al 10? 0 es nada y 10 es lo peor que imaginas.'
        : '¿Con qué ejercicio de hoy te duele y cuánto, del 0 al 10? Por ejemplo: “el segundo, un 4”.') + (ped ? ' Después vemos lo que pediste.' : en.suelta ? suelto + ': en Hoy no cambié nada.' : ''));
    }
    if (llegaAlCorte({ n })) {   // desde el corte: el mensaje sale de inmediato, no se pregunta con cuál fue y Hoy no se toca. Texto provisional
      const habia = ped || en.pc || en.suelta || en.sinCambio || (pend && (pend.pedido || pend.pc));
      E.dolorPend = null; ultimo = null; guardarDolor({ ejercicio: id || null, n, accion: 'consultar', cambio: null });
      const t = cab.replace(': ', (nom ? ' con ' + nom : '') + '. ') + 'Si te duele, detente y consulta la nueva rutina con tu profesional. Quedó anotado.' + (habia ? ' No hice lo otro que pediste: primero esto. Si quieres seguir con otra cosa, pídemela de nuevo.' : '');
      E.ui.push({ who: 'a', t }); return t;
    }
    const permite = regla.accion === 'seguir' || regla.accion === 'reducir';
    if (!id && n > 0 && R.todos().length && (en.preguntar || en.pos || (!(pend && pend.preg) && !(ped && permite)))) {
      E.dolorPend = { d: R.today(), id: null, n, preg: 1, pc: en.pc || null, pedido: ped };
      return ask(cab + ({ detener: 'detente ahora con ese ejercicio. ', cambiar: 'ese ejercicio se cambia. ' }[regla.accion] || '') + corto + '¿Con cuál te pasó? Dime su número en el circuito o su nombre.' + (en.sinCambio ? ' No cambié nada: el cambio que pediste, dímelo de nuevo después.' : ped && permite ? ' Después vemos lo que pediste.' : ''));
    }
    E.dolorPend = null; ultimo = null;
    let t, hizo = null;
    const con = nom ? ' con ' + nom : '';
    if (regla.accion === 'seguir') t = cab + 'puedes seguir' + con + '. Si sube a 3 o más, me avisas.';
    else if (regla.accion === 'reducir') t = cab + 'baja la exigencia' + (nom ? ' en ' + nom : '') + '. Elige una: menos carga, menos recorrido o una serie menos. En Hoy no cambié nada. Si sube a ' + CORTE_DOLOR + ' o más, detente y consulta con tu profesional.';
    else if (!id && en.sinEj) t = cab + 'detente ahora con lo que te duela. Como no es con un ejercicio, en Hoy no cambié nada.';   // V17-V3
    else if (!id) t = cab + (regla.accion === 'cambiar' ? 'deja ese ejercicio y pasa al que sigue.' : 'detente ahora con ese ejercicio.') + ' Como no sé cuál es, en Hoy no cambié nada.';
    else if (regla.accion === 'cambiar') {
      const pos = R.circuito().indexOf(id) + 1, pc = en.pc || {}, z = zonasDelDia([]);
      R.sacar([id]);
      const prueba = x => M.reemplazar(P, perfilHoy(), E.confirmados, hoyActual(), Object.assign({ posicion: pos, zonas: z, porDolor: true }, x));
      const g = pos ? M.regresion(P, perfilHoy(), E.confirmados, id, { porDolor: true, excluir: R.todos() }) : null;
      let r = null, esReg = false;
      if (pos && ((pc.foco && pc.foco.length) || pc.nuevo)) r = prueba({ foco: pc.foco, nuevo: pc.nuevo, zonas: [...z, ...(pc.zonas || [])] });
      if (g && !(r && r.ok)) { r = prueba({ nuevo: g.id }); esReg = r.ok; }
      if (pos && !(r && r.ok)) r = prueba({ zonas: [...new Set([...z, ...(en.zonas || [])])] });
      if (r && r.ok) {
        hizo = r.a; aplicarCambio(r, z);
        t = cab + 'cambio de ejercicio. El ' + r.pos + '.º del circuito: ' + nom + ' → ' + (esReg ? nomReg(g) : idx[r.a].nombre) + ' (' + ultimo.dos + ').' + (esReg ? ' Es una versión más suave (propuesta, por validar).' : '') + ' ' + nom + ' queda fuera por hoy.';
      } else t = cab + 'ese ejercicio no sigue hoy. ' + (pos ? 'No tengo un cambio que calce con lo que tienes' : 'No es del circuito, así que no tengo un cambio para él') + ': saqué ' + nom + ' de Hoy. Sigue con lo demás.';
    } else {
      const todo = P.DETENER === 'sesion', ids = todo ? R.todos() : [id];
      R.sacar(ids);
      t = cab + 'detente ahora' + con + '. ' + (todo ? 'Por hoy la sesión termina aquí.' : 'Lo saqué de Hoy. El resto de la sesión sigue igual.');
    }
    if (id && !permite) sincronizarFuera();   // V17-F: lo que salió no cuenta como hecho, tampoco si venía de un cambio
    guardarDolor({ ejercicio: id || null, n, accion: regla.accion, cambio: hizo });
    t += ' Quedó anotado.';
    if (ped && !permite) t += ' No hice lo otro que pediste: primero esto. Si quieres seguir con otra cosa, pídemela de nuevo.';
    else if (ped && procesando && !esCambio(ped)) t += ' Lo otro que pediste, dímelo en la pestaña IArnold.';   // el micrófono de Hoy no arma rutinas (V07)
    else if (ped) trasDolor = ped;
    else if (en.suelta) t += permite ? suelto + ': en Hoy no cambié nada. Si lo quieres, pídemelo de nuevo.' : ' No hice lo otro que pediste: primero esto. Si quieres seguir con otra cosa, pídemela de nuevo.';
    E.ui.push({ who: 'a', t, hoy: regla.accion === 'cambiar' || regla.accion === 'detener' });
    return t;
  }
  // V17-F5: ejercicio y número, sin decir que duele: se pregunta en vez de perderlo.
  function hacerEsDolor(en) {
    const v = String(en.n).replace('.', ',');
    E.dolorPend = { d: R.today(), id: en.id, n: null, sug: en.n, preg: 0, pc: null, pedido: en.pedido || null, mas: null };
    const t = 'Alto un momento. Ese ' + v + ' con ' + idx[en.id].nombre + ', ¿es dolor? Si es dolor de otro número, dímelo del 0 al 10.' + (en.pedido ? ' Después vemos lo que pediste.' : en.otro ? ' No cambié nada: lo otro que pediste, dímelo de nuevo después.' : '');
    E.ui.push({ who: 'a', t, esDolor: true, dolor: true }); return t;
  }
  function hacerNoDolor(en) {
    E.dolorPend = null; trasDolor = en.pedido || null; const t = 'Entendido: es esfuerzo, no dolor. ' + (en.pedido ? 'Vamos con lo que pediste.' : 'No cambié nada en Hoy.');
    E.ui.push({ who: 'a', t }); return t;
  }
  const esCambio = t => { const x = entender(t, true); return !!x && x.tipo === 'cambio'; };
  // V17-F3: el mismo número para varios ejercicios: la regla se aplica a cada uno, y lo otro que pidió va al final.
  function hacerDolores(en) {
    if (!en.mas || !en.mas.length || !M.reglaDolor(en.n)) return hacerDolor(en);
    const xs = [{ id: en.id, n: en.n }, ...en.mas.map(x => typeof x === 'string' ? { id: x, n: en.n } : x)];
    // Si quedó una pregunta de antes y este mensaje no la contesta, se vuelve a hacer al final, una sola vez.
    const abierta = dolorPend(), alto = llegaAlCorte({ mas: xs }), otro = en.pedido || (alto && abierta && (abierta.pedido || abierta.pc)) || null;
    let previo = en.nuevo ? abierta : null;
    if (previo) { E.dolorPend = null; if (previo.id && [previo.id, ...(previo.mas || []).map(x => x.id || x)].every(id => xs.some(x => x.id === id))) previo = null; }
    const t = xs.map((x, i) => hacerDolor(Object.assign({}, en, x, { mas: null, nuevo: false, pedido: (!previo || alto) && i === xs.length - 1 ? otro : null }))).join(' ');
    if (!previo) return t;
    E.dolorPend = previo; if (alto) guardarParaDespues(null); else if (en.pedido) guardarParaDespues(en.pedido); return t + ' ' + repetirDolor();
  }
  const TOCA = ' Toca una de las opciones.';
  // V17-V3: las salidas de una pregunta de dolor. Anotan lo que se alcanzó a decir y cierran la pregunta. Con número, manda la regla de dolor de siempre.
  function hacerSalida(en) {
    const p = E.dolorPend, g = M.reglaDolor(p.n), nom = p.id && idx[p.id] ? idx[p.id].nombre : '';
    if (g && en.via !== 'yano') return hacerDolor({ id: p.id, n: p.n, pc: null, pos: null, pedido: p.pedido || null, sinEj: en.via === 'sin' });
    E.dolorPend = null; ultimo = null; trasDolor = null;
    [p.id || null, ...(p.mas || []).map(x => x.id || x)].forEach(id => guardarDolor({ ejercicio: id, n: g ? p.n : null, accion: g ? (llegaAlCorte({ n: p.n }) ? 'consultar' : g.accion) : null, cambio: null, sinEjercicio: !id }));
    const t = (en.via === 'yano' ? (g ? 'Dolor ' + String(p.n).replace('.', ',') + ' de 10, y ya no te duele.' : 'Bien: ya no te duele' + (nom ? ' con ' + nom : '') + '.') + (g && p.n > 5 ? ' Igual, hoy no sigas con el ejercicio que te dolió: sáltalo y sigue con otro.' : ' Si vuelve, para con lo que te duela y dímelo.')
      : (nom ? 'Te duele con ' + nom + ' y no sabes cuánto.' : en.via === 'sin' ? 'Te duele, pero no con un ejercicio.' : 'Te duele y no sabes con cuál.') + ' Si sigue o aumenta, para con lo que te duela y dímelo con un número del 0 al 10.')
      + ' En Hoy no cambié nada. Quedó anotado.' + (p.pedido ? ' No hice lo otro que pediste: si lo quieres, pídemelo de nuevo.' : '');
    E.ui.push({ who: 'a', t }); return t;
  }
  const guardarParaDespues = t => { E.dolorPend.pedido = t; E.dolorPend.pc = null; };
  // V17-V2: una pregunta de dolor abierta no se cae porque llegue otro mensaje: se repite y lo otro espera.
  function preguntaDolor() {
    const p = E.dolorPend, nom = p.id && idx[p.id] ? idx[p.id].nombre : '', v = x => String(x).replace('.', ',');
    return typeof p.sug === 'number' ? 'ese ' + v(p.sug) + ' con ' + nom + ', ¿es dolor?' : p.n !== null ? '¿con cuál ejercicio te duele? Me dijiste ' + v(p.n) + ' de 10. Dime su número en Hoy o su nombre.' + (p.n >= 6 ? ' Mientras tanto, no lo sigas haciendo.' : '')
      : p.id || !R.todos().length ? '¿cuánto te duele' + (nom ? ' con ' + nom : '') + ', del 0 al 10?' : '¿con qué ejercicio de hoy te duele y cuánto, del 0 al 10?';
  }
  function repetirDolor(texto) {
    const pide = !!texto && (hayPedido(texto) || (x => !!x && ['cambio', 'pauta', 'preguntar'].includes(x.tipo))(entender(texto, true))); if (pide) guardarParaDespues(texto);
    const t = 'Antes de eso: ' + preguntaDolor() + (pide ? ' No hice lo otro que pediste: primero respóndeme esto.' : '') + ((E.dolorPend.rep = (E.dolorPend.rep || 0) + 1) > 1 ? TOCA : '');
    E.ui.push({ who: 'a', t, dolor: true, esDolor: typeof E.dolorPend.sug === 'number' }); return t;
  }
  // La pregunta quedó a medias y manda una señal de alarma: el número que alcanzó a decir igual se anota.
  function soltarDolor() {
    const p = E.dolorPend; E.dolorPend = null;
    if (p) guardarDolor({ ejercicio: p.id, n: p.n, accion: p.n === null ? null : M.reglaDolor(p.n).accion, cambio: null, sinEjercicio: !p.id });   // V17-F: también si nunca dijo el número
  }
  // Señal de alarma: texto sobrio, sin personaje. No arma ni sigue la rutina por hoy.
  const SENAL = { pecho: 'El dolor de pecho', mareo: 'Un desmayo o un mareo', fuerza: 'El hormigueo o la pérdida de fuerza', articulacion: 'Una articulación hinchada o bloqueada', lesion: 'Una lesión sin alta', modelo: 'Lo que me cuentas' };
  // V17-F3: la pregunta cuando hay un indicio y no está claro. Mientras esté abierta no se arma ni se cambia nada.
  const SENAL_Q = { pecho: 'dolor o presión en el pecho', mareo: 'mareo o ganas de desmayarte', fuerza: 'hormigueo o pérdida de fuerza', articulacion: 'una articulación hinchada o trabada', lesion: 'una lesión que todavía no tiene el alta' };
  const preguntaDuda = cs => { const q = cs.map(c => SENAL_Q[c]).filter(Boolean); return '¿Me estás diciendo que ahora tienes ' + (q.length > 2 ? 'alguna de estas señales: ' + q.slice(0, -1).join('; ') + '; o ' + q[q.length - 1] : q.join(', o ')) + '?'; };
  const hayPedido = t => { const p = pedido(t); return p.pide || !!p.otroDia || p.suelto.length > 0 || implLocal(t).length > 0 || !!M.sinImplementos(t) || volviCasa(t) || volverPauta(t) || prohibidosEn(t).length > 0; };
  function hacerDuda(en, texto) {
    const d = dudaPend();
    if (d) {   // V17-F4: solo otro pedido de rutina o de cambio reemplaza el que estaba guardado; un dolor con número se le suma
      const x = entender(texto, true); d.cuales = en.cuales; d.n = (d.n || 0) + 1;
      if (pedido(texto).pide || pedido(texto).otroDia || (x && (x.tipo === 'cambio' || x.tipo === 'pauta'))) d.texto = texto;
      else if (x && x.tipo === 'dolor' && x.id && x.n !== null) d.texto = texto + ', ' + d.texto;
    } else E.duda = { d: R.today(), cuales: en.cuales, texto };
    const t = (!d ? 'Antes de seguir necesito saber una cosa. ' : d.n === 1 ? 'Antes de seguir necesito esa respuesta. ' : 'No te entendí la respuesta. Toca uno de los dos botones: “Sí” o “No, sigue”. ') + preguntaDuda(en.cuales);
    E.ui.push({ who: 'a', t, duda: true }); return t;
  }
  async function resolverDuda(si, dicho) {
    const d = dudaPend(); if (!d || ocupado) return;
    E.duda = null; E.ui.push({ who: 'u', t: dicho || (si ? 'Sí.' : 'No, sigue.') });
    if (R.alarma()) { recordarAlarma(); render(); return; }
    if (si) {
      const t = hacerAlarma(d.cuales.length > 1 ? 'modelo' : d.cuales[0], d.texto);
      if (sample && !sinClaude) E.chat.push({ role: 'user', content: d.texto }, { role: 'assistant', content: t }); decir(t); render(); return;
    }
    await enviar(d.texto, true, true);
  }
  function hacerAlarma(cual, texto) {
    const x = texto ? entender(texto, true) : null, pidio = !!texto && (pedido(texto).pide || (!!x && x.tipo === 'cambio') || /\b(?:quiero|dame|hazme|haz|arma\w*|prepara\w*) (?:otra|una|la|mi) (?:rutina|sesion)\b/.test(norm(texto)));   // V17-F3b
    const p = dolorPend(), grave = n => { const g = M.reglaDolor(n); return g && (g.accion === 'cambiar' || g.accion === 'detener') ? g : null; }; if (p && x && x.tipo === 'dolor' && x.id && grave(x.n) && (p.id ? p.id === x.id && !p.mas : p.n === x.n)) E.dolorPend = null;   // este mensaje contesta esa pregunta: se anota una vez, abajo
    soltarDolor(); E.pendientes = null; E.rearmar = null; E.duda = null; R.ponerAlarma(cual);
    // Con 6 o más, el dolor que venía en el mismo mensaje se anota y ese ejercicio sale por hoy: así no vuelve al quitar la pausa. Con menos no se anota: el número describe la señal.
    if (x && x.tipo === 'dolor' && x.id) [{ id: x.id, n: x.n }, ...(x.mas || []).map(y => typeof y === 'string' ? { id: y, n: x.n } : y)].forEach(y => {
      const g = grave(y.n); if (!g) return;
      R.sacar([y.id]); sincronizarFuera();
      guardarDolor({ ejercicio: y.id, n: y.n, accion: g.accion, cambio: null });
    });
    const t = 'Para ahora y no sigas con la rutina. ' + (SENAL[cual] || SENAL.modelo) + ' es algo que tiene que ver un profesional antes de que vuelvas a entrenar: consulta a tu kinesiólogo o a un médico. Si es intenso, empeora o no se pasa, llama a urgencias.' + (pidio ? ' Lo que pediste no lo hago ahora.' : '');
    E.ui.push({ who: 'a', t, alta: true }); return t;
  }
  function recordarAlarma(en) {
    const t = (en && en.pide ? 'Entendido, pero la pausa no se quita con un mensaje: falta que toques el botón y lo confirmes. ' : '') + 'La rutina está en pausa por hoy: antes de seguir tiene que verte un profesional. Si ya te vio, toca “Ya lo consulté” en la pestaña IArnold. Si te entendí mal, toca “Fue un malentendido”.';
    E.ui.push({ who: 'a', t, alta: true }); return t;
  }
  // V17-F4: primer toque: pide confirmar. El segundo no vale si llega pegado al primero (doble toque).
  let tAlta = 0;
  function pedirAlta(dicho) {
    if (ocupado || !R.alarma()) return;
    tAlta = Date.now(); E.ui.push({ who: 'u', t: dicho + '.' });
    E.ui.push({ who: 'a', confAlta: true, t: /malentendido/i.test(dicho) ? '¿Confirmas que te entendí mal y que ahora no tienes ninguna de estas señales: dolor de pecho, mareo, hormigueo o pérdida de fuerza, una articulación hinchada o trabada, o una lesión sin alta?' : '¿Confirmas que un profesional ya te revisó por esto y te dijo que puedes seguir entrenando?' });
    render();
  }
  function confirmarAlta(si) {
    if (ocupado || !R.alarma() || Date.now() - tAlta < 600) return;
    E.ui.push({ who: 'u', t: si ? 'Sí, quitar la pausa.' : 'No, sigo en pausa.' });
    decir(si ? levantarAlarma() : recordarAlarma()); render();
  }
  function levantarAlarma() {
    R.ponerAlarma(null);
    const d = [...listaDe(KEY_DOL), ...doloresReg].filter(x => x.fecha === R.today() && !x.ejercicio && x.n > 5).pop();   // un dolor alto que quedó sin ejercicio: nada en Hoy lo recuerda (del teléfono también: puede haber recargado)
    const t = 'Entendido, la rutina vuelve a estar disponible. Si la señal aparece de nuevo, para y avísame.' + (d ? ' Hoy también me dijiste dolor ' + String(d.n).replace('.', ',') + ' de 10: no sigas con el ejercicio que te dolió.' : '');
    E.ui.push({ who: 'a', t, hoy: true }); return t;
  }

  const ORDINAL = ['', 'primer', 'segundo', 'tercer', 'cuarto', 'quinto', 'sexto', 'séptimo', 'octavo'];
  const NOM_MUS = { pecho: 'pecho', hombros: 'hombros', espalda: 'espalda', piernas: 'piernas', gluteos: 'glúteos', core: 'core', brazos: 'brazos', triceps: 'tríceps', cardio: 'cardio', cadera: 'cadera' };
  const yLista = xs => xs.length > 1 ? xs.slice(0, -1).join(', ') + ' y ' + xs[xs.length - 1] : (xs[0] || '');
  function hoyActual() { return { circuito: R.circuito(), todos: R.todos() }; }
  function zonasDelDia(nuevas) {   // la zona adolorida vale todo el día (decisión V05)
    const d = R.today(), g = R.st.zonas;   // en st: sobrevive a recargar
    const prev = g && g.d === d && Array.isArray(g.z) ? g.z : [];
    const z = [...new Set([...prev, ...(nuevas || [])])];
    if (z.length !== prev.length) { R.st.zonas = { d, z }; R.save(); }
    return z;
  }
  // Ejecuta un pedido de cambio (del parser local o de Claude). Devuelve el texto que dijo IArnold.
  let ultimo = null, nCam = 0;   // V07: el último cambio decidido (para la respuesta corta de la capa)
  // Pone en Hoy un cambio ya decidido por el motor y lo registra. Devuelve la dosis (V17-A: lo comparten el cambio pedido y el dolor 6).
  function dosisCambio(pos, a) {   // V18: la misma dosis en la propuesta y en Hoy
    const e = idx[a], pref = R.st.ia && R.st.ia.bloques && /^\s*(\d+)\s*×\s*/.exec((R.base()[pos - 1] || [])[1] || '');
    const n = pref ? Math.min(e.series.max, Math.max(e.series.min, +pref[1])) : 0;   // las series de antes, dentro del rango del nuevo
    return (n ? n + ' × ' : '') + base(e) + (e.uni ? ' / lado' : '');
  }
  function aplicarCambio(r, zonas) {
    const ia = R.st.ia && R.st.ia.bloques ? R.st.ia : null, previo = Object.assign({}, R.cambios())[r.pos] || null, dos = dosisCambio(r.pos, r.a);
    R.cambiar(r.pos, r.a, dos); sincronizarFuera();
    ultimo = { ok: true, pos: r.pos, de: r.de, a: r.a, motivo: null, dos, previo };
    // Registro de uso
    const cambio = { en: new Date().toISOString(), pos: r.pos, de: r.de, a: r.a, zonas, clave: R.clave() };
    const ses = ia && sesiones.find(s => s.id === ia.sesionId);
    if (ses) { ses.cambios = (ses.cambios || []).concat(cambio); if (E.sesion && E.sesion.id === ses.id) E.sesion = ses; guardar(ses); }
    else guardarCambio(Object.assign({ id: 'c' + Date.now() + '-' + (++nCam), tipo: 'cambio', creada: cambio.en, fecha: R.today() }, cambio));
    return dos;
  }
  // V17-D: si el cambio pone o saca peso, se dice.
  const PESO = ['kettlebell', 'mancuernas', 'barra_z', 'barra_olimpica', 'polea', 'maquinas', 'disco', 'balon_medicinal'];
  function avisoCarga(de, a) {
    const p = id => { const i = idx[id] && idx[id].implementos.find(x => PESO.includes(x)); return i ? nomImpl(i)[0].toLowerCase() + nomImpl(i).slice(1) : null; }, x = p(de), y = p(a);
    return x && !y ? ' Ojo con la carga: este va sin peso y el anterior era con ' + x + '.' : y && !x ? ' Ojo con la carga: este es con ' + y + ' y el anterior iba sin peso.' : '';
  }
  // V18: lo que se dice después de «Confirmar». xs: [{ r: {pos, de, a}, dos }]
  function contarCambios(xs, zonas) {
    const n = i => idx[i]?.nombre || i, fin = VIS.pauta && !R.st.ia ? 'Es solo por hoy: la pauta de tu kinesiólogo queda igual. Para deshacerlo, dime “vuelve a la pauta”.' : 'Es solo por hoy. Para deshacerlo, dime “deshaz el cambio”.';
    if (xs.length > 1) { ultimo.corto = 'Cambié ' + xs.length + ' ejercicios. Solo por hoy.'; return '¡Misión aceptada! Cambié ' + xs.length + ' ejercicios del circuito: ' + xs.map(({ r, dos }) => r.pos + '.º, ' + n(r.de) + ' → ' + n(r.a) + ' (' + dos + ')').join('; ') + '. ' + fin; }
    const { r, dos } = xs[0], e = idx[r.a], mus = e.musculos.filter(m => NOM_MUS[m]).map(m => NOM_MUS[m]);
    const impl = e.implementos.length ? 'con ' + yLista(e.implementos.map(nomImpl).map(x => x[0].toLowerCase() + x.slice(1))) : 'solo con tu peso corporal';
    ultimo.corto = 'Cambié el ' + r.pos + '.º: ' + n(r.de) + ' → ' + e.nombre + ' (' + dos + '). Solo por hoy.' + avisoCarga(r.de, r.a);   // V17-V: para la ventana
    return '¡Misión aceptada! Cambié el ' + (ORDINAL[r.pos] || r.pos + '.º') + ' ejercicio del circuito: ' + n(r.de) + ' → ' + e.nombre + ' (' + dos + '). ' +
      'Trabaja ' + yLista(mus) + ', ' + impl + (zonas.includes('hombro') ? ', y no carga el hombro' : '') + '.' + avisoCarga(r.de, r.a) + ' ' + fin;
  }
  function deshacerCambio() {
    const aj = R.ajuste(); if (aj) R.ajustar(null);   // V18: también vuelven las rondas
    const h = R.deshacerCambios(); if (h) sincronizarFuera();
    const quedan = Object.values(R.cambios() || {}).filter(c => R.fuera().includes(c.de)).map(c => idx[c.de]?.nombre || c.de);   // V17-F3: lo que salió por dolor conserva su reemplazo
    let t;
    if (h) {
      const nom = c => idx[c.de]?.nombre || c.de, f = R.fuera();
      const ns = Object.values(h).filter(c => !f.includes(c.de)).map(nom), fs = Object.values(h).filter(c => f.includes(c.de)).map(nom);
      t = (VIS.pauta && !R.st.ia ? 'Hecho: volviste a la pauta.' : 'Hecho: deshice el cambio.') + (ns.length ? ' ' + yLista(ns) + (ns.length > 1 ? ' vuelven' : ' vuelve') + ' a su lugar en Hoy.' : '') +
        (fs.length ? ' ' + yLista(fs) + (fs.length > 1 ? ' siguen' : ' sigue') + ' fuera por hoy, porque te dolió.' : '') +   // V17-A
        (quedan.length ? ' ' + yLista(quedan) + (quedan.length > 1 ? ' siguen' : ' sigue') + ' fuera por hoy, porque te dolió, con su reemplazo.' : '');
      guardarCambio({ id: 'c' + Date.now(), tipo: 'cambio', creada: new Date().toISOString(), fecha: R.today(), deshecho: true, clave: R.clave() });
    } else if (aj) t = 'Hecho: volviste a las ' + R.rondas() + ' rondas de la pauta.';
    else if (quedan.length) t = 'No hay otro cambio que deshacer: ' + yLista(quedan) + (quedan.length > 1 ? ' siguen' : ' sigue') + ' fuera por hoy, porque te dolió, con su reemplazo.';
    else if (!VIS.pauta) t = 'Hoy no hay cambios que deshacer.';
    else if (R.st.ia) t = 'Hoy no hay cambios que deshacer. Lo que ves en Hoy es una rutina que armé yo: para volver a la rotación de tu kinesiólogo, toca «Volver a la rotación» al final de Hoy.';
    else t = 'Ya estás en la pauta de tu kinesiólogo: hoy no hay cambios.';
    E.ui.push({ who: 'a', t, hoy: !!h || !!aj });
    return t;
  }

  // V17-A: cómo pedir la regresión (el cambio lo hace el flujo de siempre).
  function ofrecer(g, pos) {
    if (!g) return '';
    const n = R.circuito().length;
    return ' En su lugar tengo ' + nomReg(g) + (!n || R.todos().includes(g.id) ? '.' : '. Si lo quieres hoy, dime' + (pos ? '' : ', por ejemplo,') + ' “cambia el ' + (ORDINAL[pos || Math.min(2, n)] || pos) + ' por ' + g.nombre.toLowerCase() + '”.');
  }

  // V17-F: deja anotado lo que pidió. V17-F3: solo si lo PIDIÓ (M.pedidoRutina); nombrar un músculo no basta.
  // Lo que no dijo se toma de lo último que pidió: el grupo si dice solo los minutos, los minutos si cambia solo el grupo.
  function anotarIntencion(pd) {
    if (!pd.pide) return false;
    const prev = E.ultimaIntencion && E.ultimaIntencion.intencion;
    const foco = pd.foco.length ? pd.foco : E.focoSuelto ? E.focoSuelto : prev && prev.foco && prev.foco.length ? prev.foco : ['cuerpo_completo'];
    const deAntes = !pd.minutos && !!(prev && prev.minutos);
    E.ultimaIntencion = { accion: 'armar', intencion: { foco, minutos: pd.minutos || (deAntes ? prev.minutos : null), deAntes }, ejercicios: [] }; E.focoSuelto = null; return true;
  }
  // V17-F5: «mañana quiero espalda»: IArnold arma la rutina del día. No toca Hoy sin un toque más.
  function hacerOtroDia(o) {
    const g = o.foco.length ? yLista(o.foco.map(x => NOM_FOCO[x] || x)) : '', hay = !!(R.st.ia && R.st.ia.bloques);
    if (!g) { const t = 'Yo armo la rutina del día, así que no cambié nada en Hoy. Ese día me dices qué quieres trabajar y cuánto tiempo tienes.'; E.ui.push({ who: 'a', t }); return t; }
    anotarIntencion({ pide: true, foco: o.foco, minutos: o.minutos }); E.rearmar = { d: R.today(), otroDia: true };
    const t = 'Yo armo la rutina del día, así que no cambié nada en Hoy. Ese día me la pides. ¿O quieres que arme ahora la de ' + g + '?' + (hay ? ' Si la armo, reemplaza la que tienes en Hoy.' : '');
    E.ui.push({ who: 'a', t, rearma: true }); return t;
  }
  // V18: el motor no entendió la frase. Entonces no se contesta como si se hubiera tomado nota, ni nombrar un implemento cuenta como declararlo.
  const noEntendida = texto => leeOrden(texto).intencion === 'no_entendido';
  // V17-F: «no tengo nada», «ya no tengo la silla». Devuelve true si lo atendió. Pide confirmar, como cualquier cambio de implementos.
  function turnoSinImplementos(texto) {
    const s = M.sinImplementos(texto); if (!s || implLocal(texto).length || noEntendida(texto)) return false;
    const conf = M.confirmadosValidos(P, E.confirmados).filter(i => i !== 'peso_corporal'), va = s === 'todo' ? conf : implLocal(s.frase).filter(i => conf.includes(i));
    if (s !== 'todo' && !va.length) return false;
    const pide = pedido(texto);
    if (!conf.length) { if (pide.pide) return false; E.ui.push({ who: 'a', t: 'Ya lo tengo así: trabajas solo con tu peso corporal. Dime qué quieres entrenar y cuánto tiempo tienes.' }); return true; }
    anotarIntencion(pide); E.pendientes = conf.filter(i => !va.includes(i)); E.reemplazar = true;
    E.ui.push({ who: 'a', t: 'Entendido, recluta: menos equipo, misma misión. Antes de seguir, confirma con qué te quedas.', pend: true, quita: true }); return true;
  }

  function turnoLocal(texto) {
    const or = leeOrden(texto), noEnt = or.intencion === 'no_entendido', imp = noEnt ? [] : implLocal(texto), conf = M.confirmadosValidos(P, E.confirmados);
    const nuevos = imp.filter(i => !conf.includes(i));
    const pd = pedido(texto);
    const prohibidos = prohibidosEn(texto);
    if (prohibidos.length) { E.ui.push({ who: 'a', t: 'Negativo, recluta. Eso no entra en tu rutina: lo dicen las reglas de tu evaluación, y ni yo me las salto. Si quieres cambiarlas, conversa con tu kinesiólogo.' + ofrecer(prohibidos.map(x => x.regresion).find(Boolean)), n: { descartes: prohibidos } }); return; }
    const hayIntencion = anotarIntencion(pd);
    const reemp = imp.length > 0 && reemplaza(texto);
    const cambia = reemp && (imp.length !== conf.filter(i => i !== 'peso_corporal').length || nuevos.length);
    if (nuevos.length || cambia) {
      E.pendientes = imp; E.reemplazar = reemp;
      E.ui.push({ who: 'a', t: '¡Inventario a la vista, recluta! Antes de armar, confirma lo que tienes.', pend: true }); return;
    }
    if (hayIntencion) {
      rutinaOTexto(E.ultimaIntencion, pd.minutos && pd.minutos < 15 ? 'Alto ahí: con ' + pd.minutos + ' minutos no alcanzo.' : 'Alto ahí: con lo que tienes no armo eso sin romper las reglas.', { dicho: texto }); return;
    }
    if (pd.suelto.length) {   // V17-F3: «piernas», a secas
      E.focoSuelto = pd.suelto;
      proponer(hacerPlan({ intencion: 'armar_rutina', rutina: { grupos: pd.suelto } }), { dicho: texto, t: 'Anoté ' + yLista(pd.suelto.map(x => NOM_FOCO[x] || x)) + ' y no cambié nada en Hoy. Si quieres que te arme esa rutina, dime cuánto tiempo tienes: “30 minutos”.' }); return;
    }
    if (pd.sinGrupo) { E.ultimaIntencion = null; E.ui.push({ who: 'a', t: '¡Eso quería oír! ¿Qué quieres trabajar y cuánto tiempo tienes? Por ejemplo: “piernas, 30 minutos”.' }); return; }   // V17-F4
    const ia = R.st.ia, mas = ia && ia.bloques && ia.minutosPedidos ? grupoQueSuma(texto) : [];
    if (mas.length) {   // «suma core»: responde a «dime si sumo otro grupo»
      const armar = { accion: 'armar', intencion: { foco: [...new Set([].concat(ia.foco || [], mas))], minutos: ia.minutosPedidos }, ejercicios: [] };
      rutinaOTexto(armar, 'Alto ahí: con lo que tienes no armo eso sin romper las reglas.', { dicho: texto }); return;
    }
    if (pd.menciona.length && !noEnt) { E.ui.push({ who: 'a', t: 'Entendido: no armé ni cambié nada. Si quieres una rutina, pídemela con el grupo y el tiempo: “quiero espalda, 30 minutos”.' + (R.circuito().length ? ' Si quieres cambiar un ejercicio de hoy: “cambia el segundo por uno de piernas”.' : '') }); return; }
    proponer(hacerPlan(noEnt ? or : { intencion: 'no_entendido' }), { dicho: texto });   // V18: «¿Qué quieres hacer?», con botones
  }
  // «suma core», «agrega espalda y core»: solo si el mensaje entero es eso. Devuelve los grupos, o nada.
  function grupoQueSuma(texto) {
    const m = norm(texto).match(/^\W*(?:(?:si|ya|dale|ok|bueno|claro)\b\W*)*(?:sum|agreg|anad)(?:a|e)(?:le|me)?\s+(?:tambien\s+)?(.+?)\W*$/); if (!m) return [];
    const fs = m[1].split(/\s*,\s*|\s+y\s+/).map(p => { p = p.replace(/^(?:un poco de|algo de|mas)\s+/, '').replace(/^(?:el|la|los|las)\s+/, ''); return p.split(' ').length <= 2 ? M.intencionLocal(p).foco : []; });
    return fs.every(x => x.length) ? [...new Set([].concat(...fs))] : [];
  }
  // Claude no sirvió: el mismo mensaje se atiende aquí. oculto: el aviso interno que sigue a confirmar implementos; se arma lo que ya había pedido.
  function sinRespuesta(texto, oculto) {
    if (!oculto) { turnoLocal(texto); return; }
    rutinaOTexto(E.ultimaIntencion, SIN_ARSENAL(), {});
  }

  // V17-V2: ¿el mensaje pide cambiar un ejercicio, aunque el parser local no sepa cuál? Quejarse o contar algo no es pedirlo.
  function pideCambio(texto) {
    const t = norm(texto).replace(/\bcambi\w* de (?!ejercicio)\w+/g, ' '); if (/\b(?:no|sin|nunca|tampoco) (?:me |lo |la |los |las |le )?(?:quiero |quieras |hace falta |necesito )?(?:que )?(?:me |lo |la )?(?:cambi|saqu|sac|quit|reempla|sustitu|toqu|pong)\w*/.test(t)) return false;
    if (/\b(?:saber|entender|ver|preguntar\w*|contar\w*|explic\w*|consejo)\b|\bpara que sirve\b/.test(t.replace(/\ba ver\b/g, ' '))) return false;   // preguntar por un ejercicio no es pedir otro
    return (/\b(?:cambia|cambiame|cambialo|cambiala|cambiar|cambies|reemplaz\w*|sustitu\w*|saca|sacame|sacalo|sacar|saques|quita|quitame|quitalo|quitar|quites)\b/.test(t) || /\b(?:pon|ponme|poner|dame|quiero|quisiera|prefiero|necesito)\b[^,.;]*\b(?:otr[oa]|uno (?:mas|menos|sin|con|de|que)|algo (?:distinto|diferente|mas \w+)|en (?:vez|lugar) del?)\b/.test(t)) && (/\b(?:ejercicio|circuito|otr[oa]|es[ea]|est[ea]|un[oa])\b/.test(t) || !!nombrado(t, R.todos()) || posicionEn(t) !== null);
  }
  // Tope de espera: sin respuesta no queda todo bloqueado. Hasta la primera respuesta es largo, porque cuenta también el aviso de permiso de Claude.
  let respondio = false;
  function conTope(p, ms, consulta) {
    const ct = ctrl; let t;
    return Promise.race([p, new Promise((_, no) => { if (ct) ct.parar = () => { no(Object.assign(new Error('cancelled'), { code: 'cancelled' })); ct.abort(); }; t = setTimeout(() => { no(Object.assign(new Error('timeout'), { code: 'timeout' })); if (ct) ct.abort(); }, respondio || consulta ? ms : Math.max(ms, 90000)); })])
      .then(x => { if (!consulta) respondio = true; return x; }).finally(() => { clearTimeout(t); if (ctrl === ct) ctrl = null; });
  }
  async function turnoClaude(texto, oculto, sigue) {
    E.chat.push({ role: 'user', content: texto + (sigue ? ' (Ya aclaré que ahora no tengo ninguna señal de alarma.)' : '') });
    const hist = E.chat.slice(-16); while (hist.length && hist[0].role !== 'user') hist.shift();
    const msgs = [{ role: 'user', content: M.prompt(P, perfilHoy(), Object.assign({}, E, { hoy: R.circuito() })) }, { role: 'assistant', content: 'Listo.' }, ...hist];
    ctrl = new AbortController(); renderLog();
    let resp;
    try { resp = await conTope(sample.json(msgs, { modelTier: 'quick', cache: false, signal: ctrl.signal }), 25000); }
    catch (e) { E.chat.pop(); throw e; }
    if (!resp || typeof resp !== 'object' || Array.isArray(resp) || (!(typeof resp.texto === 'string' && resp.texto.trim()) && !['armar', 'cambiar', 'alarma'].includes(resp.accion) && !(Array.isArray(resp.implementos_reconocidos) && resp.implementos_reconocidos.length))) { E.chat.pop(); sinRespuesta(texto, oculto); return; }   // vacía o mal formada
    const pd = oculto ? null : pedido(texto), prev = E.ultimaIntencion && E.ultimaIntencion.intencion;
    // El grupo y el tiempo que dijo la persona mandan sobre los que trae el modelo.
    if (resp.accion !== 'alarma' && (oculto ? prev : anotarIntencion(pd))) {
      const it = E.ultimaIntencion.intencion, ri = resp.intencion && typeof resp.intencion === 'object' ? resp.intencion : {}, fm = [].concat(ri.foco || []), fijo = [].concat((oculto ? it.foco : pd.foco) || []);
      resp.intencion = { foco: fijo.length ? fijo : fm.length ? fm : it.foco, minutos: (oculto ? it.minutos : pd.minutos) || ri.minutos || it.minutos };
      if (fijo.length && (!fm.length || fm.some(f => !fijo.includes(f)))) resp.ejercicios = [];   // los eligió para otro grupo: los elige el motor
    }
    const res = M.aplicarRespuesta(P, perfilHoy(), Object.assign({}, E, { usados: usadosPrevios() }), resp);
    if (res.alarma) { const ta = hacerAlarma('modelo'); E.chat.push({ role: 'assistant', content: ta }); decir(ta); return; }   // V17-A
    const pide = oculto ? !!E.ultimaIntencion : pd.pide;   // V18: lo que proponga el modelo no se veta: va a propuesta y Hoy no cambia sin «Confirmar»
    if (!oculto && pide && resp.accion === 'armar') E.ultimaIntencion = { accion: 'armar', intencion: resp.intencion, ejercicios: Array.isArray(resp.ejercicios) ? resp.ejercicios : [] };
    const t = res.texto || '¡Recibido!';
    E.chat.push({ role: 'assistant', content: t });
    if (res.pendientes && !oculto) { E.pendientes = res.pendientes; E.reemplazar = res.reemplazar; E.ui.push({ who: 'a', t, pend: true }); }
    else if (res.cambio && !oculto) { decir(responderPlan(hacerPlan(ordenDePedido(res.cambio)), { origen: 'claude', dicho: texto })); return; }   // V05: el motor elige el ejercicio
    else if (res.rutina || (oculto && E.ultimaIntencion)) { decir(rutinaOTexto(res.rutina ? { accion: 'armar', intencion: resp.intencion, ejercicios: Array.isArray(resp.ejercicios) ? resp.ejercicios : [] } : E.ultimaIntencion, t, { origen: 'claude', dicho: oculto ? '' : texto })); return; }
    else E.ui.push({ who: 'a', t });
    decir(t);
  }

  // V17-F: lo que no es alarma, dolor ni cambio de un ejercicio.
  async function atender(texto, mostrar, sigue) {
    if (perfil.vencido) E.ui.push({ who: 'a', t: 'Alto ahí, recluta: tu evaluación ya no calza con mi lista de ejercicios y sin ella no armo nada. Pídele una nueva a tu profesional y pégala en Plan, en «Pegar evaluación».' });   // V17-B
    else if (mostrar && pedido(texto).otroDia) { const t = hacerOtroDia(pedido(texto).otroDia); if (sample && !sinClaude) E.chat.push({ role: 'user', content: texto }, { role: 'assistant', content: t }); decir(t); }
    else if (mostrar && volviCasa(texto) && (VIS.casa || !(x => x.minutos || x.foco.length)(intencion(texto)))) { volverACasa(false, texto); if (sample && !sinClaude) E.chat.push({ role: 'user', content: texto }, { role: 'assistant', content: 'De vuelta en casa: vuelve la pauta.' }); }
    else if (mostrar && turnoSinImplementos(texto)) { if (sample && !sinClaude) E.chat.push({ role: 'user', content: texto }, { role: 'assistant', content: 'Entendido. ¿Lo confirmas?' }); }
    else if (sample && !sinClaude) await turnoClaude(texto, !mostrar, sigue); else turnoLocal(texto);
  }
  /* ---------- V18: orden → plan → «Esto entendí» → «Confirmar» ----------
     Todo cambio que PIDE la persona pasa por aquí: se propone con su lista y Hoy se escribe solo en aplicarPlan, después de «Confirmar».
     El dolor y la alarma (hacerDolores, hacerAlarma) no pasan por aquí: escriben directo, como siempre. */
  // El enchufe del modelo, APAGADO. La dirección es un literal: no se lee de la página, del teléfono ni de ninguna variable. Vacía, no existe camino hacia fetch.
  const MODELO_URL = '';
  const MODELO_ESPERA_MS = 4000;
  const SEGURIDAD = ['alarma', 'duda', 'respDuda', 'pausa', 'dolor', 'esDolor', 'noDolor', 'salida'], esSeg = en => !!en && SEGURIDAD.includes(en.tipo);
  let ultInt = '', tProp = 0, lote = null, datosV = null, dichoProp = '', extraQ = [];   // lote: lo recién confirmado, para «Deshacer». Los demás, para la ventana.
  function propPend() { return E.prop && E.prop.d === R.today() ? E.prop : null; }
  // Vocabulario de salud. Solo decide que el texto no sale del teléfono: no cambia ninguna respuesta ni pausa nada. Ante la duda, no sale.
  const SALUD = new RegExp('\\b(?:' + [
    'aire|aliento|respir\\w*|ahog\\w*|asfixi\\w*|asma\\w*|tos|toser|bronq\\w*|pulmon\\w*|fiebre|gripe|gripa|resfri\\w*|covid|alergi\\w*',
    'embaraz\\w*|gestaci\\w*|encinta|parto|posparto|postparto|cesarea|lactan\\w*|amamant\\w*|menstru\\w*|menopaus\\w*|con la regla|colicos?',
    '\\w+itis|hernia\\w*|lumbago|ciatic\\w*|escoliosis|artrosis|osteopor\\w*|fibromialgia|menisc\\w*|ligament\\w*|tendon\\w*|manguito|cartilago|fractur\\w*|fisura\\w*|esguin\\w*|torce\\w*|torci\\w*|torcedura|desgarr\\w*|luxa\\w*|dislo\\w*|protesis|contractur\\w*|calambr\\w*|tiron\\w*',
    'lesi\\w*|enferm\\w*|diagnost\\w*|sindrome|cancer|tumor\\w*|quiste\\w*|diabet\\w*|azucar|insulina|hipertens\\w*|hipotens\\w*|presion|colesterol|tiroid\\w*|anemi\\w*|obes\\w*|sobrepeso|epilep\\w*|convuls\\w*|migran\\w*|jaqueca\\w*',
    'corazon|cardiac\\w*|cardiop\\w*|infart\\w*|arritm\\w*|taquicard\\w*|palpit\\w*|marcapasos?|trombo\\w*|varices|derrame\\w*',
    'mare\\w*|vertigo\\w*|desmay\\w*|desvanec\\w*|nause\\w*|vomit\\w*|diarrea|hormigue\\w*|adormec\\w*|durmi[eo]\\w*|dormid\\w*|entumec\\w*|punzada\\w*|puntada\\w*|pinchazo\\w*|ard[eo]r?|ardor|inflam\\w*|hinch\\w*|sangr\\w*|moreton\\w*|debil\\w*|fatig\\w*|agotad\\w*|cansad\\w*|cansancio',
    'operad\\w*|operacion\\w*|operaron|cirug\\w*|cirujan\\w*|puntos|yeso|muletas?|reposo|rehabilit\\w*|licencia|medic[oa]s?|medicament\\w*|remedios?|pastillas?|antibiotic\\w*|antiinflam\\w*|analgesic\\w*|ibuprofeno|paracetamol|corticoid\\w*|anticoagul\\w*|inyecc\\w*|infiltra\\w*|receta\\w*',
    'doctor\\w*|dra|kine|kines\\w*|fisio\\w*|traumatolog\\w*|cardiolog\\w*|ginecolog\\w*|psicolog\\w*|psiquiatr\\w*|matrona|hospital\\w*|clinic\\w*|urgencias?|examenes|radiografia\\w*|resonancia\\w*|ansiedad|depres\\w*|panico|crisis|insomnio|discapac\\w*',
    'sintoma\\w*|malestar\\w*|indispuest\\w*|convalec\\w*|quimio\\w*|parkinson|alzheimer|vih|acv|jarabe\\w*|cadera|pelvi\\w*|aquiles|talon|rodillas?|tobillos?|munecas?|codos?|cuello|cervical\\w*|lumbar\\w*|columna|vertebra\\w*|hombro|ingle|articulaci\\w*|cabeza|vista',
    'carg(?:a|an|ue|uen|o|aba) (?:mucho )?(?:el|la|los|las|mi|mis)',
    'duel(?:e|en|es|a|an|as|o)(?:me|te|le|les|nos)?|dol(?:er\\w*|iend\\w*|id[oa]s?|ia|ian|ias|iamos|io|iste|ier\\w*|ies\\w*|emos|amos)'   // el verbo doler, en todas sus formas
  ].join('|') + ')\\b');
  // La única salida del texto hacia un modelo: nada de seguridad sale del teléfono.
  function puedeSalir(texto, oido, en) {
    if (R.alarma() || dudaPend() || dolorPend() || esSeg(en) || (en && typeof en.n === 'number')) return false;
    return ![texto, oido, limpiar(texto), limpiar(oido || '')].some(t => { const n = norm(t || ''); return !!t && (SALUD.test(n) || !!M.nivelAlarma(t).nivel || M.hablaDeDolor(t) || DOLOR.test(n) || zonasEn(n).length > 0 || !!esfuerzoNumero(t) || esSeg(entender(t))); });
  }
  async function pedirOrden(texto, hoy) {
    if (!MODELO_URL) return null;
    const ct = new AbortController(), reloj = setTimeout(() => ct.abort(), MODELO_ESPERA_MS);
    try {
      const r = await fetch(MODELO_URL, {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json' }, signal: ct.signal,
        body: JSON.stringify({
          v: 1, texto: texto.slice(0, 500), hoy: hoy.circuito.map((id, i) => ({ n: i + 1, id, nombre: idx[id].nombre, usa: idx[id].implementos, grupos: idx[id].musculos })),
          tengo: M.confirmadosValidos(P, E.confirmados), lista_implementos: P.IMPLEMENTOS.map(i => ({ id: i.id, nombre: i.nombre })), grupos: P.FOCOS
        })
      });
      if (r.status !== 200) return null;
      const j = await r.json(); return j && j.orden && typeof j.orden === 'object' && !Array.isArray(j.orden) ? j.orden : null;
    } catch { return null; } finally { clearTimeout(reloj); }
  }
  const leeOrden = (texto, en) => M.ordenLocal(P, hoyActual(), { oido: texto, limpio: limpiar(texto) }, { perfil: perfilHoy(), confirmados: E.confirmados, implementos: implLocal(texto), pedido: en && en.pc || null, zonas: zonasEn(norm(texto)) });   // qué es una declaración de implementos lo decide el motor
  // Las reglas corren siempre. Con el enchufe encendido manda el modelo; si falla, tarda o no se entiende, siguen las reglas, sin avisar.
  async function conseguirOrden(texto, oido, en) {
    let o = leeOrden(oido || texto, en);
    if (o.intencion === 'no_entendido' && oido && oido !== texto) o = leeOrden(texto, en);
    const nada = o.intencion === 'no_entendido' && !o.falta;   // con falta, el motor sí entendió: es un relato y pregunta si quiere cambiar algo ahora
    if (en && en.tipo === 'cambio' && (nada || typeof en.n === 'number')) o = en.pc.orden || conMusculo(ordenDePedido(en.pc), o);   // con un dolor en el mismo mensaje, vale lo que ya separó entender
    if (en && en.tipo === 'preguntar' && nada) o = { intencion: 'cambiar_ejercicios', cuales: { modo: 'ninguno', duda: 'rango' } };   // nombró un lugar que hoy no existe
    if (en && en.tipo === 'pauta') o = { intencion: 'volver_a_la_pauta' };
    let r = Object.assign({ origen: 'reglas' }, M.validarOrden(P, hoyActual(), o));
    if (MODELO_URL && puedeSalir(texto, oido, en)) {
      const m = await pedirOrden(texto, hoyActual()), v = m && M.validarOrden(P, hoyActual(), m);
      if (v && (v.orden.intencion !== 'no_entendido' || v.orden.seguridad !== 'ninguna')) r = Object.assign({ origen: 'modelo' }, v, { orden: Object.assign({}, v.orden, { zonas: r.orden.zonas, falta: v.orden.intencion === r.orden.intencion ? r.orden.falta : '', entendi: '' }) });   // las zonas son las que dijo la persona; el texto libre del modelo no se guarda (falta: solo la marca que ponen las reglas)
    }
    return r;
  }
  // El pedido de antes solo conoce grupos anchos: si el motor leyó el músculo del destino («uno de dorsales»), se conserva.
  const conMusculo = (o, leida) => { const p = leida && leida.intencion === 'cambiar_ejercicios' && leida.por; if (p && (p.musculos || []).length && !o.por.ejercicio) Object.assign(o.por, { musculos: p.musculos, grupos: p.grupos, criterio: '' }); return o; };
  // Un pedido de cambio de los de antes (entender o Claude), como orden.
  function ordenDePedido(pc) {
    const c = R.circuito(), pos = pc.posicion === 'ultimo' ? c.length : pc.posicion || c.indexOf(pc.actual) + 1, foco = [].concat(pc.foco || []);
    return { intencion: 'cambiar_ejercicios', cuales: pos > 0 ? { modo: 'posiciones', posiciones: [pos] } : { modo: 'ninguno', ausente: pc.actual || '' }, por: { grupos: foco, ejercicio: pc.nuevo || '', criterio: foco.length || pc.nuevo ? '' : 'parecido' }, zonas: pc.zonas || [] };
  }
  function duracionDeHoy() {   // la entrada de M.ajustarDuracion
    const ia = R.st.ia && R.st.ia.bloques ? R.st.ia : null, cam = R.cambios() || {}, f = R.fuera(), k = R.clave();
    if (ia) return { tipo: 'ia', bloques: ia.bloques, cambios: cam, fuera: f, hechas: (ia.hechas || {})[R.today()] || {} };
    if (!VIS.pauta) return null;
    const ph = R.phase(), items = R.base().map((it, i) => cam[i + 1] ? [cam[i + 1].a, cam[i + 1].r] : it.slice(0, 2)).filter(it => !f.includes(it[0]));
    return Object.assign({ tipo: 'pauta', dia: k, descanso: ph.rest, hechas: (R.st.rounds || {})[R.today() + k] || 0, items, minutos: R.minutosPauta() }, items.length ? { rondas: R.rondas(), rondasPauta: ph.r, minutosPauta: R.minutosPauta(true) } : {});   // …Pauta: lo que fijó el profesional, sin el ajuste de hoy
  }
  const previaDe = () => { const i = E.ultimaIntencion && E.ultimaIntencion.intencion; return E.focoSuelto ? { foco: E.focoSuelto, minutos: i ? i.minutos : null } : i || null; };
  const hacerPlan = (orden, descartes, previa) => vestir(M.planear(P, perfilHoy(), E.confirmados, hoyActual(), orden, { duracion: duracionDeHoy(), usados: usadosPrevios(), zonas: zonasDelDia([]), previa: previa === undefined ? previaDe() : previa, descartes: descartes || [] }));
  // Lo que el motor no sabe de Hoy: qué vuelve con «vuelve a la pauta» y si la rutina que saldría tiene series marcadas.
  function vestir(plan) {
    if (plan.tipo === 'rutina') plan.marcas = M.hayMarcas(R.st.ia, R.today());
    if (plan.tipo === 'pauta' && !plan.casa) { const f = R.fuera(); plan.ajusteFuera = !!R.ajuste(); plan.items = Object.entries(R.cambios() || {}).filter(([, c]) => !(f.includes(c.de) && !f.includes(c.a))).map(([p, c]) => ({ pos: +p, de: c.a, a: c.de })); }
    return plan;
  }
  const planCasa = () => vestir({ tipo: 'pauta', casa: true, sesion: R.st.ia.sesionId, marcas: M.hayMarcas(R.st.ia, R.today()), entendi: '¡De vuelta en la base, recluta!', texto: 'La rutina que armé sale de Hoy y vuelve la pauta de tu kinesiólogo.', items: [], faltan: [], avisos: [] });
  function planDeRutina(armar) {
    const r = M.armar(P, perfilHoy(), E.confirmados, armar, { usados: usadosPrevios() }), it = armar.intencion || {};
    return vestir({ tipo: r.ok ? 'rutina' : 'info', entendi: r.ok ? 'Quieres una rutina de ' + yLista((r.focos || []).map(x => NOM_FOCO[x] || x)) + ' de ' + r.minutosPedidos + ' minutos.' : '', texto: '', items: [], faltan: [], avisos: (it.deAntes && r.ok ? ['No dijiste el tiempo: mantuve los ' + it.minutos + ' minutos de antes.'] : []).concat(r.avisos || []), rutina: r });
  }
  // Una rutina pedida: la propone o dice por qué no se puede. No escribe Hoy.
  function rutinaOTexto(armar, no, x) {
    const plan = armar ? planDeRutina(armar) : null;
    if (plan && plan.tipo === 'rutina') return proponer(plan, Object.assign({ armar }, x));
    E.ui.push({ who: 'a', t: no, n: plan ? { descartes: plan.rutina.descartes, avisos: plan.avisos } : {} }); return no;
  }
  const nomE = id => idx[id] ? idx[id].nombre : id;
  function listaDePlan(plan) {   // la lista concreta: exactamente lo que se va a escribir
    const l = [], no = [];
    if (plan.tipo === 'cambios') plan.items.forEach(i => l.push({ t: i.pos + '. ' + nomE(i.de) + ' → ' + nomE(i.a) + ' (' + dosisCambio(i.pos, i.a) + ')' }));
    if (plan.tipo === 'pauta') {
      plan.items.forEach(i => l.push({ t: i.pos + '. ' + (R.fuera().includes(i.a) ? 'sale ' + nomE(i.de) + '; ' + nomE(i.a) + ' sigue fuera por hoy' : nomE(i.de) + ' → vuelve ' + nomE(i.a)) }));
      if (plan.ajusteFuera) l.push({ t: 'Vuelven las ' + R.phase().r + ' rondas de la pauta' });
    }
    if (plan.tipo === 'duracion') {
      const a = plan.ajuste; if (a.tipo === 'pauta') l.push({ t: 'Rondas: ' + a.antes.rondas + ' → ' + a.despues.rondas });
      else a.cambios.forEach(c => l.push({ t: c.que === 'sale' ? c.pos + '. Sale ' + nomE(c.id) : c.pos + '. ' + nomE(c.id) + ': ' + c.de + ' → ' + c.a + ' series' }));
      l.push({ t: 'Duración: unos ' + a.antes.minutos + ' → unos ' + a.despues.minutos + ' minutos' });
    }
    if (plan.tipo === 'rutina') {
      const r = plan.rutina, n = r.bloques.reduce((s, b) => s + b.items.length, 0); l.push({ t: 'Unos ' + r.minutosEstimados + ' minutos · ' + n + (n === 1 ? ' ejercicio' : ' ejercicios') });
      r.bloques.filter(b => b.items.length).forEach(b => { if (b.nombre === 'Bloque principal') b.items.forEach((it, i) => l.push({ t: (i + 1) + '. ' + nomE(it.id) + ' (' + dosis(idx[it.id], it.series, true) + ')' })); else no.push({ t: b.nombre + ': ' + b.items.map(it => nomE(it.id)).join(', '), no: true }); });
    }
    (plan.faltan || []).forEach(f => no.push({ t: f.pos + '. ' + nomE(f.de) + ' sigue igual: ' + f.motivo, no: true }));
    return l.concat(no);
  }
  function avisosDePlan(plan) {
    const av = (plan.avisos || []).slice();   // lo que el motor quiere que se sepa: qué queda fuera y por qué
    if (plan.tipo === 'cambios') {
      if (plan.items.length === 1) av.push(avisoCarga(plan.items[0].de, plan.items[0].a).trim());
      else [[/va sin peso/, 'sin peso y el anterior iba con peso'], [/iba sin peso/, 'con peso y el anterior iba sin peso']].forEach(([re, t]) => { const ps = plan.items.filter(i => re.test(avisoCarga(i.de, i.a))); if (ps.length) av.push('Ojo con la carga: ' + yLista(ps.map(i => 'el ' + i.pos + '.º')) + (ps.length > 1 ? ' van ' : ' va ') + t + '.'); });
      const z = zonasDelDia([]); if (z.length) {   // V05: lo demás de hoy que carga la zona adolorida; no se toca sin que lo pida
        const u = plan.items[0], van = plan.items.map(i => i.de), o = M.reemplazar(P, perfilHoy(), E.confirmados, hoyActual(), { posicion: u.pos, nuevo: u.a, zonas: z }).otros.filter(x => !R.fuera().includes(x.id) && !van.includes(x.id));
        if (o.length) av.push('Ojo: hoy también cargan el hombro: ' + yLista(o.map(x => x.nombre)) + '. No los toco sin que me lo pidas.');
      }
      av.push('Es solo por hoy.');
    }
    if (plan.tipo === 'rutina') av.push(plan.marcas ? 'Ya llevas series marcadas en la rutina de hoy: si confirmas, esa sale de Hoy. ' + MARCADO : R.st.ia && R.st.ia.bloques ? 'Si confirmas, reemplaza la rutina que tienes en Hoy.' : VIS.pauta ? 'Es solo por hoy: la pauta de tu kinesiólogo queda igual.' : '');
    if (plan.casa && plan.marcas) av.push('Ya llevas series marcadas en esa rutina. ' + MARCADO);
    return av.filter(Boolean);
  }
  // Resumen para la ventana (data-orden, data-plan) y para el registro de dictados.
  function datosPlan(plan, x) {
    const o = plan.orden || {}, r = o.rutina || {}, it = x.armar && x.armar.intencion || {}, ru = plan.tipo === 'rutina' && plan.rutina;
    return {
      orden: { origen: x.origen || 'reglas', intencion: o.intencion || (x.armar ? 'armar_rutina' : plan.tipo === 'pauta' ? 'volver_a_la_pauta' : ''), posiciones: M.resolverCuales(P, hoyActual(), o.cuales || {}), por: o.por || null, minutos: r.minutos || it.minutos || null, grupos: r.grupos || [].concat(it.foco || []), cuando: r.cuando || '' },
      plan: { tipo: plan.tipo, items: plan.items, faltan: (plan.faltan || []).map(f => ({ pos: f.pos, motivo: f.motivo })), minutos: ru ? ru.minutosEstimados : plan.ajuste ? plan.ajuste.despues.minutos : null, rutina: ru ? { foco: ru.focos || [] } : null }
    };
  }
  // Deja la propuesta (o la pregunta) a la vista. No escribe Hoy. x: {origen, dicho, armar, t, previa}
  function proponer(plan, x) {
    const q = plan.tipo === 'pregunta' ? plan.pregunta : null, xo = { origen: x.origen || 'reglas', dicho: x.dicho || '', armar: x.armar || null, dolor: x.dolor || null };
    E.prop = Object.assign({ d: R.today(), plan, orden: plan.orden || null, previa: x.previa === undefined ? previaDe() : x.previa }, xo); tProp = Date.now(); datosV = datosPlan(plan, xo); dichoProp = xo.dicho;
    const t = (x.antes ? x.antes + ' ' : '') + (x.t || (q ? (q.que === 'minutos' && plan.entendi && !q.texto.includes(plan.entendi) ? plan.entendi + ' ' : '') + q.texto : [plan.entendi, plan.texto].filter(Boolean).join(' ')));
    E.ui.push({ who: 'a', t, prop: true, l: q ? null : listaDePlan(plan), n: { avisos: avisosDePlan(plan) } }); return t;
  }
  // Reparte un plan del motor. Devuelve lo que dijo IArnold.
  function responderPlan(plan, x) {
    if (plan.tipo === 'pauta' && !plan.casa && !plan.items.length && !plan.ajusteFuera) { const t = deshacerCambio(); E.ui[E.ui.length - 1].n = { avisos: avisosDePlan(plan) }; return t; }   // no hay nada que deshacer: solo lo dice
    if (['cambios', 'duracion', 'rutina', 'pauta', 'pregunta'].includes(plan.tipo)) return proponer(plan, x);
    datosV = datosPlan(plan, x); if (x.dicho) dichoProp = x.dicho;
    if (plan.tipo === 'implementos') return pedirImplementos(plan, x);
    if (plan.tipo === 'otro_dia') { const t = hacerOtroDia(plan.rutina); E.ui[E.ui.length - 1].n = { avisos: avisosDePlan(plan) }; return t; }
    let t = plan.texto;
    if (plan.tipo === 'nada' && x.no && x.dolor) t = x.dolor.t;   // no quiso el cambio: vale lo que dice la regla de dolor
    else if (plan.tipo === 'nada' && plan.orden && plan.orden.falta) t = plan.entendi + ' ' + plan.texto;   // un relato: «Me cuentas algo que ya pasó.»
    else if (plan.tipo === 'nada') t = 'Entendido. No cambié nada en Hoy.' + (R.circuito().length || VIS.pauta ? '' : ' Dime qué quieres trabajar y cuánto tiempo tienes.');
    else if (plan.faltan.length) {
      const f = plan.faltan[0], por = (plan.orden || {}).por || {}, g = plan.faltan.length === 1 && por.ejercicio ? M.reemplazar(P, perfilHoy(), E.confirmados, hoyActual(), { posicion: f.pos, nuevo: por.ejercicio, zonas: zonasDelDia([]) }).regresion : null;
      t = 'Negativo, recluta. ' + plan.texto + ofrecer(g, f.pos);
    }
    E.ui.push({ who: 'a', t, n: { avisos: avisosDePlan(plan) } }); return t;
  }
  // Los implementos se confirman como siempre. Lo que pidió en el mismo mensaje queda en E.sigue y se planea al confirmar.
  function pedirImplementos(plan, x) {
    const i = plan.implementos, sin = xs => xs.filter(y => y !== 'peso_corporal'), conf = sin(M.confirmadosValidos(P, E.confirmados)), t = sin(i.tengo), n = i.no_tengo, solo = i.solo_esos || (t.length > 0 && !n.length && x.origen !== 'modelo' && !!x.dicho && reemplaza(x.dicho));
    const pend = solo ? t : n.length ? [...new Set([...conf.filter(y => !n.includes(y)), ...t])] : t, nuevos = pend.some(y => !conf.includes(y)), sigue = plan.sigue ? { orden: plan.sigue, origen: x.origen, dicho: x.dicho } : null;
    if (!nuevos && (!(solo || n.length) || pend.length === conf.length)) {
      if (sigue) return responderPlan(hacerPlan(sigue.orden), sigue);
      const ya = 'Ya lo tengo así: ' + (conf.length ? 'cuentas con ' + yLista(conf.map(nomImpl)) : 'trabajas solo con tu peso corporal') + '. Dime qué quieres entrenar y cuánto tiempo tienes.'; E.ui.push({ who: 'a', t: ya, n: { avisos: avisosDePlan(plan) } }); return ya;
    }
    E.pendientes = pend; E.reemplazar = solo || n.length > 0; E.sigue = sigue;
    const d = nuevos ? '¡Inventario a la vista, recluta! ' + (sigue ? 'Antes de seguir con lo que pediste, confirma lo que tienes.' : 'Antes de armar, confirma lo que tienes.') : 'Entendido, recluta: menos equipo, misma misión. Antes de seguir, confirma con qué te quedas.';
    E.ui.push({ who: 'a', t: d, pend: true, quita: !nuevos, n: { avisos: avisosDePlan(plan) } }); return d;
  }
  const enPos = pc => { const c = R.circuito(); return pc.actual || c[(pc.posicion === 'ultimo' ? c.length : pc.posicion) - 1] || null; };
  const enEspera = (en, texto, pc) => Object.assign({}, en, { pc: Object.assign({}, pc, { espera: true }), pedido: restoDe(texto, pc, null) || 'cambia un ejercicio' });
  // V18-3d. Si el mensaje pedía más que ese cambio (otro ejercicio, una rutina, menos tiempo, implementos), espera la orden entera, tal como la lee el motor. falta: lo que ni el motor ni esto pueden hacer junto; se dice.
  const esMas = o => o.cuales.posiciones.length > 1 || !!(o.rutina.minutos || o.rutina.grupos.length || o.rutina.ajuste || o.implementos.tengo.length || o.implementos.no_tengo.length || o.queda);
  function conTodo(texto, pc) {
    const o = leeOrden(texto), pos = R.circuito().indexOf(enPos(pc)) + 1, l = o.intencion === 'cambiar_ejercicios' && pos > 0 ? o.cuales.posiciones : [], q = o.por, x = q.excluye, foco = [].concat(pc.foco || []);
    const dice = q.grupos.length || (q.musculos || []).length || q.ejercicio || q.con_implemento || q.sin_implemento || q.criterio || q.opciones.length || x.grupos.length || x.implementos.length || x.ejercicios.length;
    const pierde = !dice && (foco.length || pc.nuevo) && !esMas(Object.assign({}, o, { queda: false }));   // V18-3e: repitió el verbo («…cámbialo por core») y el motor no leyó el destino; entender sí
    const mas = l.length > 0 && (!l.includes(pos) || (esMas(o) && !pierde));   // «todos menos la plancha que me duele»: el que duele no es el que se cambia
    const solo = !mas && l.includes(pos) && dice && (q.grupos.join() !== foco.join() || (q.musculos || []).length || (q.ejercicio || '') !== (pc.nuevo || '') || q.con_implemento || q.sin_implemento || q.criterio || q.opciones.length || x.grupos.length || x.implementos.length || x.ejercicios.length);   // el mismo cambio, con lo que pc no sabe decir: «en vez de», «que no sea de», «con kettlebell», «más fácil»
    return Object.assign({}, pc, mas ? { orden: o } : solo ? { orden: o, solo: true } : {}, !(mas && o.rutina.minutos) && intencion(texto).minutos ? { falta: true } : {});
  }
  // «No lo cambies», «mejor no», «déjalo»: el dolor se anota; el cambio, no.
  const NO_CAMBIAR = /\b(?:no|ni|nunca|jamas|tampoco) (?:(?:me|te|se|lo|la|los|las|le|quiero|quisiera|hace falta|hay que|necesito|vayas a|voy a|que|es necesario|ocurra) )*(?:cambi|reemplaz|sustitu|sac|saqu|quit|toqu|hag)\w*/;
  const DEJALO = /\b(?:deja(?:me)?l[oa]s?|olvidal[oa]s?|cancel\w*)\b|^(?:(?:ah|eh|ya|bueno|pero) )*(?:mejor|al final|finalmente) no\b|\b(?:mejor|al final) no$|^no (?:gracias )?(?:es )?(?:un |como un )?(?:\d|cero|uno|dos|tres|cuatro|cinco)\b/;
  const arrepentido = texto => { const x = norm(texto).replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim(); return DEJALO.test(x) || (NO_CAMBIAR.test(x) && !/\bpor que no\b/.test(x)); };
  // En un pedido completo solo cuenta si el motor tampoco ve un cambio: «no toques el cuarto, cambia el primero» sí pide.
  const niegaCambio = texto => NO_CAMBIAR.test(norm(texto).replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ')) && leeOrden(texto).intencion !== 'cambiar_ejercicios';
  // Con un cambio esperando, el número que faltaba vale como si hubiera venido en la misma frase.
  function retomar(leido, texto, abierta) {
    const p = dolorPend(), en = leido || {};
    if (!p) {   // «cambia la goblet que me duele»: entender solo ve el dolor; el cambio lo lee el motor
      if (en.tipo !== 'dolor' || en.n !== null || !en.id || en.pc || en.preguntar) return leido;
      const k = R.circuito().indexOf(en.id) + 1, q = abierta && abierta.orden && abierta.plan.tipo === 'pregunta' && abierta.plan.pregunta.que === 'cuales';
      if (niegaCambio(texto)) return leido;
      if (k && q && !en.mas && !en.pedido && leeOrden(texto).intencion !== 'cambiar_ejercicios')   // «¿Cuál cambio?» — «el segundo, que me duele»: contestó, y además le duele
        return enEspera(en, 'cambia un ejercicio', { posicion: k, actual: null, foco: [], nuevo: null, zonas: zonasEn(norm(texto)), orden: M.aplicarParche(P, hoyActual(), abierta.orden, { cuales: { modo: 'posiciones', posiciones: [k], implemento: '', grupo: '', opciones: [], duda: '', ausente: '' } }) });
      const o = leeOrden(texto), l = o.intencion === 'cambiar_ejercicios' && o.cuales.posiciones || [];
      if (k && !en.mas && o.intencion === 'cambiar_ejercicios' && o.cuales.duda && o.cuales.opciones.includes(k)) return enEspera(en, texto, { posicion: k, actual: null, foco: [], nuevo: null, zonas: zonasEn(norm(texto)), orden: o });   // «el segundo, digo el cuarto que me duele»: se anota el dolor y después pregunta cuál
      if (!k || !l.includes(k) || (l.length === 1 && en.pedido && !esMas(o)) || (en.mas && !en.mas.every(x => typeof x === 'string' && l.includes(R.circuito().indexOf(x) + 1)))) return leido;
      return enEspera(en, texto, conTodo(texto, { posicion: k, actual: null, foco: o.por.grupos, nuevo: o.por.ejercicio || null, zonas: zonasEn(norm(texto)) }));
    }
    // «cambia ese ejercicio que me duele» — «el segundo» — «4», o al revés, «4» — «el segundo»: ya se sabe cuál es; el cambio sigue como propuesta.
    if (p.pc && !p.pc.espera && !en.id && en.tipo !== 'cambio' && !llegaAlCorte(en) && arrepentido(texto)) { p.pc = null; return en.tipo === 'dolor' ? Object.assign({}, en, { pc: null }) : leido; }   // «un 4 pero ya no lo cambies», «ya no lo cambies»: falta saber cuál le duele, pero el cambio ya no se propone
    if (p.pc && !p.pc.espera && !enPos(p.pc) && en.tipo === 'dolor' && !en.nuevo && en.id && en.n !== null) {
      const pc = Object.assign({}, p.pc, { actual: en.id });
      return llegaAlCorte(en) ? Object.assign({}, en, { pc: null, zonas: p.pc.zonas }) : arrepentido(texto) ? Object.assign({}, en, { pc: null, pedido: null, suelta: true }) : en.mas || en.pedido || !R.circuito().includes(en.id) ? Object.assign({}, en, { pc: null, suelta: true }) : { tipo: 'cambio', pc, n: en.n, retoma: en.id };
    }
    if (!p.pc || !p.pc.espera) return leido;
    const mismo = (en.tipo === 'dolor' && en.id === p.id) || (en.tipo === 'cambio' && enPos(en.pc) === p.id) || en.via === 'yano';
    if (!mismo && p.pc.zonas.length) zonasDelDia(p.pc.zonas);   // no contestó con el número: la zona adolorida que nombró igual vale todo el día (V05)
    if (en.tipo === 'cambio' && enPos(en.pc) === p.id && !niegaCambio(texto)) {   // repitió el pedido: con el número sigue; sin él, la misma pregunta
      if (typeof en.n === 'number') return Object.assign({}, en, { retoma: p.id, pc: conTodo(texto, en.pc) });
      if (en.n === null) return enEspera({ tipo: 'dolor', id: p.id, n: null, pos: null }, texto, conTodo(texto, en.pc));
    }
    if (en.tipo !== 'dolor' || en.pedido !== p.pedido) return leido;
    if (en.id !== p.id && en.nuevo) p.pc = p.pedido = null;   // la pregunta anterior se repite después, pero sin el cambio: se dice que se soltó
    if (en.id !== p.id) return Object.assign({}, en, { pc: null, pedido: null, suelta: true });   // contestó por otro ejercicio: se atiende ese dolor; el cambio que esperaba se suelta, y se dice
    if (en.nuevo || en.n === null) return leido;
    if (llegaAlCorte(en)) return Object.assign({}, en, { pc: null, pedido: null, zonas: p.pc.zonas, suelta: !!((p.pc.orden && !p.pc.solo) || p.pc.falta) });   // manda la regla de dolor, sola: no recibe lo que se pidió
    if (arrepentido(texto)) return Object.assign({}, en, { pc: null, pedido: null, suelta: true });
    return { tipo: 'cambio', pc: p.pc, n: en.n, retoma: en.id, mas: en.mas };
  }
  // Un mensaje que no es de seguridad: orden → plan → lo que corresponda. Lo que las reglas nuevas no toman sigue por atender, como siempre.
  async function atenderPedido(texto, oido, sigue, en) {
    let dol = null; const conCl = !!sample && !sinClaude, dice = t => { if (dol) t = dol.t + ' ' + t; if (conCl) E.chat.push({ role: 'user', content: texto }, { role: 'assistant', content: t }); decir(t); };
    if (perfil.vencido && !(en && en.tipo === 'pauta')) { await atender(texto, true, sigue); return; }
    if (en && en.tipo === 'cambio' && en.n === null) {   // dolor SIN número junto con cambiar un ejercicio: primero la pregunta; TODO lo pedido espera
      const e0 = { id: enPos(en.pc) || leerDolor(texto, null).id, n: null, pos: null };
      dice(hacerDolor(niegaCambio(texto) ? e0 : enEspera(e0, texto, conTodo(texto, en.pc)))); return;
    }
    if (en && en.tipo === 'cambio' && typeof en.n === 'number') {   // dolor de 0 a 5 junto con un cambio: primero la regla de dolor, con su texto y su registro de siempre; el cambio se propone
      const id = en.retoma || enPos(en.pc), antes = doloresReg.length, t = hacerDolores({ id, n: en.n, pc: null, pos: null, pedido: id ? null : texto, mas: en.mas || null });
      trasDolor = null; if (dolorPend()) { dice(t); return; }   // no se sabe con cuál ejercicio le duele: primero eso, y nada se propone todavía
      dol = { t, doc: doloresReg.length > antes ? (en.mas ? doloresReg.slice(antes) : doloresReg[doloresReg.length - 1]) : null };
    }
    const { orden, descartes, origen } = await conseguirOrden(texto, oido, en);
    ultInt = orden.intencion;
    if (R.alarma()) { dice(recordarAlarma()); return; }
    if (orden.seguridad === 'alarma') { dice(hacerAlarma('modelo')); return; }
    if (orden.seguridad === 'dolor') { dice(hacerDolor({ id: null, n: null, pc: null, pos: null, pedido: null })); return; }
    if (orden.zonas.length) zonasDelDia(orden.zonas);   // la zona adolorida vale todo el día (V05)
    const plan = hacerPlan(orden, descartes), T = plan.tipo, esCam = orden.intencion === 'cambiar_ejercicios', x = { origen, dicho: texto, dolor: dol, antes: en && en.retoma && en.pc.falta ? 'Lo de la rutina que pediste, dímelo después.' : '' };
    if (sigue && !esCam && !hayPedido(texto) && ['nada', 'info', 'pregunta'].includes(T)) { const t = 'Entendido: seguimos. No cambié nada en Hoy.'; E.ui.push({ who: 'a', t }); dice(t); return; }
    if (en && en.tipo === 'preguntar' && /no existe/.test(en.t) && T === 'pregunta') x.antes = 'Ese lugar no existe.';
    const hace = ['cambios', 'duracion', 'pauta'].includes(T) || (esCam && (!conCl || T === 'implementos'));
    if (origen === 'reglas' && T === 'pregunta' && !(en && en.tipo === 'cambio') && prohibidosEn(texto).length) { await atender(texto, true, sigue); return; }   // pide algo que su evaluación prohíbe: se dice antes de preguntar nada
    if (!hace) {
      const vuelve = volviCasa(texto) && (VIS.casa || !(y => y.minutos || y.foco.length)(intencion(texto)));
      if (origen === 'reglas' && (conCl || vuelve || (T === 'rutina' && prohibidosEn(texto).length))) { await atender(texto, true, sigue); return; }
      if ((orden.intencion === 'no_entendido' && !orden.falta) || (T === 'pregunta' && plan.pregunta.que === 'minutos' && !orden.rutina.ajuste && pedido(texto).suelto.length && !pedido(texto).pide)) { await atender(texto, true, sigue); return; }   // lo de siempre: «piernas» a secas, «suma core»… Con falta es un relato y «hazlo hoy»: pregunta el motor
    }
    if (T === 'rutina') E.ultimaIntencion = { accion: 'armar', intencion: { foco: plan.rutina.focos, minutos: plan.rutina.minutosPedidos }, ejercicios: [] };
    if (T === 'pregunta' && plan.pregunta.que === 'minutos' && !orden.rutina.ajuste) { const m = intencion(texto).minutos; if (m && m < 15) x.antes = 'Con ' + m + ' minutos no alcanzo.'; }
    dice(responderPlan(plan, x)); E.focoSuelto = null;
  }
  /* Lo que se puede contestar a una propuesta. Es propio de aquí: M.siNo lo usan las preguntas de seguridad y no se toca.
     Devuelve 'si' o 'no' solo si el mensaje entero es eso; 'duda' si solo trae palabras que también sirven para cerrar la conversación. */
  const RESP = Object.entries({
    si: 'si|sip|sipo|si quiero|claro que si|por supuesto|confirmo|confirmar|confirma|confirmado|confirmalo|lo confirmo|dale|hazlo|aplicalo|de acuerdo',
    no: 'no|nop|nopo|mejor no|no quiero|claro que no|para nada|nada|negativo|incorrecto|eso no|no es eso|no es asi|no confirmo|no lo confirmo|no lo hagas|no hagas nada|no cambies nada|no me cambies nada|cancela|cancelar|cancelalo|cancelala|olvidalo|dejalo|dejala|dejalo asi|dejala asi|dejalo igual|dejala igual|dejalo todo igual|deja todo igual|deja todo asi|dejalo como esta',
    duda: 'ya|listo|bueno|buena|bien|perfecto|ok|okey|okay|vale|claro|correcto|exacto|genial|super|bacan|entendido|asi es|eso es|eso mismo|esta bien|gracias|muchas gracias',
    '': 'po|pues|por favor|porfa|recluta|iarnold|nomas|no mas|entonces|todo'
  }).flatMap(([k, xs]) => xs.split('|').map(x => [x, k])).sort((a, b) => b[0].length - a[0].length);
  function respProp(texto) {
    let t = norm(texto).replace(/[^a-z0-9]+/g, ' ').trim(); const v = new Set();
    while (t) { const x = RESP.find(([y]) => t === y || t.startsWith(y + ' ')); if (!x) return null; if (x[1]) v.add(x[1]); t = t.slice(x[0].length).trim(); }
    return !v.size ? null : v.has('si') && v.has('no') ? 'duda' : v.has('no') ? 'no' : v.has('si') ? 'si' : 'duda';
  }
  const COMO = 'Todavía no cambié nada en Hoy: para hacerlo, toca «Confirmar» o di “confirmar”. Si no lo quieres, di “no”.';
  const reponerProp = (p, antes) => proponer(p.plan, Object.assign({}, p, { antes: antes + COMO }));   // la misma propuesta, otra vez a la vista
  // Con una propuesta o una pregunta abierta: ¿el mensaje la contesta? Lo de seguridad nunca se lee como respuesta.
  async function contestarProp(texto, oido) {
    const p = propPend(); if (esSeg(entender(texto)) || (oido && esSeg(entender(oido)))) return false;
    const c = respProp(texto);
    if (p.plan.tipo !== 'pregunta') { if (!c) return false; if (c !== 'duda') decidirProp(c === 'si', texto); else { E.ui.push({ who: 'u', t: texto }); decir(reponerProp(p, '')); render(); } return true; }
    const parche = c === 'no' ? { intencion: 'conversar' } : M.responderPregunta(P, hoyActual(), p.orden, p.plan.pregunta, { oido: oido || texto, limpio: limpiar(texto) }, { perfil: perfilHoy(), confirmados: E.confirmados, implementos: implLocal(texto), zonas: zonasEn(norm(texto)) });
    if (!parche) return false;
    elegirOpcion(null, parche, texto); return true;
  }
  const frena = () => !!(dudaPend() || dolorPend());   // primero, la pregunta de seguridad
  // La ventana quedó abierta y cambió el día: se dice y se cierra. No escribe Hoy.
  function vencio(dicho) {
    if (!E.prop || propPend() || ocupado || frena()) return false;
    E.prop = null; const t = 'Eso era para otro día y ya venció. No cambié nada en Hoy. Si todavía lo quieres, pídemelo de nuevo.';
    E.ui.push({ who: 'u', t: dicho }, { who: 'a', t }); decir(t); render(); return true;
  }
  function elegirOpcion(k, parche, dicho) {
    if (vencio(dicho || 'Elegí una opción.')) return;
    const p = propPend(); if (!p || p.plan.tipo !== 'pregunta' || ocupado || frena()) return;
    const o = parche ? null : p.plan.pregunta.opciones[k]; if (!parche && !o) return;
    E.ui.push({ who: 'u', t: dicho || o.t + '.' }); E.prop = null;
    if (R.alarma()) { recordarAlarma(); render(); return; }
    const plan = hacerPlan(M.aplicarParche(P, hoyActual(), p.orden, parche || o.parche), [], p.previa);
    if (plan.tipo === 'rutina') E.ultimaIntencion = { accion: 'armar', intencion: { foco: plan.rutina.focos, minutos: plan.rutina.minutosPedidos }, ejercicios: [] };
    E.focoSuelto = null; decir(responderPlan(plan, { origen: p.origen, dicho: p.dicho, previa: p.previa, dolor: p.dolor, no: true })); render();
  }
  // Lo que se escribe es exactamente lo que se mostró: se vuelve a planear y se compara.
  const firma = p => JSON.stringify([p.tipo, !!p.casa, p.sesion || 0, !!p.marcas, !!p.ajusteFuera, p.items, p.ajuste ? p.ajuste.despues : 0, p.tipo === 'rutina' ? [p.rutina.minutosEstimados, p.rutina.bloques.map(b => b.items.map(i => [i.id, i.series]))] : 0]);
  function replanear(p) {
    if (p.plan.casa) return R.st.ia && R.st.ia.bloques ? planCasa() : null;
    return p.armar ? planDeRutina(p.armar) : p.orden ? hacerPlan(p.orden, [], p.previa) : null;
  }
  function decidirProp(si, dicho) {
    if (vencio(dicho || (si ? 'Confirmar.' : 'No, deja todo igual.'))) return;
    const p = propPend(); if (!p || p.plan.tipo === 'pregunta' && si || ocupado || frena()) return;
    E.ui.push({ who: 'u', t: dicho || (si ? 'Confirmar.' : p.plan.tipo === 'pregunta' ? 'Nada, deja todo igual.' : 'No, deja todo igual.') }); E.prop = null;
    if (R.alarma()) { recordarAlarma(); render(); return; }
    let t; datosV = datosPlan(p.plan, p); if (!dicho) dichoProp = p.dicho;
    if (!si) { E.ultimaIntencion = intencionDeHoy(); E.focoSuelto = null; t = (p.dolor ? p.dolor.t : 'Entendido: no cambié nada en Hoy.') + sinCalzar(); E.ui.push({ who: 'a', t, hoy: true }); decir(t); render(); return; }
    const plan = replanear(p);
    if (!plan || firma(plan) !== firma(p.plan)) {
      const CAMBIO = 'Hoy cambió desde que te lo propuse, así que no toqué nada.', otro = plan && ['cambios', 'duracion', 'rutina', 'pauta'].includes(plan.tipo) && !(plan.tipo === 'pauta' && !plan.casa && !plan.items.length && !plan.ajusteFuera);
      if (otro) t = proponer(plan, Object.assign({}, p, { antes: CAMBIO + ' Ahora sería así.' })); else { t = CAMBIO + ' Pídemelo de nuevo.'; E.ui.push({ who: 'a', t }); }
      decir(t); render(); return;
    }
    decir(aplicarPlan(plan, p)); render();
  }
  const clon = x => JSON.parse(JSON.stringify(x ?? null));
  // El único lugar donde un cambio pedido escribe Hoy. Guarda antes una copia, para «Deshacer».
  function aplicarPlan(plan, p) {
    const ia = R.st.ia, ses = ia && ia.bloques ? sesiones.find(s => s.id === ia.sesionId) : null, copia = clon({ cambios: R.st.cambios, ia, ajuste: R.st.ajuste, dejada: R.st.dejada, conf: E.confirmados, lugar: E.lugar, intencion: E.ultimaIntencion, ses });
    let t = '';
    if (plan.tipo === 'cambios') { const z = zonasDelDia([]); t = contarCambios(plan.items.map(i => ({ r: i, dos: aplicarCambio(i, z) })), z); E.ui.push({ who: 'a', t, hoy: true }); [].concat(p.dolor && p.dolor.doc || []).forEach(d => { const u = plan.items.find(i => i.de === d.ejercicio); if (u) completarDolor(d, { accion: 'cambiar', cambio: u.a, pedido: true }); }); }
    else if (plan.tipo === 'duracion') { t = 'Hecho. ' + aplicarDuracion(plan.ajuste, ia, ses); ultimo = { corto: t }; E.ui.push({ who: 'a', t, hoy: true }); }
    else if (plan.casa) { volverACasa(true); t = E.ui[E.ui.length - 1].t; }
    else if (plan.tipo === 'pauta') { t = deshacerCambio(); if (plan.ajusteFuera) extraQ.push({ tipo: 'dosis', t: 'Rondas: vuelven a ser ' + R.rondas() + '.' }); }
    else {
      const n = {}, ok = ponerRutina(plan.rutina, n, true); E.ultimaIntencion = p.armar || { accion: 'armar', intencion: { foco: plan.rutina.focos, minutos: plan.rutina.minutosPedidos }, ejercicios: [] };
      t = ok ? '¡Misión aceptada! Rutina nueva en Hoy.' + (plan.marcas ? ' ' + MARCADO : '') : 'No pude poner esa rutina en Hoy.'; E.ui.push({ who: 'a', t, n: ok ? { resumen: n.resumen } : n, hoy: ok });
    }
    lote = { plan, copia }; return t;
  }
  // Menos rondas (pauta) o menos series y ejercicios (rutina de IArnold). Devuelve qué hizo.
  function aplicarDuracion(a, ia, ses) {
    const d = a.despues;
    if (a.tipo === 'pauta') { R.ajustar(d.rondas < R.phase().r ? { rondas: d.rondas, minutos: d.minutos } : null); extraQ.push({ tipo: 'dosis', t: 'Rondas: ' + a.antes.rondas + ' → ' + d.rondas + '. Unos ' + a.antes.minutos + ' → unos ' + d.minutos + ' minutos.' }); return a.texto; }
    ia.bloques = clon(d.bloques); ia.minutosEstimados = d.minutos; ia.texto = String(ia.texto || '').replace(/^Unos \d+ minutos(?: \(pediste \d+\))?/, 'Unos ' + d.minutos + ' minutos');
    if (R.st.cambios && R.cambios()) R.st.cambios = Object.keys(d.cambios || {}).length ? Object.assign({}, R.st.cambios, { items: clon(d.cambios) }) : null;
    if (ses) {   // el registro guarda sus propias series: quedan las mismas que en Hoy
      const van = {}; ia.bloques.forEach(b => b.items.forEach(([id, r]) => { const m = /^\s*(\d+)\s*×/.exec(r || ''); van[id] = b.t === 'Bloque principal' && m ? +m[1] : 0; }));
      ses.items = ses.items.filter(i => i.id in van).map(i => van[i.id] ? Object.assign(i, { series: van[i.id] }) : i); ses.minutosEstimados = d.minutos; ses.ajustes = (ses.ajustes || []).concat({ en: new Date().toISOString(), de: a.antes.minutos, a: d.minutos });
      if (E.sesion && E.sesion.id === ses.id) E.sesion = ses; guardar(ses);
    }
    extraQ.push({ tipo: 'dosis', t: 'Duración: unos ' + a.antes.minutos + ' → unos ' + d.minutos + ' minutos.' });
    R.save(); sincronizarFuera(); if (R.cur === 'hoy') R.renderHoy(); return a.texto;
  }
  function deshacerLote(l) {   // el botón «Deshacer» de la ventana: deja Hoy como estaba antes de «Confirmar»
    const c = clon(l.copia), tipo = l.plan.tipo, pon = (k, v) => { if (v) R.st[k] = v; else delete R.st[k]; };
    if (tipo === 'rutina') { const s = R.st.ia && sesiones.find(y => y.id === R.st.ia.sesionId); if (s) { s.deshecha = true; guardar(s); } E.rutina = null; }
    if (l.plan.casa) { E.confirmados = c.conf; E.lugar = c.lugar; guardarImpl(); }
    if (tipo === 'duracion' && l.plan.ajuste.tipo === 'pauta') extraQ.push({ tipo: 'dosis', t: 'Rondas: vuelven a ser ' + l.plan.ajuste.antes.rondas + '.' });
    if (tipo === 'duracion' && l.plan.ajuste.tipo === 'ia') { extraQ.push({ tipo: 'dosis', t: 'Duración: vuelve a unos ' + l.plan.ajuste.antes.minutos + ' minutos.' }); if (c.ses) guardar(c.ses); }
    if (tipo === 'pauta' && c.ajuste) extraQ.push({ tipo: 'dosis', t: 'Rondas: vuelven a ser ' + c.ajuste.rondas + '.' });
    R.st.cambios = c.cambios; R.st.ia = c.ia; pon('ajuste', c.ajuste); pon('dejada', c.dejada); E.ultimaIntencion = c.intencion;
    E.sesion = c.ia ? sesiones.find(s => s.id === c.ia.sesionId) || null : E.sesion;
    if (tipo === 'rutina' || l.plan.casa) R.olvidar('hoy');
    R.save(); sincronizarFuera(); if (R.cur === 'hoy') R.renderHoy();
    if (tipo === 'cambios') l.plan.items.forEach(i => guardarCambio({ id: 'c' + Date.now() + '-' + (++nCam), tipo: 'cambio', creada: new Date().toISOString(), fecha: R.today(), deshecho: true, pos: i.pos, clave: R.clave() }));
    const de = l.plan.items.map(i => nomE(i.de)), t = tipo === 'cambios' ? 'Hecho: deshice ' + (de.length > 1 ? 'los ' + de.length + ' cambios. ' : 'el cambio. ') + yLista(de) + (de.length > 1 ? ' vuelven a su lugar en Hoy.' : ' vuelve a su lugar en Hoy.') : 'Hecho: Hoy quedó como estaba antes.';
    E.ui.push({ who: 'u', t: 'Deshacer.' }, { who: 'a', t, hoy: true }); decir(t);
  }

  // El mensaje no era un pedido nuevo (o no se entendió) y había una propuesta o una pregunta abierta: sigue abierta y a la vista.
  function volverAProponer(p, texto) {
    const noEnt = !!E.prop && !!E.prop.orden && E.prop.orden.intencion === 'no_entendido', u = E.ui[E.ui.length - 1];
    if (R.alarma() || dudaPend() || dolorPend() || esSeg(entender(texto)) || E.pendientes || E.rearmar || (E.prop && !noEnt) || !['', 'no_entendido', 'conversar', 'preguntar_informacion'].includes(ultInt)) return;
    if (u && u.retry) { E.prop = p; return; }   // quedó un «Reintentar»: la propuesta sigue en Hoy
    if (noEnt && u && u.prop) E.ui.pop();
    if (p.plan.tipo !== 'pregunta') { reponerProp(p, noEnt ? 'No te entendí. ' : 'Tu propuesta sigue abierta. '); return; }
    proponer(p.plan, Object.assign({}, p, { antes: !noEnt ? 'Me falta tu respuesta.' : /^No te entendí/.test(p.plan.pregunta.texto) ? '' : 'No entendí esa respuesta.' }));   // la misma pregunta, con sus botones
  }

  // sigue: viene de «No, sigue»: el mensaje ya está en el chat y se atiende sin volver a preguntar por la alarma (V17-F3).
  async function enviar(texto, mostrar = true, sigue = false, oido = '') {
    texto = texto.trim(); if (!texto || ocupado) return;
    const escrito = texto, oculto = !mostrar;
    if (mostrar && E.focoSuelto && !dolorPend() && !dudaPend() && /^(?:unos |como )?\d{2,3}\W*$/i.test(texto)) texto = texto.replace(/\W+$/, '') + ' minutos';   // le pregunté cuánto tiempo tiene: «20»
    if (mostrar && E.focoSuelto) { const p = pedido(texto); if (!p.pide || p.foco.length) E.focoSuelto = null; }   // «piernas» a secas solo espera los minutos del mensaje siguiente
    if (mostrar && !sigue && dudaPend()) { const x = entender(texto); if (x && x.tipo === 'respDuda') { await resolverDuda(x.si, texto); return; } }
    if (mostrar && !sigue && !dudaPend() && E.pendientes) { const c = M.siNo(texto); if (c) { await confirmar(c === 'si'); return; } }   // V17-D: «sí» y «no» escritos o dictados valen como los botones
    if (mostrar && !sigue && !dudaPend() && E.rearmar) { const c = M.siNo(texto); if (c) { decidirRearmar(c === 'si'); return; } soltarRearmar(); }   // V17-F
    if (mostrar && !sigue && !dudaPend() && !dolorPend() && propPend() && await contestarProp(texto, oido)) return;   // V18: con una propuesta abierta, el mensaje se lee primero como respuesta
    const abierta = mostrar && !sigue && propPend() ? E.prop : null; ultInt = '';
    if (mostrar) E.prop = null;   // la reemplaza un pedido nuevo que se entiende, o algo de seguridad; si no, vuelve al final
    ocupado = true; $('iaEnviar').disabled = true; aviso('');
    if (mostrar && !sigue) E.ui.push({ who: 'u', t: escrito, env: true });
    const dicho = texto; E.pendientes = E.sigue = null;
    try {
      renderLog();
      const en = mostrar ? retomar(entender(texto, sigue), texto, abierta) : null;   // V07: con tolerancia a lo que entrega el reconocimiento de voz
      const repite = dolorPend() && !(en && en.retoma) && !(en && ['dolor', 'salida', 'duda', 'noDolor', 'alarma', 'pausa'].includes(en.tipo)); if (E.dolorPend && !dolorPend()) soltarDolor();
      const V17 = { duda: () => hacerDuda(en, texto), alarma: () => hacerAlarma(en.cual, texto), pausa: () => recordarAlarma(en), esDolor: () => conZona(texto, () => hacerEsDolor(en)), noDolor: () => hacerNoDolor(en), salida: () => conZona(texto, () => hacerSalida(en)), dolor: () => conZona(texto, () => hacerDolores(Object.assign({ zonas: zonasEn(norm(texto)) }, en))) };
      if (repite) { const t = repetirDolor(texto); if (sample && !sinClaude) E.chat.push({ role: 'user', content: texto }, { role: 'assistant', content: t }); decir(t); }
      else if (en && V17[en.tipo]) { const t = V17[en.tipo](); if (sample && !sinClaude) E.chat.push({ role: 'user', content: texto }, { role: 'assistant', content: t }); decir(t); if (trasDolor) { texto = trasDolor; trasDolor = null; mostrar = false; await atenderPedido(texto, '', sigue, entender(texto, true)); } }
      else if (mostrar) await atenderPedido(texto, oido, sigue, en);
      else await atender(texto, false, sigue);
    } catch (e) {
      const c = e && e.code;
      const trabado = () => R.alarma() ? recordarAlarma() : E.ui.push({ who: 'a', t: 'Se me trabó ese pedido. Revisa Hoy y dímelo de otra forma.' });
      if (!c && (sinClaude || !sample)) trabado();   // ya era local: repetirlo falla igual
      else if (!c || SIN_CLAUDE.includes(c)) {
        sinClaude = true; aviso('Sigo en modo sin Claude: IArnold responde con textos fijos y arma tu rutina igual.');
        if (R.alarma() || dudaPend() || dolorPend()) trabado(); else try { sinRespuesta(texto, oculto); } catch { trabado(); }
      }
      else if (c === 'refused') { if (mostrar) E.ui.pop(); aviso('Claude no respondió a eso. Prueba con otra frase.'); }
      else { E.reintento = texto; E.reintOculto = oculto; const u = E.ui[E.ui.length - 1]; if (u && u.who === 'u' && u.env) u.env = false; E.ui.push({ who: 'a', t: c === 'cancelled' ? 'Detenido. No cambié nada en Hoy.' : c === 'rate_limited' && e.reason === 'usage_limit' ? 'Llegaste al límite de uso de Claude. Prueba más tarde.' : c === 'rate_limited' ? 'Demasiadas órdenes seguidas. Espera un momento y reintenta.' : 'Se cortó la comunicación con la base. Reintenta cuando quieras.', retry: true }); }
    } finally {   // pase lo que pase, IArnold y el micrófono de Hoy quedan libres
      ocupado = false; $('iaEnviar').disabled = $('iaFab').disabled = reaccionando;
      if (E.pendientes) E.lugarPend = lugarDe(dicho) || null;
      if (abierta) volverAProponer(abierta, escrito);
      render();
    }
  }

  async function confirmar(si) {
    const pend = E.pendientes || [], lugar = E.lugarPend, sg = E.sigue; E.pendientes = null; E.lugarPend = null; E.sigue = null;
    if (R.alarma()) { recordarAlarma(); render(); return; }   // V17-A
    if (!si) { E.ui.push({ who: 'u', t: 'No, eso no es lo que tengo.' }); E.ui.push({ who: 'a', t: 'Entendido. Dime o muéstrame lo que sí tienes.' }); if (sample && !sinClaude) E.chat.push({ role: 'user', content: 'No confirmo esos implementos.' }, { role: 'assistant', content: 'Entendido.' }); render(); return; }
    const conf = M.confirmadosValidos(P, E.confirmados);
    E.confirmados = E.reemplazar ? pend.slice() : [...new Set([...conf, ...pend])]; if (lugar) E.lugar = lugar; guardarImpl();
    E.ui.push({ who: 'u', t: 'Sí, confirmo: ' + (pend.map(nomImpl).join(', ') || 'solo mi peso corporal') + '.' });
    // V18: confirmar implementos cambia solo esa lista. Si la rutina de Hoy ya no calza, se dice y se propone otra: sale recién con «Confirmar».
    const f = noCalza(); if (f.length) { E.ui.push({ who: 'a', t: 'Cambio de terreno: ' + usaFalta(f) + '. Todavía no la cambié.' }); if (!E.ultimaIntencion) E.ultimaIntencion = intencionDeHoy(); }
    if (sg) { decir(responderPlan(hacerPlan(sg.orden), sg)); render(); return; }   // V18: lo que pidió junto con sus implementos
    if (!E.ultimaIntencion) { E.ui.push({ who: 'a', t: '¡Arsenal registrado! Ahora dime qué quieres trabajar y cuánto tiempo tienes.' }); render(); return; }
    if (sample && !sinClaude) await enviar('Confirmé mis implementos: ' + (E.confirmados.join(', ') || 'solo mi peso corporal') + '. Arma la rutina de nuevo con lo mismo que pedí.', false);
    else { decir(rutinaOTexto(E.ultimaIntencion, SIN_ARSENAL(), {})); render(); }
  }

  async function fotos(files) {
    files = [...files].filter(f => f.type.startsWith('image/')); if (!files.length || ocupado) return;
    if (dudaPend()) { hacerDuda({ cuales: E.duda.cuales }, ''); render(); return; }   // V17-F3
    if (dolorPend()) { repetirDolor(); render(); return; }   // V17-V2
    const abierta = propPend() && E.prop.plan.tipo !== 'pregunta' ? E.prop : null, sigueAbierta = () => { if (abierta && !E.pendientes && !E.prop && !R.alarma() && !frena()) reponerProp(abierta, 'Tu propuesta sigue abierta. '); };   // V18: una foto que no sirve no descarta la propuesta
    E.prop = null; E.ui.push({ who: 'u', t: 'Envié ' + files.length + (files.length > 1 ? ' fotos' : ' foto') + ' de mis implementos.' });
    let puede = false;
    if (sample && !sinClaude) { try { puede = !!(await conTope(sample.limits(), 8000, true))?.images; } catch { puede = true; } }
    if (!puede) { E.ui.push({ who: 'a', t: 'Sin Claude no puedo mirar fotos. Escríbeme qué implementos tienes.' }); sigueAbierta(); render(); return; }
    ocupado = true; $('iaEnviar').disabled = true; aviso('IArnold está mirando las fotos…'); renderLog();
    try {
      const dt = new DataTransfer(); files.forEach(f => dt.items.add(f));
      ctrl = new AbortController(); renderLog(); const r = await conTope(sample.json(M.promptFoto(P), { images: dt.files, modelTier: 'default', cache: false, signal: ctrl.signal }), 45000);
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
    sigueAbierta(); aviso(''); ocupado = false; $('iaEnviar').disabled = $('iaFab').disabled = reaccionando; render();
  }

  /* ---------- Eventos ---------- */
  // V17-D: el campo crece hasta 4 líneas. Todo lo que cambie su texto desde el código pasa por ponerTxt.
  function crecer() { const c = $('iaTxt'); c.style.height = ''; if (c.offsetParent && c.scrollHeight > c.clientHeight) c.style.height = Math.min(c.scrollHeight + 2, 116) + 'px'; }
  function ponerTxt(v) { const c = $('iaTxt'); c.value = v; crecer(); c.scrollTop = c.scrollHeight; pintar(IA); }
  $('iaTxt').addEventListener('input', crecer);
  $('iaTxt').addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); if (!$('iaEnviar').disabled) mandar(IA); } });
  // Los botones de los mensajes, en el chat y en la ventana «Qué cambió». Toda respuesta pasa por reaccion().
  function tocarMsj(ev) {
    const b = ev.target.closest('button[data-c]'); if (!b) return; const c = b.dataset.c;
    if (c === 'hoy') { if (panelAbierto) cerrarPanel(); else R.show('hoy', true); return; }
    if (c === 'parar') { if (ctrl && ctrl.parar) ctrl.parar(); return; }
    if (ocupado || reaccionando) return;
    if (c === 'retry') { const t = E.reintento, oc = !!E.reintOculto; if (oc && R.alarma()) { recordarAlarma(); render(); return; } E.ui.pop(); if (!oc && E.ui.length && E.ui[E.ui.length - 1].who === 'u') E.ui.pop(); reaccion(() => enviar(t, !oc), oc ? undefined : { dicho: t, envio: true }); return; }
    const hacer = { rsi: () => decidirRearmar(true), rno: () => decidirRearmar(false), dsi: () => resolverDuda(true), dno: () => resolverDuda(false), esd: () => enviar(b.textContent), dol: () => enviar(b.textContent + (/^\d+$/.test(b.textContent) ? ' de 10' : '')), alta: () => pedirAlta(b.textContent), altasi: () => confirmarAlta(true), altano: () => confirmarAlta(false), si: () => confirmar(true), no: () => confirmar(false), propSi: () => decidirProp(true), propNo: () => decidirProp(false), opc: () => elegirOpcion(+b.dataset.k) }[c];
    if (/^(?:prop|opc)/.test(c) && Date.now() - tProp < 600) return;   // V18: el segundo toque de un doble toque no confirma lo que recién apareció
    if (hacer) reaccion(hacer);
  }
  $('iaLog').addEventListener('click', tocarMsj);
  $('iaFotoB').addEventListener('click', () => $('iaFoto').click());
  $('iaFoto').addEventListener('change', ev => { const fs = [...ev.target.files]; ev.target.value = ''; reaccion(() => fotos(fs)); });
  const zona = $('v-ia');
  zona.addEventListener('dragover', ev => ev.preventDefault());
  zona.addEventListener('drop', ev => { ev.preventDefault(); const fs = [...ev.dataTransfer.files]; reaccion(() => fotos(fs)); });
  document.querySelector('nav').addEventListener('click', ev => { const b = ev.target.closest('button'); if (b && b.dataset.v === 'ia') { renderLog(R.recordada && visto === E.ui.length); crecer(); } else if (b) pararVoz(); });   // V17-C: al salir de la pestaña no queda grabando; el texto sigue en el campo

  // La app avisa cuando se termina, se deshace o se deja la rutina de IArnold en Hoy.
  document.addEventListener('iarnold:hecha', ev => {
    const ses = marcarSesion(ev.detail, true), ms = ses ? ses.items.filter(i => typeof i.hechas === 'number') : [], suma = k => ms.reduce((s, i) => s + i[k], 0);
    E.ui.push({ who: 'a', t: '¡Misión cumplida, recluta! Registré la sesión' + (ms.length ? ', con ' + suma('hechas') + ' de ' + suma('series') + ' series marcadas.' : '.') + (VIS.pauta ? ' Hoy vuelve a la pauta de tu kinesiólogo.' : ' Cuando quieras otra, pídemela.') }); renderLog();
  });
  document.addEventListener('iarnold:deshecha', ev => marcarSesion(ev.detail, false));
  document.addEventListener('iarnold:serie', ev => marcarSesion(ev.detail, false));   // V17-D
  let antesRot = null;   // V17-D: para «Deshacer»
  document.addEventListener('iarnold:rotacion-deshecha', () => {
    if (antesRot) Object.assign(E, antesRot); antesRot = null;
    E.ui.push({ who: 'a', t: 'Hecho: tu rutina está de vuelta en Hoy, como la dejaste.' }); renderLog();
  });
  document.addEventListener('iarnold:rotacion', () => {
    antesRot = { rutina: E.rutina, ultimaIntencion: E.ultimaIntencion };
    E.rutina = null; E.ultimaIntencion = null;
    E.ui.push({ who: 'a', t: 'Entendido: volviste a la pauta de tu kinesiólogo. Cuando cambies de terreno, aquí estoy.' }); renderLog();
  });

  /* ---------- V05: botón flotante en Hoy y panel con el mismo chat ---------- */
  // El panel no copia el chat: mueve los mismos nodos (mismos id y listeners) y al cerrar los devuelve a #v-ia.
  const MOVER = ['iaAviso', 'iaLog', 'iaVivo', 'iaF', 'iaVozW'];
  let scrollAntes = 0, foco0 = null;
  function syncFab() { $('iaFab').hidden = panelAbierto || capaOn || !$('v-hoy').classList.contains('on') || (!R.circuito().length && !VIS.pauta); }   // V17-B: sin rutina en Hoy no hay ejercicio que cambiar
  document.addEventListener('iarnold:pintado', () => { pintarPregunta(); syncFab(); if ($('iaFab').hidden) $('iaGlobo').hidden = true; });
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
    body.appendChild($('iaVozW')); body.appendChild($('iaAviso')); body.appendChild($('iaLog')); body.appendChild($('iaVivo'));
    pn.appendChild($('iaF'));
    panelAbierto = true; pn.hidden = false; syncFab(); R.entrarCapa(); crecer();
    document.documentElement.classList.add('lock');
    renderLog(); ajustarPanel();
    pn.focus({ preventScroll: true });
  }
  function cerrarPanel() {
    if (!panelAbierto) return;
    if (V && V.L === IA) pararVoz();   // V17-C
    const vIa = $('v-ia'), reg = $('iaReg');
    MOVER.forEach(id => vIa.insertBefore($(id), reg));
    panelAbierto = false; $('iaPanel').hidden = true; R.salirCapa(); crecer();
    document.documentElement.classList.remove('lock');
    window.scrollTo(0, scrollAntes);
    syncFab();
    const f = $('iaFab'); (foco0 && foco0.isConnected && foco0 !== document.body ? foco0 : f).focus({ preventScroll: true });
  }
  $('iaCerrar').addEventListener('click', cerrarPanel);
  R.capas.unshift({ abierta: () => cambioOn, cerrar: () => cerrarCambio() }, { abierta: () => panelAbierto, cerrar: cerrarPanel }, { abierta: () => capaOn, cerrar: () => cerrarCapa() });   // V17-D: botón «atrás»
  // V17-D: con el panel o la capa abiertos, el tabulador da la vuelta dentro.
  document.addEventListener('keydown', ev => {
    const d = ev.key !== 'Tab' ? null : cambioOn ? $('iaCambio') : panelAbierto ? $('iaPanel') : capaOn ? capa : null; if (!d) return;
    const f = [...d.querySelectorAll('button,textarea,input:not([type=file])')].filter(x => !x.disabled && x.offsetParent), a = document.activeElement; if (!f.length) return;
    if (ev.shiftKey ? a === f[0] || !f.includes(a) : a === f[f.length - 1] || !f.includes(a)) { ev.preventDefault(); f[ev.shiftKey ? f.length - 1 : 0].focus(); }
  });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && cambioOn) cerrarCambio(); else if (ev.key === 'Escape' && panelAbierto) cerrarPanel(); else if (ev.key === 'Escape' && capaOn) cerrarCapa(); });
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
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const REINICIA = !VOZ.esIOS(navigator);   // V17-C: si el navegador corta en una pausa, seguir escuchando. Para apagarlo en todas partes, poner false.
  const MOTIVO = { hidden: 'la página dejó de estar a la vista' };
  // V05: en pantalla táctil no se habla de Windows + H; con mouse sí.
  const TACTIL = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  const TECLADO = TACTIL ? 'Escribe, o usa el micrófono de tu teclado.' : 'Escribe, o usa el micrófono del teclado del celular (en Windows: tecla Windows + H).';
  const DICTA = 'Toca el micrófono de tu teclado y dicta.' + (TACTIL ? '' : ' En Windows: tecla Windows + H.');
  const MIC_MSG = {
    cargando: TACTIL ? 'Claude aún no entrega el dictado (la app del celular no lo hace). ' + DICTA : 'El dictado todavía se está conectando. Prueba de nuevo en unos segundos.',
    no: (TACTIL ? 'La app de Claude del celular no entrega el micrófono a esta página. ' : 'Aquí Claude no da dictado. ') + DICTA,
    fuera: 'En este navegador no hay dictado. ' + DICTA,
    negado: 'No diste permiso al micrófono. ' + DICTA
  };
  const ESCUCHO = 'Te escucho. Al terminar, toca el cuadrado rojo.', REVISA = 'Revísalo y toca Enviar.', OCUPADO = 'Espera a que termine de responder.';
  function vibrar(x) { try { if (navigator.vibrate) navigator.vibrate(x); } catch { } }   // V17-C: corta al empezar y al terminar; iPhone no la tiene
  const VOZ_ERR = {
    'no-speech': 'No escuché nada. Toca el micrófono y habla.',
    network: 'Sin conexión: el reconocimiento de voz del navegador necesita internet. ' + TECLADO,
    'audio-capture': 'No encontré un micrófono. ' + DICTA,
    mudo: 'El micrófono no respondió. ' + TECLADO,
    aborted: 'El teléfono cortó el micrófono. Tócalo de nuevo para seguir.'
  };
  // Sin permiso en el navegador: se puede dar y volver a tocar. 'service-not-allowed' no es de la persona: el servicio de voz no está disponible.
  const avisoPermiso = f => f.error === 'service-not-allowed'
    ? 'El servicio de dictado no está disponible para esta página. ' + (VOZ.esIOS(navigator) ? 'Revisa que Dictado esté activado en Ajustes, General, Teclado. ' : '') + TECLADO
    : 'No diste permiso al micrófono. Actívalo en los permisos de esta página, en tu navegador, y toca el micrófono de nuevo. Mientras tanto: ' + TECLADO.charAt(0).toLowerCase() + TECLADO.slice(1);
  // V17-C: por qué se cortó, cuando ya había texto (nunca se bota lo dictado).
  const corteVoz = f => f.como === 'oculta' ? 'Dejé de escuchar porque saliste de la página.' : f.error === 'network' ? 'Se cortó la conexión.' : f.error === 'audio-capture' ? 'Se perdió el micrófono.' : 'Se cortó el micrófono.';
  const avisoVoz = f => f.como === 'oculta' ? corteVoz(f) : VOZ_ERR[f.error] || (f.error ? 'No se pudo usar el micrófono. ' + TECLADO : VOZ_ERR['no-speech']);

  /* ---------- V17-V: una sola caja de voz para los dos lugares (pestaña IArnold y capa de Hoy) ----------
     Un botón principal que cambia: micrófono → píldora (✕, barras y tiempo, ■) → Enviar cuando hay texto. Dictar nunca envía: el texto queda en la caja.
     fase: '' | activando | escuchando | procesando. t: cuándo cambió la fila, para no recibir un segundo toque que venía para el botón de antes.
     dichos: lo dictado que está en la caja, tal como se oyó (oi) y como se puso (puesto). ult: lo último que se canceló o borró. */
  const IA = { p: 'ia', donde: 'IArnold' }, HOY = { p: 'iaCapa', donde: 'Hoy' };
  [IA, HOY].forEach(L => Object.assign(L, { fase: '', t: 0, dichos: [], dics: [], ult: null, recien: false, tRec: null }));
  const el = (L, n) => $(L.p + n), GUARDA = 500, LEER = 1200, pronto = L => Date.now() - L.t >= GUARDA;
  const ALTERNATIVAS = 3;   // V07: maxAlternatives del reconocimiento. Sin verificar en teléfono; para volver atrás, poner 1.
  const CALMA = 700, RECUPERA = 8000;
  const AYUDA = 'Di, por ejemplo: “cambia el segundo por uno de piernas”.';
  let V = null, reloj = null, tCalma = null, dictParando = false;   // V: el dictado en curso, uno a la vez
  let procesando = false, dicActual = null, tGlobo = null, yGlobo = 0;   // dicActual: la entrada del registro del último mensaje dictado
  const capa = $('iaCapa'), fab = $('iaFab');
  const vozLista = () => (dictEstado === 'fuera' && !!SR) || (dictEstado === 'ok' && !!dict);
  const msg = (L, t) => { el(L, 'MicMsg').textContent = t || ''; }, micMsg = t => msg(IA, t);
  const nCmp = s => norm(s).replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
  function pintar(L) {
    const f = L.fase, c = el(L, 'Txt'), hay = !!c.value.trim(), pil = el(L, 'Rec');
    pil.hidden = !f; el(L, 'Fila').hidden = !!f; pil.classList.toggle('viva', f === 'escuchando'); if (f !== 'escuchando') pil.classList.remove('habla');
    el(L, 'RecE').textContent = f === 'activando' ? 'Activando el micrófono…' : f === 'procesando' ? 'Procesando…' : '';
    el(L, 'Mic').hidden = hay; el(L, 'Enviar').hidden = el(L, 'Mas').hidden = !hay; el(L, 'Borrar').hidden = !hay || !!f; c.readOnly = !!f;
    el(L, 'Oi').hidden = !!f || !L.dichos.some(d => !VOZ.mismoDicho(d.oi, d.puesto) && c.value.includes(d.puesto));
    el(L, 'Recup').hidden = !L.ult || !!f || (hay && !L.recien);
    if (L.ult) { el(L, 'RecupT').textContent = L.recien ? L.ult.que + ' · ' : ''; el(L, 'RecupB').textContent = L.recien ? 'Recuperar' : 'Recuperar el último dictado'; }
  }
  function fase(L, f) { L.fase = f; L.t = Date.now(); pintar(L); }
  function poner(L, t) { if (L === IA) { ponerTxt(t); return; } const c = el(L, 'Txt'); c.value = t; c.scrollTop = c.scrollHeight; pintar(L); }
  const juntar = (a, b) => (a && b ? a + ' ' + b : a || b);
  function textoV(x) {   // finales + parcial. Con el dictado de Claude, si el parcial ya trae lo acumulado, no se repite.
    const fin = x.segs.map(a => a[0]).join(' ').trim(), p = x.parcial.trim();
    return x.motor === 'Claude' && p && fin && nCmp(p).startsWith(nCmp(fin)) ? p : VOZ.unir(x.segs, x.parcial);
  }
  const mostrar = x => poner(x.L, juntar(x.base, textoV(x)));
  // V17-C: barras bajas mientras escucha, altas cuando llega voz (clase «habla»).
  function hablando(on) {
    if (!V) return; const d = el(V.L, 'Rec'); clearTimeout(tCalma); d.classList.toggle('habla', on && V.L.fase === 'escuchando');
    if (on) tCalma = setTimeout(() => d.classList.remove('habla'), CALMA);
  }
  function tic() { if (!V) return; const s = Math.floor((Date.now() - V.t0) / 1000); el(V.L, 'RecT').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function vivo(x) {   // el micrófono ya oye: recién aquí aparecen las barras, el tiempo y ■. No se repite al reabrir la sesión.
    x.t0 = Date.now(); fase(x.L, 'escuchando'); msg(x.L, ESCUCHO); vibrar(30); clearInterval(reloj); tic(); reloj = setInterval(tic, 500);
    if (document.hidden && x.v) x.v.ocultar();
  }
  // Dentro del toque, sin esperas antes de start().
  function dictar(L) {
    if ((ocupado || reaccionando) && !V) { msg(L, OCUPADO); setTimeout(() => { if (el(L, 'MicMsg').textContent === OCUPADO) msg(L, ''); }, 4000); }
    if (V || ocupado || reaccionando) return;
    if (!vozLista()) { if (L === HOY) sinVoz(); else { micMsg(MIC_MSG[dictEstado] || MIC_MSG.no); $('iaTxt').focus(); } return; }   // V06: abre el teclado del teléfono para dictar con él
    const claude = dictEstado === 'ok', x = V = { L, motor: claude ? 'Claude' : 'Chrome', base: el(L, 'Txt').value.trim(), segs: [], crudo: [], parcial: '', t0: 0, v: null, fin: null };
    const falla = (m, panel) => { if (V !== x) return; V = null; fase(L, ''); if (panel && L === HOY) sinVoz(m); else { msg(L, m); if (panel) $('iaTxt').focus(); } };
    L.recien = false; clearTimeout(L.tRec); msg(L, 'Si aparece un aviso de permiso, acéptalo.'); fase(L, 'activando');
    if (claude) {
      dict.start().catch(e => {
        const c = e && e.code; if (c === 'not_granted') dictEstado = 'negado';
        falla(c === 'not_granted' ? MIC_MSG.negado : c === 'dismissed' ? 'No se activó el micrófono. Tócalo de nuevo para intentarlo.' : 'No se pudo activar el dictado. ' + TECLADO, c === 'not_granted');
      });
      return;
    }
    x.v = VOZ.crear({
      SR, alternativas: ALTERNATIVAS, reinicia: REINICIA, silencio: 0,   // V17-V: en ningún lugar termina por silencio; el final lo decide la persona
      alEstado: e => { if (V !== x) return; if (e === 'escuchando') vivo(x); else { clearInterval(reloj); fase(L, 'procesando'); msg(L, ''); } },
      alTexto: d => { if (V !== x) return; Object.assign(x, { segs: d.segs, crudo: d.crudo, parcial: d.parcial }); mostrar(x); },
      alVoz: hablando,
      alAviso: s => { if (V !== x) return; msg(L, 'Te quedan ' + s + ' s.'); vibrar(60); },
      alFin: f => terminado(x, f)
    });
    try { x.v.iniciar(); } catch (e) { falla('No se pudo activar el micrófono. ' + DICTA, true); }
  }
  const finClaude = (x, como, error) => ({ como, error: error || null, texto: textoV(x), segs: x.segs, parcial: x.parcial, crudo: x.segs.map(a => ({ n: 1, a: [{ t: a[0], c: null }] })), ms: x.t0 ? Date.now() - x.t0 : undefined });
  function pararVoz() {   // terminar: el texto queda en la caja
    const x = V; if (!x || x.L.fase === 'procesando') return;
    if (x.v) { x.v.terminar('toque'); return; }
    x.fin = 'toque'; clearInterval(reloj); fase(x.L, 'procesando'); msg(x.L, ''); dict.stop().catch(() => { });
    setTimeout(() => { if (V === x) { dictParando = true; terminado(x, finClaude(x, 'toque')); } }, VOZ.TIEMPOS.FIN);
  }
  // Terminó el dictado (por ■, el tope, un corte o un error): el texto queda en la caja y nada se envía.
  function terminado(x, f, aviso) {
    if (V !== x) return;
    const L = x.L, dest = VOZ.destino(f); V = null; clearInterval(reloj); clearTimeout(tCalma); poner(L, x.base);
    let m = '', elegido = null;
    if (f.texto) {
      elegido = elegir(f);   // V17-V2: los dos lugares, por el mismo camino
      const puesto = VOZ.limpiar(elegido, !!x.base && !/[.!?…]$/.test(x.base));
      L.dichos.push({ oi: f.texto, puesto }); L.ult = null; poner(L, juntar(x.base, puesto));
      m = dest === 'conservar' ? corteVoz(f) + ' Lo que alcancé a escuchar quedó en la caja.' : f.como === 'tope' ? 'Llegaste al máximo de un minuto. Tu texto quedó en la caja: ' + REVISA.toLowerCase() : f.como === 'navegador' ? 'Dejé de escuchar. ' + REVISA : REVISA;
    } else if (dest === 'negado') m = avisoPermiso(f);   // sin tocar dictEstado: si después da el permiso, el próximo toque escucha
    else if (x.t0 || f.error) m = aviso || avisoVoz(f);
    else if (f.como === 'navegador') m = aviso || 'No se activó el micrófono. Tócalo de nuevo.';
    fase(L, ''); msg(L, m); if (x.t0) vibrar(20);
    if (f.texto) { L.tEnv = Date.now() + LEER; const b = el(L, 'Enviar'); b.classList.add('espera'); b.setAttribute('aria-disabled', 'true'); clearTimeout(L.tEsp); L.tEsp = setTimeout(() => { b.classList.remove('espera'); b.removeAttribute('aria-disabled'); }, LEER); }   // V17-V2: un toque de más sobre ■ no envía lo que no se ha leído
    if (!f.texto && !m) return;   // se terminó antes de que el micrófono se activara
    const id = guardarDic(nuevaDic(Object.assign(VOZ.registro(f), { donde: L.donde, motor: x.motor, app: f.texto ? '(sin enviar)' : m }, elegido && elegido !== f.texto ? { elegido } : {})));
    if (f.texto) L.dics.push(id);
    else if (dest === 'negado' || dest === 'escribir') { if (L === HOY) sinVoz(m); else if (dest === 'negado') $('iaTxt').focus(); }
  }
  function ofrecerRec(L, ult) { L.ult = ult; L.recien = true; clearTimeout(L.tRec); L.tRec = setTimeout(() => { L.recien = false; pintar(L); }, RECUPERA); }
  function cancelar(L) {   // ✕ de la píldora: la caja queda como estaba y lo dicho se puede recuperar
    const x = V; if (!x || x.L !== L) return;
    let f; V = null; clearInterval(reloj); clearTimeout(tCalma);
    if (x.v) f = x.v.cancelar(); else { f = finClaude(x, 'cancelado'); dictParando = true; dict.stop().catch(() => { }); }
    poner(L, x.base); msg(L, '');
    if (f && f.texto) ofrecerRec(L, { que: 'Lo cancelaste', t: f.texto, dics: [guardarDic(nuevaDic(Object.assign(VOZ.registro(f), { donde: L.donde, motor: x.motor, app: '(cancelado: no se envió)' })))] });   // V17-C: sirve para saber qué escribió mal
    fase(L, '');
  }
  // V07: con las alternativas del reconocimiento se queda con la que el parser entiende mejor; alarma y dolor primero; empate: la primera. V17-V: se elige
  // antes de mostrarla, así lo que se ve en la caja es lo que se envía.
  function elegir(f) {
    const base = f.segs.map(a => a[0]), junta = xs => [...xs, f.parcial].join(' ').replace(/\s+/g, ' ').trim(), ops = [f.texto];
    f.segs.forEach((a, i) => a.slice(1).forEach(alt => { const xs = base.slice(); xs[i] = alt; ops.push(junta(xs)); }));
    for (let j = 1; j < ALTERNATIVAS; j++) if (f.segs.some(a => a[j])) ops.push(junta(f.segs.map(a => a[j] || a[0])));
    let elegido = f.texto, nota = -1;
    for (const o of [...new Set(ops.filter(Boolean))].slice(0, 12)) {
      const x = entender(o), n = !x ? -1 : x.tipo === 'alarma' ? 30 : x.tipo === 'respDuda' ? 25 : x.tipo === 'duda' ? 20 : x.tipo === 'dolor' ? 15 + (x.id ? 1 : 0) + (x.n !== null ? 1 : 0) : x.tipo === 'cambio' ? 10 + info(x.pc) : 5, nada = !x && hayPedido(o);   // V17-A: alarma y dolor primero
      const v = nada ? 12 : n; if (v > nota) { elegido = o; nota = v; }
    }
    return elegido;
  }
  function vaciar(L) { L.dichos = []; L.dics = []; L.ult = null; L.recien = false; clearTimeout(L.tRec); poner(L, ''); }
  // El único camino de lo escrito o dictado hacia IArnold, desde los dos lugares.
  async function mandar(L) {
    let t = el(L, 'Txt').value.replace(/\s+/g, ' ').trim(); if (!t || V || ocupado || reaccionando || Date.now() < (L.tEnv || 0)) return;
    const oido = L.dichos.reduce((s, d) => s.replace(d.puesto, () => d.oi), t); if (oido !== t) t = M.peorTexto(oido, t);   // la señal de alarma o el dolor que traía lo oído no se pierde con la limpieza
    const dics = L.dics, pi = dics.length ? parserInfo(t, entender(t)) : null, antes = { v: el(L, 'Txt').value, dichos: L.dichos, dics };
    dicActual = dics[dics.length - 1] || null; vaciar(L); L.t = Date.now(); msg(L, '');
    if (L === HOY) { $('iaCapaEnvT').textContent = '«' + t + '»'; $('iaCapaEnv').hidden = false; }
    const r = await reaccion(L === HOY ? () => enviarHoy(t, oido) : () => enviar(t, true, false, oido), { dicho: t, envio: true, dicto: dics.length > 0 });
    $('iaCapaEnv').hidden = true;
    if (r && r.devuelto) { Object.assign(L, { dichos: antes.dichos, dics }); poner(L, antes.v); }   // no llegó a entrar al chat: vuelve a la caja
    dics.forEach(id => tocarDic(id, e => { e.enviado = t; e.parser = pi; e.app = r ? r.resp.slice(0, 400) : '(sin respuesta)'; if (datosV) e.orden = datosV.orden; }));
  }
  // V18: desde Hoy se atiende lo mismo que en la pestaña. Lo que no se entiende recibe «¿Qué quieres hacer?» con botones, y se puede corregir lo dictado.
  async function enviarHoy(t, oido) {
    if (E.focoSuelto && !dolorPend() && !dudaPend() && /^(?:unos |como )?\d{2,3}[\s.,!]*$/i.test(t)) t = t.replace(/[\s.,!]+$/, '') + ' minutos';   // responde «¿cuánto tiempo tienes?» con el número solo
    procesando = true; try { await enviar(t, true, false, oido); } finally { procesando = false; }
    const p = propPend(); return p && p.orden && p.orden.intencion === 'no_entendido' ? { corregir: t } : null;
  }
  [IA, HOY].forEach(L => {
    const al = (n, f) => el(L, n).addEventListener('click', ev => { if (pronto(L)) f(ev); });
    al('Mic', () => dictar(L)); al('Mas', () => dictar(L)); al('RecX', () => cancelar(L)); al('RecOk', pararVoz);
    al('Borrar', () => { const v = el(L, 'Txt').value.trim(), dics = L.dics; vaciar(L); ofrecerRec(L, { que: 'Lo borraste', t: v, dics }); msg(L, ''); pintar(L); });
    al('RecupB', () => { const u = L.ult; if (!u) return; const b = el(L, 'Txt').value.trim(); L.ult = null; L.recien = false; L.dics = L.dics.concat(u.dics || []); L.dichos.push({ oi: u.t, puesto: u.t }); poner(L, juntar(b, u.t)); msg(L, REVISA); });
    al('Oi', () => { let v = el(L, 'Txt').value; L.dichos.forEach(d => { v = v.replace(d.puesto, () => d.oi); d.puesto = d.oi; }); poner(L, v); });
    el(L, 'Txt').addEventListener('input', () => pintar(L));
  });
  $('iaEnviar').addEventListener('click', ev => { if (!pronto(IA)) ev.preventDefault(); });
  // V17-V2: los botones de la pregunta que quedó abierta en Hoy. Sin responder un toque que venía para cerrar la ventana.
  $('v-hoy').addEventListener('click', ev => {
    const b = ev.target.closest('#iaPreg button'); if (!b || cambioOn || capaOn || !pronto(HOY)) return;
    if (b.dataset.c) tocarMsj(ev); else $('iaFab').click();
  });
  document.addEventListener('iarnold:traba', () => {
    pintarPregunta(); const c = $('iaPreg'); if (!c) return;
    $('iaPregNo').textContent = 'Primero respóndeme esto. Después marcas series o terminas la sesión.'; c.scrollIntoView({ block: 'nearest' }); vibrar(30);
  });
  $('iaF').addEventListener('submit', ev => { ev.preventDefault(); mandar(IA); });
  $('iaCapaEnviar').addEventListener('click', () => { if (pronto(HOY)) mandar(HOY); });
  $('iaCapaTxt').addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); mandar(HOY); } });
  // V17-C: con la página oculta no queda grabando; lo dictado se conserva (el dictado de Claude ya se detiene solo).
  document.addEventListener('visibilitychange', () => { if (document.hidden && V && V.v) V.v.ocultar(); });

  /* ---------- V07: micrófono flotante en Hoy: capa sobre el contenido, sin cambiar de pantalla ---------- */
  function abrirCapa() {
    ocultarGlobo(); if (capaOn) return;
    capaOn = true; ayudaHoy(); HOY.t = Date.now(); capa.hidden = false; syncFab(); R.entrarCapa(); ajustarCapa(); capa.focus({ preventScroll: true });
    pintar(HOY);
  }
  function ayudaHoy() {
    $('iaCapaTxt').placeholder = dudaPend() ? preguntaDuda(E.duda.cuales) + ' Di “sí” o “no, sigue”.' : dolorPend() ? 'Di lo que falta: el ejercicio, o un número del 0 al 10.' : AYUDA;   // V17-C: la ayuda va dentro de la caja
  }
  function cerrarCapa() {   // lo que quedó escrito sigue en la caja, y lo dicho en un dictado a medias también: al volver aparece con «Enviar»
    if (!capaOn) return;
    if (V && V.L === HOY && textoV(V)) {
      const x = V; let f; if (x.v) f = x.v.cancelar(); else { f = finClaude(x, 'oculta'); dictParando = true; dict.stop().catch(() => { }); }
      if (f) terminado(x, Object.assign(f, { como: 'oculta' }));
    }
    cancelar(HOY); capaOn = false; capa.hidden = true; msg(HOY, ''); R.salirCapa(); syncFab();
    fab.focus({ preventScroll: true });   // Hoy queda en el mismo scroll
  }
  function ajustarCapa() {   // con el teclado abierto, la caja queda justo encima
    const vv = window.visualViewport; if (!vv || !capaOn) return;
    capa.style.bottom = 'auto'; capa.style.top = vv.offsetTop + 'px'; capa.style.height = vv.height + 'px';
    capa.classList.toggle('teclado', window.innerHeight - vv.height > 140);
  }
  if (window.visualViewport) { visualViewport.addEventListener('resize', ajustarCapa); visualViewport.addEventListener('scroll', ajustarCapa); }
  window.addEventListener('resize', ajustarCapa);
  function sinVoz(m) {   // salida escrita: el panel de siempre con el campo y el aviso
    const t = $('iaCapaTxt').value.trim(); if (t) { ponerTxt(juntar($('iaTxt').value.trim(), t)); IA.dics = IA.dics.concat(HOY.dics); IA.dichos = IA.dichos.concat(HOY.dichos); vaciar(HOY); }
    if (capaOn) cerrarCapa();
    abrirPanel(); micMsg(m || MIC_MSG[dictEstado] || MIC_MSG.no); $('iaTxt').focus();
  }
  fab.addEventListener('click', () => {
    if (cambioOn || capaOn) return;
    if (!vozLista()) { ocultarGlobo(); sinVoz(); return; }
    abrirCapa(); if (!$('iaCapaTxt').value.trim()) dictar(HOY);   // con algo sin enviar, primero se ve eso
  });
  $('iaCapaCerrar').addEventListener('click', () => { if (pronto(HOY)) cerrarCapa(); });
  $('iaCapaArriba').addEventListener('click', () => { if (!HOY.fase && !reaccionando && pronto(HOY)) cerrarCapa(); });   // V17-C: escuchando, un toque afuera no bota lo dictado

  /* ---------- V17-V: la reacción. Foto antes, acción, foto después, y la ventana «Qué cambió» ---------- */
  let tCambio = 0, cambioPri = null, cambioNueva = false, deshacible = null, porCorregir = '', porVoz = false;
  function foto() {
    const ia = R.st.ia && R.st.ia.bloques ? R.st.ia : null, cam = R.cambios() || {}, al = R.alarma();
    return {
      clave: R.clave(), ia: ia ? { titulo: ia.titulo, minutos: ia.minutosEstimados, n: R.todos().length } : null, pauta: VIS.pauta,
      circuito: R.base().map((it, i) => { const c = cam[i + 1], id = c ? c.a : it[0]; return { id, r: c ? c.r : it[1], descanso: idx[id] ? idx[id].descanso : null }; }),
      fuera: R.fuera().slice(), alarma: al ? al.cual : null, impl: M.confirmadosValidos(P, E.confirmados), lugar: E.lugar || null, dolores: dolSes.slice()
    };
  }
  // fn: lo que se hace (enviar, o el botón de una pregunta). Puede devolver { resp, corregir } si no pasó por el chat.
  async function reaccion(fn, { dicho, envio, dicto } = {}) {
    if (reaccionando || ocupado) return null;
    const a = foto(), n0 = E.ui.length, t0 = Date.now(); ultimo = lote = datosV = null; dichoProp = ''; extraQ = []; reaccionando = true; esperando = !!envio; $('iaEnviar').disabled = $('iaFab').disabled = true;
    if (cambioOn) $('iaCambio').classList.add('espera');
    let r = null, d = null;
    try { r = await fn() || null; d = foto(); if (envio) await new Promise(ok => setTimeout(ok, Math.max(0, VER_ENVIADO - (Date.now() - t0)))); }
    finally { reaccionando = esperando = false; $('iaEnviar').disabled = $('iaFab').disabled = ocupado; $('iaCambio').classList.remove('espera'); if (envio) renderLog(); }
    const igual = E.ui.length === n0;
    if (igual && !r && !envio) return null;   // el toque no hizo nada
    const u = E.ui.map(m => m.who).lastIndexOf('u');
    const x = { q: M.queCambio(P, a, d), i0: igual ? E.ui.length : u + 1, dicho: dicho || dichoProp || (E.ui[u] ? E.ui[u].t : ''), resp: r ? r.resp || '' : igual ? $('iaAviso').textContent || 'No pude atender ese mensaje. Prueba de nuevo.' : '', corregir: r ? r.corregir : '' };
    if (extraQ.length) { x.q.items.push(...extraQ); x.q.rutina = true; }   // V18: rondas y minutos, que M.queCambio no lleva
    if (envio) porVoz = !!dicto;
    abrirCambio(x);
    return { resp: x.resp || E.ui.slice(x.i0).filter(m => m.who === 'a').map(m => m.t).join(' ') || '', devuelto: igual && !r };
  }
  function abrirCambio(x) {
    const { q } = x, caja = $('iaCambio').firstElementChild, u = ultimo, ms = E.ui.map((m, i) => [m, i]).slice(x.i0).filter(([m]) => m.who === 'a');
    $('iaCambioDicho').textContent = x.dicho;
    $('iaCambioL').innerHTML = q.items.map(i => '<li class="' + i.tipo + '">' + esc(i.t) + '</li>').join('');
    $('iaCambioNada').textContent = q.rutina || q.items.some(i => i.tipo === 'pausa') ? '' : q.items.length ? 'Los ejercicios de Hoy siguen igual.' : 'No cambié nada en tu rutina.';
    // El cambio de un ejercicio ya está en la lista: aquí va la versión corta. Lo demás, tal como en el chat, con sus mismos botones.
    $('iaCambioRespT').innerHTML = x.resp ? esc(x.resp) : u && u.corto && ms.length === 1 ? esc(u.corto) : ms.map(([m, i]) => '<div>' + msjHTML(m, i, true) + '</div>').join('');
    $('iaCambioResp').hidden = !$('iaCambioRespT').textContent;
    const falta = dudaPend() || dolorPend(), abierta = !!$('iaCambioRespT').querySelector('button[data-c]') || !!falta;
    // V18: tres caras. propuesta: hay algo por confirmar; pregunta: falta un dato o una respuesta; hecho: lo demás.
    const pr = propPend(), cara = R.alarma() || (!falta && !abierta) ? 'hecho' : !falta && pr && $('iaCambioRespT').querySelector('[data-c="propSi"]') ? 'propuesta' : 'pregunta';
    $('iaCambio').dataset.estado = cara; ['orden', 'plan'].forEach(k => { if (datosV) $('iaCambio').dataset[k] = JSON.stringify(datosV[k]); else delete $('iaCambio').dataset[k]; });
    $('iaCambioT').textContent = { propuesta: 'Esto entendí', pregunta: 'Necesito saber algo', hecho: 'Qué cambió' }[cara];
    if (cara === 'propuesta') $('iaCambioNada').textContent = 'Todavía no cambié nada en Hoy.';
    deshacible = lote; porCorregir = x.corregir || '';
    $('iaCambioVer').hidden = abierta || !!porCorregir; $('iaCorregir').hidden = !porCorregir; $('iaDeshacer').hidden = !deshacible; $('iaMal').hidden = !dicActual || !porVoz;
    $('iaOtraVez').textContent = falta ? 'Responder' : capaOn ? 'Otra vez' : 'Seguir aquí'; $('iaOtraVez').classList.toggle('ghost', !falta);
    { const e = dicActual && leerDic().find(y => y.id === dicActual); pintarMal(!!(e && e.mal)); }
    caja.classList.toggle('pausa', !!R.alarma());
    if (q.nueva || q.primero || !cambioOn) { cambioPri = q.primero; cambioNueva = q.nueva; }   // si solo se contestó una pregunta, se recuerda lo que cambió antes
    const estaba = cambioOn; cambioOn = true; tCambio = Date.now(); $('iaCambio').hidden = false; caja.scrollTop = 0;
    if (!estaba) { document.documentElement.classList.add('lock'); R.entrarCapa(); }
    caja.focus({ preventScroll: true });
  }
  const listaV = () => cambioOn && !reaccionando && Date.now() - tCambio >= GUARDA;   // un segundo toque sobre «Enviar» no contesta ni cierra
  function ocultarCambio() {   // solo esconde: ni responde preguntas ni quita la pausa
    if (!cambioOn) return;
    cambioOn = false; $('iaCambio').hidden = true; $('iaCambioRespT').innerHTML = ''; $('iaCambioL').innerHTML = '';
    if (!panelAbierto) document.documentElement.classList.remove('lock');
    R.salirCapa(); IA.t = HOY.t = Date.now();
  }
  // ✕, «atrás», Escape y «Ver en Hoy»: siempre se llega a Hoy, al primer ejercicio que cambió.
  function cerrarCambio() {
    const p = cambioPri, nueva = cambioNueva; ocultarCambio(); cerrarCapa(); cerrarPanel();
    if (R.cur !== 'hoy') R.show('hoy', nueva); else if (nueva) window.scrollTo(0, 0);
    if (p) resaltar(p);
  }
  function resaltar(p) {
    const n = idx[p.id] ? idx[p.id].nombre : '', fs = [...document.querySelectorAll('#v-hoy .row')].filter(f => f.dataset.ex === p.id || (f.classList.contains('fuera') && f.querySelector('.nm').firstChild.textContent.trim() === n));
    const f = fs.find(x => x.querySelector('.cam')) || fs[fs.length - 1]; if (!f) return;
    window.scrollTo(0, Math.max(0, f.getBoundingClientRect().top + window.scrollY - 160));
    f.classList.add('resalta'); setTimeout(() => f.classList.remove('resalta'), 2000); if (f.focus) f.focus({ preventScroll: true });
  }
  $('iaCambioX').addEventListener('click', () => { if (listaV()) cerrarCambio(); });
  $('iaCambioVer').addEventListener('click', () => { if (listaV()) cerrarCambio(); });
  $('iaCambioRespT').addEventListener('click', ev => { if (listaV()) tocarMsj(ev); });
  $('iaOtraVez').addEventListener('click', () => {   // «Responder», «Otra vez» o «Seguir aquí»: no lleva a Hoy
    if (!listaV()) return;
    const falta = dudaPend() || dolorPend(), enCapa = capaOn; despues(dicActual, falta ? 'Responder' : 'Otra vez'); ocultarCambio();
    if (enCapa) { ayudaHoy(); dictar(HOY); } else if (falta && porVoz && vozLista()) dictar(IA); else if (falta) $('iaTxt').focus();
  });
  $('iaCorregir').addEventListener('click', () => {   // el texto vuelve a la caja de Hoy; su entrada del registro guardará lo dictado y lo enviado
    if (!listaV()) return;
    const t = porCorregir, c = $('iaCapaTxt'); despues(dicActual, 'Corregir'); HOY.dics = dicActual ? [dicActual] : []; ocultarCambio(); poner(HOY, t); c.focus(); c.setSelectionRange(t.length, t.length);
  });
  // V17-F3, V18: deshace solo lo que se acaba de confirmar, completo; no todos los cambios del día.
  $('iaDeshacer').addEventListener('click', () => {
    const u = deshacible; if (!listaV() || !u) return; despues(dicActual, 'Deshacer');
    reaccion(() => { deshacerLote(u); render(); });
  });
  // Globo: al entrar a Hoy; se va solo a los 5 s, al tocar cualquier cosa o al hacer scroll. No recibe toques.
  function ocultarGlobo() { clearTimeout(tGlobo); $('iaGlobo').hidden = true; }
  function mostrarGlobo() {
    if (fab.hidden || capaOn || panelAbierto || cambioOn) return;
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
  const KEY_DIC = R.claveDe('iarnold.dictados.v1'), TOPE_DIC = 150;
  function leerDic() { return listaDe(KEY_DIC); }
  function escribirDic(l) { try { localStorage.setItem(KEY_DIC, JSON.stringify(l.slice(-TOPE_DIC))); } catch { } }
  function nuevaDic(x) { return Object.assign({ id: 'd' + Date.now() + Math.floor(Math.random() * 1000), en: new Date().toISOString(), donde: '', motor: '', final: '', resultados: [], error: null, elegido: null, parser: null, app: '', despues: [], mal: false }, x); }
  function guardarDic(e) { const l = leerDic(); l.push(e); escribirDic(l); renderDic(); return e.id; }
  function tocarDic(id, f) { if (!id) return null; const l = leerDic(), e = l.find(x => x.id === id); if (!e) return null; f(e); escribirDic(l); renderDic(); return e; }
  function despues(id, que) { tocarDic(id, e => { e.despues = (e.despues || []).concat(que); }); }
  function parserInfo(t, en) {
    const l = limpiar(t), p = { limpio: l !== norm(t).trim() ? l : null, tipo: en ? en.tipo : 'no entendió' };
    if (en && en.pc) { const pc = en.pc; Object.assign(p, { posicion: pc.posicion, actual: pc.actual ? idx[pc.actual]?.nombre || pc.actual : null, foco: pc.foco, nuevo: pc.nuevo ? idx[pc.nuevo]?.nombre || pc.nuevo : null, zonas: pc.zonas }); }
    return p;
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
      if (e.fin) r.push(VOZ.lineaFin(e));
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
    // V17-B: con un perfil importado, su evaluación no va al modelo, a la base ni a la lectura en voz alta. El dictado sí funciona.
    if (!VIS.claude) { sinClaude = true; aviso(MODO_LOCAL); }
    else C.use('sample').then(s => { sample = s; if (!s) { sinClaude = true; aviso(MODO_LOCAL); } }).catch(() => { sinClaude = true; aviso(MODO_LOCAL); });
    C.use('dictation').then(d => {
      const cargando = $('iaMicMsg').textContent === MIC_MSG.cargando;
      if (!d) { dictEstado = 'no'; if (cargando) micMsg(MIC_MSG.no); return; }
      dict = d; dictEstado = 'ok'; if (cargando) micMsg('Listo: toca el micrófono para dictar.');
      // V07: si el dictado lo abrió la capa de Hoy, el texto va a la capa (sin verificar con el dictado real de Claude).
      // V17-V: el mismo dictado para los dos lugares (sin verificar con el dictado real de Claude). El texto queda en la caja; no se envía solo.
      const mio = () => V && V.motor === 'Claude' ? V : null;
      d.onPartial(({ text }) => { const x = mio(); if (!x) return; x.parcial = String(text || ''); mostrar(x); hablando(true); });
      d.onFinal(({ text }) => { const x = mio(), t = String(text || '').trim(); if (!x || !t) return; x.segs.push([t]); x.parcial = ''; mostrar(x); hablando(true); });
      d.onState(({ state, reason }) => {
        const x = mio();
        if (state === 'listening') { if (!x) dict.stop().catch(() => { }); else if (!x.t0) vivo(x); return; }   // V17-C: se canceló mientras se activaba
        if (dictParando) { dictParando = false; if (!x || !x.t0) return; }   // es el cierre del dictado que ya se había cancelado
        if (!x) return;
        const raro = reason && !['stopped', 'viewer_stopped', 'hidden'].includes(reason) ? reason : null;
        terminado(x, finClaude(x, reason === 'hidden' ? 'oculta' : x.fin || (raro ? 'error' : 'navegador'), raro), x.t0 ? '' : 'El dictado se detuvo antes de empezar' + (MOTIVO[reason] ? ' (' + MOTIVO[reason] + ')' : '') + '. Toca el micrófono para intentarlo de nuevo.');
      });
    }).catch(() => { dictEstado = 'no'; if ($('iaMicMsg').textContent === MIC_MSG.cargando) micMsg(MIC_MSG.no); });
    if (VIS.claude) C.use('tts').then(t => { if (t) { tts = t; $('iaVozW').hidden = false; } }).catch(() => { });
  }

  function start(data) {
    E = Object.assign({ confirmados: PF.leerImplementos(R.almacen, R.perfil.id) || (VIS.casa ? CASA_PAUTA.slice() : []), pendientes: null, reemplazar: false, rutina: null, sesion: null, chat: [], ui: [], ultimaIntencion: null, reintento: null, dolorPend: null, rearmar: null, duda: null, focoSuelto: null, prop: null, sigue: null }, data || {});
    if (!E.ui.length && !VIS.pauta) E.ui.push({ who: 'a', t: '¡Reportándome para el servicio! Soy IArnold y tengo tu evaluación, la que hizo ' + EV.prof + '. Esas reglas mandan: ni yo me las salto. Cuéntame dónde estás, qué implementos hay, qué quieres trabajar y cuánto tiempo tienes. Si algo te duele, dímelo con un número del 0 al 10.' });
    if (!E.ui.length) E.ui.push({ who: 'a', t: '¡Reportándome para el servicio! Soy IArnold. En Hoy tienes la pauta de tu kinesiólogo. Si cambias de lugar, de implementos o de grupo muscular, cuéntame dónde estás, qué hay (o sube una foto), qué quieres trabajar y cuánto tiempo tienes. Si algo te duele, dímelo con un número del 0 al 10. Las reglas de tu evaluación mandan: ni yo me las salto.' });
    if (!(data && data.ui && data.ui.length)) retomarPend();
    if (R.alarma() && !(data && data.ui && data.ui.length)) { E.ui = []; E.duda = null; recordarAlarma(); }   // V17-F4: al abrir en pausa, el primer mensaje es ese, con sus botones
    const rs = (perfil.restricciones || []).map(r => P.RESTRICCIONES[r]?.nombre).filter(Boolean).join('; ');
    if (!VIS.pauta) $('iaPauta').innerHTML = '<p><b>Tu evaluación:</b> la hizo ' + esc(EV.prof) + ' el ' + esc(PF.fechaTxt(EV.fecha)) + '. En Hoy ves la rutina que me pidas.</p>';
    if (perfil.vencido) { $('iaPerfil').textContent = perfil.etiqueta + ' · evaluación vencida'; R.renderHoy(); }
    else $('iaPerfil').textContent = perfil.etiqueta + ' · ' + (rs || 'Sin restricciones') + ' · Nivel ' + perfil.nivel + Object.keys(perfil.niveles || {}).map(p => ', ' + P.PATRONES[p] + ' ' + M.nivelDe(perfil, p)).join('');
    // V17-A: una rutina guardada de antes puede traer algo que las reglas de hoy bloquean: sale de Hoy.
    if (R.st.ia && R.st.ia.bloques) {
      const rv = M.revalidar(P, perfil, P.IMPLEMENTOS.map(i => i.id), { bloques: R.st.ia.bloques.map(b => ({ items: b.items.map(([id]) => ({ id })) })) });
      if (rv.fuera.length) { R.st.avisoHoy = { d: R.today(), t: 'Saqué la rutina que tenías: tu evaluación ya no permite todo lo que traía. Pide otra.' }; sacarDeHoy(); E.rutina = null; E.ui.push({ who: 'a', t: 'Saqué de Hoy la rutina que tenías guardada: las reglas de tu evaluación ya no permiten todo lo que traía. Pídeme otra cuando quieras.', n: { fuera: rv.fuera } }); }
    }
    pintar(IA); pintar(HOY);
    if (E.sesion && !sesiones.some(s => s.id === E.sesion.id)) sesiones.push(E.sesion);
    if (VIS.claude) C?.hot?.snapshot?.(() => E);
    nDicho = E.ui.length; render(); renderDic(); capacidades();
    cargarRegistro().then(() => { if (R.st.ia && R.st.ia.hechas) marcarSesion(R.st.ia, false); });   // V17-D: si se marcó antes de tener el registro a mano
  }

  /* ---------- V17-B: perfiles e importación de la evaluación ---------- */
  function recargar() {   // si la hoja está abierta, primero saca su entrada del historial (el botón «atrás» queda como estaba)
    const ya = () => { window.scrollTo(0, 0); location.reload(); };   // el otro perfil se abre arriba
    if (!(history.state && history.state.sheet)) { ya(); return; }
    window.addEventListener('popstate', ya, { once: true }); setTimeout(ya, 600); history.back();
  }
  const defs = xs => xs.map(([k, v]) => '<p><b>' + esc(k) + ':</b> ' + esc(v) + '</p>').join('');
  let porGuardar = null;   // {ev, id}: la evaluación que se está mostrando. Nada se guarda sin tocar el botón.
  const leerCodigo = t => PF.decodificar(t, P, { M, hoy: M.fechaLocal(new Date(Date.now() + 864e5)) });   // un día de holgura por la diferencia de hora entre teléfonos
  const NO_GUARDA = 'Este navegador no dejó guardar la evaluación (sin espacio o en modo privado). No cambié nada.';
  function hojaCabeza(titulo, sub) { return '<div class="sh-top"><div><h2 id="shTitle">' + titulo + '</h2>' + (sub ? '<p>' + sub + '</p>' : '') + '</div><button class="ghost" id="close" aria-label="Cerrar sin guardar">✕</button></div>'; }
  function mostrarEval(ev) {
    const plan = PF.planImportar(PF.leer(R.almacen), ev, P), d = PF.detalle(ev, P), c = PF.contar(P, M, ev), a = esc(ev.alias);
    porGuardar = { ev, id: plan.id };
    const enUso = plan.tipo === 'ya_esta' && plan.id === R.perfil.id, viejo = plan.id && PF.leer(R.almacen).lista.find(p => p.id === plan.id);
    R.abrirHoja(hojaCabeza('Evaluación de ' + a, 'La hizo ' + esc(ev.prof) + ' el ' + esc(PF.fechaTxt(ev.fecha))) +
      (plan.tipo === 'ya_esta' ? '<div class="box"><p>' + (enUso ? 'Ya la estás usando en este teléfono.' : 'Ya está guardada en este teléfono.') + '</p></div>' : '') +
      (plan.tipo === 'actualizar' ? '<div class="box' + (plan.avisos.length ? ' aviso-ev' : '') + '"><p><b>Ya tienes un perfil «' + esc(viejo.alias) + '»</b>, con la evaluación del ' + esc(PF.fechaTxt(viejo.eval.fecha)) + '.' + (plan.avisos.length ? ' Ojo, esta cambia sus reglas:' : '') + '</p>' + (plan.avisos.length ? '<ul>' + plan.avisos.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') + '</div>' : '') +
      '<div class="sec">Las reglas de tu evaluación</div><div class="box">' + defs(d.reglas) + '<p><b>Tu pool:</b> ' + c.todo.total + ' de ' + c.pool + ' ejercicios</p></div>' +
      (d.propuesta.length ? '<div class="sec">Otros datos, sin validar</div><div class="box">' + defs(d.propuesta) + '<p class="note">Son solo un registro: no cambian tus rutinas.</p></div>' : '') +
      '<p class="note">Se guarda solo en este teléfono. La app no puede comprobar quién la hizo: guárdala solo si te la mandó tu profesional.</p>' +
      (plan.tipo === 'nuevo' ? '<button class="go cta" data-ev="crear">Guardar y usar</button>'
        : plan.tipo === 'ya_esta' ? (enUso ? '' : '<button class="go cta" data-ev="usar">Usar este perfil</button>')
          : '<button class="go cta" data-ev="actualizar">Actualizar «' + esc(viejo.alias) + '»</button><button class="cta" data-ev="crear" style="margin-top:8px">Crear otro perfil</button>') +
      '<p class="note" id="evMsg" role="status"></p>');
  }
  function abrirCodigo(t) {   // desde el enlace
    const r = leerCodigo(t);
    if (r.ok) mostrarEval(r.ev);
    else R.abrirHoja(hojaCabeza('No pude abrir la evaluación') + '<div class="box"><p>' + esc(r.error) + '</p></div><p class="note">No cambié nada. También puedes pegar el código en Plan, en «Pegar evaluación».</p>');
  }
  $('sheetBody').addEventListener('click', ev => {
    const b = ev.target.closest('[data-ev]'); if (!b || !porGuardar) return;
    const { ev: e, id } = porGuardar, ok = b.dataset.ev === 'usar' ? PF.activar(R.almacen, id) : PF.guardar(R.almacen, e, b.dataset.ev === 'actualizar' ? id : null);
    if (!ok) { $('evMsg').textContent = NO_GUARDA; return; }
    porGuardar = null; recargar();
  });
  let tBorrar = null;
  $('planBody').addEventListener('click', ev => {
    const p = ev.target.closest('[data-perfil]'), msg = t => { $('pfMsg').textContent = t; };
    if (p) { if (p.dataset.perfil !== R.perfil.id) { if (PF.activar(R.almacen, p.dataset.perfil)) recargar(); else msg('No pude cambiar de perfil en este navegador.'); } return; }
    if (ev.target.id === 'pfPegar') { const c = $('pfCaja'); c.hidden = !c.hidden; ev.target.setAttribute('aria-expanded', String(!c.hidden)); if (!c.hidden) $('pfTxt').focus(); return; }
    if (ev.target.id === 'pfRevisar') { const r = leerCodigo($('pfTxt').value); msg(r.ok ? '' : r.error); if (r.ok) mostrarEval(r.ev); return; }
    if (ev.target.id === 'pfBorrar') {
      const b = ev.target;
      if (!b.classList.contains('ojo')) { b.dataset.t = Date.now(); b.classList.add('ojo'); b.textContent = '¿Borrar «' + R.perfil.alias + '» y sus resultados? Toca otra vez'; clearTimeout(tBorrar); tBorrar = setTimeout(() => { b.classList.remove('ojo'); b.textContent = 'Borrar este perfil'; }, 4000); return; }
      if (Date.now() - b.dataset.t < 700) return;   // un doble toque no confirma
      clearTimeout(tBorrar); if (PF.borrar(R.almacen, R.perfil.id)) recargar(); else msg('No pude borrarlo en este navegador.');
    }
  });
  $('iaPerfilB').addEventListener('click', () => { R.show('plan'); $('perfiles').scrollIntoView({ block: 'start' }); });
  window.addEventListener('hashchange', () => { const c = R.tomarCodigo(); if (c) abrirCodigo(c); });   // la app ya estaba abierta
  // Otra pestaña borró o cambió la evaluación de este perfil: no se sigue con las reglas viejas.
  window.addEventListener('storage', ev => { if (ev.key === PF.KEY && EV) { const p = PF.leer(R.almacen).lista.find(x => x.id === R.perfil.id); if (!p || JSON.stringify(p.eval) !== JSON.stringify(EV)) location.reload(); } });

  C?.hot?.ready && VIS.claude ? C.hot.ready(start) : start(VIS.claude ? C?.hot?.data ?? {} : {});
  { const c = R.codigoPend; if (c) abrirCodigo(c); }
}
