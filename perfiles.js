/* IArnold — PERFILES POR PERSONA Y EVALUACIÓN DEL PROFESIONAL (V17-B).
   La evaluación viaja como un código (en el # del enlace o pegado), se guarda en el teléfono como un perfil y
   entra al motor por un solo filtro (motivoRechazo, en motor.js).
   No toca la pantalla ni el pool al cargar: el almacén (st), el pool (P) y el motor (M) llegan como argumento.
   Corre igual en la página (window.IARNOLD_PERFILES) y en node (module.exports). */
(function (root) {
  const KEY = 'iarnold.perfiles.v1', DEMO = 'demo';
  // Todo lo que se guarda por perfil. Una clave nueva de la app se agrega AQUÍ: «Borrar perfil» y las pruebas leen esta lista.
  const BASES = ['rutina-v1', 'iarnold.registro.v1', 'iarnold.cambios.v1', 'iarnold.dolor.v1', 'iarnold.dictados.v1', 'iarnold.implementos.v1'];
  const NOMBRE_DEMO = 'Perfil de ejemplo (ficticio)';

  /* PROPUESTA, sin validar por el kinesiólogo: se guardan y se muestran; el motor no los usa. */
  const OBJETIVOS = { fuerza: 'fuerza', masa: 'masa muscular', resistencia: 'resistencia', composicion: 'composición corporal', movilidad: 'movilidad' };
  const EXPERIENCIAS = { ninguna: 'ninguna', menos6: 'menos de 6 meses', '6a24': 'entre 6 meses y 2 años', mas24: 'más de 2 años' };
  const ZONAS = { hombro: 'hombro', codo: 'codo', muneca: 'muñeca', cuello: 'cuello', espalda_alta: 'espalda alta', espalda_baja: 'espalda baja', cadera: 'cadera', rodilla: 'rodilla', tobillo: 'tobillo' };
  const DIAS = [2, 3, 4, 5], MINUTOS = [30, 45, 60], MAX_LESIONES = 9;

  /* VALIDADO: con cualquiera de estas señales no se genera una evaluación. */
  const SENALES = ['Dolor de pecho', 'Desmayo o mareo', 'Hormigueo o pérdida de fuerza', 'Hinchazón o bloqueo de una articulación', 'Lesión aguda sin alta'];

  const tiene = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const esObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const copia = x => JSON.parse(JSON.stringify(x));
  const azarId = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => 'abcdefghijklmnopqrstuvwxyz234567'[b % 32]).join(''); };

  /* ---------- Guardar ---------- */
  const clave = (base, id) => !id || id === DEMO ? base : base + '::' + id;   // el de ejemplo usa las claves de siempre: no se migra nada

  function leer(st) {
    const vacio = { activo: DEMO, lista: [] };
    let d; try { d = JSON.parse(st.getItem(KEY)); } catch { return vacio; }
    if (!esObj(d) || !Array.isArray(d.lista)) return vacio;
    const lista = d.lista.filter(p => esObj(p) && typeof p.id === 'string' && /^p[a-z0-9]{4,12}$/.test(p.id) && typeof p.alias === 'string' && esObj(p.eval));
    return { activo: lista.some(p => p.id === d.activo) ? d.activo : DEMO, lista };
  }
  function escribir(st, estado) {
    try {
      const antes = st.getItem(KEY);
      if (antes) { let sano = false; try { sano = Array.isArray(JSON.parse(antes).lista); } catch { } if (!sano) st.setItem(KEY + '.danado', antes); }   // no se pisa lo que no se pudo leer
      st.setItem(KEY, JSON.stringify(estado)); return true;
    } catch { return false; }
  }
  // El perfil en uso: {id, alias, eval} o el de ejemplo (eval: null).
  function activo(st) {
    const e = leer(st);
    return e.lista.find(p => p.id === e.activo) || { id: DEMO, alias: NOMBRE_DEMO, eval: null };
  }
  function activar(st, id) {
    const e = leer(st); if (id !== DEMO && !e.lista.some(p => p.id === id)) return false;
    e.activo = id; return escribir(st, e);
  }
  // Perfil nuevo (id null) o actualización. Lo deja activo. Devuelve el id, o null si el teléfono no dejó guardar.
  function guardar(st, ev, id) {
    const e = leer(st), p = id ? e.lista.find(x => x.id === id) : null;
    if (id && !p) return null;
    let nid = id; while (!nid || (!p && e.lista.some(x => x.id === nid))) nid = 'p' + azarId(6);
    if (p) { p.alias = ev.alias; p.eval = copia(ev); } else e.lista.push({ id: nid, alias: ev.alias, eval: copia(ev) });
    e.activo = nid;
    if (!escribir(st, e)) return null;
    if (p) {   // los cambios de hoy se decidieron con la evaluación anterior; la rutina de Hoy (ia) la revisa app.js al abrir
      const k = clave('rutina-v1', nid);
      try { const r = JSON.parse(st.getItem(k)); if (esObj(r)) { delete r.cambios; delete r.iaHecha; st.setItem(k, JSON.stringify(r)); } } catch { }
    }
    return nid;
  }
  function borrar(st, id) {
    const e = leer(st); if (id === DEMO || !e.lista.some(p => p.id === id)) return false;
    e.lista = e.lista.filter(p => p.id !== id); if (e.activo === id) e.activo = DEMO;
    if (!escribir(st, e)) return false;
    BASES.forEach(b => { try { st.removeItem(clave(b, id)); } catch { } });
    return true;
  }
  // Implementos confirmados del perfil, o null si nunca confirmó.
  function leerImplementos(st, id) {
    try { const l = JSON.parse(st.getItem(clave('iarnold.implementos.v1', id))); return Array.isArray(l) ? l.filter(x => typeof x === 'string') : null; } catch { return null; }
  }
  function guardarImplementos(st, id, ids) { try { st.setItem(clave('iarnold.implementos.v1', id), JSON.stringify(ids)); return true; } catch { return false; } }

  /* Perfil como lo entiende el motor. Si la evaluación guardada ya no calza con el pool, no deja entrar NADA (vencido: motivo). */
  function perfilMotor(P, perfil) {
    if (!perfil || perfil.id === DEMO) return P.PERFIL_EJEMPLO;
    const v = validar(perfil.eval, P), base = { id: perfil.id, etiqueta: perfil.alias };
    if (!v.ok) return Object.assign(base, { nivel: 1, niveles: {}, restricciones: [], excluir: [], solo: ['(evaluación vencida)'], vencido: v.error });
    const e = perfil.eval;
    return Object.assign(base, { nivel: e.nivel, niveles: Object.assign({}, e.niveles), restricciones: e.restr.slice(), excluir: e.excluir.slice(), solo: e.solo.slice() });
  }

  /* Qué se muestra. La pauta A-B-C y los textos de la demo son ficticios y no respetan evaluaciones: solo el perfil de ejemplo.
     claude: la evaluación de una persona no va al modelo ni a la base de la cuenta. */
  function vistas(perfil) { const demo = !perfil || perfil.id === DEMO; return { pauta: demo, sesiones: demo, planFijo: demo, casa: demo, claude: demo, suPool: !demo }; }

  /* ---------- Validar (la ficha y el importador usan esto mismo) ---------- */
  const RARO = /[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069<>]/;
  function errorAlias(a) {
    if (typeof a !== 'string' || a !== a.trim() || a.length < 2 || a.length > 20 || RARO.test(a)) return 'El alias debe tener entre 2 y 20 caracteres.';
    if (a.includes('@') || /\d(?:[\s.\-]*\d){4}/.test(a)) return 'El alias no puede ser un correo, un teléfono ni un RUT: usa un apodo.';
    return null;
  }
  const errorProf = p => typeof p !== 'string' || p !== p.trim() || !p || p.length > 40 || RARO.test(p) ? 'Falta quién hizo la evaluación (hasta 40 caracteres).' : null;
  function fechaReal(f) {
    if (typeof f !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(f)) return false;
    const d = new Date(f + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === f;
  }
  const numPool = v => { const m = /-v(\d+)$/.exec(typeof v === 'string' ? v : ''); return m ? +m[1] : null; };
  const CLAVES = ['f', 'pool', 'eid', 'fecha', 'prof', 'alias', 'nivel', 'niveles', 'restr', 'excluir', 'solo', 'obj', 'exp', 'dias', 'min', 'les', 'reeval'];
  const nivelOk = n => n === 1 || n === 2 || n === 3;

  /* o.hoy (AAAA-MM-DD): rechaza fechas posteriores. o.M: exige que queden ejercicios en los tres bloques. Todo o nada. */
  function validar(ev, P, o) {
    const op = o || {}, no = error => ({ ok: false, error });
    if (!esObj(ev) || ev.f !== 1) return no('Esta evaluación tiene un formato que la app no conoce.');
    const extra = Object.keys(ev).find(k => !CLAVES.includes(k)); if (extra) return no('Esta evaluación trae un dato que la app no conoce.');
    const np = numPool(ev.pool); if (np === null) return no('La evaluación no dice con qué lista de ejercicios se hizo.');
    if (np > numPool(P.version)) return no('La evaluación se hizo con una lista de ejercicios más nueva que la de esta página. Recarga la página e inténtalo de nuevo.');
    if (typeof ev.eid !== 'string' || !/^[a-z0-9]{6,12}$/.test(ev.eid)) return no('La evaluación no trae su identificador.');
    let e = errorAlias(ev.alias) || errorProf(ev.prof); if (e) return no(e);
    if (!fechaReal(ev.fecha)) return no('La fecha de la evaluación no es válida.');
    if (op.hoy && ev.fecha > op.hoy) return no('La fecha de la evaluación es futura.');
    if (!nivelOk(ev.nivel)) return no('Falta el nivel general (1, 2 o 3).');
    if (tiene(ev, 'niveles')) {
      if (!esObj(ev.niveles)) return no('Los niveles por movimiento no se entienden.');
      for (const p of Object.keys(ev.niveles)) {
        if (!tiene(P.PATRONES, p)) return no('La evaluación nombra un tipo de movimiento que la app no conoce.');
        if (!nivelOk(ev.niveles[p])) return no('El nivel de ' + P.PATRONES[p] + ' debe ser 1, 2 o 3.');
      }
    }
    const unicos = l => Array.isArray(l) && l.every(x => typeof x === 'string') && new Set(l).size === l.length;
    if (!unicos(ev.restr)) return no('Las restricciones no se entienden.');
    if (ev.restr.some(r => !tiene(P.RESTRICCIONES, r))) return no('La evaluación trae una restricción que la app no conoce. Por seguridad no se carga.');
    const ids = new Set(P.EJERCICIOS.map(x => x.id));
    for (const k of ['excluir', 'solo']) {
      if (!unicos(ev[k])) return no('La lista de ejercicios no se entiende.');
      if (ev[k].some(x => !ids.has(x))) return no('La evaluación nombra un ejercicio que la app no tiene. Por seguridad no se carga.');
    }
    if (ev.excluir.length && ev.solo.length) return no('No se puede quitar ejercicios y dar una lista cerrada a la vez.');
    // Opcionales (propuesta): solo valores de lista cerrada.
    const mal = no('Los datos opcionales no se entienden.');
    if (tiene(ev, 'obj') && !(unicos(ev.obj) && ev.obj.length >= 1 && ev.obj.length <= 2 && ev.obj.every(x => tiene(OBJETIVOS, x)))) return mal;
    if (tiene(ev, 'exp') && !(typeof ev.exp === 'string' && tiene(EXPERIENCIAS, ev.exp))) return mal;
    if (tiene(ev, 'dias') && !DIAS.includes(ev.dias)) return mal;
    if (tiene(ev, 'min') && !MINUTOS.includes(ev.min)) return mal;
    if (tiene(ev, 'les')) {
      const anio = +ev.fecha.slice(0, 4);
      if (!Array.isArray(ev.les) || !ev.les.length || ev.les.length > MAX_LESIONES) return mal;
      for (const l of ev.les) {
        if (!esObj(l) || Object.keys(l).some(k => !['zona', 'anio', 'resuelta'].includes(k)) || typeof l.zona !== 'string' || !tiene(ZONAS, l.zona) || typeof l.resuelta !== 'boolean') return mal;
        if (tiene(l, 'anio') && !(Number.isInteger(l.anio) && l.anio >= 1940 && l.anio <= anio)) return no('El año de una lesión antigua no es válido.');
      }
    }
    if (tiene(ev, 'reeval')) {
      if (!fechaReal(ev.reeval)) return no('La fecha para reevaluar no es válida.');
      if (ev.reeval <= ev.fecha) return no('La fecha para reevaluar debe ser posterior a la evaluación.');
    }
    if (op.M) { const v = vacios(contar(P, op.M, ev)); if (v.length) return no('Con esta evaluación no queda ningún ejercicio de ' + v.join(' ni de ') + '.'); }
    return { ok: true };
  }

  /* Cuántos ejercicios quedan por bloque, con todos los implementos y solo con el peso corporal. */
  function contar(P, M, ev) {
    const pf = { nivel: ev.nivel, niveles: ev.niveles || {}, restricciones: ev.restr, excluir: ev.excluir, solo: ev.solo };
    const cuenta = imp => { const c = { cal: 0, pri: 0, calma: 0, total: 0 }; M.candidatos(P, pf, imp).forEach(e => { c[e.bloque]++; c.total++; }); return c; };
    return { todo: cuenta(P.IMPLEMENTOS.map(i => i.id)), cuerpo: cuenta([]), pool: P.EJERCICIOS.length };
  }
  const BLOQUES = { cal: 'calentamiento', pri: 'bloque principal', calma: 'vuelta a la calma' };
  const vacios = c => Object.keys(BLOQUES).filter(b => !c.todo[b]).map(b => BLOQUES[b]);

  /* ---------- Ficha del profesional → evaluación ---------- */
  /* d = {alias, prof, fecha, nivel, niveles, restr, modo: 'todos' | 'excluir' | 'solo', ids, sinAlarma, obj, obj2, exp, dias, min, les, reeval}
     Devuelve {ok, ev, errores: [{campo, t}]}. */
  function desdeFicha(d, P, M, hoy, eid) {
    const errores = [], mal = (campo, t) => { if (t) errores.push({ campo, t }); };
    const txt = x => String(x == null ? '' : x).replace(/\s+/g, ' ').trim(), alias = txt(d.alias), prof = txt(d.prof);
    mal('alias', errorAlias(alias)); mal('prof', errorProf(prof));
    if (!fechaReal(d.fecha)) mal('fecha', 'Falta la fecha de la evaluación.'); else if (d.fecha > hoy) mal('fecha', 'La fecha de la evaluación es futura.');
    if (!nivelOk(d.nivel)) mal('nivel', 'Elige el nivel general (1, 2 o 3).');
    if (d.modo === 'solo' && !(d.ids || []).length) mal('ids', 'Elegiste «solo estos»: marca al menos un ejercicio o cambia a «todos».');
    if (d.obj2 && (!d.obj || d.obj === d.obj2)) mal('obj', 'El objetivo secundario necesita un principal distinto.');
    if (d.sinAlarma !== true) mal('sinAlarma', 'Falta confirmar que revisaste las señales de alarma. Si hay alguna, no se genera la evaluación: corresponde derivar.');
    const ev = { f: 1, pool: P.version, eid: eid || azarId(8), fecha: d.fecha, prof, alias, nivel: d.nivel };
    const ns = {}; Object.keys(d.niveles || {}).forEach(p => { if (d.niveles[p]) ns[p] = d.niveles[p]; }); if (Object.keys(ns).length) ev.niveles = ns;
    ev.restr = (d.restr || []).slice(); ev.excluir = d.modo === 'excluir' ? (d.ids || []).slice() : []; ev.solo = d.modo === 'solo' ? (d.ids || []).slice() : [];
    if (d.obj) ev.obj = d.obj2 ? [d.obj, d.obj2] : [d.obj];
    ['exp', 'dias', 'min', 'reeval'].forEach(k => { if (d[k]) ev[k] = d[k]; });
    if ((d.les || []).some(l => !l.zona)) mal('les', 'Hay una lesión antigua sin zona: elige la zona o quita esa fila.');
    if ((d.les || []).length) ev.les = copia(d.les);
    if (!errores.length) { const v = validar(ev, P, { hoy, M }); if (!v.ok) mal('', v.error); }
    return { ok: !errores.length, ev, errores };
  }

  /* ---------- Código ---------- */
  function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); }
  // El control detecta cortes y cambios por accidente. NO es una firma ni un cifrado: quien tenga el código lee la evaluación.
  function codificar(ev) {
    let s = ''; new TextEncoder().encode(JSON.stringify(ev)).forEach(b => { s += String.fromCharCode(b); });
    const c = btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return 'IA1.' + c + '.' + fnv(c);
  }
  // Acepta el código solo, el enlace o el mensaje entero. o = {hoy, M} como en validar.
  function decodificar(texto, P, o) {
    const no = error => ({ ok: false, error }), t = String(texto || '');
    if (t.length > 200000) return no('Ese texto es demasiado largo para ser una evaluación.');
    const hay = [...new Set([...t.matchAll(/IA1\.([A-Za-z0-9_-]+)\.([0-9a-f]{8})(?![A-Za-z0-9_-])/g)].map(m => m[0]))];
    if (hay.length > 1) return no('Hay más de una evaluación en ese texto. Pega solo una.');
    if (!hay.length) return no(/IA1\./.test(t) ? 'El código llegó cortado. Pide que te lo manden de nuevo y cópialo completo.' : /IA\d+\./.test(t) ? 'Esta evaluación tiene un formato que la app no conoce. Recarga la página e inténtalo de nuevo.' : 'Ahí no hay ninguna evaluación. Pega el enlace o el código que te mandó tu profesional.');
    const [, c, control] = hay[0].split('.');
    if (fnv(c) !== control) return no('El código llegó cortado o cambiado. Pide que te lo manden de nuevo y cópialo completo.');
    let ev;
    try { ev = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(c.replace(/-/g, '+').replace(/_/g, '/')), x => x.charCodeAt(0)))); } catch { return no('No se pudo leer la evaluación. Pide que te la manden de nuevo.'); }
    const v = validar(ev, P, o);
    return v.ok ? { ok: true, ev } : v;
  }

  /* ---------- Importar ---------- */
  const llave = a => a.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  const mismo = (a, b) => { const orden = x => Array.isArray(x) ? x.map(orden) : esObj(x) ? Object.keys(x).sort().map(k => [k, orden(x[k])]) : x; return JSON.stringify(orden(a)) === JSON.stringify(orden(b)); };
  // Qué afloja la evaluación nueva respecto de la guardada (avisos en palabras; vacío = nada).
  function comparar(vieja, nueva, P) {
    const out = [], nivel = (e, p) => e.niveles && tiene(e.niveles, p) ? e.niveles[p] : e.nivel;
    const nomR = r => P.RESTRICCIONES[r] ? P.RESTRICCIONES[r].nombre : r, nomE = id => (P.EJERCICIOS.find(e => e.id === id) || { nombre: id }).nombre;
    const lista = xs => xs.slice(0, 5).join('; ') + (xs.length > 5 ? ' y ' + (xs.length - 5) + ' más' : '');
    const menos = (vieja.restr || []).filter(r => !nueva.restr.includes(r)); if (menos.length) out.push('Quita una restricción: ' + lista(menos.map(nomR)) + '.');
    const suben = Object.keys(P.PATRONES).filter(p => nivel(nueva, p) > nivel(vieja, p)); if (suben.length) out.push('Sube el nivel en: ' + suben.map(p => P.PATRONES[p]).join(', ') + '.');
    const fuera = (vieja.excluir || []).filter(x => !nueva.excluir.includes(x) && !(nueva.solo.length && !nueva.solo.includes(x))); if (fuera.length) out.push('Vuelve a incluir ejercicios que estaban fuera: ' + lista(fuera.map(nomE)) + '.');
    if ((vieja.solo || []).length) {
      if (!nueva.solo.length) out.push('La anterior era una lista cerrada de ejercicios; esta ya no.');
      else { const mas = nueva.solo.filter(x => !vieja.solo.includes(x)); if (mas.length) out.push('Agrega ejercicios a la lista: ' + lista(mas.map(nomE)) + '.'); }
    }
    if (nueva.fecha < vieja.fecha) out.push('Es más antigua que la que ya tienes.');
    return out;
  }
  // estado = leer(st). Devuelve {tipo: 'nuevo' | 'ya_esta' | 'actualizar', id, avisos}.
  function planImportar(estado, ev, P) {
    const p = estado.lista.find(x => x.eval.eid === ev.eid);
    if (p && mismo(p.eval, ev)) return { tipo: 'ya_esta', id: p.id, avisos: [] };
    const igual = x => llave(x.alias) === llave(ev.alias);
    const q = p || estado.lista.find(x => x.id === estado.activo && igual(x)) || estado.lista.find(igual);   // con alias repetidos, primero el que está en uso
    return q ? { tipo: 'actualizar', id: q.id, avisos: comparar(q.eval, ev, P) } : { tipo: 'nuevo', id: null, avisos: [] };
  }

  /* ---------- Mostrar ---------- */
  const fechaTxt = f => { const [a, m, d] = String(f).split('-'); return +d + '/' + +m + '/' + a; };
  // Texto plano (quien lo pinta lo escapa): {reglas: [[qué, valor]], propuesta: [[qué, valor]]}.
  function detalle(ev, P) {
    const nomE = id => (P.EJERCICIOS.find(e => e.id === id) || { nombre: id }).nombre, may = t => t[0].toUpperCase() + t.slice(1);
    const nombres = l => l.slice(0, 6).map(nomE).join(', ') + (l.length > 6 ? ' y ' + (l.length - 6) + ' más' : '');
    const reglas = [['Restricciones', ev.restr.map(r => P.RESTRICCIONES[r] ? P.RESTRICCIONES[r].nombre : r).join('; ') || 'Ninguna'], ['Nivel general', String(ev.nivel)]];
    const ns = Object.keys(ev.niveles || {}); if (ns.length) reglas.push(['Nivel por movimiento', ns.map(p => (P.PATRONES[p] || p) + ' ' + ev.niveles[p]).join(', ')]);
    if (ev.excluir.length) reglas.push(['Ejercicios que quitó', nombres(ev.excluir)]);
    if (ev.solo.length) reglas.push(['Solo estos ejercicios', nombres(ev.solo)]);
    const pr = [];
    if (ev.obj) pr.push(['Objetivo', may(ev.obj.map(o => OBJETIVOS[o]).join(' y ')) ]);
    if (ev.exp) pr.push(['Experiencia', may(EXPERIENCIAS[ev.exp])]);
    if (ev.dias) pr.push(['Días por semana', String(ev.dias)]);
    if (ev.min) pr.push(['Minutos por sesión', String(ev.min)]);
    if (ev.les) pr.push(['Lesiones antiguas', may(ev.les.map(l => ZONAS[l.zona] + ' (' + (l.anio ? l.anio + ', ' : '') + (l.resuelta ? 'resuelta' : 'sin resolver') + ')').join(', '))]);
    if (ev.reeval) pr.push(['Reevaluar el', fechaTxt(ev.reeval)]);
    return { reglas, propuesta: pr };
  }

  const PERFILES = { KEY, DEMO, BASES, NOMBRE_DEMO, OBJETIVOS, EXPERIENCIAS, ZONAS, DIAS, MINUTOS, MAX_LESIONES, SENALES, clave, leer, activo, activar, guardar, borrar, leerImplementos, guardarImplementos, perfilMotor, vistas, validar, contar, vacios, desdeFicha, codificar, decodificar, comparar, planImportar, fechaTxt, detalle };
  if (typeof module !== 'undefined' && module.exports) module.exports = PERFILES;
  else root.IARNOLD_PERFILES = PERFILES;
})(typeof window !== 'undefined' ? window : globalThis);
