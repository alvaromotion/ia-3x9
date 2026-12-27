/* IArnold — MOTOR DE REGLAS (V01). Reglas duras en código, no en el prompt.
   1) filtra candidatos: implementos confirmados ∩ pool, nivel ≤ el del perfil para ese patrón, sin contraindicaciones;
   2) el modelo solo ve esos candidatos y responde JSON;
   3) valida la respuesta y ajusta la duración al tiempo pedido.
   Corre igual en la página (window.IARNOLD_MOTOR) y en node (module.exports). */
(function (root) {
  const TOL_SEG = 5 * 60;            // tolerancia: ±5 minutos sobre el tiempo pedido
  const MIN_MIN = 15, MAX_MIN = 150; // rango de minutos que el motor acepta
  const SEG_POR_REP = 3, TRANSICION = 30, MAX_PRINCIPALES = 12;
  const ALIAS_FOCO = { brazos: ['brazos', 'triceps'], piernas: ['piernas', 'gluteos'] };

  const porId = pool => Object.fromEntries(pool.EJERCICIOS.map(e => [e.id, e]));
  const implIds = pool => pool.IMPLEMENTOS.map(i => i.id);

  /* Implementos confirmados válidos: solo ids de la lista cerrada; el peso corporal siempre. */
  function confirmadosValidos(pool, ids) {
    const ok = new Set(implIds(pool));
    const out = new Set(pool.IMPLEMENTOS.filter(i => i.siempre).map(i => i.id));
    (Array.isArray(ids) ? ids : []).forEach(id => { if (ok.has(id)) out.add(id); });
    return [...out];
  }

  function bloqueadas(pool, perfil) {
    const set = new Set();
    (perfil.restricciones || []).forEach(r => (pool.RESTRICCIONES[r]?.bloquea || []).forEach(t => set.add(t)));
    return set;
  }

  /* V17-A: el nivel se asigna por patrón de movimiento (perfil.niveles); si el patrón no está, vale perfil.nivel. */
  const nivelValido = n => n === 1 || n === 2 || n === 3;
  function nivelDe(perfil, patron) {
    const ns = perfil && perfil.niveles;
    if (ns && typeof ns === 'object' && Object.prototype.hasOwnProperty.call(ns, patron) && nivelValido(ns[patron])) return ns[patron];
    return (perfil && perfil.nivel) || 3;
  }
  const nomPatron = (pool, p) => (pool.PATRONES && pool.PATRONES[p]) || String(p).replace(/_/g, ' ');

  /* Motivo por el que un ejercicio no puede entrar, o null si puede.
     perfil.fueraHoy (V17-A): ids que hoy salieron por dolor (6 o más); los pone la página y valen solo por hoy. */
  function motivoRechazo(pool, perfil, confirmados, e) {
    if (!e) return 'no existe en el pool';
    // V17-B: «su pool»: lo que el profesional quitó (excluir) o dejó fuera de la lista cerrada (solo). Vacíos = no filtran.
    if ((perfil.excluir || []).includes(e.id) || ((perfil.solo || []).length && !perfil.solo.includes(e.id))) return 'tu evaluación no lo incluye';
    const conf = new Set(confirmadosValidos(pool, confirmados));
    const falta = e.implementos.filter(i => !conf.has(i));
    if (falta.length) return 'necesita ' + falta.map(i => pool.IMPLEMENTOS.find(x => x.id === i)?.nombre || i).join(', ') + ' (no confirmado)';
    const bl = bloqueadas(pool, perfil);
    const choca = e.contra.filter(t => bl.has(t));
    if (choca.length) return 'choca con la restricción del perfil (' + choca.map(t => pool.ETIQUETAS[t] || t).join(', ') + ')';
    const niv = nivelDe(perfil, e.patron);
    if (e.nivel > niv) return 'es de nivel ' + e.nivel + ' y tu evaluación te deja en nivel ' + niv + ' para ' + nomPatron(pool, e.patron);
    if ((perfil.fueraHoy || []).includes(e.id)) return 'hoy te dolió: queda fuera por hoy';
    return null;
  }

  function candidatos(pool, perfil, confirmados) {
    return pool.EJERCICIOS.filter(e => !motivoRechazo(pool, perfil, confirmados, e));
  }

  /* V17-A: regresión de un ejercicio (tabla PROPUESTA del pool). Se ofrece solo si pasa el mismo filtro de candidatos; si no, null:
     no se inventa reemplazo. Sin porDolor, solo cuenta si una restricción del perfil bloquea el ejercicio; con porDolor (dolor 6
     durante el ejercicio) vale la tabla de cualquier restricción. excluir: ids que ya están en la sesión de hoy. */
  function regresion(pool, perfil, confirmados, id, opciones) {
    const o = opciones || {}, e = pool.EJERCICIOS.find(x => x.id === id), tabla = pool.REGRESIONES || {};
    if (!e) return null;
    const rs = o.porDolor ? Object.keys(tabla) : (perfil.restricciones || []).filter(r => e.contra.some(t => (pool.RESTRICCIONES[r]?.bloquea || []).includes(t)));
    for (const r of rs) for (const op of (tabla[r] && tabla[r][id]) || []) {
      const c = pool.EJERCICIOS.find(x => x.id === op);
      if (c && !(o.excluir || []).includes(op) && !motivoRechazo(pool, perfil, confirmados, c)) return { id: op, nombre: c.nombre, nota: (pool.REGRESION_NOTA && pool.REGRESION_NOTA[op]) || null };
    }
    return null;
  }

  /* Duración en segundos de un ejercicio con n series. */
  function duracion(e, n) {
    const t = e.trabajo.s ? e.trabajo.s : Math.round((e.trabajo.r[0] + e.trabajo.r[1]) / 2) * SEG_POR_REP;
    return n * (t * (e.uni ? 2 : 1) + e.descanso) + TRANSICION;
  }
  const total = items => items.reduce((s, it) => s + duracion(it.e, it.series), 0);

  const NOM_FOCO = { gluteos: 'glúteos', cuerpo_completo: 'cuerpo completo' }, nomFocos = fs => fs.map(f => NOM_FOCO[f] || f).join(' y ');
  function tocaFoco(e, focos) {
    if (!focos.length || focos.includes('cuerpo_completo')) return true;
    return focos.some(f => (ALIAS_FOCO[f] || [f]).some(m => e.musculos.includes(m)));
  }

  /* Ajusta series dentro del rango para acercarse a objetivo (s). Devuelve items. */
  function ajustar(items, objetivo) {
    let cambio = true;
    while (total(items) < objetivo && cambio) {
      cambio = false;
      for (const it of [...items].sort((a, b) => a.series - b.series)) {
        if (it.series < it.e.series.max && total(items) + duracion(it.e, it.series + 1) - duracion(it.e, it.series) <= objetivo + TOL_SEG) { it.series++; cambio = true; break; }
      }
    }
    cambio = true;
    while (total(items) > objetivo + TOL_SEG && cambio) {
      cambio = false;
      for (const it of [...items].sort((a, b) => b.series - a.series)) {
        if (it.series > it.e.series.min) { it.series--; cambio = true; break; }
      }
    }
    return items;
  }

  /* V10: memoria de lo ya usado. usados = ids de las rutinas anteriores, del más antiguo al más reciente
     (la página lo saca de su registro de rutinas). Cada aparición suma; las más recientes pesan un poco más.
     Solo sirve para ORDENAR candidatos ya filtrados: no cambia qué ejercicios pueden entrar. */
  function pesoUso(pool, usados) {
    const ok = new Set(pool.EJERCICIOS.map(e => e.id));
    const lista = (Array.isArray(usados) ? usados : []).filter(id => typeof id === 'string' && ok.has(id));
    const peso = {};
    lista.forEach((id, i) => { peso[id] = (peso[id] || 0) + 1 + (i + 1) / lista.length; });
    return peso;
  }

  function bloqueFijo(cands, elegidos, bloque, objetivo, uso) {
    const pre = elegidos.filter(e => e.bloque === bloque);
    const resto = cands.filter(e => e.bloque === bloque && !pre.includes(e));
    if (uso) resto.sort((a, b) => (uso[a.id] || 0) - (uso[b.id] || 0));   // estable: a igual uso, orden del pool
    const items = [];
    for (const e of [...pre, ...resto]) {
      if (total(items) >= objetivo) break;
      items.push({ e, series: e.series.base });
    }
    return ajustar(items, objetivo);
  }

  const limpiarMinutos = m => { if (typeof m !== 'number' && !(typeof m === 'string' && m.trim())) return null; const n = Math.round(Number(m)); return Number.isFinite(n) ? n : null; };   // V17-F: sin minutos (null o vacío) no es 0

  /* Arma la rutina a partir de la respuesta del modelo (o de una intención local). */
  function armar(pool, perfil, confirmados, respuesta, opciones) {
    const avisos = [], descartes = [];
    const idx = porId(pool);
    const r = respuesta && typeof respuesta === 'object' ? respuesta : {};
    const intencion = r.intencion && typeof r.intencion === 'object' ? r.intencion : {};
    const focos = (Array.isArray(intencion.foco) ? intencion.foco : [intencion.foco]).filter(f => pool.FOCOS.includes(f));
    let minutos = limpiarMinutos(intencion.minutos);
    if (minutos === null) { minutos = 45; avisos.push('No entendí cuántos minutos tienes: armé 45. Dime otro tiempo si quieres.'); }
    if (minutos < MIN_MIN) return { ok: false, avisos: ['En ' + minutos + ' minutos no alcanzo a armar una sesión segura con calentamiento y vuelta a la calma. El mínimo es ' + MIN_MIN + ' minutos.'], descartes, minutosPedidos: minutos };
    if (minutos > MAX_MIN) { avisos.push('Pediste ' + minutos + ' minutos: el máximo que armo es ' + MAX_MIN + '.'); minutos = MAX_MIN; }

    const conf = confirmadosValidos(pool, confirmados);
    const cands = candidatos(pool, perfil, conf);
    const vistos = new Set(), elegidos = [];
    (Array.isArray(r.ejercicios) ? r.ejercicios : []).forEach(id => {
      if (typeof id !== 'string' || vistos.has(id)) return;
      vistos.add(id);
      const motivo = motivoRechazo(pool, perfil, conf, idx[id]);
      if (motivo) descartes.push({ id, nombre: idx[id]?.nombre || id, motivo, regresion: regresion(pool, perfil, conf, id) });
      else elegidos.push(idx[id]);
    });

    const uso = pesoUso(pool, opciones && opciones.usados);
    const obj = minutos * 60;
    const cal = bloqueFijo(cands, elegidos, 'cal', Math.min(10 * 60, Math.max(4 * 60, obj * 0.1)), uso);
    const calma = bloqueFijo(cands, elegidos, 'calma', Math.min(8 * 60, Math.max(3 * 60, obj * 0.08)), uso);
    const objPri = obj - total(cal) - total(calma);
    const pri = elegidos.filter(e => e.bloque === 'pri').slice(0, MAX_PRINCIPALES).map(e => ({ e, series: e.series.base, motor: false }));
    if (elegidos.filter(e => e.bloque === 'pri').length > MAX_PRINCIPALES) avisos.push('Dejé ' + MAX_PRINCIPALES + ' ejercicios principales como máximo.');
    // Completa solo con candidatos del foco pedido.
    const extra = cands.filter(e => e.bloque === 'pri' && tocaFoco(e, focos) && !pri.some(p => p.e === e));
    // V10: el relleno ya no va en el orden del pool. Entre los candidatos válidos (ya filtrados arriba) elige
    // primero lo menos usado en rutinas anteriores, después lo que usa un implemento confirmado que la rutina
    // aún no usa, después el patrón menos repetido; a igualdad, el orden del pool.
    const orden = Object.fromEntries(pool.EJERCICIOS.map((e, i) => [e.id, i]));
    const confImpl = conf.filter(i => !pool.IMPLEMENTOS.find(x => x.id === i)?.siempre);
    // W: con menos de 30 minutos, más de un ejercicio principal (si el modelo no eligió ya); si pidió dos o más grupos, que no falte ninguno.
    const cubre = (e, g) => (ALIAS_FOCO[g] || [g]).some(m => e.musculos.includes(m));
    const varios = focos.length > 1 && !focos.includes('cuerpo_completo') ? [...new Set(focos)] : [];
    const grupos = varios.length ? varios : minutos < 30 && (!focos.length || focos.includes('cuerpo_completo')) ? ['piernas', 'espalda', 'pecho', 'core'] : [];
    const minPri = pri.length > 1 || minutos >= 30 ? 0 : minutos < 20 ? 2 : 3;
    const faltan = () => grupos.filter(g => !pri.some(p => cubre(p.e, g)));
    const faltaGrupo = () => varios.length > 0 && faltan().some(g => extra.some(e => cubre(e, g)));
    let prioriza = minutos < 30;   // desde 30 minutos, el orden de siempre; los grupos van primero solo si al final faltaba uno
    const siguienteExtra = () => {
      const fg = prioriza ? faltan() : [];
      const patr = {}, usaImpl = new Set();
      pri.forEach(p => { patr[p.e.patron] = (patr[p.e.patron] || 0) + 1; p.e.implementos.forEach(i => usaImpl.add(i)); });
      const clave = e => [fg.some(g => cubre(e, g)) ? 0 : 1, uso[e.id] || 0, e.implementos.some(i => confImpl.includes(i) && !usaImpl.has(i)) ? 0 : 1, patr[e.patron] || 0, orden[e.id]];
      let mejor = 0, cm = clave(extra[0]);
      for (let i = 1; i < extra.length; i++) {
        const c = clave(extra[i]);
        for (let k = 0; k < c.length; k++) { if (c[k] !== cm[k]) { if (c[k] < cm[k]) { mejor = i; cm = c; } break; } }
      }
      return extra.splice(mejor, 1)[0];
    };
    ajustar(pri, objPri);
    const rellenar = () => { while ((total(pri) < objPri - TOL_SEG || pri.length < minPri || (prioriza && faltaGrupo())) && extra.length && pri.length < MAX_PRINCIPALES) {
      const e = siguienteExtra();
      pri.push({ e, series: e.series.base, motor: true });
      if (pri.length >= minPri || !extra.length) ajustar(pri, objPri);
    } };
    rellenar();
    if (!prioriza && faltaGrupo()) { prioriza = true; if (pri.length > 1 && pri[pri.length - 1].motor) pri.pop(); rellenar(); }
    while (total(pri) > objPri + TOL_SEG && pri.length > 1) { pri.pop(); ajustar(pri, objPri); }
    // W: si el que tocaba no cupo en poco tiempo, prueba con los que siguen, con las series mínimas.
    const minimo = pri.reduce((s, p) => s + duracion(p.e, p.e.series.min), 0);
    let cabe = objPri + TOL_SEG - minimo;
    while ((pri.length < Math.min(2, minPri) || faltaGrupo()) && extra.length && pri.length < MAX_PRINCIPALES) {
      const e = siguienteExtra(), d = duracion(e, e.series.min);
      if (d <= cabe) { cabe -= d; pri.push({ e, series: e.series.min, motor: true }); ajustar(pri, objPri); }
    }

    const bloques = [['Calentamiento', cal], ['Bloque principal', pri], ['Vuelta a la calma', calma]];
    const seg = bloques.reduce((s, b) => s + total(b[1]), 0);
    const regla = (perfil.restricciones || []).length ? 'tu restricción' : 'tu evaluación';   // V17-B: un perfil puede no tener restricciones
    const calza = Math.abs(seg - obj) <= TOL_SEG;
    if (!pri.length) avisos.push('Con estos implementos y ' + regla + ' no tengo ejercicios para ' + (nomFocos(focos) || 'lo que pides') + '.');
    else if (seg < obj - TOL_SEG) avisos.push('Con estos implementos y ' + regla + ' llego a ' + Math.round(seg / 60) + ' de ' + minutos + ' minutos con ' + (nomFocos(focos) || 'lo que pides') + '. No relleno con cualquier cosa: dime si sumo otro grupo o si acortamos.');
    if (pri.length && varios.length && faltan().length) avisos.push('En esta rutina no entró ningún ejercicio de ' + nomFocos(faltan()) + '.');
    return {
      ok: pri.length > 0, calza, avisos, descartes, focos, minutosPedidos: minutos,
      minutosEstimados: Math.round(seg / 60), segundos: seg,
      bloques: bloques.map(([nombre, items]) => ({ nombre, items: items.map(it => ({ id: it.e.id, series: it.series, agregadoPorMotor: !!it.motor })) }))
    };
  }

  /* Revalida una rutina guardada contra implementos y perfil actuales (cambio a mitad de camino). */
  function revalidar(pool, perfil, confirmados, rutina) {
    if (!rutina || !rutina.bloques) return { siguen: [], fuera: [] };
    const idx = porId(pool), siguen = [], fuera = [];
    rutina.bloques.forEach(b => b.items.forEach(it => {
      const m = motivoRechazo(pool, perfil, confirmados, idx[it.id]);
      (m ? fuera : siguen).push(m ? { id: it.id, nombre: idx[it.id]?.nombre || it.id, motivo: m } : it.id);
    }));
    return { siguen, fuera };
  }

  /* Aplica una respuesta del modelo al estado. Lo «reconocido» queda PENDIENTE: solo los botones confirman. */
  function aplicarRespuesta(pool, perfil, estado, respuesta) {
    const r = respuesta && typeof respuesta === 'object' ? respuesta : {};
    const ok = new Set(implIds(pool));
    const reconocidos = (Array.isArray(r.implementos_reconocidos) ? r.implementos_reconocidos : []).filter(i => typeof i === 'string' && ok.has(i));
    const conf = confirmadosValidos(pool, estado.confirmados);
    const nuevos = reconocidos.filter(i => !conf.includes(i));
    const cambiaSet = reconocidos.length && (nuevos.length || r.reemplazar_implementos === true);
    const out = { texto: typeof r.texto === 'string' ? r.texto.slice(0, 1500) : '', pendientes: cambiaSet ? reconocidos : null, reemplazar: r.reemplazar_implementos === true, rutina: null };
    if (!cambiaSet && r.accion === 'armar') out.rutina = armar(pool, perfil, conf, r, { usados: estado.usados });
    out.alarma = r.accion === 'alarma';   // V17-A: la página para la rutina y deriva
    out.cambio = !cambiaSet && r.accion === 'cambiar' ? sanearCambio(pool, r.cambio) : null;
    return out;
  }

  /* ---------- V05: reemplazar un ejercicio del circuito de hoy ---------- */
  /* PROVISORIO: qué significa «cargar» una zona lo define el kinesiólogo. Hoy se deriva solo de campos del
     pool: músculos que la nombran o contraindicaciones que la tocan. El pool no sabe, p. ej., que la
     sentadilla goblet sostiene la kettlebell al pecho ni que la plancha apoya en los hombros. */
  const ZONAS = {
    hombro: { musculos: ['hombros'], contra: ['empuje_sobre_cabeza', 'carga_hombro_flexion', 'colgado', 'fondos'] }
  };
  const SOSTENIDOS = ['kettlebell', 'mancuernas', 'barra_z', 'barra_dominadas'];   // implemento que se sostiene o del que se cuelga
  const cargaZona = (e, z) => !!ZONAS[z] && (e.musculos.some(m => ZONAS[z].musculos.includes(m)) || e.contra.some(t => ZONAS[z].contra.includes(t)));
  const NOM_ZONA = { hombro: 'el hombro' };

  /* hoy = {circuito: [ids en orden], todos: [ids de toda la sesión de hoy, con cambios]}
     pedido = {posicion: n | 'ultimo', actual?: id, foco?: [focos], nuevo?: id, zonas?: ['hombro']}
     V18, opcionales: con / sin (id de implemento), criterio ('parecido' | 'mas_facil' | 'mas_dificil'), evitar ([ids] ya elegidos en el mismo lote).
     Sin ellos, el resultado es el de siempre.
     Devuelve {ok, pos, de, a, motivo, otros: [{id, nombre}]}. No cambia nada: solo decide. */
  function reemplazar(pool, perfil, confirmados, hoy, pedido) {
    const idx = porId(pool), orden = Object.fromEntries(pool.EJERCICIOS.map((e, i) => [e.id, i]));
    const h = hoy && typeof hoy === 'object' ? hoy : {};
    const circ = (Array.isArray(h.circuito) ? h.circuito : []).filter(id => typeof id === 'string');
    const todos = new Set((Array.isArray(h.todos) ? h.todos : []).concat(circ));
    const p = pedido && typeof pedido === 'object' ? pedido : {};
    const zonas = [...new Set((Array.isArray(p.zonas) ? p.zonas : []).filter(z => ZONAS[z]))];
    const focos = (Array.isArray(p.foco) ? p.foco : [p.foco]).filter(f => pool.FOCOS.includes(f));
    const no = (motivo, reg) => ({ ok: false, pos: null, de: null, a: null, motivo, otros: [], regresion: reg || null });
    const nomZ = zonas.map(z => NOM_ZONA[z] || z).join(' ni ');
    const con = implIds(pool).includes(p.con) ? p.con : '', sin = implIds(pool).includes(p.sin) ? p.sin : '', facil = p.criterio === 'mas_facil', dificil = p.criterio === 'mas_dificil', evitar = Array.isArray(p.evitar) ? p.evitar : [];   // V18
    if (!circ.length) return no('Hoy no hay circuito que cambiar.');
    let pos = null;
    if (p.posicion === 'ultimo') pos = circ.length;
    else if (Number.isInteger(p.posicion)) pos = p.posicion;
    else if (typeof p.actual === 'string') {
      const i = circ.indexOf(p.actual);
      if (i < 0) return no((idx[p.actual]?.nombre || p.actual) + ' no está en el circuito de hoy: por ahora cambio solo ejercicios del circuito.');
      pos = i + 1;
    }
    if (pos === null) return no('No entendí cuál ejercicio del circuito quieres cambiar. Dime su número («el segundo») o su nombre.');
    if (pos < 1 || pos > circ.length) return no('Hoy el circuito tiene ' + circ.length + (circ.length === 1 ? ' ejercicio' : ' ejercicios') + ': los que llevan número.');
    const de = circ[pos - 1], orig = idx[de];
    const otrosDe = a => [...new Set([...todos].filter(id => id !== de).concat(a))]
      .filter(id => idx[id] && zonas.some(z => cargaZona(idx[id], z))).sort((x, y) => orden[x] - orden[y]).map(id => ({ id, nombre: idx[id].nombre }));
    if (typeof p.nuevo === 'string' && p.nuevo) {
      const e = idx[p.nuevo];
      const m = motivoRechazo(pool, perfil, confirmados, e);
      if (m) {   // V17-A: bloqueado por una restricción → se ofrece su regresión, si puede entrar hoy
        const g = e ? regresion(pool, perfil, confirmados, e.id, { excluir: [...todos] }) : null;
        return no((e ? e.nombre : p.nuevo) + ' no entra: ' + m + '.', g && !zonas.some(z => cargaZona(idx[g.id], z)) ? Object.assign({ pos }, g) : null);
      }
      if (e.bloque !== 'pri') return no(e.nombre + ' no es un ejercicio de circuito (es de ' + (e.bloque === 'cal' ? 'calentamiento' : 'vuelta a la calma') + ').');
      const zc = zonas.filter(z => cargaZona(e, z));
      if (zc.length) return no(e.nombre + ' carga ' + zc.map(z => NOM_ZONA[z] || z).join(' y ') + ', que hoy tienes adolorido.');
      if (todos.has(e.id)) return no(e.nombre + ' ya está en tu sesión de hoy.');
      if (evitar.includes(e.id)) return no(e.nombre + ' ya va en otro lugar de este mismo cambio.');   // V18
      return { ok: true, pos, de, a: e.id, motivo: null, otros: otrosDe(e.id) };
    }
    const lit = focos.filter(f => f !== 'cuerpo_completo');
    const enFoco = e => focos.length ? tocaFoco(e, focos) : (orig ? e.musculos.some(m => orig.musculos.includes(m)) : true);
    const cands = candidatos(pool, perfil, confirmados).filter(e =>
      e.bloque === 'pri' && enFoco(e) && !zonas.some(z => cargaZona(e, z)) && !todos.has(e.id) && e.id !== de &&
      !(p.porDolor && (e.contra.includes('impacto') || (orig && e.nivel > orig.nivel))) &&   // W: por dolor no entra nada con impacto ni de más nivel
      !evitar.includes(e.id) && !(con && !usaImpl(e, con)) && !(sin && usaImpl(e, sin)) && !(facil && !(orig && e.nivel < orig.nivel)) && !(dificil && !(orig && e.nivel > orig.nivel)));   // V18
    const mismoGesto = !focos.length && orig && !p.porDolor && !zonas.length;   // W: sin grupo ni dolor, primero lo del mismo patrón
    const clave = e => [lit.some(f => e.musculos.includes(f)) ? 0 : 1, mismoGesto && e.patron !== orig.patron ? 1 : 0, e.implementos.some(i => SOSTENIDOS.includes(i)) ? 1 : 0, orden[e.id]];
    cands.sort((x, y) => { const a = clave(x), b = clave(y); return a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]; });
    if (!cands.length && (con || sin || facil || dificil)) {   // V18: se dice qué faltó; nunca se entrega «parecido» a cambio
      const NM = { gluteos: 'glúteos', triceps: 'tríceps' }, mus = focos.length ? nomFocos(focos) : orig ? yLista(orig.musculos.map(m => NM[m] || m)) : 'ese grupo';
      if (con && !confirmadosValidos(pool, confirmados).includes(con)) return no('No tienes confirmado: ' + nomImplM(pool, con) + '.');
      return no('Para ' + (orig ? orig.nombre : 'ese ejercicio') + ' no tengo uno ' + (facil ? 'más fácil ' : dificil ? 'más difícil ' : '') + 'de ' + mus + (con ? (con === 'peso_corporal' ? ' sin implementos' : ' con ' + nomImplM(pool, con)) : '') + (sin ? ' sin ' + nomImplM(pool, sin) : '') + (nomZ ? ' que no cargue ' + nomZ : '') + ' que calce con lo que tienes y tu evaluación, y que no esté ya hoy.');
    }
    if (!cands.length) {
      const de2 = focos.length ? 'de ' + nomFocos(focos) : 'parecido';
      return no('No tengo en el pool un ejercicio ' + de2 + (nomZ ? ' que no cargue ' + nomZ : '') + ', use lo que tienes y no esté ya hoy.');
    }
    const a = cands[0].id;
    return { ok: true, pos, de, a, motivo: null, otros: otrosDe(a) };
  }

  /* Saneado de la acción «cambiar» que propone el modelo. */
  function sanearCambio(pool, c) {
    if (!c || typeof c !== 'object') return null;
    const ids = new Set(pool.EJERCICIOS.map(e => e.id));
    let posicion = null;
    if (c.posicion === 'ultimo' || c.posicion === 'último') posicion = 'ultimo';
    else { const n = Number(c.posicion); if (Number.isInteger(n) && n >= 1 && n <= 30) posicion = n; }
    const foco = (Array.isArray(c.foco) ? c.foco : [c.foco]).filter(f => pool.FOCOS.includes(f));
    const nuevo = typeof c.ejercicio_nuevo === 'string' && ids.has(c.ejercicio_nuevo) ? c.ejercicio_nuevo : null;
    const actual = typeof c.ejercicio_actual === 'string' && ids.has(c.ejercicio_actual) ? c.ejercicio_actual : null;
    const zonas = [...new Set((Array.isArray(c.zonas_adoloridas) ? c.zonas_adoloridas : []).filter(z => typeof z === 'string' && ZONAS[z]))];
    return { posicion, actual, foco, nuevo, zonas };
  }

  /* Prompt: reglas + personaje + candidatos. Solo ve candidatos ya filtrados. */
  function prompt(pool, perfil, estado) {
    const conf = confirmadosValidos(pool, estado.confirmados);
    const cands = candidatos(pool, perfil, conf);
    const nombresImpl = pool.IMPLEMENTOS.map(i => i.id + ' = ' + i.nombre).join('; ');
    const lista = cands.map(e => e.id + ' | ' + e.nombre + ' | ' + e.bloque + ' | ' + e.musculos.join(',')).join('\n');
    const rest = (perfil.restricciones || []).map(r => pool.RESTRICCIONES[r]?.nombre).filter(Boolean).join('; ') || 'ninguna';
    const hoyC = Array.isArray(estado.hoy) ? estado.hoy : [];
    const idxP = porId(pool);
    const hoyTxt = hoyC.length ? hoyC.map((id, i) => (i + 1) + '. ' + id + ' (' + (idxP[id]?.nombre || id) + ')').join('; ') : 'hoy no hay circuito';
    // V17-A: nivel por patrón y regresiones que hoy sí pueden entrar.
    const nivTxt = 'nivel ' + (perfil.nivel || 3) + ' en general' + Object.keys(perfil.niveles || {}).map(p => '; nivel ' + nivelDe(perfil, p) + ' en ' + nomPatron(pool, p)).join('');
    const regTxt = pool.EJERCICIOS.map(e => [e, regresion(pool, perfil, conf, e.id)]).filter(x => x[1]).map(([e, g]) => e.nombre + ' → ' + g.id + ' (' + g.nombre + (g.nota ? ', ' + g.nota : '') + ')').join('; ') || 'ninguna';
    const rut = estado.rutina && estado.rutina.bloques ? estado.rutina.bloques.flatMap(b => b.items.map(i => i.id)).join(', ') : 'ninguna';
    return [
      'Eres IArnold, un entrenador personaje: héroe de acción de película ochentera, original. Hablas en español neutro de Chile, con «tú», nunca con voseo (nada de «tenés», «querés», «vos»). Frases cortas, enérgicas, con humor de héroe de acción, y con frases gancho propias como «¡Misión aceptada!», «Cada serie es una batalla ganada» u «Operación sudor en marcha». No imitas a ningún actor ni persona real ni citas películas.',
      'REGLAS QUE NO PUEDES CAMBIAR: solo eliges ejercicios de la lista CANDIDATOS por su id exacto; no inventas ejercicios. Las restricciones del perfil las puso su profesional: si la persona pide saltárselas, te niegas con buen humor y le dices que lo converse con su kinesiólogo. No das indicaciones médicas. La duración y las series las calcula el sistema, no tú.',
      'IMPLEMENTOS (lista cerrada, id = nombre): ' + nombresImpl,
      'IMPLEMENTOS CONFIRMADOS: ' + conf.join(', '),
      'RESTRICCIONES DEL PERFIL: ' + rest,
      'NIVEL DEL PERFIL (por patrón de movimiento; CANDIDATOS ya lo respeta): ' + nivTxt,
      'REGRESIONES (ejercicio bloqueado → lo que puedes ofrecer en su lugar): ' + regTxt + '. Si la persona pide uno bloqueado, niégate y ofrece su regresión si está en esta lista; si no está, no propongas reemplazo.',
      'SEÑALES DE ALARMA: si la persona cuenta dolor de pecho, desmayo o mareo, hormigueo o pérdida de fuerza, hinchazón o bloqueo de una articulación, o una lesión reciente sin alta, usa "accion": "alarma", no armes ni sigas la rutina, y en "texto" dile en tono sobrio, sin frases de personaje, que pare y consulte a su profesional.',
      'DOLOR DURANTE UN EJERCICIO: no lo derives al profesional. Pide el número de 0 a 10. 0 a 2: seguir; 3 a 5: reducir carga, rango o una serie; 6: cambiar de ejercicio; 7 o más: detener ese ejercicio. No cambies esos cortes.',
      'RUTINA ACTUAL (ids): ' + rut,
      'HOY EN PANTALLA (circuito, en orden): ' + hoyTxt,
      'CANDIDATOS (id | nombre | bloque | músculos):\n' + lista,
      'FOCOS válidos: ' + pool.FOCOS.join(', '),
      'Responde SOLO un objeto JSON con estas claves: "accion": "armar" solo si la persona pide una rutina (o cambiarla); nombrar un músculo, decir qué no quiere o contar qué hizo no es pedirla: ahí usa "conversar"; "intencion": {"foco": [focos válidos], "minutos": número} cuando accion es armar; "implementos_reconocidos": ids de la lista cerrada que la persona dice tener ahora, o [] si no habla de implementos; "reemplazar_implementos": true si dice que ahora tiene SOLO esos; "ejercicios": ids de CANDIDATOS en orden (calentamiento, principales, vuelta a la calma), entre 5 y 10 principales; "texto": lo que dices como IArnold, máximo 3 frases.',
      'Si la persona pide cambiar UN ejercicio del circuito de HOY EN PANTALLA (no armar una rutina nueva), usa "accion": "cambiar" y agrega "cambio": {"posicion": número del ejercicio en el circuito (1 es el primero) o "ultimo", "ejercicio_actual": id si lo nombra en vez de decir el número, "foco": [focos válidos] del ejercicio que quiere en su lugar, "ejercicio_nuevo": id de CANDIDATOS solo si la persona lo nombra, "zonas_adoloridas": ["hombro"] si dice que le duele o molesta el hombro, si no []}. En esa acción "texto" es solo una frase corta de ánimo, sin nombrar ningún ejercicio: el ejercicio lo elige el sistema.'
    ].join('\n\n');
  }

  /* ---------- V17-A: dolor durante el ejercicio y señales de alarma (reglas validadas por el kinesiólogo) ---------- */
  /* Dolor 0 a 10 → {n, accion}. Un decimal sube al entero siguiente (2,5 → 3), para el lado prudente. Lo inválido da null. */
  function reglaDolor(n) {
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 10) return null;
    const k = Math.ceil(n);
    return { n, accion: k <= 2 ? 'seguir' : k <= 5 ? 'reducir' : k === 6 ? 'cambiar' : 'detener' };
  }

  const sinTildes = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

  /* ¿La persona dice que algo le duele? «No me duele», «sin dolor» no cuentan. */
  function hablaDeDolor(texto) {
    // V18-9: el verbo «doler» en todas sus formas. Lo negado o terminado se quita con auxiliares de lista cerrada; si hay duda, se queda y cuenta como dolor.
    const INF = 'doler(?:me|te|le|les|nos)?', CL = '(?:me |te |le |les |nos )?';
    // Sin «empezó a», «empieza a» ni «comenzó a»: en el dictado, «no, me empezó a doler» llega sin la coma y es un aviso de dolor.
    const AUX = '(?:(?:va|van|iba|iban|vaya|vayan|fuera|fueran) a|(?:vuelve|vuelven|volvio|volvieron|volvia|volvian|vuelva|vuelvan|volviera|volvera|volveran) a|(?:llega|llego|llegaron|llegue|llegara) a|(?:empiece|empezara|comience) a|(?:ha|han|habia|habian) (?:vuelto|llegado|empezado|comenzado) a|(?:debe|deben|deberia|deberian|debiera|debieran)(?: de)?|(?:tiene|tendria|tenia) (?:que|por que))';
    const SIGUE = /^(?: [a-z]+){0,3} (?:tan|tanto|tanta|mucho|demasiado|siempre|asi|como antes|hasta)\b/, OTRA_VEZ = /\b(?:volvi|vuelv|regres)\w*|\b(?:otra vez|de nuevo)\b/;
    const t = sinTildes(texto).replace(/\bque no (me )?(duel|moles)\w*/g, ' ')
      .replace(/\b(no|ni|nunca|tampoco) (me |te |le |nos )?(ha |habia )?(duel|dol|moles)\w*/g, ' ').replace(/\b(sin|ningun|ninguna|no (tengo|siento|hay)|cero) (ningun |ninguna |nada de )?(dolor|molest)\w*/g, ' ')
      // V17-F3: lo que no se quiere («que no me deje adolorido»), lo de ayer y lo que molesta sin ser del cuerpo («me molesta el pitido»).
      .replace(/\bno (me |nos )?(deje|dejes|dejen|haga|hagas|quede|quedar|quiero quedar) (\w+ )?(adolorid|dol|moles)\w*/g, ' ')
      .replace(/\bayer (quede|termine|me quede|sali) (muy |medio |todo |bien |super )?adolorid\w*/g, ' ')
      .replace(/\b(quede|termine) (muy |medio |todo |bien |super )?adolorid\w* (de )?ayer\b/g, ' ')
      .replace(/\bmolestan? (el |la |los |las |ese |esa |este |esta |tu |tanto |tanta |mucho )*(pitido|ruido|sonido|musica|sol|luz|calor|frio|viento|temporizador|cronometro|video|telefono|celular|aviso|voz|gente|vecin\w*|perr\w*|gat\w*|polera|ropa|zapatilla\w*|reloj)\b/g, ' ')
      .replace(/\bduele (tener que|parar|dejar|irme|decir\w*|admitir\w*)\b|\bque dolor de (rutina|sesion|dia|semana)\b|\barden? (\w+ ){0,4}de tanto\b/g, ' ')
      // V18-9: «no me va a doler», «no creo que me vaya a doler», «no está doliéndome». Se queda «no me va a doler tanto» y «casi no me vuelve a doler».
      .replace(new RegExp('\\b(?:no|ni|nunca|tampoco)(?: mas)? (?:creo que )?' + CL + '(?:' + AUX + ' (?:(?:volver|llegar|empezar) a )?' + INF + '|(?:esta|estan|estaba|estaban|sigue|siguen|siguio) doliendo(?:me|te|le|les|nos))\\b', 'g'), (m, i, todo) => SIGUE.test(todo.slice(i + m.length)) || /\bcasi $/.test(todo.slice(0, i)) ? m : ' ')
      // «Dejó de doler», «paró de dolerme». Se queda «no ha dejado de doler», «casi dejó de doler», «dejó de doler un rato» y «dejó de doler pero volvió».
      .replace(new RegExp('\\b' + CL + '(?:dejo|dejaron|paro|pararon|(?:ha|han|habia|habian) (?:dejado|parado)) de ' + INF + '\\b', 'g'), (m, i, todo) => /\b(?:no|ni|nunca|tampoco|casi|medio|aun|todavia)(?: [a-z]+){0,4} $/.test(todo.slice(0, i)) || SIGUE.test(todo.slice(i + m.length)) || /^ (?:un|por un|solo|cuando|al|si)\b/.test(todo.slice(i + m.length)) || OTRA_VEZ.test(todo.slice(i + m.length)) ? m : ' ')
      // «Me va a doler dejar la rutina»: el mismo sentido figurado que ya se quitaba con «duele».
      .replace(/\bdoler(?:me|te|le|les|nos|a|ia)? (tener que|parar|dejar|irme|decir\w*|admitir\w*)\b/g, ' ');
    return /\bduele[ns]?\b|\bduelan?\b|\bdol(or|ores|io|ia|ian|iendo|ido|idos|ida|idas)\b|\bdolieron\b|\bdoler((se)?(me|te|le|les|nos)|se|e|as?|an|emos|ia|ias|ian|iamos)?\b|\bdoli(as|amos|ste|mos|(er|es)(a|e)(s|n|mos)?)?\b|\bdoliendo(se)?(me|te|le|les|nos)\b|\bdoliendose\b|\bduelas\b|\bdol(e|a)mos\b|\bmolest(a|an|o|ia|ias|aba|ando)\b|\badolorid\w*|\bpunzad\w*|\bpuntadas?\b|\bpinchaz\w*|\bard(e|en|or|ia|iendo)\b|\bme (tira|pincha|quema|clava|aprieta|apreta)n?\b|\b(tiron|tirones|calambres?)\b/.test(t);
  }

  /* Número de dolor (0 a 10) que dice el texto, o null si no lo dice o es ambiguo. En cifras o en palabras (dictado).
     opciones.circuito: cuántos ejercicios tiene el circuito («el 2» es un ejercicio, no un dolor 2).
     opciones.suelto: IArnold acaba de pedir el número, así que un número a secas vale. «6 o 7» → el mayor. */
  const PAL_NUM = { cero: 0, uno: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
  function numeroDolor(texto, opciones) {
    const o = opciones || {}, circ = Number.isInteger(o.circuito) ? o.circuito : 8;
    let t = ' ' + sinTildes(texto).replace(/[¿?¡!"“”«»()]/g, ' ') + ' ';
    const W = '(?:cero|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)';
    // «un seis», «dolor siete», «como ocho», «seis de diez» → cifra. A secas, solo si se acaba de pedir.
    t = t.replace(/\b(?:de|del) (?:cero|0|uno|1) (?:al|a) (?:diez|10)\b/g, ' ');   // «del 0 al 10» es la escala
    t = t.replace(new RegExp('\\b(' + W + ')(?= (?:de|sobre) (?:diez|10)\\b)', 'g'), (m, w) => ' ' + PAL_NUM[w]).replace(/ (de|sobre) diez\b/g, ' $1 10');
    t = t.replace(new RegExp('\\b(' + W + ')(?= (?:o|a|y|u) ' + W + '\\b)', 'g'), (m, w) => o.suelto || /\bentre\b|\bdolor\b|\bun\b/.test(t) ? PAL_NUM[w] : m);
    t = t.replace(new RegExp('\\b((?:un|dolor(?: de| es| es de)?|nivel|es|seria|como|digamos|unos|entre|\\d (?:o|a|y|u)) (?:un |de )?)(' + W + ')\\b(?! (?:de|del|dias?|semanas?|horas?|veces|minutos?|series?|kilos?) (?!10))', 'g'), (m, a, w) => a + PAL_NUM[w]);
    if (o.suelto) t = t.replace(new RegExp('(\\b(?:las|los|el|ejercicio|numero) )?\\b(' + W + ')\\b', 'g'), (m, a, w) => a ? m : String(PAL_NUM[w]));
    t = t.replace(/\b(\d+) y medio\b/g, '$1.5').replace(/(\d),(\d)/g, '$1.$2');
    // Lo que no es dolor: el número del ejercicio, dosis, pesos y tiempos. V17-F: tampoco «la serie 2» ni «ya hice 2».
    const CONT = '(?:\\d+|' + W + ')';
    t = t.replace(new RegExp('\\b(?:series?|rondas?|vueltas?|sets?|rounds?) (?:numero |n° ?)?' + CONT + '(?: (?:o|a|y) ' + CONT + ')?(?![.\\d])(?! ?(?:de|sobre|/) ?10)', 'g'), ' ')
      .replace(new RegExp('\\b(?:hice|hicimos|hecho|llevo|llevaba|llevamos|van|iba en|voy en|complete|termine|faltan|quedan) (?:ya |como |solo |recien )?(?:la |las |el |los )?' + CONT + '(?: (?:o|a|y) ' + CONT + ')?(?![.\\d])(?! ?(?:x|×|por|(?:de|sobre|/) ?10)\\b)', 'g'), ' ');
    t = t.replace(/\b(?:ejercicio|numero|nro|n°|#)\.? ?(?:numero )?\d+/g, ' ').replace(/\b(el|del|al) (\d+)(?![.\d])(?! ?(?:de|sobre|\/) ?(?:10|dolor))/g, (m, a, n) => +n >= 1 && +n <= circ ? ' ' : m);
    t = t.replace(/\b\d+(?:\.\d+)? ?(?:x|×|por) ?\d+/g, ' ').replace(/\b\d+(?:\.\d+)? ?(?:reps?|repeticiones|series?|rondas?|vueltas?|kg|kilos?|k|lb|libras?|segundos?|seg|s|min|minutos?|horas?|hrs?|dias?|semanas?|meses|anos?|veces|%)\b/g, ' ')
      .replace(/\b(?:las|los) \d+\b/g, ' ').replace(/\bseries? de \d+/g, ' ');
    // V17-F3: «desde la 2», «en la 2da serie», «en la repetición 5», «con la mancuerna de 8».
    t = t.replace(/\b\d+ ?(?:da|do|ra|ro|er|ta|to|va|vo|ma|mo|na|no|a|o|ª|º)\b(?: (?:series?|rondas?|vueltas?|repeticion|rep|set))?/g, ' ')
      .replace(/\b(?:desde|en|a|hasta|por|para|con|de) la \d+\b(?! ?(?:de|sobre|\/) ?10)/g, ' ').replace(/\b(?:repeticion|rep|reps|repe|minuto|segundo|dia|semana|nivel de resistencia) (?:numero )?\d+\b(?! ?(?:de|sobre|\/) ?10)/g, ' ')
      .replace(/\b(?:mancuernas?|pesas?|kettlebell|barras?|discos?|balon|carga|peso|kilos)(?: \w+)? (?:de|con|en) \d+(?:\.\d+)?\b(?! ?(?:de|sobre|\/) ?10)/g, ' ');
    const val = x => { const n = parseFloat(x); return n >= 0 && n <= 10 ? n : null; };
    const esc = [...t.matchAll(/(\d+(?:\.\d+)?) ?(?:de|sobre|\/) ?10\b/g)].map(m => val(m[1]));
    if (esc.length) return esc.every(n => n !== null) ? Math.max(...esc) : null;
    const ran = t.match(/(\d+(?:\.\d+)?) ?(?:o|a|y|u|-) ?(\d+(?:\.\d+)?)/);
    if (ran) { const a = val(ran[1]), b = val(ran[2]); return a !== null && b !== null ? Math.max(a, b) : null; }
    const ns = [...new Set([...t.matchAll(/(-)?(\d+(?:\.\d+)?)/g)].map(m => m[1] ? null : val(m[2])))];
    return ns.length === 1 ? ns[0] : null;
  }

  /* Señales de alarma: detección local por frases, sin el modelo. Devuelve 'pecho' | 'mareo' | 'fuerza' | 'articulacion' | 'lesion' | null.
     Regla (V17-F): ante la duda gana la alarma. Se lee sin tildes ni puntuación, porque el dictado no las trae. */
  const ART = '(?:rodillas?|hombros?|codos?|tobillos?|caderas?|munecas?|articulacion(?:es)?|dedos?|cuello|mandibula)';
  const MIEMBRO = '(?:brazos?|piernas?|manos?|pies?|pie|dedos?|cara|antebrazos?|muslos?|pantorrillas?|rodillas?|hombros?|cuerpo|lado|mitad)';
  const PART = '(?:el|la|los|las|mi|mis|un|una|ambos|ambas|este|esta)';
  const LADO = '(?: izquierd[oa]s?| derech[oa]s?)?';
  const COSA = '(?:poleas?|maquinas?|barras?|mancuernas?|kettlebell|discos?|banda|cuerda|rueda|banco|silla|asiento|perno|seguro|cable|bicicleta|bici|trotadora|eliptica|escaladora|app|aplicacion|pagina|pantalla|telefono|celular|video|temporizador|puerta|lengua|zapatilla|cordon|cierre)';
  const ALARMAS = [
    ['pecho', /\binfart\w*|\bataques? (?:al|de|cardiac\w*|del) ?(?:corazon)?|\bparo cardiac\w*|\bangina\b|\btaquicardia\w*/],
    ['mareo', /\bmare(?!as\b|es\b|ja|mot)\w+\b(?! (?:con )?tant[oa]s? (?:opcion|texto|ejercicio|pregunta|cosa|instruccion|boton))|\bmareos?\b|\bdesmay\w*|\bdesvanec\w*|\bvertigos?\b|\bsincope\b|\bquede inconsciente\b|\binconsciente\b|\baturdid[oa]\b|\bperdi(?:do|endo)? (?:el conocimiento|la con[s]?ciencia)|\b(?:perder|pierdo) (?:el conocimiento|la con[s]?ciencia)|\bse me (?:fue|va|nubl\w+|apag\w+|borr\w+|oscurec\w+) (?:la cabeza|la vista|la vision|todo|la tele)|\b(?:todo|la cabeza|la pieza|el piso|el techo|la sala) (?:me |se me )?(?:da|daba|dio) vueltas|\bme (?:da|daba|dio) vueltas (?:todo|la cabeza|la pieza|el piso|el techo|la sala)|\b(?:todo|la cabeza) me gira|\bme gira (?:todo|la cabeza)|\b(?:veo|vi|viendo|veia) (?:todo |medio |como |muy |un poco )*(?:negro|nublad[oa]|borros[oa]|doble|estrellas|estrellitas|puntitos|lucecitas)(?! (?:el|la|los|las) (?:video|imagen|foto|pantalla|letra)s?)|\b(?:vista|vision) (?:se me puso |me quedo |esta |muy |medio |un poco |toda )*(?:negr[oa]|nublada|borrosa|doble)|\bse me bajo la presion|\bme bajo la presion|\bbaja de presion/],
    ['fuerza', new RegExp('\\bhormigue\\w*|\\bcosquille\\w*|\\bcosquillas? (?:en|por) ' + PART + '|\\badormec\\w*|\\bentumec\\w*|\\bentumid\\w*|\\bparaliz\\w*|\\bacalambrad[oa]s?\\b|\\bse me (?:duerme|duermen|durmio|durmieron|esta durmiendo|estan durmiendo)\\b|\\bdormid[oa]s? ' + PART + ' ' + MIEMBRO + '|\\b' + PART + ' ' + MIEMBRO + LADO + ' (?:se me |esta |estan |quedo |lo tengo |la tengo |me quedo |como |medio |media |toda |todo |muy )*dormid[oa]s?\\b|\\bsensibilidad (?:en|de) ' + PART + ' ' + MIEMBRO + '|\\b(?:corriente|corrientazos?|electricidad) (?:en|por) ' + PART + ' ' + MIEMBRO)],
    ['fuerza', new RegExp('\\bperdida (?:repentina |subita )?de (?:la )?fuerza|\\b(?:perdi|perdiendo|pierdo|perdido) (?:la |toda la |mucha |harta |algo de |un poco de )?fuerzas?(?! de voluntad)|\\b(?:sin|no tengo|no siento|no tiene|se me (?:va|fue)|menos|poca|falta de|me falta) (?:la |nada de )?fuerzas? (?:en|de) ' + PART + ' ' + MIEMBRO + '|\\b' + PART + ' ' + MIEMBRO + LADO + ' (?:se me |me |se |esta |quedo |siento |no )*(?:sin|no tiene|tiene|perdio) (?:la |nada de )?(?:fuerzas?|sensibilidad)|\\b' + PART + ' ' + MIEMBRO + LADO + ' (?:lo siento |la siento |esta |muy |medio )*(?:debil|muert[oa])\\b|\\bdebilidad (?:en|de) ' + PART + ' ' + MIEMBRO + '|\\bno (?:me )?siento (?:bien |casi )?' + PART + ' ' + MIEMBRO + '|\\bno me responden? ' + PART + ' ' + MIEMBRO + '|\\b' + PART + ' ' + MIEMBRO + LADO + ' (?:se me va |a veces |ya |y )*no me responden?|\\bse me (?:cae|caen|cayo) (?:todo|las cosas|la mancuerna|las mancuernas|la barra|la kettlebell) de ' + PART + ' manos?')],
    ['articulacion', /\bhinch(?!ables?\b|as? (?:de|del)\b(?! (?:la |el |mi )?(?:rodilla|tobillo|codo|hombro|muneca|cadera|dedo)))(?!\w* (?:de comida|de comer))\w+|\binflamad\w*|\binflamacion\b|\bse me inflam\w*/],
    ['articulacion', new RegExp('\\b(?:liquido|derrame) en ' + PART + ' ' + ART + '|\\bse me (?:queda |quedo |esta |esta quedando |ha )?(?:bloque(?:a|o|ada|ado|aron|an|ando)|(?:trab|tranc|atasc)(?:a|o|ada|ado|aron|an|ando))\\b|\\b(?:se )?me (?:queda |quedo )(?:trabad|trancad|bloquead|atascad|pegad)[oa]s? ' + PART + ' ' + ART + '|\\b' + PART + ' ' + ART + LADO + ' (?:se |se me |me |esta |quedo |lo tengo |la tengo |la siento |lo siento |como |medio |media |se quedo |se me quedo |me quedo )*(?:bloque(?:a|o|ada|ado)|trab(?:o|ada|ado)|tranc(?:a|o|ada|ado)|atascad[oa]|pegad[oa])\\b|\\b(?:trabad|trancad|bloquead|atascad)[oa]s? ' + PART + ' ' + ART + '|\\bno (?:la |lo )?puedo (?:ni |bien |casi )?(?:estirar|doblar|flexionar|extender|mover|girar|levantar)(?:la|lo)? (?:bien |ni |casi |del todo |completamente |completo )*' + PART + ' (?:' + ART + '|' + MIEMBRO + ')|\\b' + PART + ' (?:' + ART + '|' + MIEMBRO + ')' + LADO + ' (?:no (?:la |lo )?puedo (?:ni |bien |casi )?(?:estirar|doblar|flexionar|extender|mover|girar)|no (?:me |se me |se )?(?:dobla|estira|extiende|flexiona|mueve))|\\b(?:no (?:me |se me )?(?:dobla|estira|extiende)) ' + PART + ' ' + ART + '|\\b' + ART + '\\b.{0,40}\\bno (?:la|lo) puedo (?:ni |bien |casi )?(?:estirar|doblar|flexionar|extender|girar)|\\bbloqueo (?:articular|de ' + PART + ' ' + ART + ')')],
    ['lesion', /\bsin (?:el |tener (?:el )?)?alta\b(?! (?:intensidad|carga|velocidad|dificultad))|\bno (?:me |nos )?(?:han|ha|dieron|dio|dan|da) (?:dado )?(?:aun |todavia )?(?:el |de )?alta\b|\bno tengo (?:aun |todavia )?(?:el )?alta\b(?! (?:intensidad|carga|velocidad|dificultad))|\bno estoy (?:dad[oa] )?de alta\b|\bme falta (?:el )?alta\b|\blesion (?:aguda|reciente|nueva)\b/],
    ['lesion', /\bme (?:la |lo |las |los )?(?:acabo de |he |hice |han )?(?:lesion|quebr|fractur|esguin|desgarr|disloc|luxe|luxar|torci|torcer|doble (?:el|la|un) (?:tobillo|muneca|rodilla|pie|dedo)|operaron|operar|enyes)\w*|\bme (?:rompi|hice) (?:el|la|un|una|los) (?:ligament|hueso|tendon|menisc|musculo|esguince|desgarro|fractura)\w*|\bse me (?:quebr|rompio (?:el|la|un) (?:hueso|ligament|tendon|menisc|brazo|dedo|pie|tobillo|muneca|pierna)|desgarr|esguin|fractur|disloc|lux|salio (?:el|la|un) (?:hombro|rodilla|codo|dedo|hueso|cadera|muneca|tobillo))\w*|\b(?:tengo|con) (?:un |una |el |la )?(?:esguince|fractura|desgarro|luxacion|yeso|lesion(?:es)?)\b|\b(?:tengo|con) (?:el|la|un|una|mi) \w+ (?:izquierd[oa] |derech[oa] )?(?:esguinzad|fracturad|quebrad|desgarrad|dislocad|luxad|lesionad|enyesad)[oa]\b|\bestoy (?:lesionad|recien operad|operad|enyesad)[oa]\b|\bme (?:dio|pegue|dieron) un tiron\b|\bme (?:cai|golpee|accidente)\b|\bpor un[a]? (?:lesion|esguince|fractura|desgarro|luxacion)\b|\b(?:tuve|sufri) un[a]? (?:lesion|esguince|fractura|desgarro|luxacion)\b(?=.*\b(?:ayer|hoy|anoche|recien|hace poco|esta semana|la semana pasada)\b)/]
  ];
  // «No me mareé», «sin hormigueo»: solo si la negación toca la señal. «No es nada, me duele el pecho» no niega nada.
  const NIEGA = /(?:^| )(?:(?:no|nunca|tampoco|ni)(?: me| te| le)?(?: he| ha| habia)?(?: tenido| sentido| tengo| siento| tuve| senti| hay| estoy| esta| es| quede)?(?: nada de| ningun| ninguna| ni un| ni una| un| una| nada)?|(?:no|nunca|tampoco) (?:tengo|tuve|siento|esta|quedo) (?:el|la|los|las|mi|mis) \w+|sin(?: tener| sentir)?(?: nada de| ningun| ninguna| un| una)?)$/;
  const NO_TANTO = /^ (?:tan|tanto|mucho|siempre|todo el (?:dia|tiempo)|como antes)\b/;   // «ya no me duele tanto»: sigue doliendo
  const CON_ALTA = /\bya (?:tengo|me dieron|me han dado|estoy (?:dad[oa] )?de|con) (?:el |de )?alta\b|\bme (?:dieron|han dado) (?:el |de )?alta\b|\bcon (?:el )?alta (?:medica|del|de)\b/;
  const ANTIGUA = /\bhace (?:\w+ )?(?:mucho|anos?|meses)\b|\b(?:antigua|antiguo|vieja|viejo|de chico|de chica|de nino|de nina)\b/;
  const RECIENTE = '(?:ayer|hoy|anoche|anteayer|recien|recientemente|ahora|acabo de|esta (?:manana|semana|tarde)|la semana pasada|hace (?:poco|un rato|\\w+ (?:dias?|horas?|semanas?)))';

  // Texto para buscar señales: sin tildes ni puntuación. «No, me duele» y «no sé, me duele» no son una negación.
  const paraSenal = texto => sinTildes(String(texto || '').toLowerCase().normalize('NFC').replace(/(^|[^\p{L}])no\s*[,.;:]/gu, '$1nop ').replace(/\bno sé(?![\p{L}])/gu, 'nose')).replace(/[^\p{L}\d ]/gu, ' ').replace(/\s+/g, ' ').trim();

  /* Dolor de pecho. «Pecho» es también un grupo muscular y parte del nombre de varios ejercicios. En vez de exigir que «duele» y «pecho»
     estén juntos, se quitan los usos que SÍ se explican como entrenamiento («quiero pecho», «press de pecho»); si después queda «el pecho»
     y algún síntoma en el mismo mensaje, es alarma. */
  const SINT = '(?:duele[ns]?|duela[ns]?|dolio|dolieron|dolia[ns]?|dolido|doliend\\w*|dolor(?:es|cito|cillo)?|dolorid[oa]|adolorid[oa]|pre[sc]ion|opre[sc]ion|opresiv\\w*|oprim\\w*|aprieta[ns]?|apreta[ns]?|apretaba|apretad[oa]|apreton|me apriet[eo]|me apreto|apretando(?:me)?|pun[zs]ad\\w*|puntad\\w*|pinch(?:azos?|an?|azon)|clava(?:da|do|n)?|ardor|arden?|ardia|ardiendo|me quema|quemazon|molest(?:an?|ias?|aban?|ando)|incomod\\w*|(?:siento|senti|tengo|sensacion de|da|como) (?:como )?(?:un |mucho |harto )?peso|me pesa|pesadez|pesad[oa]|aplast\\w*|tirante\\w*|tiron\\w*|palpitacion\\w*|calambres?|acalambr\\w*|algo rar[oa]|nudo|dol(?:er|iera)|tira(?:n|ba|ban|ndo)?|tirone\\w*|jala[ns]?|punza\\w*|late[ns]?|latidos?|latiendo|clavad\\w*|estruj\\w*|rar[oa]s?|extran[oa]s?|(?:siento|senti|sintiendo) (?:como )?algo|peso(?! (?:corporal|muerto|del?|al)\\b))';
  const SUST = '(?:dolor(?:es|cito|cillo)?|pre[sc]ion|opre[sc]ion|pun[zs]adas?|puntadas?|pinchazos?|ardor|molestias?|quemazon|pesadez|calambres?|tiron|palpitaciones|(?:siento|senti|tengo) (?:como )?(?:un |mucho |harto )?peso)';
  const CUERPO = '(?:brazos?|antebrazos?|hombros?|espalda|cuello|mandibula|codos?|manos?|munecas?|guata|estomago|abdomen|costillas?|axilas?|piernas?|muslos?|rodillas?|pantorrillas?|cintura|caderas?|clavicula|omoplatos?|garganta|pies?|cabeza|tobillos?|dedos?|gluteos?|biceps|triceps|lumbar|ingle|isquios?|isquiotibiales|cuadriceps|gemelos?|trapecios?|talon(?:es)?|nalgas?|empeines?|canillas?)';
  const FOCO_P = '(?:hombros?|espalda|piernas?|gluteos?|core|abdomen|abdominales|brazos?|biceps|triceps|cardio|cuerpo completo)';
  const ADV = '(?: (?:muy|mucho|mucha|harto|harta|poco|un|una|algo|bastante|fuerte|leve|rar[oa]|como|aca|aqui|ahi|ahora|hoy|justo|todo|toda|tambien|medio|igual|intens[oa]|suave|grande|chic[oa]|constante|agud[oa]))';
  const PEDIR = '(?:quiero|quisiera|queria|querria|prefiero|preferiria|cambi\\w*|reemplaz\\w*|sustitu\\w*|haz|hazme|hagamos|haremos|dame|arma|armame|armar|armemos|pon|ponme|ponle|sigamos|agrega\\w*|suma|sumale|sumar|puedo|podemos|podria|me gusta|(?:hoy|ahora|manana|despues) (?:me )?toca|toca(?= pecho)|vamos)';
  const RELLENO = '(?: (?:hacer|trabajar|entrenar|ejercitar|fortalecer|tonificar|uno|una?|otr[oa]s?|rutina|sesion|entrenamiento|series?|de|del|el|la|los|las|con|por|para|algo|solo|solamente|mejor|hoy|ahora|manana|bien|mas|harto|mucho|y|e|o|que sea|que trabaje|que cargue|mi|mis|al|a|en|ejercicios?|minutos?|min|horas?|media|\\d+|quince|veinte|treinta|cuarenta|cinco|sesenta|primer[oa]?|segund[oa]|tercer[oa]?|cuart[oa]|quint[oa]|sext[oa]|ultim[oa]|numero|despues|luego|circuito|fuerte|suave|tren superior|' + FOCO_P + '))';
  const ACTIVIDAD = '(?:trabaj\\w*|entren\\w*|ejercit\\w*|fortalec\\w*|tonific\\w*|hacer|haciendo|hago|hicimos|hice|estir\\w*|contra(?:er|igo|yendo)|activ\\w*|marcar|definir)';
  // Lo que sigue a «el pecho» y lo devuelve a la duda: «…y el pecho me duele», «el pecho también». No si a lo que duele se le nombra otra parte.
  const VUELVE = '(?! (?:tambien|igual)\\b)(?!(?: (?:y|e|con|el|la|los|mi|' + CUERPO + '|izquierd[oa]|derech[oa]))*' + ADV + '*(?: (?:me|se|esta|lo|siento|tengo|todavia|aun|ya|que|no|deja|como|ha|estado))*' + ADV + '* ' + SINT + '(?!' + ADV + '*(?: en)? (?:el|la|los|las|mi|mis) ' + CUERPO + '))';
  const r = (t, f) => new RegExp(t, f || '');
  const P_SUST = r('\\b' + SUST + ADV + '{0,3}(?: (?:de|al|a el|del|en|en el|en mi|hacia el|hasta el)) pecho\\b', 'g');
  const P_SUST2 = r('\\b' + SUST + ADV + '{0,3} (?:de|en|en el|en la|del|de la) ' + CUERPO + LADO + ' y (?:de |en |al )?pecho\\b', 'g');
  const EXPLICA = [
    r('\\b(?:press|pres|aperturas?|cierres?|contractora|jalon(?:es)?|remos?|flexion(?:es)?|lagartijas?|pases?|separacion|maquinas?|banco|fondos|cruces?|poleas?|sentadillas?|zancadas?|balon|disco|kettlebell|barra|mancuernas?|pesas?)(?: (?!' + SINT + '\\b|' + CUERPO + '\\b|me\\b|se\\b|y\\b|siento\\b|tengo\\b|dolor)\\w+){0,2} (?:de|del|al|frente al|contra el|hasta el|hacia el|para el) pecho\\b', 'g'),
    r('\\b(?:ejercicios?|rutina|sesion|bloque|dia|series?|vueltas?|entrenamiento|trabajo) (?:de|del) pecho\\b', 'g'),
    r('\\bpara (?:el )?pecho\\b', 'g'), r('\\b(?:el|los|un|uno|unos) de(?:l)? pecho\\b', 'g'),
    r('\\b' + PEDIR + RELLENO + '{0,14} pecho\\b' + VUELVE, 'g'),
    r('\\b' + PEDIR + RELLENO + '{0,14} pecho (?:bien |mas |muy )?pesado\\b', 'g'),
    /\bpecho (?:esta|lo tengo|anda|quedo|va) (?:muy )?(?:bien|ok|perfecto|impecable)\b/g
  ];
  const P_ACT = r('\\b' + ACTIVIDAD + '(?: (?:bien|mas|mucho|harto|solo|de|del|el|la|los|las|mi|un|una|para|con|a|' + FOCO_P + '(?: y| e)?))* pecho\\b' + VUELVE, 'g');
  const EL_PECHO = '(?:el|mi|del|este|los|mis|todo el|al centro del) pecho';
  const NO_PECHO = r('\\b(?:no|ni|tampoco) (?:me (?:duele|molesta|aprieta) |es |tengo (?:nada|dolor) |siento nada )?(?:en )?(?:el|mi) pecho\\b', 'g');
  const NO_MIN = '(?!(?: (?:y|e) \\w+)*(?: por)? (?:\\d+|una|media|quince|veinte|treinta|cuarenta|sesenta)(?: y (?:cinco|media))? ?(?:min|hora))';
  const P_SUELTO = r('\\b' + SINT + ADV + '{0,3}(?: en)? pecho\\b|\\b' + SINT + '(?:' + ADV + '| (?:en|el|la|los|las|mi|mis|de|del)){0,5} ' + CUERPO + LADO + '(?: (?:y|e|con|mas))?(?: en)? pecho\\b' + NO_MIN, 'g');
  const P_IRRADIA = r('\\b(?:desde|del|de la|desde el|desde la) ' + CUERPO + LADO + ' (?:al|hasta|hacia) (?:el )?pecho\\b|\\b(?:se me|irradia|corre|sube|baja|pasa|llega|extiende)\\w*(?: \\w+){0,3} (?:al|hasta|hacia) (?:el )?pecho\\b');
  function sintomas(t) {   // síntomas no negados: [{i, fin}]
    return [...t.matchAll(r('\\b' + SINT + '(?![\\w])', 'g'))].filter(m => !NIEGA.test(t.slice(0, m.index).trimEnd()) || NO_TANTO.test(t.slice(m.index + m[0].length))).map(m => ({ i: m.index, fin: m.index + m[0].length }));
  }
  function alarmaPecho(base) {
    let t = base.replace(/\b(?:mas|menos|sin|con|poco|cuanto|mucho|harto|(?:sube|baja|subir|bajar|cambia|con)(?:le)?(?: el)?) peso\b(?! en (?:el|mi) )/g, 'carga')   // el peso que se levanta no es un síntoma
      .replace(/\b(?:torax|esternon|pectoral(?:es)?|pechos|corazon|caja toracica)\b/g, 'pecho')
      .replace(/\b(?:el |la |al )?(?:zona|parte|lado|costado|medio|mitad|centro|area|altura|boca)(?: (?:alta|baja|izquierd[oa]|derech[oa]|de arriba|de abajo))? del? pecho\b/g, 'el pecho');
    if (!/\bpecho\b/.test(t)) return false;
    for (const re of [P_SUST, P_SUST2]) for (const m of t.matchAll(re)) if (!NIEGA.test(t.slice(0, m.index).trimEnd())) return true;
    const irradia = P_IRRADIA.test(t) && sintomas(t).length > 0 && !/\brodillas al pecho\b/.test(t);
    EXPLICA.forEach(re => { t = t.replace(re, ' entreno '); });
    if (r('\\b' + CUERPO + '\\b').test(t)) t = t.replace(P_ACT, ' entreno ');   // «me duele el hombro cuando trabajo el pecho»
    t = t.replace(/\s+/g, ' ').trim();
    if (irradia && /\bpecho\b/.test(t)) return true;
    if (!/\bpecho\b/.test(t)) return false;
    if (r('\\b(?:pero si|sino|sino que|pero ahora|pero tambien)(?: me)?(?: duele| molesta| aprieta)?(?: en)? (?:el|mi) pecho\\b').test(t) && r('\\b' + SINT + '\\b').test(t)) return true;
    const sinNo = t.replace(NO_PECHO, ' ').replace(/\s+/g, ' ').trim();
    const negado = sinNo !== t && !r('\\b' + EL_PECHO + '\\b').test(sinNo);
    const ss = sintomas(negado ? sinNo : t);
    // Dijo que el pecho no: solo cuenta un síntoma al que no le puso otro lugar («no me duele el pecho pero me aprieta»).
    if (negado) return ss.some(x => !r('^' + ADV + '*(?: (?:en|de|a))?(?: (?:el|la|los|las|mi|mis))? ' + CUERPO).test(sinNo.slice(x.fin)) && !r('\\b' + CUERPO + LADO + '(?: \\w+){0,3}$').test(sinNo.slice(0, x.i).trimEnd()));
    const el = r('\\b' + EL_PECHO + '\\b').test(t);
    if (el && ss.length) return true;
    // «Pecho» a secas («pecho apretado»): también, salvo que a cada síntoma se le nombre otra zona («hombros y pecho 45 minutos, me duele la rodilla»).
    if (ss.some(x => !r('^' + ADV + '*(?: (?:en|de|a))?(?: (?:el|la|los|las|mi|mis))? ' + CUERPO + '\\b').test(t.slice(x.fin)) && !r('\\b' + CUERPO + LADO + '(?: (?!pecho\\b)\\w+){0,3}$').test(t.slice(0, x.i).trimEnd()))) return true;
    if (r('\\b(?:siento|senti|sintiendo|me dio|me da|me vino|me paso)(?: (?!bien\\b|rico\\b|trabaj|ejercicio|esfuerzo|entreno|fuerza|nada\\b)\\w+){0,6} en (?:el|mi) pecho\\b').test(t) && !/\bno (?:siento|senti)\b/.test(t)) return true;
    if (r('\\b(?:el|mi) pecho (?:me |se me |lo |esta |siento |tengo |quedo |como |muy |medio )*(?:cerrad|trancad|tomad)[oa]\\b|\\b(?:siento|tengo) (?:el|mi) pecho (?:muy |medio |como )*(?:cerrad|trancad|tomad|rar)[oa]\\b').test(t)) return true;
    for (const m of t.matchAll(P_SUELTO)) if (!NIEGA.test(t.slice(0, m.index).trimEnd())) return true;
    return false;
  }

  function senalAlarma(texto) {
    const t = paraSenal(texto);
    if (alarmaPecho(t)) return 'pecho';
    for (const [cual, re] of ALARMAS) {
      for (const m of t.matchAll(new RegExp(re.source, 'g'))) {
        const antes = t.slice(0, m.index).trimEnd(), tras = t.slice(m.index + m[0].length);
        if ((NIEGA.test(antes) || (cual === 'articulacion' && /(?:^| )no se me$/.test(antes))) && !NO_TANTO.test(tras)) continue;
        if (cual === 'articulacion' && /^hinch/.test(m[0]) && /\b(?:guata|panza|estomago|abdomen|barriga)\b/.test(t) && !new RegExp('\\b(?:' + ART + '|' + MIEMBRO + ')\\b').test(t)) continue;
        // V17-F: se trabó una cosa («la polea»), no una articulación.
        if (cual === 'articulacion' && /^se me/.test(m[0]) && (new RegExp('^ (?:' + PART + ' )?' + COSA + '\\b').test(tras) || (new RegExp('\\b' + PART + ' ' + COSA + '(?: \\w+)?$').test(antes) && !new RegExp('^ ' + PART + ' (?:' + ART + '|' + MIEMBRO + ')').test(tras)))) continue;
        if (cual === 'lesion' && !/^(?:sin|no)\b/.test(m[0])) {
          const nueva = new RegExp('\\b' + RECIENTE + '(?: \\w+)?$').test(antes) || new RegExp('^(?: \\w+){0,4} ' + RECIENTE + '\\b(?! (?:ya )?me (?:dieron|han dado))').test(tras);
          if (!nueva && (CON_ALTA.test(t) || ANTIGUA.test(t))) continue;
        }
        return cual;
      }
    }
    return null;
  }

  /* ---------- V17-F3: alarma en dos niveles ----------
     «claro»: la persona afirma una señal, sin negación, exageración ni otra explicación → se pausa de inmediato, aunque además pida algo (F3b).
     «duda»: hay cualquier indicio → IArnold pregunta con dos botones. La red es ancha a propósito: un falso positivo cuesta un toque.
     No es una lista de frases: son raíces de cada señal y MARCOS («se me» + cualquier verbo + parte del cuerpo; «tengo la» + parte + estado…).
     Lo cerrado es la lista de partes del cuerpo; las cosas y los verbos quedan abiertos. */
  const PARTE = '(?:' + CUERPO + '|dedo gordo|cara|lado|costado|munon|talon|nuca|mano|pie|pierna|brazo|ligamentos?|meniscos?|tendon(?:es)?|musculos?|huesos?|aductor(?:es)?|articulacion(?:es)?|cuerpo|gemelos?|esguince|pantorrillas?|cadera|canilla|rotula|planta|dorsal|columna|cervicales|lumbares|soleo)';
  const EXTREMO = '(?:brazos?|antebrazos?|manos?|dedos?|piernas?|pies?|muslos?|pantorrillas?|munecas?|cara|lado|costado|mitad|cuerpo|rodillas?|hombros?|codos?|tobillos?|talon(?:es)?|labios?|lengua)';
  const COYUNTURA = '(?:rodillas?|hombros?|codos?|tobillos?|caderas?|munecas?|articulacion(?:es)?|dedos?|mandibula|pies?|manos?|brazos?|piernas?)';
  const DET = '(?:el|la|los|las|mi|mis|un|una|al|del|este|esta|ese|esa|ambos|ambas)';
  const W = n => '(?: \\w+){0,' + n + '}';
  const VERBO_CAMBIO = '(?:cambi|reemplaz|sustitu)\\w*';
  // «No» que es parte de la señal («no puedo doblarla», «no siento la mano») y no una negación.
  const NO_PROPIO = /\b(?:no|ni) (?:(?:la|lo|las|los|me|se|le|ya|aun|todavia|bien|casi|ni) )*(?:pued\w*|sient\w*|sent\w*|respond\w*|dobl\w*|estir\w*|extiend\w*|flexion\w*|muev\w*|han|ha|dan|da|dieron|dio|obedec\w*|sostien\w*|logr\w*|tengo (?:aun |todavia )?(?:el )?alta|tengo (?:nada de )?(?:fuerza|sensibilidad)|tiene (?:nada de )?(?:fuerza|sensibilidad)|estoy (?:dad[oa] )?de alta)\b/g;

  const FAM = '(?:herman[oa]|amig[oa]|mama|papa|hij[oa]|polol[oa]|espos[oa]|marido|señora|senora|primo|prima|ti[oa]|abuel[oa]|suegr[oa]|vecin[oa]|perr[oa]|companer[oa]|jef[ea])s?';
  /* Quita lo que se explica solo, por categorías: modismos, metas («quiero hinchar los brazos»), prevención, cosas y terceros.
     soloObjeto (V17-F4): quita únicamente metas de entrenamiento y cosas que no son del cuerpo. Con eso se decide si algo llega a null: un modismo,
     una negación o hablar de otra persona bajan la señal a «duda», nunca la borran. */
  function sinExplicado(t, soloObjeto) {
    let x = ' ' + t.replace(/\bfuerza de (?:voluntad|agarre)\b/g, ' ') + ' ';
    if (soloObjeto) x = x.replace(r(CON_ALTA.source, 'g'), ' ').replace(/\b(?:para no|como evit\w*|evit\w*|prevenir|prevencion de) (?:\w+ ){0,2}?lesion(?:es|arme|arse|ar)?\b(?! (?:de nuevo|otra vez|mas))(?: (?:de|en) (?:el |la |los |las )?\w+)?/g, ' ');   // prevenir es una meta
    else {
    if (r('\\b(?:mi|un|una) ' + FAM + '\\b').test(x) && !/\b(?:me|tengo|siento|estoy|ando|quede|yo)\b/.test(x)) return '';
    x = x.replace(/\b(?:quebr|romp|calent)\w* la cabeza\b(?! (?:con|contra|ayer|hoy|y|al))/g, ' ').replace(/\bhinchapelot\w*|\bno me hinches\b|\b(?:de (?:todo )?corazon|con el corazon)\b/g, ' ')
      .replace(/\b(?:ca[ei]\w*|caigo|muert[oa]|muriendo|desmay\w*) (?:de|en) (?:la |el )?(?:tentacion|sueno|hambre|sed|calor|cansancio|risa|flojera|frio)\b/g, ' ')
        .replace(/\b(?:muert|molid|cansad)[oa]s de (?:ayer|anoche|entrenar|la (?:rutina|sesion))\b/g, ' ');
    // Prevención y ausencia: «para no lesionarme», «evitar una lesión», «sin mareos». «No tengo mareos» NO se quita: dictado, puede ser «no, tengo mareos».
    x = x.replace(/\b(?:para no|no quiero|sin querer|evit\w*|prevenir|prevencion de|miedo (?:a|de)) (?:\w+ ){0,3}?(?:lesion|desgarr|esguin|torc|doblar|hinch|mare|desmay|quebr|fractur|perder)\w*/g, ' ')
      .replace(/\bsin (?:ningun |ninguna |nada de |mas )?(?:mareos?|hormigueos?|hinchazon|lesion(?:es)?|desmayos?|dolor(?:es)?|molestias?)\b(?: (?:de|en) (?:el |la )?\w+)?/g, ' ');
    }
    // Meta de entrenamiento: del verbo hasta que empieza otra cosa. Si adentro hay un síntoma, no se quita.
    const FUERTE = /\b(?:duel|dol|mare|desmay|hormig|adormec|desgarr|esguin|fractur|puntad|punzad|pinchaz|ahog|dormid|debil|infart|inconscien|hospital|operad|operaron|yeso|fractur|disloc|muleta|hinchaz|hinchad|inflama|bloquead|trabad)\w*/;
    x = x.replace(/ (?:quiero|quisiera|queria|necesito|prefiero|dame|arma|armame|hazme|hagamos|me gustaria|me gusta|vamos con|toca|para|ganas de|busco|quede de)(?: (?!(?:me|se|lo|tengo|siento|senti|estoy|esta|ando|veo|vi|pero|porque|aunque|parar|descansar|detener|terminar|saber|no|ya|pued[oea]\w*|podre|todo|cuando|perdi\w*|quede|amaneci|escuche|creo|cai|sono)\b)\w+)+/g, (m, i, todo) => {
      if (FUERTE.test(m)) return m;
      // «dame algo suave el pecho me aprieta»: lo que va pegado a lo que sigue es de la otra frase.
      const cola = /^ (?:me|se|no|lo|la|esta|estan|ya|todo)\b/.test(todo.slice(i + m.length)) && /(?: (?:el|la|los|las|mi|mis)(?: \w+){1,2}| (?:pecho|corazon))$/.exec(m);
      return cola ? ' |' + cola[0] : ' | ';   // «|» = pedido o meta: no le quita claridad a la señal (F3b); «;» = explicado de otra forma
    });
    // Cosas: «se me bloqueó el celu», «la polea se me trabó», «no puedo mover la máquina», «hinchar la pelota». Cosa = lo que no es del cuerpo.
    const NOM = '(?!' + PARTE + '\\b|pecho|torax|corazon|(?:cabeza|vista|vision|luz|luces|mundo|todo|toda|tele|piso|suelo|pieza|techo|presion|fuerza|conciencia|conocimiento|onda|pelicula|cuerpo|resto|otr[oa]|mism[oa]|derech[oa]|izquierd[oa])\\b|primer|segund|tercer|cuart|quint|ultim|cuestion\\b|cosas?\\b|dolor|puntad|punzad|molesti|hormig|ardor|equilibrio|sangre|respiracion|medio\\b|kine|doctor|medic|traumatolog|alta\\b|cresta|mugre)';
    const LA = '(?:el|la|los|las|un|una|mi|mis|este|esta|al)';
    const COMPL = '(?: (?:de|del|a|al|en|contra|con|sobre) (?:(?:el|la|los|las|mi|un|una) )?(?!' + PARTE + '\\b)\\w+)?';
    if (!soloObjeto) x = x.replace(/\bmare\w* (?:(?:de|con|por) )?(?:tant\w*|tu|tus|esa?s?|est[ae]s?) (?:opcion|pregunta|informacion|texto|boton|instruccion|mensaje|dato|palabra|menu)\w*/g, ' ; ');   // figurado
    x = x.replace(r('\\bse me (?!cae |caen )\\w+ (?:(?!con |en |al |a |por |de |cuando |haciendo |y )\\w+ )?' + LA + ' ' + NOM + '\\w+' + COMPL, 'g'), ' ; ')
      .replace(r('\\b' + LA + ' ' + NOM + '\\w+(?: (?!(?:todo|la|el|me|y|e|o|pero|que|cuando|porque)\\b)\\w+)? (?:se me|se|no se|esta|estan|quedo|no)(?: (?:quedo|quedaron|esta|estan|ha|muy|medio|tiene|hace))? (?:trab|tranc|bloque|atasc|peg|infl|desinfl|hinch|deshinch|suelt|rompi|romp|rot|cort|apag|muev|movi|cae|cay|dur|pesad)\\w*\\b(?!' + W(3) + ' ?(?:' + PARTE + '|piso|suelo|mundo|luz|luces|tele|vista|cabeza|todo|cosas)\\b)', 'g'), ' ; ')
      .replace(r('\\b(?:no )?(?:la |lo )?pued\\w* (?:ni )?(?:\\w+ ){1,2}' + LA + ' ' + NOM + '\\w+', 'g'), ' ; ')
      .replace(r('\\b(?:infl|hinch)\\w* ' + LA + ' ' + NOM + '\\w+', 'g'), ' ; ')
      .replace(r('\\b(?:veo|vi|ve|viendo) (?:\\w+ ){0,2}(?:el|la|los|las) (?:video|imagen|foto|pantalla|letra|ficha)s?\\b|\\bno veo\\b(?! (?:bien|nada$|nada ;))', 'g'), ' ; ')
      .replace(/\b(?:bajo|baja|bajar|llevo|lleva|llevar|toca|tocar|acerco|acerca|traigo|sube|subo|hasta|contra)(?: (?!duel|dol|presion|punt|punz)\w+){0,4} (?:al|el|hasta el) pecho\b/g, m => FUERTE.test(t) ? m : ' ; ')
      .replace(/\b(?:peso|pesos|bicho) muertos?\b|\brodillas? (?:hasta |hacia )?(?:al|el) pecho\b/g, ' ; ').replace(/\b(?:guata|panza|estomago|abdomen|barriga) (?:\w+ )?hinch\w*/g, ' ; ')
      .replace(r('(^| y | e | con |' + FOCO_P + ' )pecho(?= (?:y |e |con |' + FOCO_P + ' )*(?:\\d+|una|media|quince|veinte|treinta|cuarenta|sesenta) (?:y \\w+ )?(?:min|hora))', 'g'), '$1 | ');
    return x.replace(/\s+/g, ' ').trim();
  }

  // Cansancio normal del músculo: no es una señal por sí solo.
  const CANSANCIO = '(?:cansad|agotad|molid|trabaj|agujet|fatigad|activad|quemad|sudad|resentid|cargad|tens[oa]|list[oa]|fri[oa]|ok|bien|mejor|normal|fuerte|relajad|parad)\\w*';
  const NO_ESTADO = '(?!(?:y|e|o|en|de|del|con|un|una|unos|uno|para|por|pa|a|al|que|pero|porque|cuando|quiero|dame|hoy|ayer|desde|si|sin|no|mal[oa]?|adolorid[oa]s?|delicad[oa]|sensible|bastante|algo|\\d+|me|se|ni|izquierd[oa]s?$|derech[oa]s?$|' + CANSANCIO + '|cort[oa]s|larg[oa]s?|flac[oa]s?|libres?|ocupad[oa]s?|sudad[oa]s?|mojad[oa]s?|suci[oa]s?)\\b)';
  const RED = [
    ['pecho', r('\\b(?:infart|taquicard|arritmi|angina|cardiac)\\w*')],
    ['mareo', /\bmare(?!as\b|ja|mot|m)\w*|\bdesmay\w*|\bdes[v]an\w*|\bvertig\w*|\bsincop\w*|\binconscien\w*|\baturd\w*|\bvahid\w*|\bdesorient\w*|\bdesplom\w*|\bnubl\w*|\bnublad\w*|\bborros\w*|\bnause\w*|\btambale\w*|\bflot[oa]\w*|\bvolad[oa]\b|\bpalida\b|\b(?:sudor|sudando) frio|\b(?:tengo|dio|da|con) (?:una? )?fatiga\b/],
    ['mareo', /\b(?:me|se me|todo|cabeza|piso|suelo|pieza|techo|mundo|sala)\b(?: \w+){0,3} (?:da|dan|daba|dio|dando|gira|girando|mueve|movio|moviendo) ?(?:vueltas?\b|$|;|el |la |todo|me\b)|\bme (?:est[a]n? )?(?:da|dan|daba|dio|dando) vueltas?\b|\btodo (?:me |se me |se )?(?:gira|mueve)\b/],
    ['mareo', /\b(?:veo|vi|viendo|veia|ve|vista|vision)\b(?: \w+){0,3} (?:negr[oa]|oscur[oa]|blanco|doble|rar[oa]|mal|estrell\w*|punt\w*|luce\w*|luz|manchas?|chispas?|moscas?)\b|\b(?:fui|fue|puso|quede|todo|voy) (?:a |todo |en )?(?:negro|blanco)\b/],
    ['mareo', /\bse me (?:\w+ ){1,3}?(?:cabeza|vista|vision|luz|luces|mundo|todo|tele|piso|suelo|onda|pelicula|pieza|conciencia|conocimiento)\b|\b(?:cabeza|piso|suelo) (?:\w+ ){0,3}(?:livian|ligera|rar|gir|flot|vuel|abombad|pesad|mueve|movi|va\b|fue\b|explot)\w*/],
    ['mareo', /\bpresion\b(?! (?:en|del?) (?:el |la )?(?:pecho|rodilla|hombro|pierna))(?=.*\b(?:baj|sub|alta|cay|desplom)\w*)|\b(?:baj|sub|alta|cay|bajon)\w*(?: \w+){0,3} presion\b|\bpresion\b(?: \w+){0,2} (?:baja|alta|subio|bajo)\b/],
    ['mareo', /\bme (?:siento|senti|sentia) (?:medio |como |muy |un poco |harto |bien |super )*(?:id[oa]|mal|pesimo|pesima|rar[oa]|descompuest[oa]|debil|extran[oa]|en las nubes|perdid[oa]|ausente|desvanecid[oa])\b|\bno me siento (?:muy )?bien\b|\bme fui (?:un |al |a |de |pal |para )(?:poco|rat\w*|segundo|momento|suelo|piso|espalda|lado|atras|negro|blanco)\b|\b(?:voy a caer|casi me ca\w*|me estoy cayendo|cai redond[oa]|me (?:cai|voy) al suelo|para el lado|me (?:fui|voy) (?:para|pal|de) lado)\b|\bperd\w* (?:el |la )?(?:conocimiento|con[s]?ciencia|equilibrio|nocion)\b/],
    ['fuerza', /\bhormig\w*|\bcosquill\w*|\badormec\w*|\badormil\w*|\bentum\w*|\bpara?li[sz]\w*|\baguj(?:a|as|itas?|azos?|on)\b|\belectric\w*|\b(?:corriente|corrientazos?|chispazos?)\b|\bsensibilidad\b|\btacto\b/],
    ['fuerza', r('\\b(?:dorm|duerm|durm|muert|debil|tont|lacio|laci|lana|trapo|ajen|colgando|floj|insensib)\\w*(?=.*\\b' + EXTREMO + '\\b)|\\b' + EXTREMO + '\\b.*\\b(?:dorm|duerm|durm|muert|debil|tont|laci|lana|trapo|ajen|colgando|floj|insensib)\\w*|\\bse me (?:est[a]n? |va |van )?(?:dorm|duerm|durm)\\w*')],
    ['fuerza', /\b(?:no|sin|falta|falto|poca|menos|nada de|cero|perd\w*|pierd\w*|fue|va|voy|quede|quedo|baj\w*|acab\w*) (?:\w+ ){0,3}fuerzas?\b|\bfuerzas? (?:\w+ ){0,2}(?:se me|se fue|baj\w*|perd\w*|desaparec\w*)|\bdebilidad\b|\bno (?:(?:la|lo|las|los|me) )?control\w*|\bchuec[oa]s?\b/],
    ['fuerza', r('\\bno (?:me |lo |la |los |las |le )*(?:siento|sentia|senti|sient\\w*)\\b(?: \\w+){0,3} ' + EXTREMO + '\\b|\\b' + EXTREMO + '\\b.*\\bno (?:me )?(?:la|lo|las|los) (?:siento|sentia|senti)\\b|\\bno me (?:respond|obedec|hac\\w* caso)\\w*|\\bno (?:me )?(?:sostien|aguant)\\w*(?= .*\\b' + EXTREMO + ')|\\b' + EXTREMO + '\\b.*\\bno me (?:sostien|aguant|respond|obedec)\\w*')],
    ['fuerza', r('\\bse me (?:cae|caen|suelta|sueltan|resbala|resbalan|escapa|escapan)\\b.* de (?:la |las |mis |entre las )?manos?\\b|\\bse me (?:cae|caen) (?:todo|las cosas|cosas)\\b|\\b(?:pie|mano|muneca|brazo) (?:\\w+ ){0,2}caid[oa]\\b')],
    ['articulacion', /\bhinch(?!as? (?:de|del) (?!la\b|el\b|mi\b)|ables?\b|ada? de comer|ad[oa] de com)\w*|\binflam(?!able)\w*|\bchichon\w*|\bmoret\w*|\bderrame\b/],
    ['articulacion', r('\\b(?:infl(?:o|ad|an|a)|liquido|agua en|gord|gigant|enorme|doble de|como (?:un |una )?(?:globo|pelota|melon|papa|sandia)|(?:pelota|bola|bulto) en|morad|ties|rigid|deform)\\w*(?=.*\\b' + COYUNTURA + '\\b)|\\b' + COYUNTURA + '\\b.*\\b(?:infl(?:o|ad|an|a)|liquido|agua en|gord|gigant|enorme|doble de|como (?:un |una )?(?:globo|pelota|melon|papa|sandia)|(?:pelota|bola|bulto) en|morad|ties|rigid|deform|dur[oa])\\w*')],
    ['articulacion', /\bse me (?:\w+ )?(?:trab|tranc|bloque|atasc|agarrot|engancha?|encaj|clav)\w*|\bbloqueo articular\b/],
    ['articulacion', r('\\bno (?:me |la |lo |las |los |se )*(?:pued\\w*|logr\\w*|consig\\w*|alcanz\\w*|deja\\w*|soy capaz de|da)\\b(?! ' + W(1) + ' ?(?:trabaj|entren|hac|ejercit|fortalec|carg|sent|us)\\w*)(?: \\w+){1,5}? ?\\b' + PARTE + '\\b|\\b' + PARTE + '\\b(?: \\w+){0,4} no (?:\\w+ ){0,3}(?:pued|dobl|estir|extiend|flexion|baj|sub|mov|muev|avanz|da)\\w*|\\bno (?:me |la |lo |se me )*(?:dobl|estir|extiend|flexion|muev|sub)\\w*(?: \\w+){0,2} ' + PARTE + '\\b|\\bno (?:pued\\w*|logr\\w*) (?:ni |casi |bien )*(?:pisar|caminar|apoyar\\w*|pararme|levantarme|doblarl[oa]|estirarl[oa]|moverl[oa]|moverme|agacharme|enderezarme)\\b')],
    ['lesion', /\blesion\w*|\besguin\w*|\bdesgarr\w*|\bfractur\w*|\bfisur\w*|\bquebr\w*|\btris[aeo]\w*|\bdisloc\w*|\bdisloqu\w*|\blux[aeo]\w*|\bzaf(?:e|o|ad[oa]|aron)\b|\bdescoloc\w*|\bfalse[eo]\w*|\besguinz\w*|\bligament\w*|\bmenisc\w*|\btendon\w*|\bhernia\w*|\bruptura\w*|\brotura\w*|\b(?:un )?yeso\b|\benyes\w*|\bmuletas?\b|\bferula\w*|\bcabestrillo\b|\brodillera medica\b|\bcon (?:una |la )?bota\b|\b(?:con|de) licencia\b|\brehab\w*|\breposo\b|\bcirugia\w*|\bopera(?:ron|d[oa]|cion (?:de|en|a la|al|del|hace)|r)\b|\bopere\b|\bhospital\w*|\burgencias?\b|\bpuntos ayer\b|\bme sacaron los puntos\b/],
    ['lesion', /\bcruj\w*|\btron(?:o|e|ido)\b|\bun (?:pop|crac|crack|clic|chasquido)\b|\bme (?:cai|golpee|pegue|accidente|choque|chocaron|atropell\w*|estrelle|resbale|lastim\w*|torci|doble|hice dano|hice (?:tira|bolsa|pebre|pedazos)|jodi|rompi|reventa?e?|tironee|desgarre)\b|\bme (?:caigo|di|dieron) (?:un )?(?:golpe|porrazo|costalazo)\b|\bcaida\b|\bme saque (?:la|el) (?!foto|duda|polera|chaqueta|ropa|zapat|polar|reloj|anillo)\w+/],
    ['lesion', /\balta\b(?=.*\b(?:medic|doctor|kine|profesional)\w*)|\b(?:no|sin|falta|dar|dan|dado|dieron|dio|da)\b(?: \w+){0,3} alta\b(?! (?:intensidad|carga|velocidad|dificultad|frecuencia))/],
    ['lesion', r('\\b(?:sono|sonaron|trono|tiron|tironeo|tironie|corto|cortaron|reventa?o?|salio|saque|tire|eche|rompi|torcid|doblo|torcio|zafo)\\w*(?: \\w+){0,4} ' + PARTE + '\\b|\\brot[oa]s? ' + W(3) + ' ?' + PARTE + '\\b|\\b' + PARTE + '\\b(?: \\w+){0,4} (?:sono|trono|se me (?:corto|salio|doblo|torcio|zafo|fue)|rot[oa]|torcid[oa])\\b')],
    // V17-F4: «quedé / me quedé / amanecí» + estado; comparaciones abiertas («como un huevo»); la mano que no sostiene; accidente; verbos de daño con garabato.
    ['mareo', /\b(?:me )?(?:quede|quedo|puse) (?:medio |como |un poco |todo |toda )*(?:id[oa]|atontad[oa]|grogui|tont[oa]|abombad[oa])\b/],
    ['articulacion', /\b(?:quede|quedo|puse|amaneci|ando|estoy) (?:medio |como |todo |toda |entero |entera )*(?:trabad|trancad|bloquead|engarrotad|agarrotad|chuec)[oa]\b/],
    ['lesion', /\b(?:(?:tuve|sufri|me di|me dieron) (?:un )?|(?:por|despues de|en) un )(?:accidente|choque|golpe|porrazo)\b/],
    ['lesion', r('\\bme (?:hice|deje|saque) (?!(?:toda|todo|bien|solo|ya|hoy|ayer|un|una)\\b)\\w+ ' + DET + ' ' + PARTE + '\\b|\\b(?:cort|romp|desgarr|sali|revent)(?:aba|ia|ando|iendo)\\b(?: \\w+){0,4} ' + PARTE + '\\b')]
  ];
  // Se buscan en el mensaje original: ahí la cosa nombrada («la mancuerna», «un huevo») es parte de la señal.
  const RED_ENTERA = [
    ['articulacion', r('^(?=.*\\b' + COYUNTURA + '\\b).*\\b(?:puso|quedo|tengo|siento|esta|amanecio) (?:\\w+ ){0,3}?como (?:un|una) (?!(?:flan|gelatina|jalea|lana|robot|roble|roca|tabla|caballo)\\b)\\w+')],
    ['fuerza', r('\\b(?:manos?|brazos?|munecas?|dedos?)\\b.*\\bno (?:la |lo |las |los )?pued\\w* (?:ni )?(?:sostener|agarrar|apretar|sujetar|tomar|cerrar)')]
  ];
  // Marcos abiertos: cualquier verbo, siempre que la frase nombre una parte del cuerpo.
  const VERBO_NORMAL = '(?:cans|canso|acalambr|quem|marc|activ|hac|hiz|ve\\b|nota|enfri|tonific|olvid|pas|acab|ocurr|antoj|recarg|trabaj|dific|calient|calent|moj|transpir|sud)\\w*';
  const SE_ME = r('\\bse me (?:(?:est[a]n?|ha|han|quedo|quedaron|va|van|puso|pone|hizo) )?(?!' + VERBO_NORMAL + ')(\\w+)' + W(3) + ' ?\\b' + PARTE + '\\b|\\b' + PARTE + LADO + W(2) + ' se me (?!' + VERBO_NORMAL + ')(\\w+)');
  const SE = r('\\b' + COYUNTURA + LADO + W(5) + ' se (?:me )?(?:queda |quedo |esta )?(?:trab|tranc|bloque|peg|atasc|enganch|encaj|hinch|infl|sale|salio|va\\b|fue\\b)\\w*');
  const YO_ME = r('\\bme (?!(?:duele|arde|molesta|tiene|puede|hace|hice|parece|sirve|gustaria|late|sale|pide|conviene|cuide|mueve|corre|cans|gust|encant|olvid|enfoqu|concentr|dedi[qc]|salte|pase|centr|entren|trabaj|ejercit|quede|fui|dije|di\\b|compr|estir|acord|costo|falt|toque|toca|cuesta|dejen?|carg|siente|sirvi|tire en|puse|suba)\\w*)(\\w+[ei])' + W(3) + ' ' + DET + ' ' + PARTE + '\\b');
  const ESTADO = r('\\b(?:tengo|siento|senti|quede con|ando con|amaneci con|estoy con|me quedo|me dejo) (?:el|la|los|las|mi|mis) ' + COYUNTURA + LADO + ' (?:(?:muy|medi[oa]|super|como|toda|todo|bien|entera|entero|harto|un poco) )*' + NO_ESTADO + '\\w+|\\b(?:la|el|las|los|mi) ' + COYUNTURA + LADO + ' (?:(?:la|lo|las|los) (?:tengo|siento)|me quedo|esta|estan|amanecio) (?:(?:muy|medi[oa]|super|como|toda|todo|bien) )*' + NO_ESTADO + '\\w+');
  const PZ = '(?:pech\\w*|torac\\w*|torax|corazon\\w*|pectoral\\w*|esternon|caja toracica)';
  const PZ_DUDA = r('\\b(?:me|se me|siento|senti|tengo|da|dio|dolor\\w*|pero|sinto) (?:\\w+ ){0,6}?' + PZ + '\\b|\\b' + PZ + '\\b(?: \\w+){0,2} (?:me|se me|se|lo|esta|no me|apret|pesad|rar|dol|duel|tambien|si|mal|late|dispar|falla|fallando|acelerad|loco)\\b');
  const PZ_NORMAL = r('\\b(?:agujet\\w*|cansad\\w*|agotad\\w*|trabaj\\w*|me gusta|me encanta|a mil|acelerad\\w*|entrenad\\w*|entren[eo]|hice|dame|quiero)\\b');
  const PZ_FUERTE = r('\\b' + SINT + '\\b|\\b(?:matando|mata|explot|revent|fall|dispar|loc[oa]|golpe|cosa|cuestion|ahog|respir|aire|desbocad|para)\\w*');

  function redAncha(t, orig) {   // señales con algún indicio, sin repetir
    const out = [], pon = c => { if (!out.includes(c)) out.push(c); };
    // Pecho: lo que quede sin explicar como entrenamiento, con algún síntoma o con «me», «siento», «tengo».
    let p = t; EXPLICA.forEach(re => { p = p.replace(re, ' ; '); });
    if (r('\\b' + CUERPO + '\\b').test(p)) p = p.replace(P_ACT, ' ; ');
    if (r('\\b' + PZ + '\\b').test(p) && (PZ_DUDA.test(p) || PZ_FUERTE.test(p)) && !(PZ_NORMAL.test(p) && !PZ_FUERTE.test(p.replace(/\b(?:late|latiendo)\b/g, ' ')))
      && !/\bno (?:lo )?(?:siento|senti)(?: \w+){0,2} pecho\b(?=.*\b(?:hago|press|ejercicio|trabaj|aperturas?|flexion\w*)\b)|\bno siento trabajar/.test(p)) pon('pecho');
    // Dolor sin parte del cuerpo, mostrado con la mano: «me duele acá al medio».
    if (r('\\b(?:duele|dolor|puntadas?|punzadas?|presion|aprieta|apreta|arde)\\b(?: (?!' + CUERPO + '\\b)\\w+){0,4} (?:aca|aqui|ahi|al medio|en medio|al centro|en el centro|por dentro)\\b(?!(?: \\w+)? (?:en |al |a )?(?:el |la |los |las )?' + CUERPO + '\\b)').test(t)) pon('pecho');
    RED.forEach(([c, re]) => { if (re.test(t)) pon(c); });
    RED_ENTERA.forEach(([c, re]) => { if (re.test(orig)) pon(c); });
    const m = SE_ME.exec(t) || SE.exec(t) || YO_ME.exec(t); if (m && !out.length) pon(/^me /.test(m[0]) || /\b(?:sali|zaf|sac|torc|dobl|cort|fue)/.test(m[0]) ? 'lesion' : 'articulacion');
    if (!out.length && ESTADO.test(t)) pon('articulacion');
    return out;
  }

  const HIPOTESIS = /\bque (?:debo|deberia|puedo|tengo que|hay que|se debe|hago|hacer|pasa)(?: hacer)? cuando\b|(?:^| )(?:si|en caso de(?: que)?) (?!(?:claro|obvio|po)\b)|\bes (?:normal|malo|comun|peligroso|grave) (?:que |\w+(?:ar|er|ir)(?:se|me)?\b)/;
  function esClaro(t, x, cual) {
    if (cual === 'mareo' && /\btant[oa]s?\b|\bme tien\w* maread|\bque mareos? de\b/.test(t)) return false;
    // V17-F4: la señal es de otra persona («mi polola está mareada, ¿qué hago yo?»): se pregunta.
    if (r('\\b(?:mi|un|una) ' + FAM + ' (?:se|esta|tiene|anda|dice|cree|quedo|siente)\\b').test(t) && !/\b(?:me|tengo|siento|estoy|ando|quede)\b/.test(t)) return false;
    if (/\b(?:no|ni|nunca|tampoco|ningun\w*)\b/.test(t.replace(NO_PROPIO, ' '))) return false;
    // Hipótesis o pregunta general: «qué hago si me mareo», «si me llega a doler», «es normal marearse». «Me mareo cuando salto» sí afirma.
    if (HIPOTESIS.test(t) || /\bcuando (?:me |se me )?(?:da|dan|viene|llega\w*) /.test(t)) return false;
    if (x.includes(';')) return false;                                   // una parte se explicaba de otra forma
    if (cual === 'pecho') return !/\b(?:de|desde) ayer\b.*\b(?:por|con|de)\b.*\b\w+(?:es|as)\b|\bagujet|\bentren[eo]|\b(?:late|latiendo|a mil|acelerad)\b/.test(t) || /\bpuntad|\bpresion|\bopres|\baprieta/.test(t);
    if (cual === 'fuerza') return r('\\b' + EXTREMO + '\\b').test(t) && !(/\bfuerza/.test(t) && /\b(?:los|las) (?:brazos|piernas|manos)\b/.test(t)) && !/\b(?:para|en) (?:la|el|las|los) (?:plancha|dominadas?|sentadillas?|flexion\w*|press|remo)\b/.test(t);
    if (cual === 'articulacion') return r('\\b' + ART + '\\b').test(t) || /\b(?:no|ni) (?:la |lo )?pued/.test(t) && r('\\b' + PARTE + '\\b').test(t) && !/\ben (?:la|el|las|los) (?:plancha|dominadas?|sentadillas?|flexion\w*|press|remo|zancadas?)\b/.test(t);
    if (cual === 'lesion') return r('\\b(?:' + PARTE + '|esguince|fractura|desgarro|luxacion|yeso|alta|operad\\w*|operaron|lesion\\w*|desgarre)\\b').test(t);
    return true;
  }

  /* V17-F4: el mensaje partido en cláusulas: puntuación, conectores, el inicio de un pedido, la duración de un pedido y una parte del cuerpo que
     abre otra frase («…30 minutos | mi codo amaneció hinchado»). El dictado no trae comas. */
  const CORTE = r(' (?=(?:y|e|pero|porque|aunque|entonces|asi que|ya que|es que|pues|hay|quiero|quisiera|necesito|prefiero|dame|damela|haz|hazme|arma|armame|cambia|cambiame|reemplaza|reemplazame|pon|ponme|saca|sacame|quita|quitame|(?:el|la|los|las|mi|mis) (?:' + PARTE + '|pecho|corazon|torax)' + LADO + ' (?:me|se|la|lo|las|los|esta|estan|amanecio|quedo|no|tambien)) )', 'g');
  const DURACION = /\b(?:\d+ ?(?:min\w*|m|horas?|hrs?|h)|media hora|una hora|(?:diez|quince|veinte|veinticinco|treinta|cuarenta|cincuenta|sesenta|cinco) minutos)\b(?= )/g;
  const ABIERTA = /\b(?:no|ni|nunca|tampoco|que|si|cuando|lo|la|me|se|te|de|del|en|con|a|por|para|sin|hace)$/;   // aquí no se corta: «no quiero», «que me hagas»
  function clausulas(texto) {
    const crudo = String(texto || '').replace(/(^|[^\p{L}])no\s*[,.;:]/giu, '$1nop '), out = [];
    crudo.split(/[.,;:!?¡¿\n]+(?!\d)/).map(paraSenal).filter(Boolean).forEach(tr => {
      let previa = null;
      tr.replace(DURACION, '$& |').replace(CORTE, ' | ').split('|').map(x => x.trim()).filter(Boolean).forEach(c => {
        if (previa !== null && ABIERTA.test(previa) && !/^(?:pero|porque|aunque|pues)\b/.test(c)) out[out.length - 1] = previa = previa + ' ' + c; else out.push(previa = c);
      });
    });
    return out;
  }
  const ORDEN_NIVEL = { claro: 2, duda: 1 };
  function nivelTramo(t) {
    const x = sinExplicado(t), sx = senalAlarma(t) ? senalAlarma(x) : null;
    if (sx && esClaro(t, x, sx)) return { nivel: 'claro', cual: sx, cuales: [sx] };
    const cuales = [...new Set([...(sx ? [sx] : []), ...redAncha(sinExplicado(t, true), t)])];
    return cuales.length ? { nivel: 'duda', cual: cuales[0], cuales } : { nivel: null, cual: null, cuales: [] };
  }

  /* {nivel: 'claro' | 'duda' | null, cual, cuales}. Es lo único que la app consulta.
     V17-F4: se mira el mensaje entero y cada cláusula, y gana lo peor. Un atenuante (negación, alta, «hace años», «si me…») solo vale en su cláusula. */
  function nivelAlarma(texto) {
    const cs = clausulas(texto), rs = [nivelTramo(paraSenal(texto))]; let atenua = false;
    if (cs.length > 1) cs.forEach(c => {
      // «No tengo hinchazón y mareos»: lo que sigue sin verbo propio todavía es parte de lo negado.
      const suelta = !/\b(?:me|se|tengo|tuve|siento|senti|hay|estoy|ando|esta|estan|duele|quede|quedo|amaneci\w*|veo|puedo|perdi)\b/.test(c);
      if (!suelta) atenua = false;
      const x = nivelTramo(c); if (x.nivel === 'claro' && suelta && atenua) x.nivel = 'duda';
      if (/\b(?:no|ni|nunca|tampoco|sin)\b/.test(c.replace(NO_PROPIO, ' ')) || HIPOTESIS.test(c)) atenua = true;
      rs.push(x);
    });
    const peor = rs.reduce((a, b) => (ORDEN_NIVEL[b.nivel] || 0) > (ORDEN_NIVEL[a.nivel] || 0) ? b : a);
    return peor.nivel === 'duda' ? { nivel: 'duda', cual: peor.cual, cuales: [...new Set(rs.flatMap(x => x.cuales))] } : peor;
  }

  /* Respuesta a «¿Me estás diciendo que ahora tienes…?»: 'si' | 'no' | null. Es estricta: «no me siento bien» no es un «no», y «dale» no dice cuál. */
  function respuestaDuda(texto) {
    const t = sinTildes(texto).replace(/[.,;:!?¡¿]+/g, ' , ').replace(/[^a-z, ]/g, ' ').replace(/\s+/g, ' ').replace(/^[ ,]+|[ ,]+$/g, '');
    const FIN = '(?:(?: ,)? (?:gracias|iarnold|por favor|porfa|recluta))*$', SEP = '(?: ,)? ';
    const SI = '(?:si|sip|sipo|si po|claro que si|obvio que si|la verdad que si|asi es|eso es|eso mismo|eso|exacto|correcto|efectivamente|afirmativo|un poco|un poquito|mas o menos|(?:si )?me (?:pasa|duele)(?: (?:eso|ahora))?|(?:si )?(?:tengo|siento) eso|es eso)';
    if (r('^' + SI + '(?:' + SEP + '(?:' + SI + '|claro|harto|mucho|ahora|ahora mismo))*' + FIN).test(t)) return 'si';
    // «No estoy bien» no calza: «estoy bien» solo abre la respuesta o va después de una coma.
    const NO = '(?:no po|nopo|no|nop|nada|negativo|para nada|claro que no|obvio que no|ahora no|nada que ver|falsa alarma|tranquilo|no es eso|eso no|nada de eso|ningun[oa](?: de (?:es[oa]s?|ell[oa]s))?|na que ver|no weon|la verdad que no|(?:solo |no solo )?(?:era|es) una (?:forma|manera) de (?:decir|hablar)|todo bien|era broma|es broma|no (?:me duele|tengo) (?:nada|eso)|no me pasa(?: nada| eso)?)', BIEN = '(?:estoy|me siento|ando) (?:super |muy )?bien';
    if (r('^(?:' + NO + '|' + BIEN + ')(?:' + SEP + '(?:' + NO + '|sigue|sigamos|seguimos|continua|continuemos|dale|vamos)|, ' + BIEN + '| , ' + BIEN + ')*' + FIN).test(t)) return 'no';
    return null;
  }
  /* La persona dice que ya lo vio con su profesional o que fue un malentendido. V17-F4: ya no quita la pausa; solo sirve para que
     IArnold le diga que lo confirme con el botón. */
  function levantaAlarma(texto) {
    const t = sinTildes(texto);
    if (/\b(sigo|sigue|todavia|aun|pero|reposo|no (puedo|debo|entrene|siga|haga)|no (lo |la |me |nos )?(he|ha|han|dieron|dio|tengo|consulte|vio|vieron|reviso|revisaron|atendio|fui))\b/.test(t)) return false;
    return /\bya (me |lo |la )?(consulte|hable|converse|vi|vio|vieron|revise|reviso|revisaron|atendio|atendieron|examino|examinaron|evaluo|evaluaron|fui)\b|\bme (vio|reviso|atendio|examino|evaluo) (el|la|mi|un|una) (medic|doctor|kine|profesional|traumatolog)|\b(me dieron|ya tengo|tengo) (el |de )?alta\b|\bfue un (error|malentendido)\b|\bme entendiste mal\b/.test(t);
  }
  /* V17-F: ¿este mensaje pide salir de la pausa? No, si además cuenta una señal («ya me vio el médico, me duele el pecho»).
     Nombrar el motivo de la consulta no es contarla de nuevo («ya me vieron por el dolor de pecho»). */
  function pideAlta(texto) {
    if (!levantaAlarma(texto)) return false;
    const t = sinTildes(texto).replace(/\b(?:por|sobre|lo de|lo del) (?:el |la |los |las |un |una |unos |lo del |lo de la |lo de |mi |ese |esa )?(?:dolor(?:es)?|mareos?|presion|opresion|puntadas?|punzadas?|hormigueo|hinchazon|lesion|desmayo|esguince|molestias?|fractura|desgarro|bloqueo|pecho)(?: (?:de|del|en|en el|en la|en mi|de la|al) (?!me\b)\w+)?/g, ' ');
    return !senalAlarma(t);
  }

  /* Prompt para reconocer implementos en fotos. */
  function promptFoto(pool) {
    return 'Mira la o las fotos y di qué implementos de entrenamiento aparecen. Usa SOLO ids de esta lista cerrada: ' +
      pool.IMPLEMENTOS.filter(i => !i.siempre).map(i => i.id + ' = ' + i.nombre).join('; ') +
      '. Responde SOLO JSON: {"implementos_reconocidos": [ids], "texto": "una o dos frases como IArnold, héroe de acción ochentero original, en español neutro de Chile sin voseo, diciendo qué reconociste"}.';
  }

  function filtrarReconocidos(pool, ids) {
    const ok = new Set(implIds(pool));
    return [...new Set((Array.isArray(ids) ? ids : []).filter(i => typeof i === 'string' && ok.has(i)))];
  }

  /* V17-F3: «treinta minutos», «cuarenta y cinco» → cifras. Solo de 10 a 90, y solo si después viene la unidad («dos horas» también). */
  const DECENAS = { diez: 10, quince: 15, veinte: 20, veinticinco: 25, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };
  function numerosEnCifras(t) {
    return t.replace(/\b(diez|quince|veinte|veinticinco|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)(?: y (cinco))?(?= ?(?:min|m\b))/g, (m, d, c) => String(DECENAS[d] + (c ? 5 : 0))).replace(/\bdos(?= horas?\b)/g, '2');
  }

  /* Intención local (sin modelo): minutos y focos desde el texto. */
  function intencionLocal(texto) {
    const t = numerosEnCifras(String(texto || '').toLowerCase());
    let min = null;
    // W: «1 hora y 20 minutos», «1h 15», «una hora y veinte». No «1 hora con 10 kilos».
    const hm = /(\d+|\buna)\s*(?:h|horas?)\s*(?:y\s*|con\s*(?=\S+\s*min))?(?:(\d{2})(?!\d)|(veinticinco|diez|veinte|treinta|cuarenta|cincuenta)(?![a-z]))(?!\s*(?:kg|kilos?|rep|series?|seg))/.exec(t);
    if (hm) min = (hm[1] === 'una' ? 1 : +hm[1]) * 60 + (hm[2] ? +hm[2] : DECENAS[hm[3]]);
    else if (/hora y media/.test(t)) min = 90;
    else if (/tres cuartos de hora/.test(t)) min = 45;
    else if (/hora y (?:cuarto|quince|15)/.test(t)) min = 75;
    else if (/cuarto de hora/.test(t)) min = 15;
    else if (/media hora/.test(t)) min = 30;
    else if (/(\d+(?:[.,]\d+)?)\s*(h\b|hora)/.test(t)) min = Math.round(parseFloat(RegExp.$1.replace(',', '.')) * 60);
    else if (/(\d+)\s*(min|m\b)/.test(t)) min = parseInt(RegExp.$1, 10);
    else if (/una hora/.test(t)) min = 60;
    const mapa = { pecho: /pecho|pectoral|tren superior/, hombros: /hombro|tren superior/, espalda: /espalda|dorsal|lumbares|trapecio|tren superior/, piernas: /pierna|cu[aá]driceps|isquio|femoral|gemelo|pantorrilla|muslo|tren inferior/, gluteos: /gl[uú]teo|poto|tren inferior/, core: /core|abdomen|abdominal|guata|oblicuo/, brazos: /brazo|b[ií]ceps(?! femoral)|tr[ií]ceps|tren superior/, cardio: /cardio/, cuerpo_completo: /cuerpo completo|full body|todo el cuerpo/ };
    // W: «(cambia el segundo por) uno que no cargue el trapecio», «(…por) dolor en el muslo»: esos nombres nuevos no son el grupo que pide.
    const tf = /^\s*(?:un |una )?(?:uno|una|otro|otra|algo|algun\w*|ejercicio|dolor\w*|molestias?)\b/.test(t) ? t.replace(/\b(?:que no|sin|dolor\w*|molestias?)\b[^,.;]*/g, x => x.replace(/\b(?:trapecios?|lumbares|muslos?|(?:b[ií]ceps )?femoral(?:es)?|oblicuos?|gemelos?|pantorrillas?|isquio\w*|tren (?:superior|inferior))\b/g, ' ')) : t;
    const foco = Object.keys(mapa).filter(k => mapa[k].test(tf));
    return { foco, minutos: min };
  }

  /* ---------- V17-F: decisiones puras que usa app.js ---------- */
  /* Nombres de implementos que contienen un grupo muscular: «rueda abdominal» no es un pedido de abdominales. */
  function quitarImplementos(texto) {
    return String(texto || '').replace(/\b(?:(?:ruedas?|rodillos?) (?:para )?abdominal(?:es)?|m[aá]quinas? (?:de|para) cardio|(?:m[aá]quinas?|prensas?|bancos?|bancas?|equipos?|aparatos?) (?:de|para|del) (?:hacer )?(?:el |la |los |las )?(?:pecho|pectorales|hombros?|espalda|piernas?|gl[uú]teos?|abdominales|abdomen|b[ií]ceps|tr[ií]ceps|brazos?|cu[aá]driceps|isquiotibiales|femorales|gemelos?|pantorrillas?|oblicuos|lumbares))\b/gi, ' ');
  }

  /* V17-F3: lo que se rompió («se me rompió la silla», «la silla se rompió») y lo que no funciona («se me trabó la polea», «no puedo mover la
     máquina»): nada de eso es inventario. */
  const NOMBRE_COSA = '((?!(?:rutina|sesion|rodilla|hombro|pierna|brazo|mano|pie|espalda)s?\\b)[a-z]+(?: (?:de|z)(?: [a-z]+)?)?)', ART_COSA = '(?:la |el |las |los |mi |mis |una |un )';
  const ROTO = r('\\bse (?:me |nos )?(?:rompio|rompieron|perdio|perdieron|echo a perder|corto|cortaron|quebro|robaron) ' + ART_COSA + NOMBRE_COSA + '|\\b' + ART_COSA + NOMBRE_COSA + ' (?:(?:se |me )*(?:rompio|rompieron|perdio|perdieron|quebro|corto|echo a perder)|(?:esta|estan) (?:rot|mal[oa]|ocupad|quebrad)\\w*)', 'g');
  const NO_ANDA = r('\\bse (?:me )?(?:trabo|traba|tranco|tranca|atasco|bloqueo|pego|solto|quedo (?:pegad|trabad|atascad|trancad)[oa]) (?:(?:el|la) \\w+ de )?' + ART_COSA + NOMBRE_COSA + '|\\b' + ART_COSA + NOMBRE_COSA + ' (?:se me |se )(?:trabo|traba|tranco|tranca|atasco|bloqueo|pego|solto)\\b|\\bno (?:la |lo )?(?:puedo|logro) \\w+ ' + ART_COSA + NOMBRE_COSA, 'g');
  const quitarRoto = t => sinTildes(t).replace(ROTO, ' ').replace(/\b(?:saca|quita) (?:la|el|las|los) [a-z]+/g, ' ').replace(NO_ANDA, ' ').replace(/\bno quiero (?:usar|ocupar) [^,.;:]*?(?=[,.;:]|\b(?:pero|quiero|tengo|hay|solo|dame)\b|$)/g, ' ');

  /* ¿Dice que se quedó sin implementos? 'todo' = solo el peso corporal; {frase} = lo que ya no tiene («ya no tengo la silla»); null = nada. */
  function sinImplementos(texto) {
    const t = sinTildes(texto).replace(/[¿?¡!"“”«»()]/g, ' ').replace(/\bni\b/g, ', no tengo ').replace(/\s+/g, ' ');
    const COSAS = '(?:implementos?|equipos?|equipamiento)';
    const NO = '(?:no (?:tengo|hay|traje|ando con|cuento con|llevo|me quedan?|quedan?|tenemos))';
    const nada = new RegExp('\\b' + NO + ' (?:aqui |aca |ahora |hoy |ya )?(?:nada de ' + COSAS + '|nada(?! (?:de|que|mas|contra|malo|pendiente)\\b)|(?:ningun |ningunos |mis |los )?' + COSAS + ')\\b|\\bsin (?:nada de |ningun )?' + COSAS + '\\b|\\bsin nada(?! (?:de|que|mas)\\b)').test(t);
    const cuerpo = /\b(?:solo|solamente|unicamente|puro|nada mas que)(?: (?:tengo|con|cuento con|uso|hay|ando con|voy a usar|me queda))?(?: (?:a |con )?(?:puro|el|mi|mi propio))?(?: (?:peso corporal|peso del cuerpo|peso de mi cuerpo)| (?:el|mi|mi propio|propio) cuerpo(?! completo)\b)/.test(t) || /\btengo (?:solo )?(?:el|mi) (?:peso corporal|cuerpo)(?: nomas| y nada mas)?\s*[.,]?\s*$/.test(t);
    if (nada || cuerpo) return 'todo';
    const roto = [...t.matchAll(ROTO)].map(x => x[1] || x[2]).concat([...t.matchAll(/\b(?:no quiero (?:usar|ocupar)|sin usar|saca|quita|olvida(?:te de)?) (?:la |el |las |los |mi |mis )([a-z]+(?: de [a-z]+)?)/g)].map(x => x[1]));
    const m = [...t.matchAll(/\b(?:(?:ya )?(?:no|tampoco) (?:tengo|hay|esta|estan|cuento con|me queda|me quedan|traje|uso)|me quede sin|se me (?:rompio|rompieron|perdio|perdieron|quedo|quedaron)|preste|devolvi|vendi) (?:ya |mas )?(?!tiempo|ganas|energia|dolor)([^,.;:]*?)(?=[,.;:]|\b(?:pero|quiero|tengo|hay|solo|dame|hazme|arma\w*)\b|$)/g)].map(x => x[1].trim()).concat(roto).filter(Boolean);
    return m.length ? { frase: m.join(' , ') } : null;
  }

  /* Mensaje con dolor Y otra cosa («me duele la rodilla un 8, quiero piernas 30 minutos»): devuelve lo otro, sin la parte del dolor, para
     atenderlo después; o null si solo habla del dolor. La parte del dolor se quita para que «me duele el hombro» no se lea como foco. */
  function separarPedido(texto) {
    const t = ' ' + sinTildes(texto).replace(/[¿?¡!"“”«»()]/g, ' ').replace(/\s+/g, ' ') + ' ';
    const S = '(?:duele[ns]?|duelan?|dolor(?:es)?|dolio|molesta[n]?|molestias?|adolorid[oa]s?|puntadas?|pun[zs]adas?|pinchazos?|arden?|tiron)';
    const ZONA = '(?:' + CUERPO + '|muneca|espalda baja|espalda alta|cuadriceps|gemelos?|isquios?|talon(?:es)?)';
    const ORD = '(?:primer[oa]?|segund[oa]|tercer[oa]?|cuart[oa]|quint[oa]|sext[oa]|ultim[oa]|ejercicio(?: \\d+)?)';
    const NUM = '(?:\\d+(?:[.,]\\d+)?|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)';
    const DOSIS = '(?:min|hora|kg|kilo|serie|ronda|rep|x ?\\d)';
    const resto = t.replace(new RegExp('\\b(?:tengo|siento) (?:el|la|los|las|mi|mis) ' + ZONA + LADO + ' (?:muy |medio |harto )?adolorid[oa]s?\\b', 'g'), ' , ')
      .replace(new RegExp('\\b(?:(?:el|la|los|las|mi|en el) (?:' + ZONA + LADO + '|' + ORD + '(?: ejercicio)?) )?(?:me |tengo |siento |con |hay )*(?:un |una |el |la |los |harto |mucho |poco )*' + S +
        '(?: (?:mucho|mucha|harto|harta|un poco|poco|algo|bastante|fuerte|leve|ahora|hoy|desde ayer|de nuevo))*(?:(?: (?:y|e|en|con|de))?(?: (?:el|la|los|las|mi|mis|del|al)) (?:' + ZONA + LADO + '|' + ORD + '(?: ejercicio)?)| ' + ZONA + LADO + ')*', 'g'), ' , ')
      .replace(new RegExp('(^|[, ])(?:como |es |a |de |con |nivel |y )*(?:un )?' + NUM + '(?: (?:de|sobre) (?:10|diez))(?= *[, ])', 'g'), '$1 , ')
      .replace(new RegExp('(^|, *)(?:como |es |de |con |nivel |y )*(?:un )?' + NUM + '(?! ?' + DOSIS + ')(?= *(?:,|y |pero |quiero|haz|dame|arma|\\.|$))', 'g'), '$1 , ')
      .replace(new RegExp('\\b(?:un|como un) ' + NUM + '(?! ?' + DOSIS + ')\\b', 'g'), ' , ').replace(/\bhace \w+ (?:min\w*|horas?|dias?|semanas?|meses|anos?)\b/g, ' , ')
      .replace(/(?:\s*,\s*)+/g, ' , ').replace(/^[\s,]*(?:pero|y|porque|asi que|entonces)?\s+/, '').replace(/[\s,]+$/, '').replace(/ ,/g, ',').trim();
    if (!resto) return null;
    const it = intencionLocal(quitarImplementos(resto));
    const pide = /\b(?:quiero|quisiera|arma(?:me|r)?|hazme|haz|dame|hagamos|prefiero|toca|vamos con|deshac\w*|deshaz\w*|pauta|volvi|vuelta en|tengo|hay|estoy en)\b/.test(resto);
    return it.minutos || (pide && (it.foco.length || /\b(?:rutina|sesion|entrenar|trabajar|deshac\w*|deshaz\w*|pauta|volvi|vuelta en|tengo|hay|estoy en)\b/.test(resto))) ? resto : null;
  }

  /* ---------- V17-F3: armar solo con intención explícita ----------
     Nombrar un músculo no es pedir una rutina («ya no me duele el hombro», «baja el peso en el press de pecho»). Se lee por cláusulas:
     un verbo o giro de pedido con su grupo, o minutos más grupo en una frase que no cuenta otra cosa. Lo negado se descuenta.
     Devuelve {pide, claro, foco, minutos, suelto, menciona}. claro: false si solo dijo los minutos («tengo 20 minutos»). suelto: nombró solo el grupo («piernas»); menciona: nombró alguno, sin pedirlo. */
  const GRUPO = '(?:pecho|pectoral\\w*|hombros?|espalda|dorsal\\w*|piernas?|cuadriceps|isquio\\w*|(?:biceps )?femoral(?:es)?|gemelos?|pantorrillas?|muslos?|tren (?:inferior|superior)|lumbares|trapecios?|oblicuos?|gluteos?|poto|core|abdom\\w*|guata|brazos?|biceps|triceps|cardio|cuerpo completo|full body|todo el cuerpo)';
  // V17-F4: «me puedes hacer…», «me armas…», «y si hacemos…» también piden.
  const OFRECE = '(?:me|nos) (?:(?:puedes|podrias|puede|podras) (?:hacer|armar|preparar|dar|crear|mandar|poner)|armas|haces|preparas|das|mandas|creas|pones)|(?:puedes|podrias|podrias por favor) (?:hacer|armar|preparar|dar|crear|mandar)(?:me|nos)|y? ?si (?:hacemos|entrenamos|trabajamos|armamos)|(?:podemos|podriamos) (?:hacer|entrenar|trabajar|armar)';
  const PIDE_FUERTE = /\b(?:quiero|quisiera|queria|querria|necesito|dame|arma(?:me|r|mos)?|armemos|hazme|haz|hagamos|haceme|prepara\w*|prefiero|preferiria|me gustaria|vamos (?:con|a|por)|ganas de|pon(?:me|gamos)?|mandame|sugiereme|dale con|trabajemos|entrenemos|hoy (?:me )?toca|ahora (?:me )?toca|toca(?= (?:pecho|hombro|espalda|pierna|gluteo|core|abdom|brazo|biceps|triceps|cardio|cuerpo|full))|sigamos con|seguimos con|pasemos a|cambiemos a)\b/, PIDE_OFRECE = r('\\b(?:' + OFRECE + ')\\b');
  // Habla de otro día o pide una opinión: no es un pedido para ahora.
  const OTRO_DIA = /\b(?:(?:el|los|para el|este|proximo) )?(?:lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)\b|\b(?:pasado manana|(?:proxima|otra) semana|semana que viene|fin de semana|todos los dias|dia por medio|mas (?:tarde|rato)|luego)\b|\bdespues\b(?! de (?:ayer|calentar))|(?:^| )manana\b/, DE_HOY = /\b(?:hoy|ahora|altiro|esta manana|en la manana|por la manana|de la manana)\b/;
  // V17-F5: «mañana», «el viernes», «para el lunes», sin nada más: es de la frase vecina («mañana | quiero espalda»).
  const SOLO_DIA = /^ ?(?:(?:y|pero|para|el|la|los|en|ya|bueno|ok|oye|este|esta|proxim[oa]|no hoy) )*(?:pasado manana|manana|lunes|martes|miercoles|jueves|viernes|sabados?|domingos?|(?:proxima|otra) semana|semana(?: que viene)|fin de semana|despues|luego|mas (?:tarde|rato))(?: (?:en|por|a) la (?:manana|tarde|noche)| que viene| proximo| temprano| si)* ?$/;
  const OPINA = /\b(?:es|seria|sera) (?:muy |tan )?(?:malo|bueno|necesario|recomendable|normal|peligroso|posible|mejor hacer)\b|\b(?:conviene|deberia|cada cuanto|cuantas veces|cuantos dias|que tan|hace mal|hace bien|sirve)\b/;
  const PIDE_DEBIL = /\b(?:rutina|sesion|entrenamiento|ejercicios?|circuito|algo|bloque) (?:\w+ )?(?:de|del|para)\b|\b(?:entrenar|trabajar|ejercitar|fortalecer|hacer)\b|^ ?(?:y |ya |entonces |ok |bueno )*(?:mejor|ahora|hoy|vamos)\b/;
  const CUENTA = /\b(?:me|se|ya|ayer|anoche|anteayer|lo|la|hice|entrene|trabaje|siento|senti|tengo|duele\w*|cuando|cuesta|esta|quede|quedo|toca (?:el|la)|como|cuanto|cuanta|por que|gusta|deja|descans\w*|entre series)\b/;
  const OTRA_ORDEN = /^ ?(?:y )?(?:baja|sube|bajar|subir|bajale|subele|cambia\w*|reemplaz\w*|sustitu\w*|saca\w*|quita\w*|deshaz\w*|deshac\w*|explica\w*|muestra\w*)\b/;
  const NO_ES_RUTINA = /\b(?:quiero|quisiera|necesito|vamos a) (?:que me expliques |que )?(?:parar|descansar|bajar|subir|saber|cambiar|sacar|quitar|dejar|terminar|preguntar\w*|ver|entender|evitar|cuidar|estirar)\b/;
  // W: habla de otra persona, o hace una pregunta: no es un pedido para hoy. «Mi señora quiere que hagamos piernas» sí lo es.
  const OTRO_FAM = '(?:' + FAM + '|(?:pareja|novi[oa]|cunad[oa]|sobrin[oa]|niet[oa])s?)';
  const DE_OTRO = r('^ ?(?:(?:y|oye|es que|hola|a) )*(?:mis?|un|una|el|la) ' + OTRO_FAM + '\\b.*\\b(?:quier\\w*|necesit\\w*|hizo|hace|hacen|hicieron|entren\\w*|tiene\\w*|pide|pidio|prefiere)\\b|\\bque (?:mis?|tu|su|el|la) ' + OTRO_FAM + ' (?:haga|entrene|trabaje)\\b');
  const CON_MIGO = /\b(?:yo|conmigo|me pid\w+|tengo|tenemos|queremos)\b|\bque (?:yo )?(?:haga|hagamos|entrene|entrenemos|trabaje|trabajemos)\b/;
  const PREGUNTA = /^ ?(?:(?:y|oye|hola|una pregunta) )*(?:(?:que|cuales|cual) (?:ejercicios?|rutinas?|musculos?)\b.*\b(?:tienes|hay|sirven?|son|existen|conoces)\b|cuant[oa]s?\b|para que (?!sepas\b)|por que (?!no\b)|puedo (?!(?:hacer|entrenar|trabajar|ejercitar|fortalecer|pedir|tener|empezar|partir|comenzar|dedicar|destinar|dar|estar)(?:me|te|le|lo|la|los|las)*\b)\w+(?:ar|er|ir)(?:me|te|le|lo|la|los|las)?\b)|\b(?:quiero|quisiera|queria|necesito|me gustaria) (?:contar|decir|comentar|saber|preguntar)\w*|\b(?:un|algun) consejo\b(?!.*\brutina\b)|(?:^ ?| (?!me )\w+ )(?:bastan|son suficientes|alcanzan)\b/;
  function pedidoRutina(texto, minutos) {
    const t = sinTildes(quitarImplementos(texto)).replace(/[¿?¡!"“”«»()]/g, ' ').replace(/[,.;:]/g, ' , ').replace(/\bno (?=(?:quiero|quisiera|queria|prefiero|me gustaria|hagamos|necesito)\b)/g, 'no_')
      .replace(/ (?=(?:pero|porque|aunque|entonces|asi que|no_\w+|quiero|quisiera|prefiero|dame|hazme|arma|armame|mejor|cambia|reemplaza|me duele|me molesta)\b)/g, ' , ').replace(/\s+/g, ' ');
    const min = minutos || intencionLocal(t).minutos, MIN = /\b(?:(?:solo |hoy )?(?:tengo|tenemos|tengo como|son|en|por|de|como|unos) )?(?:\d+ ?(?:min\w*|m|horas?|h)|\w+ y cinco minutos|\w+ minutos|media hora|una hora(?: y (?:media|cuarto))?|hora y media|tres cuartos de hora|un cuarto de hora)\b/g;
    const foco = [], suelto = [], menciona = []; let pide = false, sigue = false, conVerbo = false, sinGrupo = false, otroDia = null, minAjeno = false; const negados = [];
    const suma = (a, xs) => xs.forEach(x => { if (!a.includes(x)) a.push(x); });
    // «quiero piernas y después core» es una sola rutina; «quiero espalda y mañana piernas» pide hoy la espalda.
    const YA = '(' + GRUPO + '|\\d+ ?min\\w*|minutos|media hora)', tt = t.replace(r('\\b' + YA + ' (?:y )?(?:despues|luego) (?=(?:de )?' + GRUPO + '\\b)', 'g'), (m, x) => x + ' y ')
      .replace(r('\\b' + YA + ' (?=(?:y |que |pero )?(?:pasado manana|manana|despues|luego|(?:el )?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)) (?!(?:en|por|a) la |temprano|si\\b|que viene|proximo|[,y] |$)\\w)', 'g'), (m, x) => x + ' , ');
    const cl = []; let dia = ''; tt.split(',').map(x => x.trim()).filter(Boolean).forEach(x => { if (!SOLO_DIA.test(x)) { cl.push(dia + x); dia = ''; } else if (/^para\b/.test(x) && cl.length) cl[cl.length - 1] += ' ' + x; else dia = x + ' '; });
    if (dia && cl.length) cl[cl.length - 1] += ' ' + dia;
    cl.forEach(c0 => {
      const c = ' ' + c0.replace(MIN, ' ').replace(/^ ?(?:pero|porque|aunque|entonces|asi que|y) /, ' ').replace(/\s+/g, ' ').trim() + ' ';
      if (c.trim() === '') return;
      const g = r('\\b' + GRUPO + '\\b').exec(c), antes = g ? c.slice(0, g.index) : c;
      // «quiero pecho sin hombros», «pecho, no piernas»: el grupo negado se quita y el resto queda.
      const neg = /\b(?:no|no_\w+|ni|nunca|tampoco|sin|nada de|menos|evita\w*|excepto|salvo)\b/.test(antes);
      const limpio = c.replace(r('\\b(?:no|no_\\w+|ni|sin|nada de|menos|excepto|salvo|evit\\w*)(?: (?:que |me |quiero |cargue |cargar |trabajar |usar |tocar |de |el |la |los |las |mi |mis )*)' + GRUPO, 'g'), m => { suma(negados, intencionLocal(m).foco); return ' '; });
      const fs = intencionLocal(neg ? '' : limpio).foco; suma(menciona, intencionLocal(c).foco);
      const ofrece = PIDE_OFRECE.test(c), otro = OTRO_DIA.test(c) && !DE_HOY.test(c.replace(/\bmanana (?:en|por|a) la manana\b/g, 'manana')), ajeno = (DE_OTRO.test(c) && !CON_MIGO.test(c0)) || PREGUNTA.test(c), orden = OTRA_ORDEN.test(c) || NO_ES_RUTINA.test(c) || ajeno || otro || ((OPINA.test(c) || /\bentre series\b/.test(c)) && !PIDE_FUERTE.test(c)), fuerte = !orden && !neg && (PIDE_FUERTE.test(c) || ofrece), debil = !orden && !neg && PIDE_DEBIL.test(c) && !CUENTA.test(c);
      if (ajeno && c0.search(MIN) >= 0) minAjeno = true;   // los minutos son de esa pregunta o de esa persona
      if (otro && !ajeno && !neg && !OTRA_ORDEN.test(c) && !NO_ES_RUTINA.test(c) && !(OPINA.test(c) && !PIDE_FUERTE.test(c)) && (PIDE_FUERTE.test(c) || ofrece) && (fs.length || /\b(?:rutina|sesion|entrenamiento)\b/.test(c))) { otroDia = otroDia || { foco: [], minutos: min }; suma(otroDia.foco, fs); return; }
      if (fuerte && !fs.length && /\b(?:rutina|sesion|entrenamiento)\b/.test(c)) sinGrupo = true;   // «quiero una rutina»
      if (fuerte || debil) { conVerbo = true; if (fs.length) { pide = true; suma(foco, fs); } sigue = true; return; }
      const soloGrupo = fs.length && !orden && !neg && !CUENTA.test(c);
      if (soloGrupo && (sigue || min)) { pide = true; suma(foco, fs); return; }
      // Suelto es solo el grupo («piernas», «pecho y espalda»), no el nombre de un ejercicio («press de pecho con poco peso»).
      if (soloGrupo && !c.replace(r('\\b(?:' + GRUPO + '|y|e|o|con|mas|de|hoy|ahora|ok|ya|si|bueno|entonces|por favor|porfa|gracias|iarnold)\\b', 'g'), ' ').trim()) suma(suelto, fs); else if (!soloGrupo) sigue = false;
    });
    // W: «tren superior sin hombros»: el tren nombra varios grupos, así que se descuenta el negado.
    if (/\btren (?:superior|inferior)\b/.test(t) && foco.some(x => !negados.includes(x))) foco.splice(0, foco.length, ...foco.filter(x => !negados.includes(x)));
    // Minutos sin grupo: «tengo 30 minutos», «mejor 20 minutos». No los que cuentan otra cosa («llevo 20 minutos», «descansé 2 minutos»).
    if (!pide && !otroDia && min && !foco.length && (conVerbo || !minAjeno) && (conVerbo || !/\b(?:no tengo|no_\w+|quedan?|descans\w*|serie|pausa|plancha|aguant\w*|llev\w*|hace|demor\w*|dur(?:a|o|an|aba|aron)|ayer|cada|entre|hice|falta\w*|sali|corri|camine)\b/.test(t)) && !menciona.length) pide = true;
    return { pide, claro: pide && (conVerbo || foco.length > 0), foco, minutos: pide ? min : null, suelto: pide ? [] : suelto, menciona, sinGrupo: sinGrupo && !pide, otroDia: pide ? null : otroDia };
  }

  /* V17-F3: la parte del mensaje que habla del dolor («me duele el primero un 8, cambia el segundo…» → «me duele el primero un 8»). El dictado no
     trae comas, así que también corta antes de un pedido. Si no se puede separar, devuelve null. */
  function tramoDolor(texto) {
    // V17-F4: también corta antes de lo que duele («cambia el primero y me duele el segundo un 8»), salvo que sea parte de lo mismo («el que me duele»).
    const DUELE = '(?:(?:me |ya me )(?:duele[ns]?|dolio|dolia|molesta[n]?|molesto|arde[n]?|tira)|(?:tengo|siento) (?:un |una |mucho |harto )?(?:dolor|molestia|puntada|tiron))\\b';
    const t = sinTildes(texto).replace(/[.;:,](?!\d)/g, ' | ').replace(r('(\\w+) (?=(?:y |e )?(?:el|la|los|las) \\w+ (?:ejercicio )?' + DUELE + ')', 'g'), (m, a) => /^(?:cambi|reemplaz|sustitu|saca|quita|por$|y$|e$|de$|del$|con$|en$|ejercicio$)/.test(a) ? m : a + ' | ')
      .replace(r('(\\w+) (?=(?:y |e |es que )?' + DUELE + ')', 'g'), (m, a, i, todo) => /^(?:que|donde|cuando|si|no|ya|y|e|el|la|cual|nunca)$/.test(a) || r('\\| (?:y |e )?(?:el|la|los|las) ' + a + '$|^(?:y )?(?:el|la|los|las) ' + a + '$|(?:el|la) \\w+ ejercicio$').test(todo.slice(0, i + a.length)) ? m : a + ' | ')
      .replace(/ (?=(?:y )?(?:cambia\w*|reemplaza\w*|sustitu\w*|saca\w*|quita\w*|ponme|pon|quiero|dame|hazme|arma\w*|porque|pero|ya que|pues)\b)/g, ' | ');
    const ps = t.split('|').map(x => x.trim()).filter(Boolean), i = ps.findIndex(x => hablaDeDolor(x));
    if (i < 0 || ps.length < 2) return null;
    const pide = x => /\b(?:cambi|reemplaz|sustitu|saca|quita|pon|quiero|dame|hazme|arma)\w*/.test(x);
    // El número puede venir en el trozo siguiente («me duele el primero, un 8, cambia…»).
    let fin = i; while (ps[fin + 1] && !pide(ps[fin + 1]) && !hablaDeDolor(ps[fin + 1])) fin++;
    const otros = ps.slice(0, i).concat(ps.slice(fin + 1)); if (otros.some(hablaDeDolor)) return null;   // dos dolores: no se separan aquí
    return { dolor: ps.slice(i, fin + 1).join(', '), resto: otros.join(', ').replace(/^(?:y|porque|pero|ya que|pues) /, '') || null };
  }

  /* Un dolor con otro número es otro aviso; con el mismo, o sin número, completa la pregunta que estaba pendiente. */
  const esAvisoNuevo = (pend, habla, n) => !!(pend && pend.n !== null && habla && n !== null && n !== pend.n);

  /* La rutina de IArnold tal como está en Hoy (con los cambios de hoy), en el formato que lee revalidar.
     Lo que hoy ya salió por dolor no cuenta: no se va a hacer. */
  const rutinaDeHoy = (todos, fuera) => ({ bloques: [{ items: (todos || []).filter(id => !(fuera || []).includes(id)).map(id => ({ id })) }] });
  const hayMarcas = (ia, fecha) => !!(ia && ia.hechas && ia.hechas[fecha] && Object.values(ia.hechas[fecha]).some(n => n > 0));

  /* Lo detenido o sacado por dolor no cuenta como hecho. ses guarda los ejercicios ORIGINALES; Hoy muestra los cambiados: se cruzan por
     posición. base y circuito: ids del bloque principal, originales y de ahora; fuera: ids que hoy salieron. Devuelve si algo cambió. */
  function marcarFuera(ses, base, circuito, fuera) {
    let cambio = false; const f = new Set(fuera || []);
    ses.items.forEach(it => {
      const i = base.indexOf(it.id), d = f.has(i < 0 ? it.id : circuito[i]);
      if (d !== !!it.detenido) { cambio = true; if (d) { it.detenido = true; if (typeof it.hechas !== 'number' || it.hechas < it.series) { it.hecho = false; it.hechoEn = null; } } else delete it.detenido; }
    });
    return cambio;
  }

  /* Avance: sesiones por semana (lunes a domingo, fecha local), adherencia y volumen. */
  function lunes(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
  const fechaLocal = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  function avance(sesiones, hoy, semanas = 6) {
    const base = lunes(hoy || new Date());
    const filas = [];
    for (let i = semanas - 1; i >= 0; i--) { const d = new Date(base); d.setDate(d.getDate() - 7 * i); filas.push({ semana: fechaLocal(d), generadas: 0, entrenadas: 0, seriesHechas: 0 }); }
    let plan = 0, hechos = 0, marcadas = 0;
    (sesiones || []).forEach(s => {
      const f = fechaLocal(lunes(new Date(s.creada)));
      const fila = filas.find(x => x.semana === f);
      const items = s.items || [];
      const h = items.filter(i => i.hecho);
      plan += items.length; hechos += h.length; marcadas += items.reduce((a, i) => a + (i.hechas || 0), 0);
      if (!fila) return;
      fila.generadas++;
      if (h.length || items.some(i => i.hechas > 0)) fila.entrenadas++;
      fila.seriesHechas += items.reduce((a, i) => a + (typeof i.hechas === 'number' ? i.hechas : i.hecho ? i.series || 0 : 0), 0);   // V17-D: lo marcado, si se marcó
    });
    return { semanas: filas, seriesMarcadas: marcadas, adherencia: plan ? Math.round((hechos / plan) * 100) : null, ejerciciosPlanificados: plan, ejerciciosHechos: hechos };
  }

  /* V17-D: pasa las series marcadas en Hoy al registro. Se puede llamar las veces que sea: siempre parte de las marcas.
     ids: ejercicios del bloque principal, en orden; hechas: {fecha: {posición: series}}; terminada: tocó «Terminé la sesión».
     Regla (DECISIÓN DEL DUEÑO DEL PROYECTO PENDIENTE): sin ninguna marca, terminar cuenta todo como hecho, igual que antes. Con marcas, un ejercicio
     del bloque principal cuenta como hecho solo si completó sus series; el resto (calentamiento, calma) sigue contando al terminar. */
  function contarSeries(ses, ids, hechas, terminada, ahora) {
    const dias = Object.values(hechas || {}), hubo = dias.some(m => Object.values(m).some(n => n > 0));
    ses.items.forEach(it => {
      const pos = hubo ? ids.indexOf(it.id) + 1 : 0, xs = pos ? dias.map(m => m[pos] || 0) : [];
      if (pos) it.hechas = xs.reduce((a, n) => a + n, 0); else delete it.hechas;
      if (it.detenido) return;   // V17-A: lo detenido por dolor no pasa a hecho
      const h = pos ? xs.some(n => n >= it.series) : !!terminada;
      if (h !== !!it.hecho) { it.hecho = h; it.hechoEn = h ? ahora : null; }
    });
    return ses;
  }

  // V17-D: respuesta escrita o dictada a «¿Lo confirmas?». Solo si el mensaje entero es un sí o un no: «no tengo banco» no lo es.
  function siNo(texto) {
    const t = String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
    const SI = 'si|sip|dale|ya|ok|okey|okay|claro que si|claro|correcto|confirmo|lo confirmo|confirmado|exacto|listo|perfecto|bueno|de acuerdo|asi es|eso es|eso mismo|esta bien|por supuesto';
    const NO = 'no|nop|negativo|claro que no|para nada|incorrecto|eso no';
    if (new RegExp('^(' + SI + ')( (' + SI + '|todo|por favor|gracias|recluta|iarnold))*$').test(t)) return 'si';
    if (new RegExp('^(' + NO + ')( (' + NO + '|confirmo|lo confirmo|es eso|es asi|es correcto|esta bien|esta mal|gracias|iarnold))*$').test(t)) return 'no';
    return null;
  }

  /* ---------- V17-V: «Qué cambió» ----------
     Compara dos fotos de lo que ve la persona (antes y después de su mensaje). No mira las palabras de nadie: ni las suyas ni las del modelo.
     foto: { clave, ia: null | { titulo, minutos, n }, pauta: bool, circuito: [{ id, r, descanso }], fuera: [ids], alarma: null | cual,
             impl: [ids], lugar: null | texto, dolores: [{ ejercicio, n }] (los anotados en esta visita, en orden) }
     Devuelve { items: [{ tipo, t }], rutina: ¿se tocó la rutina de Hoy?, nueva: ¿es otra rutina?, primero: null | { pos, id } }. */
  const partirDosis = r => { const s = String(r || ''), m = /^\s*(\d+)\s*×\s*(.*)$/.exec(s); return m ? { series: +m[1], base: m[2].trim() } : { series: null, base: s.trim() }; };
  function queCambio(pool, antes, despues) {
    const ix = porId(pool), nom = id => (ix[id] && ix[id].nombre) || id, nomI = id => { const x = pool.IMPLEMENTOS.find(i => i.id === id); return x ? x.nombre : id; };
    const items = [], pon = (tipo, t) => items.push({ tipo, t }); let primero = null, rutina = false;
    const lista = x => Array.isArray(x) ? x : [], sinPeso = x => lista(x).filter(i => i !== 'peso_corporal');
    const toca = (pos, id) => { rutina = true; if (!primero) primero = { pos, id }; };
    if (despues.alarma && !antes.alarma) pon('pausa', 'Rutina en pausa por una señal de alarma.');
    else if (antes.alarma && !despues.alarma) pon('pausa', 'Se quitó la pausa: tu rutina vuelve a estar disponible.');
    const nueva = !!despues.ia && antes.clave !== despues.clave, salieron = lista(despues.fuera).filter(id => !lista(antes.fuera).includes(id)), dichos = [];
    if (nueva) { rutina = true; pon('rutina', 'Rutina nueva en Hoy: ' + despues.ia.titulo + ' · ' + despues.ia.minutos + ' min · ' + despues.ia.n + (despues.ia.n === 1 ? ' ejercicio' : ' ejercicios') + '.'); }
    else if (antes.ia && !despues.ia) { rutina = true; pon('rutina', 'La rutina que armó IArnold salió de Hoy' + (despues.pauta ? ': vuelve la pauta de tu kinesiólogo.' : '.')); }
    else if (antes.clave === despues.clave) {
      const a = lista(antes.circuito), d = lista(despues.circuito);
      for (let i = 0; i < Math.max(a.length, d.length); i++) {
        const x = a[i], y = d[i], n = (i + 1) + '.º';
        if (!x) { toca(i + 1, y.id); pon('ejercicio', n + ': entró ' + nom(y.id) + (y.r ? ' (' + y.r + ')' : '') + '.'); continue; }
        if (!y) { rutina = true; pon('ejercicio', n + ': salió ' + nom(x.id) + '.'); continue; }
        if (x.id !== y.id) { toca(i + 1, y.id); if (salieron.includes(x.id)) dichos.push(x.id); pon('ejercicio', n + ': salió ' + nom(x.id) + (salieron.includes(x.id) ? ' (fuera de hoy por dolor)' : '') + ' y entró ' + nom(y.id) + (y.r ? ' (' + y.r + ')' : '') + '.'); continue; }
        const p = partirDosis(x.r), q = partirDosis(y.r), c = [];
        if (p.series !== q.series) c.push('series: ' + (p.series ?? 1) + ' → ' + (q.series ?? 1));
        if (p.base !== q.base) c.push((/\d\s*s\b/.test(q.base) ? 'tiempo: ' : 'repeticiones: ') + p.base + ' → ' + q.base);
        if ((x.descanso || 0) !== (y.descanso || 0)) c.push('descanso: ' + (x.descanso || 0) + ' s → ' + (y.descanso || 0) + ' s');
        if (c.length) { toca(i + 1, y.id); pon('dosis', n + ', ' + nom(y.id) + ': ' + c.join('; ') + '.'); }
      }
    }
    const resto = salieron.filter(id => !dichos.includes(id));
    resto.forEach(id => { const i = lista(despues.circuito).findIndex(x => x.id === id); toca(i < 0 ? null : i + 1, id); });
    if (resto.length > 3) pon('fuera', 'Fuera de hoy por dolor: ' + resto.length + ' ejercicios.'); else resto.forEach(id => pon('fuera', nom(id) + ': fuera de hoy por dolor.'));
    lista(despues.dolores).slice(lista(antes.dolores).length).forEach(x => pon('dolor', 'Dolor anotado: ' + (typeof x.n === 'number' ? String(x.n).replace('.', ',') + ' de 10' : 'sin número') + (x.ejercicio ? ', con ' + nom(x.ejercicio) : ', sin decir el ejercicio') + '.'));
    if (despues.lugar && despues.lugar !== antes.lugar) pon('lugar', 'Lugar: ' + despues.lugar + '.');
    const ia = sinPeso(antes.impl), id = sinPeso(despues.impl), mas = id.filter(x => !ia.includes(x)), menos = ia.filter(x => !id.includes(x));
    if (mas.length) pon('implementos', 'Implementos que sumé: ' + mas.map(nomI).join(', ') + '.');
    if (menos.length) pon('implementos', 'Implementos que quité: ' + menos.map(nomI).join(', ') + '.' + (id.length ? '' : ' Quedas con tu peso corporal.'));
    return { items, rutina, nueva, primero };
  }
  // El mismo dictado leído de dos formas (tal como se oyó y ya limpio): se atiende la que trae la peor señal de alarma o de dolor. Empate: la segunda.
  function peorTexto(oido, limpio) {
    const nota = t => { const a = nivelAlarma(t).nivel; return a === 'claro' ? 100 : a === 'duda' ? 50 : hablaDeDolor(t) ? 10 + (numeroDolor(t) ?? 0) : 0; };
    return nota(oido) > nota(limpio) ? oido : limpio;
  }

  /* ====================================================================================================
     V18 — INTÉRPRETE, ETAPA 1. Una sola orden con dos productores (las reglas de aquí y, cuando se encienda, un modelo).
     Todo es puro: nada de esto escribe Hoy. Diseño: _trabajo/v18/DISENO.md; uso: _trabajo/v18/MOTOR_API.md.
     La capa de alarma y de dolor NO está aquí: la app la corre antes.
     ==================================================================================================== */
  const INTENCIONES = ['cambiar_ejercicios', 'armar_rutina', 'declarar_implementos', 'volver_a_la_pauta', 'preguntar_informacion', 'conversar', 'no_entendido'];
  const MODOS = ['posiciones', 'implemento', 'grupo', 'todos', 'ninguno'], CRITERIOS = ['parecido', 'mas_facil', 'mas_dificil'], AJUSTES = ['dejar_en', 'acortar', 'alargar'];
  const PESAN = ['kettlebell', 'mancuernas', 'barra_z', 'barra_olimpica', 'polea', 'maquinas', 'disco', 'balon_medicinal'];
  const objeto = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {};
  const unicos = xs => [...new Set(xs)];
  const yLista = xs => xs.length > 1 ? xs.slice(0, -1).join(', ') + ' y ' + xs[xs.length - 1] : (xs[0] || '');
  const minus = s => s ? s[0].toLowerCase() + s.slice(1) : '';
  const nomImplM = (pool, id) => { const n = (pool.IMPLEMENTOS.find(i => i.id === id) || {}).nombre || id; return /^TRX/.test(n) ? n : minus(n); };
  const nomEj = (pool, id) => (pool.EJERCICIOS.find(e => e.id === id) || {}).nombre || String(id);
  const usaImpl = (e, id) => id === 'peso_corporal' ? e.implementos.every(i => i === 'mat' || i === 'peso_corporal') : e.implementos.includes(id);
  function hoySano(hoy) {
    const h = objeto(hoy), ids = xs => (Array.isArray(xs) ? xs : []).filter(id => typeof id === 'string'), circuito = ids(h.circuito);
    return { circuito, todos: unicos(ids(h.todos).concat(circuito)) };
  }
  const ordenVacia = () => ({
    intencion: 'no_entendido', seguridad: 'ninguna',
    cuales: { modo: 'ninguno', posiciones: [], implemento: '', grupo: '', opciones: [], duda: '', ausente: '' },
    por: { grupos: [], con_implemento: '', sin_implemento: '', criterio: '', ejercicio: '', opciones: [], cortado: false, excluye: { grupos: [], implementos: [], ejercicios: [] } },   // excluye: lo que dijo que NO quiere; nunca se propone
    rutina: { grupos: [], minutos: 0, cuando: '', ajuste: '', duda: '' },
    implementos: { tengo: [], solo_esos: false, no_tengo: [] },
    zonas: [], sobre: '', queda: false, toca_hoy: false, falta: '', entendi: ''
  });

  /* Lo que llega (de un modelo o de las reglas) es dato no confiable: se valida campo por campo. Nunca lanza.
     Devuelve {orden, faltas: [campo], descartes: [{campo, valor}]}. La orden siempre trae todos los campos. */
  const conM = p => !!(p.musculos && p.musculos.length);
  function validarOrden(pool, hoy, cruda) {
    const o = ordenVacia(), faltas = [], descartes = [];
    const fuera = (campo, valor) => { let v; try { v = typeof valor === 'string' ? valor.slice(0, 80) : JSON.parse(JSON.stringify(valor === undefined ? null : valor)); } catch (e) { v = null; } descartes.push({ campo, valor: v }); };
    const falta = c => { if (!faltas.includes(c)) faltas.push(c); };
    try {
      if (!cruda || typeof cruda !== 'object' || Array.isArray(cruda)) { if (cruda !== null && cruda !== undefined) fuera('orden', typeof cruda); return { orden: o, faltas, descartes }; }
      const h = hoySano(hoy), impl = new Set(implIds(pool)), focos = new Set(pool.FOCOS), ids = new Set(pool.EJERCICIOS.map(e => e.id));
      const vacio = v => v === undefined || v === null || v === '';
      const uno = (campo, v, ok, neutro) => { if (vacio(v)) return neutro; if (typeof v === 'string' && ok(v)) return v; fuera(campo, v); return neutro; };
      const varios = (campo, v, ok, tope) => { const xs = vacio(v) ? [] : Array.isArray(v) ? v.slice(0, tope || 40) : [v], out = []; xs.forEach(x => { if (typeof x === 'string' && ok(x)) { if (!out.includes(x)) out.push(x); } else if (!vacio(x)) fuera(campo, x); }); return out; };
      const pos = (campo, v) => { const xs = vacio(v) ? [] : Array.isArray(v) ? v.slice(0, 40) : [v], out = []; xs.forEach(x => { if (Number.isInteger(x) && x >= 1 && x <= h.circuito.length) { if (!out.includes(x)) out.push(x); } else fuera(campo, x); }); return out.sort((a, b) => a - b); };
      const esImpl = x => impl.has(x), esFoco = x => focos.has(x), esId = x => ids.has(x), en = l => x => l.includes(x), si = v => v === true;
      o.intencion = uno('intencion', cruda.intencion, en(INTENCIONES), 'no_entendido');
      o.seguridad = uno('seguridad', cruda.seguridad, en(['ninguna', 'dolor', 'alarma']), 'ninguna');
      const c = objeto(cruda.cuales), p = objeto(cruda.por), r = objeto(cruda.rutina), m = objeto(cruda.implementos), nD = () => descartes.length;
      const cambia = o.intencion === 'cambiar_ejercicios';
      o.cuales.modo = uno('cuales.modo', c.modo, en(MODOS), 'ninguno');
      o.cuales.posiciones = pos('cuales.posiciones', c.posiciones);
      o.cuales.implemento = uno('cuales.implemento', c.implemento, esImpl, '');
      o.cuales.grupo = uno('cuales.grupo', c.grupo, esFoco, '');
      o.cuales.opciones = pos('cuales.opciones', c.opciones);
      o.cuales.duda = uno('cuales.duda', c.duda, en(['medio', 'nombre', 'cantidad', 'rango']), '');
      o.cuales.ausente = uno('cuales.ausente', c.ausente, esId, '');
      // El modo manda: solo queda lleno su campo. Un modo sin su dato no sirve.
      if ((o.cuales.modo === 'posiciones' && !o.cuales.posiciones.length) || (o.cuales.modo === 'implemento' && !o.cuales.implemento) || (o.cuales.modo === 'grupo' && !o.cuales.grupo)) o.cuales.modo = 'ninguno';
      if (o.cuales.modo !== 'posiciones') o.cuales.posiciones = [];
      // Con «posiciones», implemento y grupo pueden venir de una referencia mezclada («los de kettlebell y la plancha»): solo sirven para avisar qué queda fuera del circuito.
      if (o.cuales.modo !== 'implemento' && o.cuales.modo !== 'posiciones') o.cuales.implemento = '';
      if (o.cuales.modo !== 'grupo' && o.cuales.modo !== 'posiciones') o.cuales.grupo = '';
      if (cambia && o.cuales.modo === 'ninguno' && !o.cuales.ausente && h.circuito.length) falta('cuales');
      let d0 = nD();
      o.por.grupos = varios('por.grupos', p.grupos, esFoco);
      o.por.con_implemento = uno('por.con_implemento', p.con_implemento, esImpl, '');
      o.por.sin_implemento = uno('por.sin_implemento', p.sin_implemento, esImpl, '');
      o.por.criterio = uno('por.criterio', p.criterio, en(CRITERIOS), '');
      o.por.ejercicio = uno('por.ejercicio', p.ejercicio, esId, '');
      o.por.opciones = varios('por.opciones', p.opciones, esId);
      if (!vacio(p.excluye) && (typeof p.excluye !== 'object' || Array.isArray(p.excluye))) fuera('por.excluye', p.excluye);
      const x = objeto(p.excluye); o.por.excluye = { grupos: varios('por.excluye.grupos', x.grupos, f => esFoco(f) && f !== 'cuerpo_completo'), implementos: varios('por.excluye.implementos', x.implementos, esImpl), ejercicios: varios('por.excluye.ejercicios', x.ejercicios, esId, ids.size) };   // hasta todos los del pool: cortar la lista dejaría pasar uno que no quiere
      const ms = varios('por.musculos', p.musculos, y => !!MUSC[y]); if (ms.length) o.por.musculos = ms;   // vuelta G1: solo existe si nombró un músculo puntual
      const destino = conM(o.por) || o.por.grupos.length || o.por.con_implemento || o.por.sin_implemento || o.por.criterio || o.por.ejercicio;
      o.falta = typeof cruda.falta === 'string' ? cruda.falta.trim().slice(0, 500) : ''; o.entendi = typeof cruda.entendi === 'string' ? cruda.entendi.trim().slice(0, 500) : '';
      // Pidió algo que no existe, o quien interpretó dice que falta un dato y no hay destino: se pregunta por cuál cambiarlo.
      o.por.cortado = !destino && (si(p.cortado) || o.por.opciones.length > 0 || (cambia && (nD() > d0 || !!o.falta)));
      if (cambia && o.por.cortado) falta('por');
      d0 = nD();
      o.rutina.grupos = varios('rutina.grupos', r.grupos, esFoco); if (nD() > d0 && !o.rutina.grupos.length) falta('rutina.grupos');
      o.rutina.cuando = uno('rutina.cuando', r.cuando, en(['hoy', 'otro_dia']), '');
      o.rutina.ajuste = uno('rutina.ajuste', r.ajuste, en(AJUSTES), '');
      o.rutina.duda = uno('rutina.duda', r.duda, x => x === 'otra' || x === 'en' || (x === 'pocos' && o.rutina.ajuste === 'acortar'), '');   // «pocos» (tiene menos de MIN_MIN) solo va con acortar, y sin minutos: se pregunta
      if (o.rutina.duda === 'pocos') { if (!vacio(r.minutos) && r.minutos !== 0) fuera('rutina.minutos', r.minutos); }
      else if (!vacio(r.minutos) && r.minutos !== 0) {
        const mn = r.minutos, min = o.rutina.ajuste === 'acortar' || o.rutina.ajuste === 'alargar' ? 1 : MIN_MIN;   // con acortar y alargar, los minutos son la diferencia
        if (Number.isInteger(mn) && mn >= min && mn <= MAX_MIN) o.rutina.minutos = mn; else { fuera('rutina.minutos', mn); falta('minutos'); }
      }
      if (o.intencion === 'armar_rutina' && !o.rutina.minutos && o.rutina.cuando !== 'otro_dia') falta('minutos');
      d0 = nD();
      o.implementos.tengo = varios('implementos.tengo', m.tengo, esImpl); o.implementos.no_tengo = varios('implementos.no_tengo', m.no_tengo, esImpl).filter(i => i !== 'peso_corporal'); o.implementos.solo_esos = si(m.solo_esos);
      if (o.intencion === 'declarar_implementos' && nD() > d0 && !o.implementos.tengo.length && !o.implementos.no_tengo.length) falta('implementos');
      o.zonas = varios('zonas', cruda.zonas, z => Object.prototype.hasOwnProperty.call(ZONAS, z));
      o.sobre = uno('sobre', cruda.sobre, x => x === 'avance' || esId(x), '');
      o.queda = si(cruda.queda);
      o.toca_hoy = !faltas.length && o.seguridad === 'ninguna' && o.rutina.cuando !== 'otro_dia' && (cambia || o.intencion === 'armar_rutina' || o.intencion === 'volver_a_la_pauta');
      return { orden: o, faltas, descartes };
    } catch (e) { return { orden: ordenVacia(), faltas: [], descartes: [{ campo: 'orden', valor: 'ilegible' }] }; }
  }

  /* {modo, …} → posiciones concretas del circuito de hoy, ordenadas. [] = ninguna calza (es una respuesta, no una pregunta). */
  function resolverCuales(pool, hoy, cuales) {
    const h = hoySano(hoy), c = objeto(cuales), ix = porId(pool), n = h.circuito.length, donde = f => h.circuito.map((id, i) => ix[id] && f(ix[id]) ? i + 1 : 0).filter(Boolean);
    if (c.modo === 'posiciones') return unicos((Array.isArray(c.posiciones) ? c.posiciones : []).filter(x => Number.isInteger(x) && x >= 1 && x <= n)).sort((a, b) => a - b);
    if (c.modo === 'implemento') return implIds(pool).includes(c.implemento) ? donde(e => usaImpl(e, c.implemento)) : [];
    if (c.modo === 'grupo') return pool.FOCOS.includes(c.grupo) ? donde(e => tocaFoco(e, [c.grupo])) : [];
    return c.modo === 'todos' ? h.circuito.map((_, i) => i + 1) : [];
  }

  // Lo que dijo que no quiere («que no sea de piernas», «nada de barra») y si un ejercicio cae ahí.
  const hayExcluido = x => !!(x && (x.grupos.length || x.implementos.length || x.ejercicios.length));
  const excluido = (e, x) => x.ejercicios.includes(e.id) || x.grupos.some(g => tocaFoco(e, [g])) || x.implementos.some(i => usaImpl(e, i));

  // Lo de hoy que calza con la referencia pero está fuera del circuito numerado (calentamiento, cierre): no se cambia, y se avisa.
  function fueraDelCircuito(pool, hoy, cuales) {
    const h = hoySano(hoy), c = objeto(cuales), ix = porId(pool), xs = h.todos.filter(id => ix[id] && !h.circuito.includes(id));
    return c.modo === 'todos' ? xs : xs.filter(id => id === c.ausente || (c.implemento && usaImpl(ix[id], c.implemento)) || (c.grupo && tocaFoco(ix[id], [c.grupo])));
  }

  /* Varios cambios en un lote. pedido = {posiciones, foco, con, sin, criterio, ejercicio, zonas, evitar}. No escribe nada.
     Devuelve {items: [{pos, de, a}], faltan: [{pos, de, motivo}]}: lo que se puede, y por qué no lo demás. */
  /* ---------- Vuelta G1 (26-12): el músculo puntual ----------
     El pool agrupa por zonas anchas (espalda, brazos, piernas); quien nombra un músculo quiere ESE músculo. Qué músculos trabaja cada ejercicio está en el campo «m» de su ficha: la app las entrega con usarFichas(). Sin fichas, el motor decide como siempre, por grupo.
     [id, cómo se muestra, cómo lo dice la gente, cómo aparece en una ficha (se compara cada parte entera de «m», no una palabra suelta), grupos anchos que lo contienen]. Es anatomía general: incluye músculos que el pool no trabaja. */
  const MUSCULOS = [
    ['isquiotibiales', 'isquiotibiales', '(?:isquio ?tibial(?:es)?|isquios?|isquiosurales|(?:biceps )?femoral(?:es)?|semitendinosos?|semimembranosos?|(?:parte (?:de atras|trasera|posterior)|atras|posterior(?:es)?) (?:del?|de los?|de las?) (?:muslos?|piernas?))', 'isquiotibiales', ['piernas', 'brazos']],
    ['pantorrillas', 'pantorrillas', '(?:pantorr?illas?|pantos|gemelos?|soleos?|gastrocnemios?|triceps sural|chamorros?)', 'pantorrillas', ['piernas', 'brazos']],
    ['tibial', 'tibial anterior', '(?:tibial(?:es)?(?: anterior(?:es)?)?|canillas?|espinillas?)', 'tibial anterior', ['piernas']],
    ['peroneos', 'peroneos', 'peroneos?', 'peroneos', ['piernas']],
    ['aductores', 'aductores', '(?:aductor(?:es)?|(?:cara|parte) (?:interna|interior|de adentro) (?:del?|de los?|de las?) (?:muslos?|piernas?)|(?:muslos?|piernas?) por dentro|entrepiernas?)', 'aductores', ['piernas']],
    ['gluteo_medio', 'glúteo medio', '(?:gluteos? medios?|abductor(?:es)?|(?:cara|parte) (?:externa|lateral|de afuera) (?:de la|de las|del?|de los) (?:caderas?|gluteos?))', 'gluteo medio', ['gluteos', 'piernas']],
    ['gluteo_mayor', 'glúteo mayor', 'gluteos? mayor(?:es)?', 'gluteos?(?: mayor)?', ['gluteos']],
    ['gluteo_menor', 'glúteo menor', 'gluteos? menor(?:es)?', 'gluteo menor', ['gluteos']],
    ['cuadriceps', 'cuádriceps', '(?:cua?driceps?|cuads?|cuadris?|vastos? (?:intern|extern|lateral|medial)\\w*|(?:parte (?:de adelante|delantera|anterior)) (?:del?|de los?|de las?) (?:muslos?|piernas?))', 'cuadriceps', ['piernas']],
    ['psoas', 'flexores de cadera', '(?:flexor(?:es)? de (?:la |las )?caderas?|psoas(?: iliaco)?|psoasiliaco|iliopsoas)', 'flexores de cadera', ['piernas']],
    ['espalda_baja', 'espalda baja', '(?:espalda baja|(?:zona|parte|region) baja de (?:la|mi) espalda|zona lumbar|lumbar(?:es)?|erector(?:es)? (?:espinal(?:es)?|de (?:la )?(?:columna|espalda))|paravertebrales|multifidos?)', 'espalda baja', ['espalda']],
    ['espalda_media', 'espalda media', '(?:espalda media|(?:zona|parte|region) (?:media|del medio) de (?:la|mi) espalda|medio de la espalda|romboides?)', 'espalda media|parte media de la espalda', ['espalda']],
    ['espalda_alta', 'espalda alta', '(?:espalda alta|(?:zona|parte|region) (?:alta|de arriba) de (?:la|mi) espalda)', 'espalda alta', ['espalda']],
    ['dorsales', 'dorsales', '(?:dorsal(?:es)?(?: anchos?| mayor(?:es)?)?|(?:los |mis )?lats|las alas)', 'dorsal(?:es)?(?: ancho)?', ['espalda']],
    ['trapecio', 'trapecio', '(?:trapecios?(?: superior(?:es)?)?|trapes?)', 'trapecio(?: superior)?', ['espalda']],
    ['trapecio_bajo', 'trapecio inferior', 'trapecios? (?:inferior(?:es)?|bajos?|medios?)', 'trapecio (?:inferior|medio)', ['espalda']],
    ['serrato', 'serrato', 'serratos?(?: (?:anterior|mayor)(?:es)?)?', 'serrato(?: anterior)?', []],
    ['manguito', 'manguito rotador', '(?:manguitos? (?:rotador(?:es)?|de los rotadores|del hombro)|rotador(?:es)? (?:extern\\w+ )?(?:del|de) (?:el |los )?hombros?|infraespinosos?|supraespinosos?|subescapular(?:es)?|redondo menor)', 'manguito rotador', ['hombros']],
    ['deltoides_posterior', 'hombro posterior', '(?:(?:deltoides?|hombros?) (?:posterior(?:es)?|traser[oa]s?|de atras)|(?:parte|zona|cabeza) (?:de atras|trasera|posterior) (?:del?|de los?|de mis) (?:hombros?|deltoides?))', 'hombros? posterior|hombros? parte de atras|deltoides posterior', ['hombros']],
    ['deltoides_lateral', 'hombro lateral', '(?:(?:deltoides?|hombros?) (?:lateral(?:es)?|medi[oa]s?|del medio)|(?:parte|zona|cabeza) (?:lateral|media|del medio|del lado) (?:del?|de los?|de mis) (?:hombros?|deltoides?))', 'hombros? (?:deltoides medio|parte lateral|lateral)|deltoides (?:medio|lateral)', ['hombros']],
    ['deltoides_anterior', 'hombro anterior', '(?:(?:deltoides?|hombros?) (?:anterior(?:es)?|delanter[oa]s?|frontal(?:es)?|de adelante)|(?:parte|zona|cabeza) (?:de adelante|delantera|anterior|frontal) (?:del?|de los?|de mis) (?:hombros?|deltoides?))', 'hombros? (?:parte delantera|anterior)|deltoides anterior', ['hombros']],
    ['deltoides', 'deltoides', '(?:deltoides?|deltos)', 'hombros?(?: (?:posterior|deltoides medio|parte (?:de atras|lateral|delantera)))?', ['hombros']],
    ['pecho_alto', 'pecho alto', '(?:(?:pecho|pectoral(?:es)?) (?:alto|superior(?:es)?|de arriba|clavicular)|(?:parte|zona) (?:alta|superior|de arriba) (?:del?|de los) (?:pecho|pectoral(?:es)?))', 'pecho alto', ['pecho']],
    ['pecho_bajo', 'pecho bajo', '(?:(?:pecho|pectoral(?:es)?) (?:bajo|inferior(?:es)?|de abajo)|(?:parte|zona) (?:baja|inferior|de abajo) (?:del?|de los) (?:pecho|pectoral(?:es)?))', 'pecho bajo', ['pecho']],
    ['antebrazos', 'antebrazos', '(?:ante ?brazos?|braquio ?rradial(?:es)?|flexor(?:es)? de (?:la |las )?munecas?|extensor(?:es)? de (?:la |las )?munecas?)', 'antebrazos?', ['brazos']],
    ['braquial', 'braquial', 'braquial(?:es)?(?: anterior(?:es)?)?', 'braquial', ['brazos']],
    ['triceps', 'tríceps', '(?:triceps?|tri ceps|tris)', 'triceps(?: porcion larga)?', ['brazos']],
    ['biceps', 'bíceps', '(?:biceps?|bi ceps|bis|conejos?)', 'biceps', ['brazos']],
    ['oblicuos', 'oblicuos', '(?:ob?licuos?|(?:costados?|lados?|laterales) del? (?:abdomen|la cintura|la guata|core|tronco))', 'oblicuos|core oblicuos', ['core']],
    ['transverso', 'abdomen profundo', '(?:transversos?(?: (?:del abdomen|abdominal(?:es)?))?|abdomen profundo)', 'abdomen profundo', ['core']],
    ['cuello', 'cuello', '(?:cuellos?|cervicales|esternocleidomastoideos?)', 'cuello', []],
    ['suelo_pelvico', 'suelo pélvico', '(?:suelo|piso) pelvico', 'suelo pelvico', []]
  ];
  const MUSC = Object.fromEntries(MUSCULOS.map(([id, nombre, dice, ficha, de]) => [id, { nombre, dice: r('\\b' + dice + '\\b', 'g'), ficha: r('^(?:' + ficha + ')$'), de }]));
  let FICHA_M = null;
  // La app entrega las fichas ({id: {m: 'Dorsales, espalda media y bíceps'}}). null las quita.
  function usarFichas(f) { FICHA_M = f && typeof f === 'object' && Object.keys(f).some(k => f[k] && typeof f[k].m === 'string') ? f : null; }
  // Las partes de «m»: la primera es la que más trabaja. El paréntesis va con su músculo: «Hombros (parte de atrás)».
  const partesM = id => { const m = FICHA_M && FICHA_M[id] && FICHA_M[id].m; return typeof m === 'string' ? sinTildes(m).split(/,| y | e (?=i)/).map(x => { const a = x.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim(), b = x.replace(/\([^)]*\)?/g, ' ').replace(/\s+/g, ' ').trim(); return a === b ? [a] : [a, b]; }) : []; };
  // En qué lugar de la ficha está el músculo: 0 es el principal; -1, no lo trabaja.
  const lugarM = (id, ms) => { const l = partesM(id).findIndex(xs => ms.some(m => xs.some(x => MUSC[m].ficha.test(x)))); return l; };
  const nomMusc = ms => yLista(ms.map(m => MUSC[m].nombre));
  // Músculos puntuales que nombra un texto sin tildes. resto: el texto sin ellos, para leer aparte los grupos anchos.
  function musculosEn(t) {
    const ids = [], negados = []; let resto = String(t || ''); if (!FICHA_M) return { ids, negados, resto };
    MUSCULOS.forEach(([id]) => { if (id === 'deltoides' && ids.concat(negados).some(x => /^deltoides_/.test(x))) return; if (id === 'trapecio' && MUSC.trapecio_bajo.dice.test(resto)) { MUSC.trapecio_bajo.dice.lastIndex = 0; return; } MUSC[id].dice.lastIndex = 0;
      resto = resto.replace(MUSC[id].dice, (m, ...x) => { const antes = String(x[x.length - 1]).slice(0, x[x.length - 2]); (/\b(?:sin|que no|no|nada de|menos|ni)(?: \w+){0,3} $/.test(antes) ? negados : ids).push(id); return ' '; }); });
    return { ids: unicos(ids).filter(x => !negados.includes(x)), negados: unicos(negados), resto };
  }
  /* La zona del cuerpo que duele (con el corte o más), para recordarla ese día. No hay aquí ninguna tabla de zonas: la única es ZONAS, que hoy trae solo el hombro.
     Lo demás se recuerda («grupo:espalda», «otra:rodilla») y no deja fuera nada: qué ejercicio carga esa zona lo define el profesional. texto: solo la parte del dolor, sin los nombres de ejercicios. */
  function zonasDolor(texto) {
    const t = ' ' + sinTildes(texto).replace(/[^a-z0-9ñ ]/g, ' ').replace(/\bdeltoides?\b/g, 'hombro').replace(/\s+/g, ' ') + ' ';
    const z = intencionLocal('en' + t).foco.filter(g => g !== 'cuerpo_completo' && g !== 'cardio').map(g => g === 'hombros' ? 'hombro' : 'grupo:' + g);
    (t.match(r('\\b' + CUERPO + '\\b', 'g')) || []).forEach(p => { if (!intencionLocal(p).foco.length) z.push('otra:' + p); });
    return unicos(z);
  }
  /* Todo lo que la persona nombró en la parte del dolor: los ejercicios («ejercicio:pushup»), por su nombre o por su lugar, estén o no en Hoy, y las zonas. Un nombre que calza con varios vale por el de Hoy; si no hay ninguno en Hoy, por todos.
     No cuenta lo que dice que no duele («el hombro no»), lo que pide («mejor hombros», «cámbialo por…») ni lo que trae su propio número bajo el corte. alto(n): si el número llega al corte. */
  function dolorDicho(pool, texto, circuito, todos, alto) {
    let t = ' ' + sinTildes(texto).replace(/[¿?¡!"“”«»()]/g, ' ').replace(/(\d),(?=\d)/g, '$1.').replace(/[,;:]|\.(?!\d)/g, ' , ').replace(/\s+/g, ' ').trim() + ' '; const dichos = [], cuerpo = r('^' + CUERPO + '$');
    nombresEn(pool, t, todos, true).filter(x => { const d = t.slice(x.i, x.fin).trim(); return !cuerpo.test(d) && !/^mejor\b(?! estir)/.test(d); }).reverse().forEach(x => { const h = x.ids.filter(id => todos.includes(id)); dichos.push(h.length ? h : x.ids); t = t.slice(0, x.i) + 'nej' + (dichos.length - 1) + 'x' + t.slice(x.fin); });
    const lugar = n => { const id = circuito[n - 1]; if (!id) return null; dichos.push([id]); return 'nej' + (dichos.length - 1) + 'x'; };
    t = t.replace(r('\\b(?:ejercicio )?(' + ORDINAL + ')\\b(?! (?:set|dia|round|intento|serie|ronda|vuelta))(?: ejercicio\\b)?', 'g'), (m, o) => lugar(nOrd(o, circuito.length)) || m).replace(/\b(?:ejercicio|numero) (?:numero )?([1-9])\b/g, (m, n) => lugar(+n) || m);
    const OBJ = '(?:nej\\d+x|' + CUERPO + ')', ART = '(?:(?:el|la|los|las|mi|mis|al|del) )?', DUEL = '(?:duel\\w+|dol[ie]\\w+|molest\\w+|dolor\\w*|problemas?|molestias?)';
    // Lo que pide no duele, salvo «cambia el primero que me duele».
    t = t.replace(r('\\b(?:' + CAMB + '|' + SACA + ') (?=(?:' + ART + '(?:' + OBJ + '|y|,) )+que (?:ya |tambien )?(?:me|se me) )', 'g'), ' ').replace(r('\\b(?:' + CAMB + '|' + SACA + '|' + PIDE + '|' + SUMA + '|por (?:un|una|uno|otro|otra|algo|nej\\d+x)|mejor|arma\\w*|prepara\\w*|hagamos)\\b(?:(?! (?:,|me|que me|en vez del?|en lugar del?|se me|porque|pero|ya que|tengo|siento) ).)*', 'g'), ' ');
    t = t.replace(r('\\b(?:no|ni|tampoco|nunca)(?: (?:me|se|es|en|con|ya|tengo|siento|hay|ningun))*(?: ' + DUEL + ')?(?: (?:en|con|de|es))? ' + ART + OBJ, 'g'), ' ').replace(r(ART + OBJ + '(?: (?:izquierd[oa]|derech[oa]|esta|estan|va|van|anda|andan|lo|la|los|las|tengo|siento|con|me|que|muy|super|todo|sale|salen))*(?: ,)? (?:no|tampoco|bien|ok|perfect[oa]s?|impecable|nada)(?= (?:,|y|pero|me|$)|$| ' + DUEL + ')', 'g'), ' ');
    const cl = t.split(/ , | (?=(?:y|e|pero|aunque|sino|mientras|ni) )/).map(x => ({ x: ' ' + x + ' ', n: numeroDolor('me duele ' + x.replace(/nej\d+x/g, ' '), { circuito: circuito.length }) }));
    cl.forEach((c, i) => { if (c.n !== null) return; const d = cl.slice(i + 1).find(y => y.n !== null), a = cl.slice(0, i).reverse().find(y => y.n !== null); c.v = d ? d.n : a ? a.n : null; });
    const vale = cl.filter(c => { const n = c.n !== null ? c.n : c.v; return n === null || alto(n); }).map(c => c.x).join(' ');
    return unicos([...[...vale.matchAll(/nej(\d+)x/g)].flatMap(m => dichos[+m[1]].map(id => 'ejercicio:' + id)), ...zonasDolor(vale.replace(/nej\d+x/g, ' '))]);
  }
  // Los ejercicios del pool que el código ya asocia a esas zonas: solo lo que está en ZONAS (hoy, el hombro).
  const idsDeZonas = (pool, zonas) => { const zs = (Array.isArray(zonas) ? zonas : []).filter(z => typeof z === 'string'); return pool.EJERCICIOS.filter(e => zs.some(z => cargaZona(e, z))).map(e => e.id); };
  const poolTrabaja = (pool, ms) => pool.EJERCICIOS.some(e => e.bloque === 'pri' && lugarM(e.id, ms) >= 0);
  /* EL ÚNICO PUNTO donde un músculo pedido se queda sin ejercicio. enPool false: ningún ejercicio principal del pool entero lo trabaja; true: el pool lo tiene, pero no con lo que hoy se puede. Hoy los dos dicen lo mismo. */
  function sinMusculo(ms, enPool, motivo) {
    const de = 'de ' + nomMusc(ms);
    return enPool ? motivo.replace(/\bde cuerpo completo\b/, () => de) : 'No tengo en el pool un ejercicio ' + de + ' que use lo que tienes y que no esté ya hoy.';
  }
  // Un puesto, por el músculo que nombró: primero donde ese músculo es el principal, después donde acompaña. Si además nombró un grupo ancho, también vale el grupo. Nunca un vecino.
  function porMusculo(pool, perfil, confirmados, h, x, ms) {
    const grupos = x.foco || [], max = Math.max(0, ...pool.EJERCICIOS.map(e => partesM(e.id).length)); let ult = null;
    for (let k = 0; k < max; k++) {
      const no = pool.EJERCICIOS.filter(e => { const l = lugarM(e.id, ms); return !(l >= 0 && l <= k) && !(k === max - 1 && grupos.length && tocaFoco(e, grupos)); }).map(e => e.id);
      ult = reemplazar(pool, perfil, confirmados, h, Object.assign({}, x, { foco: ['cuerpo_completo'], evitar: x.evitar.concat(no) })); if (ult.ok) return ult;
    }
    const enPool = poolTrabaja(pool, ms); return Object.assign({}, ult || { ok: false }, { ok: false, motivo: sinMusculo(ms, enPool, ult ? ult.motivo : ''), musculoFuera: !enPool });
  }
  function reemplazarVarios(pool, perfil, confirmados, hoy, pedido) {
    const h = hoySano(hoy), p = objeto(pedido), items = [], faltan = [], evitar = Array.isArray(p.evitar) ? p.evitar.slice() : [], ms = FICHA_M && !p.ejercicio && Array.isArray(p.musculos) ? p.musculos.filter(m => MUSC[m]) : [];
    unicos((Array.isArray(p.posiciones) ? p.posiciones : []).filter(Number.isInteger)).sort((a, b) => a - b).forEach(pos => {
      const x = { posicion: pos, foco: p.foco, con: p.con, sin: p.sin, criterio: p.criterio, nuevo: p.ejercicio, zonas: p.zonas, evitar }, r = ms.length ? porMusculo(pool, perfil, confirmados, h, x, ms) : reemplazar(pool, perfil, confirmados, h, x); if (!r.ok && r.motivo) r.motivo = r.motivo.replace(/( que no cargue .+?,)?,? use lo que tienes y no esté ya hoy\./, '$1 que use lo que tienes y que no esté ya hoy.');
      if (r.ok) { items.push({ pos: r.pos, de: r.de, a: r.a }); evitar.push(r.a); } else faltan.push(Object.assign({ pos, de: h.circuito[pos - 1] || null, motivo: r.motivo }, r.musculoFuera ? { musculoFuera: true } : {}));
    });
    return { items, faltan };
  }

  /* ---------- Acortar o alargar lo de hoy, sin reemplazarlo ----------
     entrada (la arma la página; forma exacta en MOTOR_API.md):
       pauta:  {tipo: 'pauta', dia: 'A', rondas, descanso, hechas, items: [[id, dosis]], minutos,
                rondasPauta, minutosPauta}   (opcionales: lo que fijó el profesional, sin el ajuste de hoy; con ellos, lo acortado se puede volver a subir, nunca más allá)
       IArnold: {tipo: 'ia', bloques, cambios, fuera, hechas: {pos: n}}  (tal como viven en st.ia y st.cambios)
     pedido = {ajuste: 'dejar_en' | 'acortar' | 'alargar', minutos}. En acortar y alargar los minutos son la diferencia.
     La dosis del profesional solo baja (rondas, solo por hoy, mínimo 1): nunca sube. */
  const segDosis = (r, e) => {   // «12», «30–45 s», «8 / pierna», «3 × 10 / lado» → segundos de trabajo de una serie
    const s = String(r || '').replace(/^\s*\d+\s*[×x]\s*/, ''), m = /(\d+)(?:\s*[–-]\s*(\d+))?\s*(s\b|seg)?/.exec(s); if (!m) return e ? duracion(e, 1) - e.descanso - TRANSICION : 30;
    return (m[2] ? (+m[1] + +m[2]) / 2 : +m[1]) * (m[3] ? 1 : SEG_POR_REP) * (/\/\s*(?:lado|pierna|brazo)/.test(s) ? 2 : 1);
  };
  const seriesDe = r => { const m = /^\s*(\d+)\s*[×x]/.exec(String(r || '')); return m ? +m[1] : null; };
  const PRINCIPAL = 'Bloque principal', rangoTxt = xs => { const d = unicos(xs).sort((a, b) => a - b); return d.length > 1 ? d[0] + '–' + d[d.length - 1] : String(d[0]); };
  const rondasTxt = n => n + (n === 1 ? ' ronda' : ' rondas');
  const topePauta = e => Number.isInteger(e.rondasPauta) && e.rondasPauta >= e.rondas ? e.rondasPauta : 0;   // 0: la app no lo dijo
  function duracionHoy(pool, entrada) {   // {segundos, fijo, porRonda} según el tipo
    const e = objeto(entrada), ix = porId(pool);
    if (e.tipo === 'pauta') {
      const items = (Array.isArray(e.items) ? e.items : []).filter(Array.isArray), desc = Number(e.descanso) || 0, trabajo = items.reduce((s, [id, r]) => s + segDosis(r, ix[id]) + TRANSICION, 0), n = e.rondas, tope = topePauta(e);
      const circ = k => k * trabajo + Math.max(0, k - 1) * desc;
      const fijo = tope && Number(e.minutosPauta) > 0 ? Math.max(0, Number(e.minutosPauta) * 60 - circ(tope)) : Number(e.minutos) > 0 ? Math.max(0, Number(e.minutos) * 60 - circ(n)) : 7.5 * 60;   // calentamiento (4) y finalizador (3–4), o lo que cuadre con lo que dice la página
      return { segundos: fijo + circ(n), con: k => fijo + circ(k) };
    }
    const bs = (Array.isArray(e.bloques) ? e.bloques : []).filter(b => b && Array.isArray(b.items)), cam = objeto(e.cambios), fuera = Array.isArray(e.fuera) ? e.fuera : [], hechas = objeto(e.hechas);
    const pri = [], fijo = bs.reduce((s, b) => {
      const vueltas = /(\d+)\s*vueltas/.exec(String(b.p || ''));
      return s + b.items.filter(Array.isArray).reduce((t, [id0, r0], i) => {
        const c = b.t === PRINCIPAL ? objeto(cam[i + 1]) : {}, id = ix[c.a] ? c.a : id0, r = c.a && ix[c.a] ? c.r : r0, x = ix[id];
        if (b.t !== PRINCIPAL) return x ? t + duracion(x, seriesDe(r) || (vueltas ? +vueltas[1] : 1)) : t;
        pri.push({ pos: i + 1, id, e: x, r, series: seriesDe(r) || 1, hechas: Math.max(0, Number(hechas[i + 1]) || 0), fuera: fuera.includes(id) || !x }); return t;
      }, 0);
    }, 0);
    return { fijo, pri, segundos: fijo + pri.filter(p => !p.fuera).reduce((s, p) => s + duracion(p.e, p.series), 0) };
  }
  function ajustarDuracion(pool, entrada, pedido) {
    const no = (motivo, antes, x) => Object.assign({ ok: false, antes: antes || null, despues: null, cambios: [], faltan: [motivo], texto: '', soloProfesional: false }, x);
    const e = objeto(entrada), p = objeto(pedido), mins = Number.isInteger(p.minutos) && p.minutos > 0 ? p.minutos : 0, min = s => Math.round(s / 60);
    if (e.tipo !== 'pauta' && e.tipo !== 'ia') return no('Hoy no hay una rutina que ajustar.');
    if (e.tipo === 'pauta' && !(Number.isInteger(e.rondas) && e.rondas > 0 && Array.isArray(e.items) && e.items.length)) return no(e.dia === 'R' ? 'Hoy toca descanso: no hay circuito que acortar ni alargar.' : 'El día de hoy no va por rondas, así que no lo puedo ajustar. Si quieres, te armo otra rutina con el tiempo que tengas.');
    const d = duracionHoy(pool, e), base = min(d.segundos), meta = p.ajuste === 'acortar' ? (mins ? base - mins : 0) : p.ajuste === 'alargar' ? (mins ? base + mins : 0) : mins;
    if (!AJUSTES.includes(p.ajuste) || (!mins)) return no('Dime cuántos minutos.', { minutos: base });
    if (e.tipo === 'pauta') {
      const antes = { minutos: base, rondas: e.rondas }, tope = topePauta(e) || e.rondas, llena = tope > e.rondas ? min(d.con(tope)) : base;
      if (meta > llena + (tope > e.rondas ? TOL_SEG / 60 : 0)) return no('Hoy tu pauta es de unos ' + llena + ' minutos, y sumarle más lo define tu profesional: yo no la alargo.', antes, { soloProfesional: true });
      const hechas = Math.max(0, Number(e.hechas) || 0), minimo = Math.max(1, Math.min(e.rondas, hechas)); let r = meta > base ? tope : e.rondas;
      for (let k = r - 1; k >= minimo; k--) if (Math.abs(d.con(k) - meta * 60) <= Math.abs(d.con(r) - meta * 60)) r = k;
      if (r === e.rondas && meta > base) return no('Con rondas enteras, lo de hoy ya va en lo más cerca de ' + meta + ' minutos: unos ' + base + '.', antes);
      if (r === e.rondas) return no(minimo === e.rondas ? (hechas ? 'Ya llevas ' + rondasTxt(hechas) + ' de ' + e.rondas + ': no hay más que bajar.' : 'Hoy tu pauta ya va en 1 ronda: no la puedo acortar más.') : (tope > e.rondas ? 'Lo de hoy' : 'Tu pauta de hoy') + ' ya dura unos ' + base + ' minutos: bajar una ronda la dejaría en ' + min(d.con(e.rondas - 1)) + '.', antes);
      const m = min(d.con(r)), faltan = Math.abs(m - meta) <= 2 ? [] : [m > meta && r === minimo ? 'Lo más corto que la puedo dejar es ' + m + ' minutos.' : 'Con rondas enteras, lo más cerca de ' + meta + ' minutos es ' + m + '.'];
      return { ok: true, tipo: 'pauta', antes, despues: { minutos: m, rondas: r }, cambios: [{ que: 'rondas', de: e.rondas, a: r }], faltan, texto: r > e.rondas ? 'La pauta de hoy sube a ' + rondasTxt(r) + ' en vez de ' + e.rondas + ': unos ' + m + ' minutos. ' + (r === tope ? 'Es la pauta completa que fijó tu profesional.' : 'La pauta completa es de ' + rondasTxt(tope) + '. Solo por hoy.') : 'La pauta de hoy queda en ' + rondasTxt(r) + ' en vez de ' + e.rondas + ': unos ' + m + ' minutos. Solo por hoy.', soloProfesional: false };
    }
    if (!d.pri.some(x => !x.fuera)) return no('Hoy no hay una rutina que ajustar.');
    const obj = meta * 60, pri = d.pri.map(x => Object.assign({}, x)), suma = () => d.fijo + pri.filter(x => !x.fuera && !x.sale).reduce((s, x) => s + duracion(x.e, x.series), 0), antes = { minutos: base, ejercicios: pri.filter(x => !x.fuera).length };
    const costo = x => duracion(x.e, x.series + 1) - duracion(x.e, x.series);
    if (meta < base) {
      for (;;) {   // baja una serie en el que más tiene; a igualdad, el de más abajo. Nunca menos que el mínimo del pool ni que lo ya hecho.
        if (min(suma()) <= meta) break;
        const x = pri.filter(y => !y.fuera && y.series > Math.max(y.e.series.min, y.hechas)).sort((a, b) => b.series - a.series || b.pos - a.pos)[0]; if (!x) break; x.series--;
      }
      for (let i = pri.length - 1; i > 0 && suma() > obj + TOL_SEG; i--) {   // solo desde el final, para no correr los números de los demás
        if (pri[i].hechas > 0 || !pri.slice(0, i).some(y => !y.fuera)) break; pri[i].sale = true;
      }
      // Si sacar uno la dejó corta, devuelve series sin pasarse ni superar las de antes.
      for (let sigue = true; sigue;) { sigue = false; for (const x of pri.filter(y => !y.fuera && !y.sale).sort((a, b) => a.series - b.series || a.pos - b.pos)) if (x.series < d.pri[x.pos - 1].series && min(suma() + costo(x)) <= meta) { x.series++; sigue = true; break; } }
    } else for (let sigue = true; sigue;) { sigue = false; for (const x of pri.filter(y => !y.fuera).sort((a, b) => a.series - b.series || a.pos - b.pos)) if (x.series < x.e.series.max && min(suma() + costo(x)) <= meta) { x.series++; sigue = true; break; } }
    const m = min(suma()), cambios = [];
    pri.forEach((x, i) => { if (x.sale) cambios.push({ que: 'sale', pos: x.pos, id: x.id }); else if (x.series !== d.pri[i].series) cambios.push({ que: 'series', pos: x.pos, id: x.id, de: d.pri[i].series, a: x.series }); });
    if (!cambios.length) return no(meta === base ? 'Tu rutina de hoy ya dura unos ' + base + ' minutos.' : meta < base ? 'Tu rutina de hoy dura unos ' + base + ' minutos y no la puedo acortar más.' : 'Tu rutina de hoy dura unos ' + base + ' minutos: no le caben más series sin pasarme de lo que permite cada ejercicio' + (meta - base > TOL_SEG / 60 ? '.' : ' o de los ' + meta + ' minutos.'), antes);
    const faltan = m > meta + 2 ? ['No llego a ' + Math.max(1, meta) + (meta > 1 ? ' minutos' : ' minuto') + ' sin bajar del mínimo de series o sacar algo más: queda en ' + m + '.'] : m < meta - 2 && meta > base ? ['Lo más larga que la puedo dejar es ' + m + ' minutos.'] : [];
    // Lo que la página guarda tal cual: los bloques y la capa de cambios, con las dosis nuevas.
    const cam = objeto(e.cambios), dosis = (r, x) => String(r).replace(/^(\s*)\d+/, '$1' + x.series), quedan = pri.filter(x => !x.sale);
    const bloques = e.bloques.map(b => b.t !== PRINCIPAL ? JSON.parse(JSON.stringify(b)) : Object.assign({}, b, {
      p: quedan.some(x => x.e) ? rangoTxt(quedan.filter(x => x.e).map(x => x.series)) + ' series · ' + rangoTxt(quedan.filter(x => x.e).map(x => x.e.descanso)) + ' s de descanso' : b.p,
      items: b.items.slice(0, quedan.length).map((it, i) => [it[0], cam[i + 1] || seriesDe(it[1]) === null ? it[1] : dosis(it[1], pri[i])])
    })), cambiosHoy = {};
    Object.keys(cam).forEach(k => { const x = pri[k - 1]; if (x && !x.sale) cambiosHoy[k] = Object.assign({}, cam[k], { r: seriesDe(cam[k].r) === null ? cam[k].r : dosis(cam[k].r, x) }); });
    const n = quedan.filter(x => !x.fuera).length, sal = pri.filter(x => x.sale && !x.fuera);
    return { ok: true, tipo: 'ia', antes, despues: { minutos: m, ejercicios: n, bloques, cambios: cambiosHoy }, cambios, faltan, texto: 'Tu rutina de hoy pasa de unos ' + base + ' a unos ' + m + ' minutos' + (sal.length ? ': sale' + (sal.length > 1 ? 'n ' : ' ') + yLista(sal.map(x => nomEj(pool, x.id))) : '') + '. Solo por hoy.', soloProfesional: false };
  }

  /* ---------- Reglas locales: lo que el dictado deforma ----------
     Clave fonética del español: dos palabras que suenan igual dan la misma clave. «rr» no se junta: «corre» no es «core». */
  function claveFonetica(w) {
    return sinTildes(w).replace(/[^a-z]/g, '').replace(/ch/g, '1').replace(/ph/g, 'f').replace(/ll$/, 'l').replace(/ll/g, 'y').replace(/qu(?=[ei])/g, 'k').replace(/q/g, 'k').replace(/c(?=[ei])/g, 's').replace(/c/g, 'k')
      .replace(/gu(?=[ei])/g, '2').replace(/g(?=[ei])/g, 'j').replace(/2/g, 'g').replace(/z/g, 's').replace(/v/g, 'b').replace(/w/g, 'u').replace(/h/g, '').replace(/n(?=[bp])/g, 'm').replace(/([^r])\1/g, '$1').replace(/1/g, 'ch');
  }
  const VOZ_IMPL = 'mancuerna mancuernas kettlebell kettlebells barra barras disco discos banda bandas banco bancos silla sillas polea poleas maquina maquinas trotadora caminadora bicicleta bicicletas eliptica escaladora escalon cajon cuerda cuerdas colchoneta colchonetas rodillo rueda pelota balon paralelas dominadas anillas elastico elasticos elastica elasticas implemento implementos'.split(' ');
  const VOZ_GRUPO = 'pecho hombro hombros espalda espaldas pierna piernas gluteo gluteos core brazo brazos cardio abdomen abdominal abdominales biceps triceps cuadriceps pantorrillas'.split(' ');
  const VOZ_ORD = 'primero primer primera segundo segunda tercero tercer tercera cuarto cuarta quinto quinta sexto septimo octavo ultimo ultima ultimos penultimo primeros'.split(' ');
  const VOZ_NUM = 'quince veinte veinticinco treinta cuarenta cincuenta sesenta setenta ochenta noventa minuto minutos hora horas'.split(' ');
  const VOZ_VERBO = 'cambia cambiame cambiar cambialo cambiala cambialos cambialas cambies reemplaza reemplazame reemplazar sustituye sustituir quita quitame saca sacame ejercicio ejercicios circuito rutina'.split(' ');
  // Palabras corrientes que se parecen a las de arriba: no se corrigen nunca.
  const PALABRA_COMUN = new Set('escalador escaladores corre correr cuerpo cuerpos blanco blanca blanda barata barato manda mando vaso cada para pera pero hecho hecha techo segundos primeras terreno cuento cuenta cuando cuanto cuanta cambio cambios gusta gusto resto puesto quieto quieta poquito cansado cansada pasado pesado pesada pesados espera espalda horario ahora minimo maximo intimo banquito rutinas pierdo pierde bravo abrazo trazo cerca tarea suelta vuelta vueltas prueba pruebas trotar escalar escala barrio borra carro cuadro centro sesenta cierre rodilla rodillas polera maquillaje pelotas balance quinta sexta cardiaco cardiaca lateral ejercita gemelos muslo'.split(' '));
  const ALIAS_VOZ = { estocada: 'zancada', estocadas: 'zancadas', desplante: 'zancada', desplantes: 'zancadas', lagartija: 'flexiones', lagartijas: 'flexiones', sinco: 'cinco', dies: 'diez', trenta: 'treinta', trinta: 'treinta', treita: 'treinta', vente: 'veinte', viente: 'veinte', veintes: 'veinte', benticinco: 'veinticinco', cuarentena: 'cuarenta', sincuenta: 'cincuenta', kb: 'kettlebell', kbs: 'kettlebell', dumbbell: 'mancuernas', dumbbells: 'mancuernas', dumbell: 'mancuernas', dumbells: 'mancuernas', mancuerda: 'mancuerna', mancuerdas: 'mancuernas', abs: 'abdominales', gomas: 'bandas', ligas: 'bandas', liga: 'banda', horita: 'hora', minutitos: 'minutos', minutito: 'minuto', tersero: 'tercero', sesto: 'sexto', setimo: 'septimo' };
  const VOZ_TODO = [...VOZ_IMPL, ...VOZ_GRUPO, ...VOZ_ORD, ...VOZ_NUM, ...VOZ_VERBO], VOZ_SET = new Set(VOZ_TODO), POR_CLAVE = {};
  VOZ_TODO.forEach(w => { const k = claveFonetica(w); if (!POR_CLAVE[k]) POR_CLAVE[k] = w; });
  const LARGAS = VOZ_TODO.filter(w => w.length >= 7).map(w => [w, claveFonetica(w)]);
  // Palabras que nunca se pegan con la vecina («si ya» no es «silla») ni se toman por un error.
  const CHICAS = new Set('a al ante asi aqui aca ahi ay bien cada como con cual cuando de del desde donde e el ella en entre era eres es esa ese eso esta estas este esto fue ha hay he hoy la las le les lo los mas me mi mis muy ni no nos o os otra otro para pero por porque pues que quien se sea ser si sin so solo son su sus tal tan te tengo ti todo tu un una uno unos va van vas ve ven vez voy y ya yo da das dan do re ten'.split(' '));
  // Todas las formas de kettlebell que se oyen: «ketel», «quetel», «quetelbel», «catelbel», «ketlebel», «quetel vel».
  const KETTLE_CORTA = /^k[ae]t[ei]l(?:s|es)?$|^ket[ei]?l(?:s|es)?$|^ketle$/, KETTLE_LARGA = /^[kg]u?[aeiou]t[aeiou]?[lr]?[aeou]?[bp][aeiou]l\w{0,2}$/;
  const esKettle = k => KETTLE_CORTA.test(k) || KETTLE_LARGA.test(k);
  function lejos(a, b, max) {   // distancia de edición con tope
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
    return prev[b.length];
  }
  const sorda = c => ({ g: 'k', j: 'k', b: 'p', d: 't' })[c] || c, OTRA_VOZ = { g: 'k', k: 'g', b: 'p', p: 'b', d: 't', t: 'd' };   // el dictado confunde la sorda con la sonora al empezar: «gambia», «panda»
  function parecida(k) {   // única palabra larga del vocabulario a 1 letra (2 si es muy larga)
    const max = k.length >= 9 ? 2 : 1, c = unicos(LARGAS.filter(([, x]) => sorda(x[0]) === sorda(k[0]) && lejos(k, x, max) <= max).map(([w]) => w));
    return c.length === 1 ? c[0] : c.length > 1 ? (c.filter(w => w.replace(/s$/, '') === c[0].replace(/s$/, '')).length === c.length ? (/s$/.test(k) ? c.find(w => /s$/.test(w)) : c[0]) : null) : null;
  }
  /* Texto en minúsculas y sin tildes, con implementos, grupos, ordinales y números bien escritos. Las comas y los puntos quedan como « , ». */
  function corregirDictado(texto) {
    const t = sinTildes(texto).replace(/\bt\.? ?r\.? ?x\b/g, 'trx').replace(/(\d)\s*[º°ª]/g, '$1').replace(/[,.;:!?¿¡\n]+(?!\d)/g, ' , ').replace(/[^a-z0-9, .]/g, ' ').replace(/\s+/g, ' ').trim();
    const ps = t.split(' ').filter(Boolean), out = [];
    for (let i = 0; i < ps.length; i++) {
      const w = ps[i]; if (!/^[a-z]+$/.test(w)) { out.push(w); continue; }
      const sig = [ps[i + 1], ps[i + 2]].map(x => /^[a-z]+$/.test(x || '') ? x : '');
      if (KETTLE_LARGA.test(claveFonetica(w + sig[0] + sig[1])) && sig[1] && !(VOZ_SET.has(w) && VOZ_SET.has(sig[1])) && !/^(?:de|que|para|por|el|la)$/.test(sig[1])) { out.push('kettlebell'); i += 2; continue; }
      if (sig[0] && w.length > 1 && KETTLE_LARGA.test(claveFonetica(w + sig[0]))) { out.push('kettlebell'); i++; continue; }
      if (ALIAS_VOZ[w]) { out.push(ALIAS_VOZ[w]); continue; }
      const k = claveFonetica(w);
      if (esKettle(k)) { out.push('kettlebell'); if (/^[bp][aeiou]l\w?$/.test(claveFonetica(sig[0]))) i++; continue; }
      if (/^pesas?$/.test(w) && /^rus[ao]s?$/.test(sig[0])) { out.push('kettlebell'); i++; continue; }
      if (VOZ_SET.has(w) || CHICAS.has(w)) { if (!(CHICAS.has(w) && w.length > 1 && sig[0] && sig[0].length <= 3 && !CHICAS.has(sig[0]) && POR_CLAVE[claveFonetica(w + sig[0])])) { out.push(w); continue; } }   // «van co», «si lla»: el segundo trozo no es palabra
      if (sig[0] && w.length > 1 && (!CHICAS.has(sig[0]) || /^(?:da|do)$/.test(sig[0]))) {   // dos palabras que juntas son una: «man cuernas», «van co»
        const kk = claveFonetica(w + sig[0]), j = POR_CLAVE[kk] || (ALIAS_VOZ[w + sig[0]]) || (kk.length >= 9 && !PALABRA_COMUN.has(sig[0]) && !VOZ_SET.has(sig[0]) && !PALABRA_COMUN.has(w) ? parecida(kk) : null);
        if (kk === 'ketel') { out.push('kettlebell'); i++; continue; }
        if (j && !VOZ_SET.has(w)) { out.push(j); i++; continue; }
      }
      if (PALABRA_COMUN.has(w) || CHICAS.has(w)) { out.push(w); continue; }
      if (POR_CLAVE[k]) { out.push(POR_CLAVE[k]); continue; }
      const v = k.length >= 5 && OTRA_VOZ[k[0]] ? POR_CLAVE[OTRA_VOZ[k[0]] + k.slice(1)] : null; if (v) { out.push(v); continue; }
      const p = k.length >= 7 ? parecida(k) : null; out.push(p || w);
    }
    return out.join(' ').replace(/\b((?:de|del|para)(?: el)?) (?:corre|cor|kor)\b(?! (?:mas|en|por|con)\b)/g, '$1 core').replace(/\bveinte? ?i? cinco\b|\bveinti cinco\b/g, 'veinticinco').replace(/\s+/g, ' ').trim();
  }

  /* ---------- Implementos dichos en un texto ya corregido ---------- */
  const IMPL_VOZ = [
    ['peso_corporal', /\bpeso (?:corporal|del cuerpo|de mi cuerpo|propio)\b|\b(?:el |mi |mi propio |puro |propio )cuerpo\b(?! completo)/g],
    ['barra_dominadas', /\bbarras? (?:de |para )?(?:hacer )?(?:las )?dominadas?\b/g], ['barra_olimpica', /\bbarras? olimpicas?\b|\brack\b|\bjaula\b|\blandmine\b/g],
    ['barras_plaza', /\bbarras? (?:de (?:la )?plaza|del parque|paralelas?|bajas?)\b|\bparalelas\b|\bcalistenia\b/g], ['barra_z', /\bbarras? (?:z|zeta|seta|ceta)\b|\bbarras? con discos\b/g],
    ['cuerdas_batalla', /\bcuerdas? (?:de batalla|navales?|de combate)\b|\bbattle ?ropes?\b/g], ['cuerda', /\bcuerdas?\b(?: (?:de|para) saltar)?/g],
    ['maquina_remo', /\bmaquinas? (?:de|para) rem(?:o|ar)\b|\bremoergometro\b/g], ['rueda_abdominal', /\bruedas? (?:abdominal(?:es)?|para abdominales)\b|\brodillos? abdominal(?:es)?\b|\brueda\b|\bab ?wheel\b/g], ['rodillo', /\bfoam ?roller\b|\brodillos?\b(?: de espuma)?/g],
    ['balon_medicinal', /\b(?:balon(?:es)?|pelotas?) medicinal(?:es)?\b|\bslam ?ball\b|\bwall ?ball\b/g], ['pelota_suiza', /\b(?:pelotas?|balon(?:es)?) (?:suiz[oa]s?|de (?:pilates|yoga|ejercicio))\b|\bfit ?ball\b/g],
    ['bicicleta_estatica', /\b(?:bicicletas?|bicis?)\b(?: estaticas?)?|\bspinning\b/g], ['trotadora', /\btrotadoras?\b|\bcaminadoras?\b|\bcintas? (?:de|para) (?:correr|trotar|caminar)\b/g], ['eliptica', /\b(?:maquinas? )?elipticas?\b/g], ['escaladora', /\bescaladoras?\b|\bstair ?master\b/g],
    ['maquinas', /\bmaquinas?\b(?: guiadas?)?/g], ['polea', /\bpoleas?\b/g], ['trx', /\btrx\b|\banillas?\b/g], ['escalon', /\bescalon(?:es)?\b|\bcajon(?:es)?\b|\bstep\b/g],
    ['banda', /\bbandas?\b(?: elasticas?)?|\belastic[oa]s?\b/g], ['banco', /\bbancos?\b(?: planos?)?|\bbanca\b/g], ['silla', /\bsillas?\b/g], ['mat', /\bmat\b|\bcolchonetas?\b/g], ['mancuernas', /\bmancuernas?\b|\bpesas sueltas\b/g], ['kettlebell', /\bkettlebells?\b/g],
    ['disco', /\bdiscos?\b(?: de (?:peso|pesas)| sueltos?)?/g], ['?barra', /\bbarras?\b/g], ['?pesas', /\bpesas?\b/g], ['?algo', /\b(?:implementos?|equipos?|equipamiento|aparatos?)\b/g]
  ];
  const BARRAS = ['barra_z', 'barra_olimpica', 'barra_dominadas', 'barras_plaza'];
  // Devuelve [{id, i, fin}] en orden. «?barra», «?pesas» y «?algo» son nombres genéricos: quien llama decide con el circuito o con lo confirmado.
  function implementosEn(t) {
    let x = String(t || ''); const out = [];
    IMPL_VOZ.forEach(([id, re]) => { x = x.replace(re, (m, ...a) => { const i = a.find(v => typeof v === 'number'); out.push({ id, i, fin: i + m.length }); return '#'.repeat(m.length); }); });
    return out.sort((a, b) => a.i - b.i);
  }
  const tapar = (t, xs) => { let s = t; xs.forEach(x => { s = s.slice(0, x.i) + ' '.repeat(x.fin - x.i) + s.slice(x.fin); }); return s; };
  // «La barra» a secas: la que use el circuito de hoy, y si no, la única confirmada. null = no se sabe cuál.
  function cualBarra(pool, h, conf, circuito) {
    const ix = porId(pool), a = circuito ? unicos(h.circuito.flatMap(id => ix[id] ? ix[id].implementos : []).filter(i => BARRAS.includes(i))) : [], b = (conf || []).filter(i => BARRAS.includes(i));
    return a.length === 1 ? a[0] : a.length > 1 ? null : b.length === 1 ? b[0] : null;
  }

  /* ---------- Cuáles: posiciones, nombres, implemento, grupo o todos ---------- */
  const NUM_PAL = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 }, NP = '(?:[1-9]|un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)';
  const nDe = w => /^\d+$/.test(w) ? +w : NUM_PAL[w];
  const ORD_RAIZ = [['antepenultim', -3], ['penultim', -2], ['ultim', -1], ['primer', 1], ['segund', 2], ['tercer', 3], ['cuart', 4], ['quint', 5], ['sext', 6], ['septim', 7], ['octav', 8], ['noven', 9], ['decim', 10]];
  const ORDINAL = '(?:(?:antepenultim|penultim|ultim|segund|cuart|quint|sext|septim|octav|noven|decim)[oa]|(?:primer|tercer)[oa]?)', NO_EJ = '(?! (?:de hora|serie|ronda|vuelta|vez|semana|dia|set|round|intento|repeticion|video|minuto|mitad|parte|hora|bloque|kilo))';
  const nOrd = (w, n) => { const x = ORD_RAIZ.find(o => w.startsWith(o[0])); return x ? (x[1] < 0 ? n + 1 + x[1] : x[1]) : null; };
  const SIN_VALOR = new Set('de con a la el una un en sin del y al por las los'.split(' '));
  const palabrasDe = nombre => sinTildes(nombre).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !SIN_VALOR.has(w));
  const singular = w => /ss$/.test(w) || w.length < 5 ? w : w.replace(/(?:([^aeiou])es|s|([^aeiou])e)$/, '$1$2');   // «puente» y «puentes» dan lo mismo
  // Primeras palabras que solas no dicen qué ejercicio es: necesitan la segunda.
  const CABEZA_VAGA = new Set('peso paso step golpe golpes ritmo giro avance cuesta llevar levantarse empuje torsion inclinacion extension salto saltar subida subidas bajada cruce cierre pase patada pica rodillas talones intervalos ondas circulos separacion rotacion elevacion elevaciones levantamiento lanzamiento recogida cargada paseo maquina abdominal triceps caminata face hip pull flexion azote retraccion hiperextension'.split(' ').map(singular));
  const PALABRA_VAGA = new Set('pecho hombro hombros espalda baja alta pierna piernas rodilla rodillas cadera gluteo gluteos biceps triceps cuadriceps femoral brazo brazos mano manos pie pies talones codos lado lados cuello peso barra mancuerna mancuernas kettlebell banda banco silla polea maquina disco pared suelo cuerda trx mundo mejor atras hacia frente alto bajo una abdominal medicinal balon pelota suiza rueda estatica continuo z hombros muerto lateral cardio tronco'.split(' ').map(singular));
  // En el destino basta la primera palabra («por flexiones», «por saltos»), salvo las que solas no nombran un ejercicio.
  const DESTINO_VAGO = new Set('peso paso ritmo llevar maquina pase cuesta pull face golpe golpes levantarse triceps circulos talones rodillas step'.split(' ').map(singular));
  const FICHAS = new WeakMap();
  function fichasNombre(pool) { let f = FICHAS.get(pool); if (!f) { f = pool.EJERCICIOS.map(e => ({ id: e.id, bloque: e.bloque, ws: palabrasDe(e.nombre).map(singular) })); FICHAS.set(pool, f); } return f; }

  /* Ejercicios nombrados en un texto. ids: contra cuáles se busca primero (el circuito de hoy); lo que no esté ahí se busca en el pool.
     Devuelve [{i, fin, ids: [candidatos], hoy: bool}]. Más de un candidato = ambiguo. */
  function nombresEn(pool, t, ids, destino) {   // destino: lo de hoy no tiene prioridad
    const F = fichasNombre(pool), VAGAS = destino ? DESTINO_VAGO : CABEZA_VAGA, deHoy = F.filter(f => ids.includes(f.id)), out = [], toks = []; const re = /[a-z0-9]+/g; let m; while ((m = re.exec(t))) toks.push({ w: singular(m[0]), i: m.index, fin: m.index + m[0].length, crudo: m[0] });
    const sigue = k => { const xs = []; for (let j = k + 1; j < toks.length && xs.length < 5 && !/,/.test(t.slice(toks[k].i, toks[j].i)); j++) { if (/^(?:por|para|y|o|que|porque|quiero|dame|pon|ponme)$/.test(toks[j].crudo)) break; if (!SIN_VALOR.has(toks[j].crudo)) xs.push(j); } return xs; };
    const calza = (c, k) => {   // de los que empiezan con esta palabra, los que mejor siguen el resto de lo dicho
      let quedan = c, fin = k, dichas = 0; for (const j of sigue(k)) { const q = quedan.filter(f => f.ws.slice(1).includes(toks[j].w)); if (!q.length) break; quedan = q; fin = j; dichas++; } return { quedan, fin, dichas };
    };
    for (let k = 0; k < toks.length; k++) {
      const w = toks[k].w; if (w.length < 4 && !/^(?:hip)$/.test(w)) continue;
      const ch = destino ? [] : deHoy.filter(f => f.ws[0] === w), cp = F.filter(f => f.ws[0] === w), vaga = VAGAS.has(w); let r = null, esHoy = false;
      if (cp.length) {
        const a = ch.length ? calza(ch, k) : null, b = calza(cp, k);
        if (a && !(vaga && !a.dichas && !(a.quedan[0].ws.length === 1)) && !(b.dichas > a.dichas && !b.quedan.some(f => ids.includes(f.id)))) { r = a; esHoy = true; }
        else if (!(vaga && !b.dichas)) r = b;
      }
      if (!r && !PALABRA_VAGA.has(w) && !cp.length) { const u = deHoy.filter(f => f.ws.includes(w)); if (u.length === 1) { r = { quedan: u, fin: calza(u, k).fin }; esHoy = true; } }   // «el rumano», «la goblet»
      if (!r) continue;
      if (out.length && esHoy && out[out.length - 1].hoy && out[out.length - 1].ids.join() === r.quedan.map(f => f.id).join() && !/ y | , /.test(t.slice(out[out.length - 1].fin, toks[k].i))) { out[out.length - 1].fin = toks[r.fin].fin; k = r.fin; continue; }
      out.push({ i: toks[k].i, fin: toks[r.fin].fin, ids: r.quedan.map(f => f.id), hoy: esHoy, dichas: r.dichas || 0 }); k = r.fin;
    }
    return out;
  }
  // Lugares del circuito dichos por número. Devuelve {pos, fuera, duda, resto}.
  function lugaresEn(t0, n) {
    const pos = [], fuera = [], pon = x => { if (x >= 1 && x <= n) { if (!pos.includes(x)) pos.push(x); } else if (!fuera.includes(x)) fuera.push(x); }; let duda = '', opciones = [], t = ' ' + t0 + ' ';
    if (/\b(?:del|desde el|al) final\b|\b(?:de|desde|para) atras\b|\bcontando\b/.test(t) && r('\\b' + ORDINAL + '\\b').test(t)) duda = 'nombre';   // «el primero del final»
    const usa = (re, f) => { t = t.replace(r(re, 'g'), (...a) => { const v = f(...a); return v === false ? a[0] : ' _ '; }); };
    usa('\\b(?:los |las )?(' + NP + ') (primer|ultim)[oa]s\\b', (m, a, b) => { for (let i = 1; i <= nDe(a); i++) pon(b === 'primer' ? i : n + 1 - i); });
    usa('\\b(?:los |las )?(primer|ultim)[oa]s (' + NP + ')\\b', (m, b, a) => { for (let i = 1; i <= nDe(a); i++) pon(b === 'primer' ? i : n + 1 - i); });
    usa('\\b(?:los|las) (?:primer|ultim)[oa]s\\b', () => { duda = 'cantidad'; });
    const LUG = '(?:ejercicio |numero )?(' + ORDINAL + '|' + NP + ')';
    usa('\\b(?:del|desde el) ' + LUG + ' (?:al|hasta el) ' + LUG + '\\b', (m, a, b) => { const x = nOrd(a, n) || nDe(a), y = nOrd(b, n) || nDe(b); if (!(x < y)) return false; for (let i = x; i <= y; i++) pon(i); });
    usa('\\b(?:el |al |del )?(?:ejercicio )?(?:de(?:l)? |de (?:al|en) |en |de el )?(?:medio|centro)\\b', () => { if (n % 2) pon((n + 1) / 2); else { duda = 'medio'; opciones = [n / 2, n / 2 + 1]; } });
    usa('\\b(?:(?:el|la|al|del) )?(?:ejercicio |numero )?(' + ORDINAL + ')\\b' + NO_EJ + '(?: ejercicio\\b)?', (m, a) => { pon(nOrd(a, n)); });
    const UNI = '(?! ?(?:min|kg|kilo|hora|serie|ronda|rep|seg|vece|vuelta|ejercicio|primero|ultimo|de |del |por ciento|dia))';
    usa('\\b(?:los |las |ejercicios |numeros |el |ejercicio |numero |_ (?:y |, )?)+(' + NP + '(?:(?: ,)? y (?:el )?| , (?:y )?(?:el )?| )' + NP + '(?:(?:(?: ,)? y (?:el )?| , (?:y )?(?:el )?)' + NP + ')*)\\b' + UNI, (m, a) => { const xs = a.split(/ , y | y | , | /).filter(x => x && x !== 'el'); if (/^[a-z]+ [a-z]+$/.test(a)) return false; xs.forEach(x => pon(nDe(x))); });
    usa('\\b([1-9])((?: ,)? y | , )([1-9])\\b' + UNI, (m, a, s, b) => { pon(+a); pon(+b); });
    usa('(?:\\b(?:el|al|del) (?:ejercicio |numero )?|\\bejercicio (?:numero )?|\\bnumero |_ (?:, )?y (?:el )?|_ , (?:el )?)(' + NP.replace('un|uno|una', 'uno') + ')\\b' + UNI, (m, a) => { pon(nDe(a)); });
    return { pos: pos.sort((a, b) => a - b), fuera, duda, opciones, resto: t.replace(/_/g, ' ').replace(/\s+/g, ' ').trim() };
  }
  const RELLENO_C = r('\\b(?:' + 'ejercicios?|circuito|de|del|la|el|los|las|lo|le|un|una|uno|unos|unas|algun[oa]?s?|que|con|por|favor|porfa|hoy|ahora|ya|me|mi|mis|ese|esa|eso|esos|esas|este|esta|esto|estos|estas|otr[oa]s?|cosa|y|e|tambien|ahi|aca|aqui|al|a|en|numero|usan?|use|usen|ocup\\w*|llev\\w*|necesit\\w*|trabaj\\w*|son|sean?|es|todo|toda|todos|todas|completo|completa|enter[oa]|tiene|tienen|rutina|actual|iarnold|oye|bueno|entonces|mejor|cual|cuales|sea|dos|tres|cuatro|cinco|solo|nomas|si|gracias|quiero|quisiera|para' + ')\\b', 'g');
  // El objeto no es un ejercicio: su peso, sus repeticiones, la música… El motor no cambia eso.
  const OBJETO_AJENO = /^(?:(?:el|la|los|las|mi|un|una|le|lo) )*(?:peso(?! (?:muerto|corporal|del cuerpo))|pesos|carga|kilos|kilaje|repeticion(?:es)?|reps?|series?|rondas?|vueltas?|descansos?|pausas?|tiempo|orden|videos?|musica|cancion|nombre|color|voz|tono|idioma|hora|lugar|dia|perfil|foto|temporizador|cronometro|pantalla|letra|tema|intensidad|ritmo|velocidad|dosis|evaluacion|plan|semana|meta|objetivo)\b/;

  // Une varias referencias en una. Guarda el implemento, el grupo o el nombre que además calza con algo fuera del circuito, para avisarlo.
  function juntar(pool, h, cs) {
    const ps = unicos(cs.flatMap(c => resolverCuales(pool, h, c))).sort((a, b) => a - b), con = k => (cs.find(c => c[k] && fueraDelCircuito(pool, h, { [k]: c[k] }).length) || {})[k] || '', x = { implemento: con('implemento'), grupo: con('grupo'), ausente: con('ausente') };
    if (ps.length) return cs.some(c => c.modo === 'todos') ? { modo: 'todos' } : Object.assign({ modo: 'posiciones', posiciones: ps }, x);
    return x.ausente ? { modo: 'ninguno', ausente: x.ausente } : x.implemento ? { modo: 'implemento', implemento: x.implemento } : { modo: 'grupo', grupo: x.grupo };
  }

  /* Qué ejercicios de hoy nombra un texto. previo = {pos, implemento}: lo que nombró una frase anterior («no tengo la barra, cambia los que la usan»).
     Devuelve {cuales, hay, resto} con la forma de orden.cuales, o {ajeno: true} si habla de otra cosa. */
  // V18-3d: «el segundo no el tercero», «el segundo perdón el tercero», «el segundo o el tercero»: ¿se corrige, descarta o duda? Los dos no los pidió.
  const CORRIGE = r('^(.*?\\S)((?: ,)? (?:(?:y|ah|ay|uy|pero|mejor) )*(?:no|o|u|nunca|jamas|perdon\\w*|disculpa|en realidad|que diga|me confundi|digo|miento|mentira|sino|mejor|mas bien|quise decir|quiero decir|me equivoque|corrijo|espera)(?: (?:,|ah|no|ni|o|sea|perdon\\w*|digo|mejor|dicho|mas bien|era|es|quise decir|quiero decir|me equivoque|a|tambien|solo))*)( (?:(?:el|la|los|las|al|del|de|ese|esa|ejercicio|numero|' + ORDINAL + '|' + NP + ') |[a-z]{4,} ).*)$');
  const LUGAR_C = r('\\b(?:el|la|al|del) (?:ejercicio |numero )?(?:' + ORDINAL + '|' + NP + ')\\b', 'g');
  const EN_VEZ = /^(.*?\S) en (?:vez|lugar|cambio) (?:de )?(del .*|de .*|el .*|la .*|los .*|las .*)$/;
  // Devuelve null si no hay nada de eso.
  function corregidos(pool, h, t0, conf, previo) {
    const lee = x => leerCuales(pool, h, x, conf, previo), ps = q => q.hay ? unicos(resolverCuales(pool, h, q.cuales).concat(q.cuales.opciones)).sort((a, b) => a - b) : [];
    const solo = (x, resto) => ({ cuales: Object.assign(ordenVacia().cuales, x), hay: true, varios: false, resto });
    const v = EN_VEZ.exec(t0.trim());   // «el tercero en vez del segundo»: queda el tercero
    if (v) { const a = lee(v[1]), b = lee(v[2].replace(/^del /, 'el ').replace(/^de /, '')), pa = ps(a), pb = ps(b), q = pa.filter(p => !pb.includes(p)); if (!a.cuales.duda && !b.cuales.duda && pb.length && q.length) return solo({ modo: 'posiciones', posiciones: q }, a.resto + ' ' + b.resto); }
    const i = /^no ((?:el|la|los|las) .*)$/.exec(t0.trim().replace(/^en (?:vez|lugar|cambio) de(l?) /, (x, l) => l ? 'no el ' : 'no '));   // «no el segundo el tercero»
    if (i) { const q = lee(i[1]), xs = ps(q); if (xs.length > 1 && q.cuales.modo === 'posiciones') return solo({ modo: 'ninguno', duda: 'nombre', opciones: xs }, q.resto); }
    const s1 = ' ' + t0.trim() + ' ', m = CORRIGE.exec(s1);
    if (!m || / que$/.test(m[1])) {   // dos lugares con otras palabras entre medio y sin «y» ni coma: tampoco se da por hecho que son los dos
      const xs = [...s1.matchAll(LUGAR_C)], u = xs[xs.length - 1], w = xs[xs.length - 2]; if (!w) return null;
      const medio = s1.slice(w.index + w[0].length, u.index).trim(); if (!medio || /(?:^|[ ,])(?:y|e|ni|,|tambien|ademas|despues|luego|mas|con|hasta|ejercicio|al?|numero|puedes)$/.test(medio) || /\bdel\b/.test(w[0])) return null;
      const q = lugaresEn(s1, h.circuito.length); return q.pos.length > 1 && !q.duda && !q.fuera.length ? solo({ modo: 'ninguno', duda: 'nombre', opciones: q.pos }, q.resto) : null;
    }
    const a = lee(m[1]), b = lee(m[3]), pa = ps(a), pb = ps(b); if (!pa.length || !pb.length || !(b.cuales.modo === 'posiciones' || b.cuales.duda || /^ (?:el|la|los|las|al|del) /.test(m[3]))) return null;
    const xs = unicos(pa.concat(pb)).sort((x, y) => x - y); return xs.length > pa.length || a.cuales.duda || /\b(?:no|ni)\b/.test(m[2]) ? solo({ modo: 'ninguno', duda: 'nombre', opciones: xs }, a.resto + ' ' + b.resto) : null;
  }
  function leerCuales(pool, hoy, texto, conf, previo) {
    const h = hoySano(hoy), n = h.circuito.length, c = Object.assign(ordenVacia().cuales), pv = previo || {}; let t0 = ' ' + String(texto || '').replace(/\s+/g, ' ').trim() + ' ';
    const da = (x, resto, varios) => ({ cuales: Object.assign(c, x), hay: true, varios: !!varios, resto: (resto || '').replace(/\s+/g, ' ').trim() });   // varios: nombró más de uno fuera del circuito y la orden solo guarda uno
    const todoDicho = /\b(?:todos?|todas?|complet[oa]|enter[oa])\b/.test(t0);
    // «todo menos la plancha»
    const ex = /\b(?:menos|salvo|excepto)\b(.*)$/.exec(t0);
    if (ex && !/\bmenos (?:pesad|dific|exig|intens|dur|car)/.test(t0)) {
      const q = leerCuales(pool, h, ex[1], conf), a = leerCuales(pool, h, t0.slice(0, ex.index), conf);
      if (q.hay && a.hay) { const no = resolverCuales(pool, h, q.cuales), si = resolverCuales(pool, h, a.cuales).filter(x => !no.includes(x)); if (no.length && si.length) return da({ modo: 'posiciones', posiciones: si }); }
      return da({ modo: 'ninguno', duda: 'nombre' });
    }
    const cr = corregidos(pool, h, t0, conf, pv); if (cr) return cr;
    // Referencias mezcladas («el de kettlebell y el de la plancha»): cada una por su cuenta, y se juntan. Si una no se entiende, se pregunta.
    const refs = t0.trim().split(/(?: ,)?(?: y| ,| e)(?: tambien)? (?=(?:el|la|los|las|al|todos|todas|esos|esas) )/).filter(x => x.trim());
    if (refs.length > 1) {
      const rs = refs.map(x => leerCuales(pool, h, x, conf, pv)), sirve = q => q.hay && !q.cuales.duda && (!q.cuales.ausente || h.todos.includes(q.cuales.ausente)) && (resolverCuales(pool, h, q.cuales).length > 0 || fueraDelCircuito(pool, h, q.cuales).length > 0), ps = unicos(rs.filter(sirve).flatMap(q => resolverCuales(pool, h, q.cuales))).sort((a, b) => a - b);
      if (rs.every(sirve)) return da(juntar(pool, h, rs.map(q => q.cuales)), rs.map(q => q.resto).join(' '), unicos(rs.map(q => q.cuales.ausente).filter(Boolean)).length > 1 || rs.some(q => q.varios));
      const l0 = lugaresEn(t0, n), n0 = nombresEn(pool, l0.resto, h.circuito), limpio0 = !tapar(l0.resto, n0).replace(RELLENO_C, ' ').replace(/[ ,]+/g, '');
      if (ps.length && !(limpio0 && l0.pos.length && !l0.fuera.length && !l0.duda && n0.every(x => x.hoy && x.ids.length === 1))) return da({ modo: 'ninguno', duda: 'nombre', opciones: ps }, '', ps.length > 1);
    }
    t0 = t0.replace(/\b(con|de|usan?|usen?|llev[ae]n?|tengan?) (?:algo de |algun )?peso\b(?! (?:muerto|corporal|del|de mi|propio))/g, '$1 pesas');
    if (OBJETO_AJENO.test(t0.trim())) return { ajeno: true, cuales: c, hay: false, resto: t0.trim() };
    const l = lugaresEn(t0, n), ns = nombresEn(pool, l.resto, h.circuito); let resto = tapar(l.resto, ns);
    const dudosos = ns.filter(x => x.hoy && x.ids.length > 1), ausentes = ns.filter(x => !x.hoy);
    const cuenta = r('\\b(?:los|las|estos|esos) (' + NP + ')\\b').exec(resto), nDicho = cuenta ? nDe(cuenta[1]) : /\b(?:el|la) (?:ejercicio )?(?:de|con|que)\b|\b(?:un|uno|una) (?:ejercicio (?:de|con|que)|de (?:los|las))\b/.test(resto) && !todoDicho && !/\b(?:los|las) (?:ejercicios|de|con|que)\b/.test(resto.replace(/\bde (?:los|las)\b/g, ' ')) ? 1 : 0;
    const deEstos = (ps, x, rs) => nDicho && ps.length !== nDicho && ps.length ? da({ modo: 'ninguno', duda: 'cantidad', opciones: ps }, rs) : da(x, rs);   // dijo «los dos» y son tres: se pregunta
    if (l.duda) return da({ modo: 'ninguno', duda: l.duda, opciones: l.opciones }, resto);
    if (l.fuera.length) return da({ modo: 'ninguno', duda: 'rango' }, resto);
    if (dudosos.length) return da({ modo: 'ninguno', duda: 'nombre', opciones: unicos(dudosos.flatMap(x => x.ids.map(id => h.circuito.indexOf(id) + 1))).sort((a, b) => a - b) }, resto);
    const pos = unicos(l.pos.concat(ns.filter(x => x.hoy).map(x => h.circuito.indexOf(x.ids[0]) + 1))).sort((a, b) => a - b);
    if (ausentes.length) return pos.length ? da(ausentes.every(x => x.ids.some(id => h.todos.includes(id))) ? { modo: 'posiciones', posiciones: pos, ausente: ausentes[0].ids.find(id => h.todos.includes(id)) } : { modo: 'ninguno', duda: 'nombre', opciones: pos }, resto, ausentes.length > 1) : da({ modo: 'ninguno', ausente: ausentes[0].ids.find(id => h.todos.includes(id)) || ausentes[0].ids[0] }, resto, ausentes.length > 1);
    if (pos.length) return da({ modo: 'posiciones', posiciones: pos }, resto);
    // «el circuito sin implementos», «todo con kettlebell»: lo que sigue es el destino, no cuáles.
    const cir = /\bcircuito\b|\btodo(?= (?:con|sin|a|al) )/.exec(resto);
    if (cir) return da({ modo: 'todos' }, resto.slice(cir.index + cir[0].length));
    const sinNada = /\b(?:que|los|las) (?:(?:sean?|son|van?|vayan?) )?(?:sin|no (?:us|necesit|llev|ocup|tien|teng)\w*)(?: ningun)? (?:implementos?|equipos?|pesas?|peso|nada)\b/.exec(resto);   // «los que no usan nada»
    if (sinNada) return da({ modo: 'implemento', implemento: 'peso_corporal' }, resto.replace(sinNada[0], ' '));
    const im = implementosEn(resto).map(x => Object.assign(x, { neg: /\b(?:sin|no \w+)(?: \w+)? $/.test(resto.slice(0, x.i)) })), si = im.filter(x => !x.neg);
    if (im.length && !si.length && /\bque\b/.test(resto)) return da({ modo: 'ninguno', duda: 'nombre' }, tapar(resto, im));   // «los que no usan barra»: la orden no lo sabe decir
    if (si.length) {
      const quita = tapar(resto, im), ids = si.map(x => x.id === '?barra' ? cualBarra(pool, h, conf, true) : x.id), g = si.some(x => x.id === '?algo') ? h.circuito.map((id, i) => usaImpl(porId(pool)[id] || { implementos: [] }, 'peso_corporal') ? 0 : i + 1).filter(Boolean) : si.some(x => x.id === '?pesas') ? resolverCuales(pool, h, { modo: 'todos' }).filter(p => ((porId(pool)[h.circuito[p - 1]] || {}).implementos || []).some(i => PESAN.includes(i))) : null;
      if (g) return g.length ? deEstos(g, { modo: 'posiciones', posiciones: g }, quita) : da({ modo: 'ninguno' }, quita);
      if (ids.includes(null)) { const bs = h.circuito.map((id, i) => ((porId(pool)[id] || {}).implementos || []).some(y => BARRAS.includes(y)) ? i + 1 : 0).filter(Boolean); return da({ modo: 'ninguno', duda: 'nombre', opciones: bs }, quita); }
      if (unicos(ids).length > 1) { const ps = unicos(ids.flatMap(i => resolverCuales(pool, h, { modo: 'implemento', implemento: i }))).sort((a, b) => a - b); return ps.length ? deEstos(ps, juntar(pool, h, unicos(ids).map(i => ({ modo: 'implemento', implemento: i }))), quita) : da({ modo: 'implemento', implemento: ids[0] }, quita); }
      return deEstos(resolverCuales(pool, h, { modo: 'implemento', implemento: ids[0] }), { modo: 'implemento', implemento: ids[0] }, quita);
    }
    const fs = intencionLocal(resto).foco.filter(f => f !== 'cuerpo_completo');
    if (fs.length && !im.length) {
      const quita = resto.replace(r('\\b' + GRUPO + '\\b', 'g'), ' '), ps = unicos(fs.flatMap(f => resolverCuales(pool, h, { modo: 'grupo', grupo: f }))).sort((a, b) => a - b);
      if (fs.length === 1) return deEstos(ps, { modo: 'grupo', grupo: fs[0] }, quita);
      return ps.length ? deEstos(ps, juntar(pool, h, fs.map(f => ({ modo: 'grupo', grupo: f }))), quita) : da({ modo: 'grupo', grupo: fs[0] }, quita);
    }
    if (/\b(?:los|las|lo) demas\b|\bel resto\b|\b(?:los|las) otr[oa]s\b/.test(resto)) return pv.pos && pv.pos.length && pv.pos.length < n ? da({ modo: 'posiciones', posiciones: h.circuito.map((_, i) => i + 1).filter(x => !pv.pos.includes(x)) }) : da({ modo: 'ninguno' });
    if (/\b(?:lo|los|las|todo|todos|todas|esos|esas|el|ese)\b.*\b(?:que )?(?:la|lo|las|los)? ?(?:us[ae]n?|ocup[ae]n?|necesit[ae]n?|llev[ae]n?)\b|^ ?(?:es[oa]s|est[oa]s)(?: ejercicios)? ?$/.test(resto.trim()) && pv.implemento) return da({ modo: 'implemento', implemento: pv.implemento });
    if (/\b(?:ejercicios|todos?|todas?)\b/.test(resto) && todoDicho || /\blos ejercicios\b/.test(resto) && !cuenta) { const q = resto.replace(/\b(?:todos?|todas?|los|las|ejercicios|de hoy)\b/g, ' '); if (!q.replace(RELLENO_C, ' ').replace(/[ ,]+/g, '') || im.length || /\b(?:mas|menos|parecid|sin|con)\b/.test(q)) return da({ modo: 'todos' }, q); }
    if (cuenta && nDe(cuenta[1]) === n && !cuenta.input.replace(cuenta[0], ' ').replace(RELLENO_C, ' ').replace(/[ ,]+/g, '')) return da({ modo: 'todos' });
    const nada = !resto.replace(RELLENO_C, ' ').replace(/[ ,]+/g, '');
    return { cuales: c, hay: false, vacio: nada, resto: resto.replace(/\s+/g, ' ').trim() };
  }

  /* ---------- Por qué cambiarlo ---------- */
  const FACIL = /\bmas (?:facil|suave|livian|liger|simple|sencill|llevader|bland|corto|relajad)\w*|\bmenos (?:pesad|dificil|exigente|intens|dur|complicad|cansador)\w*|\b(?:algo|uno|una|otro|otra) (?:facil|suave|livian|liger|simple|sencill)\w*|\bno (?:tan|muy) (?:dificil|pesad|exigente|dur|intens|cansador)\w*|\bque (?:me )?cueste menos\b|\b(?:muy|bien|super) (?:facil|suave)\w*|^ ?(?:facil|suave)(?:es|cito|cita|s)? ?$/;
  const DIFICIL = /\bmas (?:dificil|pesad|exigente|dur|intens|fuerte|desafiante|avanzad|complej|complicad|potente|bravo)\w*|\bmenos (?:facil|suave|livian)\w*|\b(?:algo|uno|una|otro|otra) (?:dificil|exigente|pesad|dur|desafiante)\w*|\bno (?:tan|muy) (?:facil|suave|livian)\w*|\bque (?:me )?cueste mas\b|^ ?(?:dificil|exigente)(?:es)? ?$/;
  const PARECIDO = /\b(?:parecid|similar|semejante|equivalente)\w*|\bdel mismo (?:tipo|estilo|grupo)\b|\b(?:que trabajen? )?lo mismo\b|\bmism[oa]s? musculos?\b/;
  const DA_LO_MISMO = /\botr[oa]s?\b|\b(?:distint|diferent)\w*|\bcualquier\w*|\bcosa\b|\b(?:lo|el|la) que (?:sea|quieras|tengas|tu)\b|\b(?:elige|escoge|decide)(?: tu)?\b|\btu (?:elige|decide|sabes|ves)\b|\bda lo mismo\b|\bme da igual\b|\bnuev[oa]s?\b/;
  const HUECO = r('\\b(?:un|una|uno|unos|unas|algo|algun[oa]?s?|de|del|con|sin|el|la|los|las|que|sea|sean|mas|menos|ejercicios?|y|e|o|para|en|al|a|no|me|se|use|usen|trabajen?|puro|pura|solo|por|favor|porfa|hoy|ahora|mejor|cosas?|otr[oa]s?|tipo)\\b', 'g');
  const ZONA_HOMBRO = /\b(?:que )?(?:no|sin) (?:me )?(?:carg|us|toqu|toc|trabaj|involucr|molest|exij|exig|ocup)\w*(?: (?:el|los|mi|mis))? hombros?\b/g;
  /* Lee el destino. Devuelve {por, zonas, hay, cortado, otroLugar}. hay: dijo algo concreto; cortado: quedó a medias o no se entiende. */
  /* Lo negado como destino: «que no sea de piernas», «nada de barra», «no quiero flexiones». Entre la negación y lo negado solo caben palabras livianas:
     «no me gusta la plancha» y «no tengo barra» son otra cosa. Devuelve {t: el texto sin eso, ex, hay, duda}. */
  const LIVIANA = '(?:quiero|quisiera|queria|prefiero|me|des|pongas?|sean?|vayan?|us(?:ar|es?|en|emos)|ocup(?:ar|es?|en)|teng(?:a|an|as)|lleven?|trabaj(?:ar|es?|en)|ejercit(?:ar|es?|en)|hacer|hagas?|inclu(?:ya|yan|yas|ir)|ejercicios?|por|con|de|a|al|en|para|el|la|los|las|mi|mis|un|una|uno|unos|unas|otr[oa]s?|algo|nada|mas|cosas?|hoy|ningun[oa]?|gustan?|tincan?|puedo)';
  const NIEGA_DEST = r('\\b(?:no|ni|nada de|sin|tampoco|menos|excepto|salvo|evit\\w+|(?:en (?:vez|lugar)|(?:en|a) cambio) del?|antes (?:que|de)|mas (?:bien )?que)(?: ' + LIVIANA + ')* $'), SIGUE_NEG = r('^ (?:ni(?: ' + LIVIANA + ')*|[yo](?: (?:de|el|la|los|las|sin))*) $');
  function separaNegado(pool, h, conf, texto, sinImpl) {   // sinImpl: los implementos los ve quien llama
    const t = ' ' + String(texto || '').replace(/\s+/g, ' ').trim() + ' ', ex = { grupos: [], implementos: [], ejercicios: [] }, im = implementosEn(t), ns = nombresEn(pool, tapar(t, im), h.circuito, true).filter(x => x.dichas || !/^abdominal/.test(t.slice(x.i))), g = tapar(tapar(t, im), ns), re = r('\\b' + GRUPO + '\\b', 'g'), xs = [...im.map(x => ({ i: x.i, fin: x.fin, im: x.id })), ...ns.map(x => ({ i: x.i, fin: x.fin, ej: x }))]; let m;
    while ((m = re.exec(g))) xs.push({ i: m.index, fin: m.index + m[0].length, g: m[0] });
    xs.sort((a, b) => a.i - b.i); let out = t, previo = null, hay = false, duda = false, nada = false;
    xs.forEach(x => {
      const n = NIEGA_DEST.exec(t.slice(0, x.i)), sigue = previo && SIGUE_NEG.test(t.slice(previo.fin, x.i)); if (!n && !sigue) { previo = null; return; }
      if ((x.im && sinImpl) || (x.ej && n && /\b(?:gustan?|tincan?|puedo)\b/.test(n[0]))) { previo = null; return; }   // «no me gusta la plancha» dice cuál sale
      const desde = n ? n.index : previo.fin; previo = x; hay = true;
      // «por piernas no por espalda»: ¿excluye espalda o se corrige? No se adivina.
      if (n && /^no (?:por|de|a|uno|una)\b/.test(n[0]) && desde > 1 && !/\b(?:que|pero|y|solo|eso|mientras) $/.test(t.slice(0, desde)) && xs.some(y => y.fin <= desde)) duda = true;
      if (x.g) ex.grupos.push(...intencionLocal(' ' + x.g + ' ').foco.filter(f => f !== 'cuerpo_completo'));
      else if (x.ej) { const d1 = t.slice(x.i, x.fin).split(/\s+/).map(singular), justo = x.ej.dichas && x.ej.ids.find(id => palabrasDe(porId(pool)[id].nombre).every(w => d1.includes(singular(w)))); ex.ejercicios.push(...(justo ? [justo] : x.ej.ids)); }
      else if (x.im === '?barra') ex.implementos.push(cualBarra(pool, h, conf, true) || cualBarra(pool, h, conf, false) || 'barra_z');
      else if (x.im[0] === '?') nada = true; else ex.implementos.push(x.im);
      out = out.slice(0, desde) + ' '.repeat(x.fin - desde) + out.slice(x.fin);
    });
    if (/\bno (?:(?:quiero|puedo) )?(?:usar|ocupar|uses|ocupes) (?:nada|ningun implemento)\b/.test(t)) hay = nada = true;
    Object.keys(ex).forEach(k => { ex[k] = unicos(ex[k]); });
    return { t: hay ? out.replace(/\bsino\b/g, ' ').replace(/\s+/g, ' ') : t, ex, hay, duda, nada };
  }
  const NADA_EXCLUIDO = () => ({ grupos: [], implementos: [], ejercicios: [] });
  const juntaEx = (a, b) => ({ grupos: unicos(a.grupos.concat(b.grupos)), implementos: unicos(a.implementos.concat(b.implementos)), ejercicios: unicos(a.ejercicios.concat(b.ejercicios)) });
  // Suma lo excluido a un destino. Si chocan, o si solo dijo qué grupo no quiere, no hay destino: se pregunta.
  function conExclusion(pool, por, ex, nada) {
    const p = Object.assign(ordenVacia().por, por), ix = porId(pool), x = p.excluye = juntaEx(p.excluye, ex); if (!hayExcluido(x) && !nada) return p;
    const n0 = p.grupos.length, corta = () => Object.assign(p, { grupos: [], con_implemento: '', sin_implemento: '', criterio: '', ejercicio: '', cortado: true }, p.musculos ? { musculos: [] } : {});
    p.grupos = p.grupos.filter(g => !x.grupos.includes(g)); p.opciones = p.opciones.filter(id => !excluido(ix[id], x));
    if ((n0 && !p.grupos.length && !conM(p)) || (p.con_implemento && x.implementos.includes(p.con_implemento)) || (p.ejercicio && excluido(ix[p.ejercicio], x))) return corta();
    if (p.cortado) return p;
    if (nada && !p.con_implemento && !p.ejercicio) p.con_implemento = 'peso_corporal';
    if (!p.sin_implemento && !p.con_implemento && !p.ejercicio) p.sin_implemento = x.implementos.find(i => i !== 'peso_corporal') || '';
    if (!p.grupos.length && !conM(p) && !p.con_implemento && !p.ejercicio && !/^mas_/.test(p.criterio) && (x.grupos.length || (x.ejercicios.length && !p.criterio) || (x.implementos.length && !p.sin_implemento))) return corta();
    return p;
  }

  function leerPor(pool, perfil, conf, hoy, texto) {
    const h = hoySano(hoy), ix = porId(pool), p = ordenVacia().por, zonas = [];
    let t = ' ' + String(texto || '').replace(/\bpor favor\b|\bporfa(?:vor)?\b|\bpor hoy\b|\bpor ahora\b|\bgracias\b/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    t = t.replace(ZONA_HOMBRO, () => { zonas.push('hombro'); return ' '; });
    const cui = leeCuidado(sinParteDolor(t, () => zonas.push('hombro'))); t = cui.t.trim() ? ' ' + cui.t.trim() + ' ' : ' '; zonas.push(...cui.zonas.filter(z => !zonas.includes(z)));
    const sep = separaNegado(pool, h, conf, t, true); t = sep.t; let raro = sep.duda || SE_CORRIGE.test(sep.t);
    const dicho = t, ex = juntaEx(sep.duda ? NADA_EXCLUIDO() : sep.ex, { grupos: cui.grupos, implementos: [], ejercicios: [] });
    // V18-3d: «sentadilla sin peso» es un nombre del pool: ese «sin peso» no es «sin implementos». Se une con «_» para que la lectura de abajo no lo separe.
    nombresEn(pool, t, h.circuito, true).forEach(x => { const s = t.slice(x.i, x.fin); if (/ sin /.test(s) && x.ids.every(id => / sin /.test(sinTildes(ix[id].nombre)))) t = t.slice(0, x.i) + s.replace(/ sin (?=[a-z])/g, ' sin_') + t.slice(x.fin); });
    if (/\bsin (?:nada(?: de)?(?: (?:implementos?|equipos?|peso|pesas))?|(?:ningun |ninguna )?(?:implementos?|equipos?|equipamiento|aparatos?|pesos?|pesas?|carga))\b|\ba mano limpia\b|\bque no (?:us\w+|necesit\w+|ocup\w+|llev\w+) (?:nada|(?:ningun )?(?:implementos?|equipos?|pesas?|peso))\b/.test(t)) { p.con_implemento = 'peso_corporal'; t = t.replace(/\bsin (?:nada(?: de)?|ningun|ninguna)?|\ba mano limpia\b|\b(?:implementos?|equipos?|equipamiento|aparatos?|pesas?|carga|peso(?!s? (?:corporal|muerto)))\b|\bque no (?:us\w+|necesit\w+|ocup\w+|llev\w+)(?: nada)?/g, m => /^sin/.test(m) && !/nada|ningun/.test(m) ? ' sin ' : ' '); }
    // Los implementos cuyo nombre contiene el de un ejercicio («máquina de remo», «peso corporal») van antes que los nombres.
    const im0 = implementosEn(t), prim = im0.filter(x => ['peso_corporal', 'maquina_remo', 'barra_dominadas', 'cuerda', 'rueda_abdominal'].includes(x.id)), SUELTO = /^ (?:(?:un|una|unos|unas|los|las|algun[oa]s|hacer|ejercicios de) )*abdominal(?:es)? $/.test(t), ns = nombresEn(pool, tapar(t, prim), h.circuito, true).filter(x => x.dichas || SUELTO || !/^abdominal/.test(t.slice(x.i)));   // «algo para abdominales» es el grupo; «por abdominales», la familia
    const im = im0.filter(x => !ns.some(y => x.i < y.fin && x.fin > y.i)), sinN = tapar(t, ns), lug = lugaresEn(tapar(sinN, im), h.circuito.length);
    // «cambia el segundo por el tercero»: nombra uno que ya está hoy.
    if (lug.pos.length) { p.ejercicio = h.circuito[lug.pos[0] - 1]; return { por: p, zonas, hay: true, cortado: false, otroLugar: true }; }
    const cons = [], sins = [];
    im.forEach((x, k) => {
      const antes = t.slice(0, x.i), id = x.id === '?barra' ? cualBarra(pool, h, conf, false) || (/\b(?:sin|no \w+)(?: \w+){0,2} $/.test(antes) ? cualBarra(pool, h, conf, true) : null) : x.id;
      const neg = NIEGA_DEST.test(antes) || /\b(?:sin|menos|nada de|que no (?:us\w+|sean?|teng\w+|ocup\w+|llev\w+|necesit\w+|necesiten?)|no (?:us\w+|con|quiero))(?: (?:us\w+|ocup\w+|la|el|las|los|con|de|mi|mis|una?))* $/.test(antes) || (k > 0 && sins.length && /^ (?:ni|y|o|,)(?: (?:la|el|las|los|sin|con))* $/.test(t.slice(im[k - 1].fin, x.i)));
      if (neg && id && id[0] !== '?') ex.implementos.push(id);
      if (id === null || id[0] === '?') { if (!(p.con_implemento && id === '?algo')) raro = true; return; }
      (neg ? sins : cons).push(id);
    });
    if (unicos(cons).length === 1 && !(p.con_implemento && p.con_implemento !== cons[0])) p.con_implemento = cons[0]; else if (unicos(cons).length > 1) raro = true;
    if (sins.length) p.sin_implemento = sins[0];   // «sin barra ni kettlebell»: los demás van en excluye
    // Un ejercicio con nombre.
    const nombrados = ns.filter(x => {
      const antes = t.slice(0, x.i); if (/\b(?:que|como) (?:el |la |los |las )?$/.test(antes)) return false;   // «más fácil que la plancha» no la pide
      if (/\b(?:sin|no|ni|menos|nada de)(?: \w+){0,3} $/.test(antes)) { raro = true; return false; } return true;   // «que no tenga saltos»: no cabe en la orden, se pregunta
    });
    if (nombrados.length) {
      // Un nombre que calza con varios es una familia: valen los que pasan las reglas duras. Uno solo → ese; varios → se pregunta; ninguno → planear dice por qué.
      const cand = unicos(nombrados.flatMap(x => {
        const dicho1 = t.slice(x.i, x.fin).split(/[\s_]+/).map(singular), justo = x.ids.find(id => palabrasDe(ix[id].nombre).every(w => dicho1.includes(singular(w))));
        if (justo && (x.dichas || !h.todos.includes(justo))) return [justo];   // dijo el nombre completo
        return SUELTO ? x.ids.concat(pool.EJERCICIOS.filter(e => e.bloque === 'pri' && e.musculos[0] === 'core').map(e => e.id)) : x.ids;
      })), pri = cand.filter(id => ix[id].bloque === 'pri'), puede = pri.filter(id => !h.todos.includes(id) && !motivoRechazo(pool, perfil, conf, ix[id]) && !zonas.some(z => cargaZona(ix[id], z)));
      const vale = puede.filter(id => !excluido(ix[id], ex)).filter(id => (!p.con_implemento || usaImpl(ix[id], p.con_implemento)) && (!p.sin_implemento || !usaImpl(ix[id], p.sin_implemento)));
      // V18-3d: con «sentadilla sin pesas» queda una sola que se puede, porque otra que también calza ya está hoy: no se toma por la pedida, se pregunta y se dice.
      const yaHoy = p.con_implemento || p.sin_implemento ? cand.filter(id => h.todos.includes(id) && (!p.con_implemento || usaImpl(ix[id], p.con_implemento)) && (!p.sin_implemento || !usaImpl(ix[id], p.sin_implemento))) : [];
      if (vale.length === 1 && cand.length > 1 && yaHoy.length) p.opciones = yaHoy.concat(vale); else if (vale.length === 1 && nombrados.length === 1) p.ejercicio = vale[0]; else if (!puede.length && cand.length === 1) p.ejercicio = cand[0]; else p.opciones = vale.length ? vale : puede.length ? puede : pri.length ? pri : cand;
      if (p.ejercicio) { p.con_implemento = ''; p.sin_implemento = ''; }
    }
    if (!p.ejercicio && !p.opciones.length) {
      const g = tapar(sinN, im), f = FACIL.test(g), d = DIFICIL.test(g);
      if (f && d) raro = true; else p.criterio = f ? 'mas_facil' : d ? 'mas_dificil' : PARECIDO.test(g) ? 'parecido' : '';
      // Un grupo negado («que no sea de piernas») no cabe en la orden: se pregunta.
      const neg = r('\\b(?:sin|que no|no|nada de|menos|ni)(?: \\w+){0,3} ' + GRUPO + '\\b', 'g'), gs = g.replace(neg, () => { raro = true; return ' '; });
      const mu = musculosEn(gs); if (mu.negados.length) raro = true; if (mu.ids.length) p.musculos = mu.ids;
      p.grupos = intencionLocal(mu.resto.replace(/\bcore\b/g, ' core ')).foco.filter(x => !mu.ids.some(m => MUSC[m].de.includes(x)));   // «espalda, los dorsales»: manda el músculo
    }
    const hay = !!(conM(p) || p.grupos.length || p.con_implemento || p.sin_implemento || p.criterio || p.ejercicio);
    // «por otro de», «por uno con»: la frase quedó en el aire.
    const cuelga = /(?:^| )(?:de|del|con|sin|por|para|que|un|una|el|la|los|las|mas|al|sea|menos|o)$/.test(dicho.trim());
    const nada = !dicho.replace(HUECO, ' ').replace(/[ ,]+/g, ''), cortado = !!p.opciones.length || raro || (!hay && !zonas.length && (cuelga || !DA_LO_MISMO.test(dicho)));
    if (cortado) return { por: Object.assign(ordenVacia().por, { opciones: p.opciones.filter(id => !excluido(ix[id], ex)), cortado: true, excluye: ex }), zonas, hay: false, cortado: true, nada };
    if (!hay) p.criterio = 'parecido';
    const q = conExclusion(pool, p, ex); return { por: q, zonas, hay: !q.cortado, cortado: q.cortado };
  }

  /* ---------- Productor 1: reglas locales ---------- */
  const PRON = '(?:me|nos|se)?(?:l[oae]s?)?';
  const CAMB = '(?:(?:inter)?cambi(?:a|ar|as|e|es|emos|aria|arias)|re?emplaz(?:a|ar|as)|re?emplac(?:e|es|emos)|su(?:b|bs)?stitu(?:ye|yes|ir|ya|yas|yamos))' + PRON, SACA = '(?:sac(?:a|ar|as)|saqu(?:e|es|emos)|quit(?:a|ar|as|e|es|emos)|elimina|eliminar|bota|botar)' + PRON;
  const PIDE = '(?:dame|deme|danos|pon|ponme|pone|poneme|ponle|ponga|pongamos|coloca|colocame|pasame|buscame|busca|sugiereme|recomiendame|quiero|quisiera|queria|necesito|prefiero|preferiria|hazme|haz|hagamos|probemos|me gustaria)', SUMA = '(?:agrega|agregame|mete|meteme)';
  const V_CAMBIA = r('\\b(?:' + CAMB + '|' + SACA + ')\\b'), V_PIDE = r('\\b' + PIDE + '\\b|\\bmejor(?= (?:un|uno|una|otr[oa]|algo)\\b)');
  const PEGA = new Set('que me quiero quisiera queria necesito prefiero preferiria puedes podrias puede podria podrian podemos podriamos puedo gustaria no nunca tampoco a de para por y e si tambien hay vamos se mejor ganas favor lo la los las te hoy ahora como hacer quieres acabo deberia deberias he ha habia ya tengo quien cuando donde ni'.split(' '));
  const PASO = 'zpaso', MARCA_PASADO = r('\\b(?:ayer|anoche|anteayer|antier|antes de ayer|el otro dia|la (?:semana|vez|sesion|clase) pasada|la ultima vez|el (?:mes|ano|lunes|martes|miercoles|jueves|viernes|sabado|domingo) pasado|hace (?:un|una|unos|unas|dos|tres|cuatro|\\d+|varios) (?:dias?|semanas?|mes\\w*|rato))\\b');
  const NO_PASADO = new Set('qué porqué así aquí ahí allí café sí también después además través comité pié sé té dé mí esté estés'.split(' '));
  /* Los verbos en pasado se marcan ANTES de quitar las tildes: «cambié» (contó algo) no es «cambie» (lo pide). */
  function marcarPasado(texto) {
    return String(texto || '').toLowerCase().normalize('NFC').replace(/[\p{L}]+/gu, w => {
      if (/^(?:(?:inter)?cambi|re?empla[cz]|sustitu|saqu|sac|quit)(?:é|í|ó|aste|aron|aba|abas|aban|ado|ada|ados|adas|iste|yó|yeron)$/.test(w)) return PASO;
      if (/^(?:hice|hicimos|hizo|puse|pusiste|pusimos|hiciste|tuve|fui|anduve|dijiste|diste|estuvo|estuve)$/.test(w)) return w + ' ' + PASO;
      return w.length > 3 && /[éí]$/.test(w) && !/(?:ar|er|ir|dr|br)é$/.test(w) && !NO_PASADO.has(w) || /^(?:entré|entrené|retiré|logré|compré|mejoré|miré|paré|preparé|tiré)$/.test(w) ? w + ' ' + PASO : w;
    });
  }
  /* Un infinitivo («cambiar») no pide solo: depende de lo que lo gobierna. «Quiero cambiar» pide; «me tocó cambiar», «te pedí cambiar» cuentan algo; «mi señora quiere cambiar» no se sabe. */
  const INFINITIVO = r('^(?:(?:inter)?cambiar|re?emplazar|su(?:b|bs)?stituir|sacar|quitar|eliminar)' + PRON + '$'), EN_QUE = r('^(?:(?:inter)?cambi(?:e|es|emos)|re?emplac(?:e|es|emos)|su(?:b|bs)?stitu(?:ya|yas|yamos)|saqu(?:e|es|emos)|quit(?:e|es|emos))' + PRON + '$');
  const PRETERITO = /\b(?:zpaso|toco|pedi|pediste|pidio|pidieron|hiciste|hizo|hicieron|tuve|tuvo|tuvimos|pude|pudo|pudimos|logre|logro|alcance|alcanzo|quise(?! decir)|quiso|mande|mando|dije|dijo|dijiste|dijeron|obligo|ofrecio|ofreciste|olvide|intente|trate|termine|acabe|empece|deje|decidi|preferi|recomendo|sugirio|fui|fue|[a-z]{2,}(?:aron|ieron))\b|\b(?:he|ha|has|hemos|han|habia|habias|habiamos) \w+[aei]d?o\b/, IMPERFECTO = /\b(?:[a-z]{2,}(?:aba|abas|abamos|aban)|ib(?:a|as|an|amos)|(?:pod|deb|ten|hac|ped|dec|sol|pref|quer)(?:ia|ias|iamos|ian))\b/, OTRO_QUIERE = /\b(?:quieren?|dicen?|sugieren?|recomiendan?|piensan?|suele[ns]?|prefieren?|necesitan?|pide[ns]?)\b/;
  const GOBIERNA = r('\\b(?:quiero|queremos|quisiera|querria|queria|necesito|prefiero|preferiria|puedes|podrias|podrian|podria|puede|pueden|podemos|podriamos|puedo|hay que|habria que|gustaria|tengo que|tenemos que|debo|debemos|deberi\\w+|vamos|voy|ayuda(?:me)?|ayudas|toca|ganas|favor|hace falta|mejor|conviene|quieres|trata|intenta|procura|hagamos)(?: (?:que|a|de|me|te|se|nos|le|lo|la|por|favor|hoy|ahora|solo|tambien|poder))*$');
  function gobierno(antes, verbo, marca) {   // 'pide' | 'pasado' | 'duda'
    const a = antes.trim();
    if (INFINITIVO.test(verbo)) {
      if (/\b(?:dice|dicen|sugieren?|recomiendan?|aconsejan?) que\b/.test(a)) return 'duda';
      if (GOBIERNA.test(a) && !/\b(?:mi|tu|su|el|la) \w+ (?:puede|quiere)(?: \w+)?$/.test(a)) return marca && /\bqueria\b/.test(a) ? 'pasado' : 'pide';
      if (PRETERITO.test(a) || MARCA_PASADO.test(a)) return 'pasado';
      return IMPERFECTO.test(a) || /\b(?:quieren?|dicen?|va|van|puede|sugieren?|recomiendan?|piensan?|suele[ns]?|prefieren?|necesitan?|pide[ns]?)\b/.test(a) ? 'duda' : 'pide';
    }
    if (EN_QUE.test(verbo) && /\bque(?: (?:me|te|se|le|lo|la|nos))*$/.test(a) && !/\b(?:quiero|necesito|quisiera|prefiero|puede|podria|pido)\b/.test(a)) return PRETERITO.test(a) ? marca ? 'pasado' : 'duda' : IMPERFECTO.test(a) || /\b(?:quieren?|dicen?|sugieren?|recomiendan?|piden?)\b/.test(a) ? 'duda' : 'pide';
    return 'pide';
  }
  const AHORA = '¿Quieres que cambie algo ahora?', RELATO = 'Me cuentas algo que ya pasó.';
  /* Retoma lo que contó y lo pide ahora, sin decir qué: «hazlo de nuevo», «repítelo», «lo mismo hoy», «ahora sí». «Hazlo más corto» es otra cosa. */
  const RETOMA = [/\b(?:haz(?:me)?l[oa]s?|hagamosl[oa]s?|hagal[oa]s?|(?:lo|la|los|las) haces|(?:quiero|quisiera|necesito|puedes|podrias|puede|hay que|vuelve a|volver a|vamos a)(?: (?:que|me|a|volver))* (?:hacer|repetir)(?:me)?l[oa]s?)(?= ?(?:,|$)| (?:hoy|ahora|de nuevo|nuevamente|otra vez|por favor|igual|tambien|ya|con|y|altiro|al tiro)\b)/,
    /\b(?:repitel[oa]s?|repitamosl[oa]s?|repitemel[oa]s?|repite|repitamos)\b/, /\blo mismo (?:para )?(?:hoy|ahora|por favor)\b/, /\b(?:quiero|quisiera|dame|hazme|haz|hagamos|pon|ponme|necesito|hacer|hoy|ahora|repite) lo mismo\b(?! que)/, /(?:^|,|\by) ?(?:(?:otra vez|de nuevo) )?lo mismo(?: (?:otra vez|de nuevo))? ?(?:,|$)/, /\bahora si(?= ?(?:,|$)| (?:hazlo|quiero|por favor)\b)/];
  const retoma = t => RETOMA.some(x => { const m = x.exec(t); return !!m && !/\b(?:no|nunca|ni|tampoco)(?: (?:me|te|lo|la|quiero|hay|que|necesito|hagas|vayas|a))* $/.test(t.slice(0, m.index)); });
  const PREGUNTA_INI = /^(?:(?:oye|hola|y|a ver|iarnold|disculpa|una pregunta|dime|sabes|pero) )*(?:(?:para|por|de|en|con|a) (?:que|cual|cuales|cuanto|cuantos|cuantas|quien)|que(?! (?:usen?|tengan?|trabajen?|cueste|tal|buen[oa]?|bacan|rico|lind[oa]|dure|quede|sea|sean|me (?:cambi|pon|de)|este|el|la|los|las|no|se quede)\b)|cuant[oa]s?|cual(?:es)?|como(?! (?:un|una|el|la|ayer|tod[oa]s?|siempre|cada|de costumbre)\b)|cuando(?= (?:me|te|se|es|toca|termino|puedo|tengo|hay))|donde|quien(?:es)?|es (?:bueno|malo|normal|mejor|necesario|obligatorio|lo mismo)|sirve|tengo que(?! (?:irme|salir|terminar|parar|cortar|acabar|volver|llegar)\b)|deberia|conviene|se puede saber|falta mucho|me falta mucho|queda mucho)\b/;
  // «Cuánto me falta» es de la sesión de hoy, salvo que mida otra cosa.
  const OTRA_MEDIDA = /\b(?:pesos?|kilos?|kg|cargas?|semanas?|mes(?:es)?|dias?|anos?|plan(?:es)?|programa|tratamiento|sesiones|rutinas|metas?|objetivos?|calorias|nivel|implementos?|descansos?|descansar|pausa|racha|entrenando|tiempo llevo|bajar|subir|cumpleanos|lesion|alta)\b/;
  // Lo que sigue a «cambia el segundo» es destino solo con estas palabras: «que trabaja pecho» describe al que sale; «que trabaje pecho», al que entra.
  const DE_DESTINO = /\b(?:con|sin|mas|menos|a|al|parecid\w*)\b|\bque (?:no )?(?:me |se )?(?:sean?|usen?|ocupen?|lleven?|tengan?|trabajen?|carguen?|cuesten?|exijan?|ejerciten?|necesiten?|muevan?)\b/;
  // V18-3d: la «a» de «empezó a doler», «me obliga a forzar», no abre un destino.
  const abreDestino = s => DE_DESTINO.test(s.replace(/\ba (?=[a-z]{2,}(?:ar|er|ir)(?:me|te|se|le|les|nos|lo|la|los|las)?\b)/g, ' '));
  const PARA_OTRO = /\bpara (?!(?:terminar|acabar|cerrar|completar|salir|irme|cumplir|el final|que (?:termin|acab|cierr))\w*)/;
  const PIDE_IGUAL = r('^(?:(?:oye|hola|y|iarnold) )*(?:por que no|que tal si|que te parece si|y si)\\b');
  const QUEJA = /\bno (?:me |lo |la |los |las |le )*(?:gust|acomod|sirv|conven|sient|sal|result|entusiasm|motiv|tinca|quier|quiero|pued|aguant|soport|puedo)\w*|\b(?:odi|detest|aburr|cans|hart|latoso|lata|fome|incomod|cuest|dificil|pesad|complicad|imposible|mucho|repetid|carg)\w*|\b(?:no|mal|mala|malo)\b/;
  const QUEJA_FUERTE = /\bno (?:me |lo |la |los |las )*(?:gusta|acomoda|sirve|convence|tinca|quiero|puedo|soporto|aguanto|hago|voy a hacer)n?\b|\b(?:odio|detesto|me (?:aburre|aburrio|cansa|canso|carga))n?\b|\b(?:ya )?me (?:aburri|canse|harte)\b/;
  const DIA_FUTURO = /\b(?:pasado )?manana\b|\b(?:el|este|para el|proximo) (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b|\b(?:la )?(?:proxima|otra) (?:semana|vez|sesion|clase)\b|\bpara la proxima\b|\bsemana que viene\b/;
  const NO_TOCAR_0 = ('\\bno (?:(?:me|nos|le|lo|la|los|las|les|quiero|quisiera|hay que|necesito|hace falta|vayas a|te pido|que|hagas|se|haga|vamos a) )*(?:' + CAMB + '|' + SACA + '|toqu\\w+|toc(?:ar|ado|a)\\w*|muev\\w+|mover\\w*|modifi\\w+|cambios?|ningun cambio)\\b|\\bsin (?:ningun )?cambios?\\b(?! de)');
  /* V18-3d: lo que se niega sin empezar por «no»: «jamás cambies», «ni se te ocurra cambiar», «evita cambiar», «no pienso cambiar». Entre la negación y el verbo solo
     caben palabras de una lista cerrada, y el verbo va en infinitivo o subjuntivo: «no tengo barra, cambia…» y «no te olvides de cambiar» sí piden. */
  const NO_HAGAS = '(?:(?:(?:inter)?cambi|quit|elimin)(?:ar|es?|emos)|re?emplazar|re?emplac(?:es?|emos)|su(?:b|bs)?stitu(?:ir|yas?|yamos)|sacar|saqu(?:es?|emos)|tocar|toqu(?:es?|emos)|mover|muevas?|movamos|modificar|modifiqu(?:es?|emos))' + PRON;
  const NIEGA_HACER = '(?:\\b(?:no|ni|nunca|jamas|tampoco|en absoluto|de ningun(?:a (?:manera|forma)| modo))(?: (?:me|nos|se|te|le|lo|la|los|las|les|que|a|de|con|en|para|por|ya|hoy|ahora|mas|nunca|jamas|tampoco|loc[oa]|muert[oa]|nada|del mundo|ningun (?:motivo|caso|momento)|motivo|ocurra|ocurre|suenes|quiero|quiera|quisiera|queria|es|pienso|pensaba|gustaria|vayas?|vamos|voy|hagas?|necesito|hay|hace falta|es (?:necesario|buena idea)|conviene|vale la pena|deb(?:es?|erias?|emos)|tengo|ganas|intentes|trates|estoy|dije|toca|vuelvas?))*|\\bevit(?:a|ar|e|es|emos)|\\bprohibid[oa]|\\babst\\w+ de|\\bdej(?:a|e|en|emos) de|\\bpar(?:a|e) de|\\bbasta de|\\bnada de|\\b(?:cuidado|ojo) con|\\bolvidate de|\\b(?:por|bajo|en) ningun (?:motivo|caso|punto|momento|concepto)(?: (?:me|lo|la|los|las|vayas? a|se te ocurra|quiero|intentes))*) ' + NO_HAGAS + '\\b';
  const NO_TOCAR = r(NO_TOCAR_0 + '|' + NIEGA_HACER), 
    // Con otras palabras entre medio («ni a palos cambies», «que ni se te pase por la cabeza cambiar») no se sabe: se pregunta. Se corta en lo que vuelve a pedir («no puedo más, quiero cambiarlo»).
    NIEGA_LEJOS = '\\b(?:no|ni|nunca|jamas|tampoco|ningun[oa]?)(?: (?!(?:solo|solamente|quiero|quisiera|queria|necesito|hay|tengo|tenemos|pued\\w+|podri\\w+|podemos|olvid\\w+|dej\\w+|demor\\w+|dud\\w+|favor|porque|pero|asi|entonces|mejor|ojala|prefiero|gustaria|vamos|voy|toca|trata|ayud\\w+|y|si|' + CAMB + '|' + SACA + ')\\b)[a-z0-9]+){1,8} ' + NO_HAGAS + '\\b|\\bno (?:se|sabria|estoy segur[oa]|tengo claro) (?:de )?si (?:(?:quiero|deberia|debo|conviene|me conviene|sera bueno|vale la pena) )?' + NO_HAGAS + '\\b', QUIZAS_NO = r(NIEGA_LEJOS), NIEGA_CRUZA = (a, b) => [...(a + ' ' + b).matchAll(r(NIEGA_HACER + '|' + NIEGA_LEJOS, 'g'))].some(m => m.index < a.length && m.index + m[0].length > a.length);   // cortar ahí separaría el «no» de su verbo
  const TAL_CUAL = /\b(?:dej\w+|sig\w+|segui\w*|qued\w+|manten\w*|mantien\w*|lo hago|la hago|voy a hacer\w*|hagamos\w*|hago)\b(?: \w+){0,4} (?:tal cual|asi(?: (?:no ?mas|como esta))?|igual|como esta|como viene|como venia|lo mismo)\b(?! (?:pero|quiero))/;
  const DOL = '(?:duel|dol|molest|resient|incomod)\\w*', DUELE_HOMBRO = r('(?:\\b(?:ya )?(?:no|ni|tampoco) )?(?:\\b(?:que|porque|como|y) )?(?:\\b(?:se )?me ' + DOL + '(?: ' + PASO + ')?(?: (?:mucho|un poco|harto|algo|hoy|aun|todavia))*(?: (?:el|los|mi|mis|este|un))? hombros?\\b(?: (?:derecho|izquierdo))?|\\b(?:el |los |mi |mis |un )?hombros?(?: (?:derecho|izquierdo))?(?: (?:esta|lo tengo|anda|medio|algo|un poco|muy))* (?:(?:me )?' + DOL + '|adolorid\\w*|resentid\\w*|lesionad\\w*|lastimad\\w*|inflamad\\w*|mal[oa]?)\\b|\\b(?:dolor(?:es)?|molestias?|lesion)\\b (?:de|en|del|al)(?: (?:el|los|mi))? hombros?\\b)', 'g');
  /* «Que me carga el hombro», «me cansan las piernas», «me tiene mal la espalda»: una queja, no lo que pide en su lugar. En subjuntivo («que me cargue las piernas») sí es un deseo. */
  const V_QUEJA = '(?:(?:carg|molest|cans|tir|pes|fatig|apret|apriet|lastim|mat|revient|sobrecarg|complic)(?:a|an|aba|aban|ando|o)|(?:exig|resient|duel|incomod)(?:e|en|a|an|ia|ian|iendo)|(?:tien|hac|dej)(?:e|en|a|an|ia|ian|aba|aban) (?:mal|adolorid\\w*|cansad\\w*|muert\\w*|molid\\w*))', HUECO_Q = '(?: (?:esta|va|a|mucho|harto|demasiado|un poco|algo|siempre|hoy|en|de|del|al|el|la|los|las|mi|mis|toda|todo))*';
  const PARTE_QUEJA = r('(?:\\b(?:no|ni|nunca|sin que) )?(?:\\b(?:uno|una|algo|otr[oa]|ejercicios?) )?(?:\\b(?:que|porque|como|pues|y) )?(?:\\b(?:se )?(?:me|nos)(?: esta| estan)? ' + V_QUEJA + '|\\b(?:que|porque)(?: esta)? ' + V_QUEJA + ')' + HUECO_Q + ' ' + GRUPO + '\\b(?: (?:derech|izquierd)[oa]s?)?', 'g');
  const FIN_QUEJA = r(HUECO_Q + ' ' + GRUPO + '\\b(?: (?:derech|izquierd)[oa]s?)?$');
  const QUEJA_AL_REVES = r('\\b(?:porque |que )?(?:el|los|mi|mis) hombros?(?: (?:derecho|izquierdo))? (?:se )?me ' + V_QUEJA + '\\b', 'g');
  /* V18-3d: una cláusula de dolor o de cuidado no dice el destino. «Que me empezó a doler la espalda» cuenta por qué cambia; «que no me haga doler la espalda», qué cuidar.
     Esto NO decide si hay dolor (eso es hablaDeDolor y la capa de la app): solo evita que la parte del cuerpo se lea como el grupo que pide. */
  const PARTE_C = '(?:' + GRUPO + '|' + CUERPO + ')', DANA = '(?:duel[aeo]\\w*|dol(?:er|i|or|id)\\w*|molest\\w*|adolori\\w*|punz\\w*|arde\\w*|lastim\\w*|inflam\\w*|resent\\w*|resient\\w*|incomod\\w*|acalambr\\w*|(?:empe|comen|volv|vuelv|sig|esta)\\w* (?:a )?(?:tir|carg|apret|cans|pes|fatig|tembl)\\w*)';
  const DANA_NO = '(?:' + DANA + '|(?:sobre)?carg\\w*|(?:es)?fuer[cz]\\w*|forz\\w*|exi[gj]\\w*|castig\\w*|compromet\\w*|afect\\w*|dan(?:o|e|en|ar)|mal|apret\\w*|apriet\\w*|tir(?:e|en|ar)|canse\\w*|cansar\\w*|agrav\\w*|empeor\\w*|perjudi\\w*|destro[zc]\\w*|revient\\w*|mat(?:e|en|ar)|jod\\w*|riesgos?|peligr\\w*)';
  const ENTRE_C = '(?:(?: (?!(?:por|con|sin|que|para|pero|porque|quiero|quisiera|necesito|dame|pon|ponme|mejor|prefiero|un|una|uno|otr[oa]s?|algo(?! (?:el|la|los|las|mi|mis|en)\\b)|ejercicios?|trabaj\\w*|no|ni|y(?! (?:el|la|los|las|mi|mis) (?:' + PARTE_C + ')\\b)|' + CAMB + '|' + SACA + '|' + ORDINAL + ')\\b)[a-z0-9]+){0,6}?)';
  const COLA_C = ' ' + PARTE_C + '\\b(?: (?:baja|alta|derech[oa]s?|izquierd[oa]s?))?(?: (?:y|e|ni) (?:(?:el|la|los|las|mi|mis|en|de) )+' + PARTE_C + '\\b(?: (?:baja|alta|derech[oa]s?|izquierd[oa]s?))?)*', FUERTE_C = '(?: (?:mucho|harto|cada vez))*(?: (?:mas|muy|bien|super|menos) (?:fuerte|intens\\w*|dur\\w*|pesad\\w*|suave))';
  const DOLOR_C = r('\\b(' + DANA + ')(?:' + ENTRE_C + COLA_C + '|' + FUERTE_C + ')', 'g'), AL_REVES_C = r('(^|\\b(?:que|porque|pues|como) |, )(?:el|la|los|las|mi|mis)' + COLA_C + '((?: (?:se|me|nos|ya|hoy|esta|empezo|empieza|volvio|vuelve|sigue|comenzo|a))* ' + DANA + ')\\b(?:' + FUERTE_C + ')?', 'g');
  const SIN_C = '(?: (?!(?:por|pero|porque|quiero(?! que)|dame|mejor|cambia|gusta|tengo|puedo|sirve|y)\\b)[a-z]+){0,5}? ', CUIDA_C = [r('\\b(?:(?:que |para |pero )*(?:no|ni|nunca|sin)|evit\\w*)' + SIN_C + DANA_NO + '(?!\\w)' + ENTRE_C + COLA_C, 'g'), r('\\b(?:que |para )*(?:no|ni|nunca|sin)' + SIN_C + '(?:el|la|los|las|mi|mis)' + COLA_C + ' (?:muy |tan |toda? |mas )?(?:adolorid\\w*|mal|resentid\\w*|cansad\\w*|molid\\w*|muert\\w*)', 'g'), r('\\b(?:que |para )*(?:me )?(?:cuid|proteg|protej|alivi|descans|resguard)\\w*' + ENTRE_C + COLA_C, 'g'), r('\\b(?:suaves?|amables?|livian[oa]s?|cuidados[oa]s?|amigables?|amistos[oa]s?) (?:con|para)(?: (?:el|la|los|las|mi|mis))?' + COLA_C, 'g')];
  const YA_NO_C = /^(?:que |para |pero )*(?:no|ni|nunca) (?:me |nos |se )*(?:duele|dolio|dolia|molesta|molesto)n?\b/;   // «ya no me duele la espalda» cuenta algo: no pide cuidarla
  // Quita el dolor contado. Lo negado queda, para que lo vea leeCuidado; y en «el que me empezó a doler la espalda» el músculo dice cuál sale. hombro(): lo que le pasa a esa parte.
  function sinParteDolor(t, hombro) {
    const s = String(t || ''), antes = i => s.slice(0, i), neg = a => /\b(?:no|ni|nunca|sin|evit\w*)(?: (?!(?:que me empe|gusta|tengo|puedo|sirve|quiero cambi)\w*)[a-z]+){0,5} ?$/.test(a.split(',').pop().replace(/.*\b(?:cambia|porque|pero|por)\b/, '')), cual = a => /\b(?:el|la|los|las)(?: ejercicios?)? que(?: (?!que\b)[a-z0-9]+){0,5} ?$/.test(a) && !/\b(?:cuerpo|zona|parte)\b/.test(a);
    const ve = (m, v) => { if (/hombro/.test(m) && hombro && !/^ ?dolor(?:es)?\b/.test(v)) hombro(); };   // el sustantivo («dolor 8 en el hombro») lo sigue leyendo solo DUELE_HOMBRO, como antes
    const y = s.replace(DOLOR_C, (m, v, i) => { if (typeof i !== 'number') i = s.indexOf(m); if (neg(antes(i)) || cual(antes(i))) return m; ve(m, v); return v; });
    return y.replace(AL_REVES_C, (m, ini, v, i) => { if (neg(ini)) return m; ve(m, v); return ini + v.trim(); });
  }
  // Lo que pide cuidar: sale del texto y queda como excluido. El hombro tiene su propia regla (la zona).
  function leeCuidado(t) {
    const grupos = [], zonas = []; let s = t;
    CUIDA_C.forEach(re => { s = s.replace(re, m => { if (YA_NO_C.test(m)) return ' '; const x = m.replace(/\bhombros?\b/g, () => { zonas.push('hombro'); return ' '; }); grupos.push(...intencionLocal(' ' + x + ' ').foco.filter(f => f !== 'cuerpo_completo')); return (/^(?:suave|livian)\w*/.exec(m) || [' '])[0] + ' '; }); });
    return { t: s.replace(/\s+/g, ' '), grupos: unicos(grupos), zonas: unicos(zonas) };
  }
  // «Por espalda, perdón, piernas»: se corrigió. No se suman los dos: se pregunta.
  const SE_CORRIGE = /\S.* (?:perdon\w*|disculpa|en realidad|que diga|me confundi|digo|mejor dicho|miento|mentira|quise decir|quiero decir|me equivoque|corrijo)\b.*[a-z]/;
  const A_PAUTA = /^(?:deshacer|deshaz|deshazlo|deshacelo)(?: (?:eso|esto|lo ultimo))*$|\b(?:vuelv\w*|volver|volvamos|regres\w*) a (?:la|mi) (?:(?:pauta|rotacion)\b|(?:rutina|sesion) (?:de antes|original|normal|de siempre)\b)|\bdesha(?:c\w*|z) (?:el |los |ese |este )?(?:ultimo )?cambios?\b|\b(?:dejal[oa]|deja|ponlo|vuelve|volver) (?:todo )?como estaba\b|\bcomo estaba antes\b/;


  /* ---------- Declarar implementos ----------
     Nombrar un implemento no es declararlo. Lo es si lo gobierna un verbo de tener, haber, usar o conseguir (o su negación), si un lugar lo tiene, o si el mensaje es solo la lista.
     «Las bandas me quedan cortas» y «con la kettlebell me pasa algo raro» no: ahí el implemento va en una queja. */
  // Nombres que la app reconoce y IMPL_VOZ no; solo valen si la app mandó ese id.
  const IMPL_APP = [['banda', /\b(?:ligas?|gomas?)\b(?: elasticas?)?/g], ['mancuernas', /\bdumbbells?\b/g], ['kettlebell', /\bkb\b/g], ['trotadora', /\btreadmill\b/g], ['eliptica', /\belliptical\b/g], ['maquina_remo', /\b(?:rowers?|concept ?2|ergometro de remo)\b/g], ['escaladora', /\b(?:stepper|stair ?master|stairmill)\b/g],
    ['bicicleta_estatica', /\bcicloergometro\b/g], ['balon_medicinal', /\bmedicine ball\b/g], ['pelota_suiza', /\b(?:swiss ball|esferodinamia)\b/g], ['escalon', /\bescaleras?\b/g], ['disco', /\bplates?\b/g], ['barra_dominadas', /\bdominadas\b/g]];
  const SITIO = '(?:gimnasio|gym|hotel|hostal|edificio|condominio|departamento|depto|parque|plaza|cancha|playa|patio|terraza|oficina|pega|trabajo|colegio|club|sala|casa|cabana|pieza|living)', EN_SITIO = '(?:en|a|al|de|del)(?: (?:el|la|un|una|mi|este|esta))? ' + SITIO;
  const LIG = '(?:el|la|los|las|un|una|uno|unos|unas|algun[oa]?s?|vari[oa]s|much[oa]s?|harto?s?|otr[oa]s?|mi|mis|dos|tres|cuatro|cinco|seis|\\d+|par|juego|set|de|del|buen[oa]?s?|nuev[oa]s?|hoy|ahora|aca|aqui|ahi|alla|tambien|ademas|nomas|como|acceso|a|todo|estas?|estos?|' + EN_SITIO + '|(?:media|una|\\d+|dos|tres) horas?(?: y media)?|(?:\\d+|cinco|diez|quince|veinte|treinta|cuarenta|cincuenta) (?:minutos?|min)|poco tiempo|y(?= (?:un|una|unos|unas|solo|\\d+|@)))', LIG1 = '(?:' + LIG + '|solo|solamente|unicamente|puros?|puras?|si|ya)';
  const IMP = '@\\d+@(?! (?:si|no)(?: ,| ?$))', PESO = 'de (?:\\d+|un|dos|tres|cuatro|cinco|seis|ocho|diez|doce|quince|veinte)(?: ?(?:kilos?|kg|k|libras?|lb))?(?: cada un[oa])?', GRUPO_I = '(?:de|para)(?: (?:el|la|los|las))? (?:' + GRUPO + '|pecho|cuadriceps|femorales?|pantorrillas?|ejercicios?|entrenar|hacer ejercicio)', ADJ = '(?:elastic|ajustabl|chic|grand|larg|cort|pesad|livian|nuev|viej|firm|fij|plan|inclinad|regulabl|profesional|basic)(?:[oa]|e)?s?', CAL = '(?: (?:' + PESO + '|' + GRUPO_I + '))*', CALA = '(?: (?:' + PESO + '|' + GRUPO_I + '|' + ADJ + '))*';
  const SIGUE = '(?:(?: (?!(?:me|se|pero|sino|no|que|porque|es|son|esta|estan|solo|tengo|hay|uso|si|cuando|y|e|muy|para)\\b)[a-z0-9]+){0,4}(?: (?:,|y|e|o|ni|con|mas|tambien|ademas))+(?: (?:' + LIG + '|(?:un|una|unos|unas) (?!@)[a-z]+(?: (?:,|y|e))+))* ' + IMP + ')*';
  const NPI = '((?: ' + LIG1 + ')*(?: (?:un|una|unos|unas|mi) [a-z]+(?: (?:,|y|e))+(?: ' + LIG + ')*)? ' + IMP + SIGUE + ')';
  // «Fuerte»: tener o conseguir. «Débil»: usar, haber, quedar, andar con; ahí lo que sigue no puede ser una queja.
  const V_FUERTE = '(?:tengo|tenemos|cuento con|contamos con|dispongo de|disponemos de|traje|trajimos|(?:me )?compre|compramos|(?:me )?consegui|conseguimos|arrende|me (?:regalaron|prestaron|pasaron|dieron|trajeron|llego|llegaron)|' + SITIO + '(?: (?!(?:me|se|no|que|y|pero)\\b)[a-z]+)? tienen?|(?:aca|aqui|ahi) tienen|' + EN_SITIO + '(?: [a-z]+)? tienen)';
  const V_DEBIL = '(?:hay|uso|usamos|ocupo|ocupamos|(?:puedo|podemos) (?:usar|ocupar)|me quedan?|nos quedan?|(?:ando|estoy|estamos|entreno|entrenamos|trabajo)(?: (?:en|de|donde)(?: (?!(?:me|se|no|que|con|ejercicio|serie|ronda|vuelta|circuito|rutina|primer\\w*|segund\\w*|tercer\\w*|cuart\\w*|quint\\w*|ultim\\w*)\\b)[a-z]+){1,6})? con|solo con|' + EN_SITIO + '(?: con| solo| hay)+)', V_PERDIDA = '(?:' + SITIO + ' no tienen?|me faltan?|nos faltan?|perdi|perdimos|vendi|preste|devolvi|me robaron|me olvide(?: de)?|olvide|se (?:me |nos )?(?:rompio|rompieron|perdio|perdieron|quedo|quedaron|olvido|olvidaron|corto|cortaron|quebro|quebraron|echo a perder|echaron a perder)|(?:me quede|estoy|ando|quede|vine|estamos) sin)';
  const CABEZA_I = r('(^| )(' + V_PERDIDA + '|' + V_FUERTE + '|' + V_DEBIL + ')' + NPI + '(' + CALA + ')', 'g');
  const POS_I = r('(^| )(' + IMP + SIGUE + ')' + CAL + ' (?:(ya no|no|tampoco) )?(?:(?:la|lo|las|los) )?(?:(tengo|tenemos|traje|compre|consegui|uso|ocupo|hay|esta|estan)|(' + V_PERDIDA + '|vendi|preste))(?= ?(?:,|$)| (?:aca|aqui|ahi|hoy|ahora|y|en|pero|todavia|nomas)\\b)', 'g');
  const FIN_NP = /^ ?(?:$|,|(?:y|e|pero|sino|en|aca|aqui|ahi|hoy|ahora|de|para|nomas|no mas|nada mas|solo|solamente|porque|asi|todavia|disponibles?)\b)/;
  // V18-3d: detrás del implemento puede venir cualquier calificativo («polea alta», «banda roja»), no solo los de ADJ. No los que dicen que no sirve.
  const FIN_CAL = r('^(?: (?!(?:me|se|te|le|nos|no|ni|que|es|son|esta|estan|muy|mucho|poco|harto|siempre|nunca|casi|cuando|si|con|sin|por|a|al|del|la|lo|las|los|el|un|una|y|e|o|rot[oa]s?|mal[oa]?s?|ocupad[oa]s?|quebrad[oa]s?|pegad[oa]s?|trabad[oa]s?|cansad[oa]s?|agotad[oa]s?)\\b)[a-z]{2,}[aeo]s?(?= |$)){1,2}(?= ?(?:$|,|(?:y|e|pero|sino|en|aca|aqui|ahi|hoy|ahora|de|para|nomas|no mas|nada mas|solo|solamente|porque|asi|todavia|disponibles?)\\b))');
  const QUEJA_I = /\b(?:me|se) (?:mare|tiembl|ard|cae|muev|sient|pas|cuest|duel|molest|incomod|carg|cans|siento|da\b|dan\b|aprie|resbal|qued|sal|hac|dej|aburr|gust)\w*|\b(?:raro|rara|mal|mala|malo|malas|malos|pesad\w*|dificil\w*|incomod\w*|mied\w*|dolor\w*)\b/;
  const ES_QUE = /\b(?:creo|es|parece|resulta|digo|dije|acuerdate|sabes) que(?: (?:yo|ya|aca|aqui|hoy|ahora|solo|no|la|las|lo|los))* $/, ATADO = /\b(?:si|cuando|ojala|que|como|mientras|donde|aunque)(?: (?:yo|ya|solo|no|la|las|lo|los|me|aca|aqui))* $/;
  // De qué habla: un implemento, un lugar donde se entrena, un músculo o la rutina. Sirve para no contestar «no cambié nada» a lo que no tiene que ver.
  const DEL_TEMA = t => implementosEn(t).length > 0 || IMPL_APP.some(([, re]) => { re.lastIndex = 0; return re.test(t); }) || r('\\b(?:gimnasio|gym|' + GRUPO + '|rutinas?|sesion(?:es)?|circuito|ejercicios?|series?|pesas?|entren[a-z]*|sin nada)\\b').test(t);
  // Devuelve {si, no, vio}: ids que tiene, los que no, y los que nombró (propio o por la app). propio: «pesas» son mancuernas.
  function declaraEn(texto, deApp, idDe, todo, entero, pregunta) {   // todo: el mensaje entero; lo que se nombra en una frase que pide o pregunta no se declara. entero: no hay más frases que estas, así que puede ser la pura lista
    const t0 = ' ' + String(texto || '').replace(/,/g, ' , ').replace(/\s+/g, ' ').trim() + ' '; let xs = implementosEn(t0).filter(x => x.id !== '?pesas' || t0.slice(x.i, x.fin).trim() !== 'pesa' || /\b(?:una|la|mi|cada|otra|sola) $/.test(t0.slice(0, x.i))).filter(x => x.id !== 'peso_corporal' || /peso/.test(t0.slice(x.i, x.fin))), t1 = tapar(t0, xs);
    IMPL_APP.forEach(([id, re]) => { if (!deApp.includes(id) && !/\b(?:no|sin|faltan?|perdi|rompi\w*|vendi|preste|robaron)\b/.test(t0)) return; let m;   /* lo negado la app no lo manda */ re.lastIndex = 0; while ((m = re.exec(t1))) xs.push({ id, i: m.index, fin: m.index + m[0].length }); });
    xs = xs.sort((a, b) => a.i - b.i).filter((x, k, l) => !k || x.i >= l[k - 1].fin);
    let s = '', p = 0; xs.forEach((x, k) => { s += t0.slice(p, x.i) + ' @' + k + '@ '; p = x.fin; }); s = (s + t0.slice(p)).replace(/\s+/g, ' ').trim();
    const si = [], no = [], de = (np, lista) => (np.match(/@(\d+)@/g) || []).forEach(m => { const id = idDe(xs[+m.slice(1, -1)].id, lista === si); if (id && !lista.includes(id)) lista.push(id); });
    const sigue = (resto, pos) => {   // «tengo mancuernas pero no barra», «no tengo barra, solo una banda»
      const m = (pos ? r('^ ?,? ?(?:pero |y )?(?:no|sin|ni|tampoco)' + NPI) : r('^ ?,? ?(?:pero|sino|solo|solamente|nada mas que)(?: (?:que|si|tengo))*' + NPI)).exec(resto); if (m) de(m[1], pos ? no : si); };
    let m; CABEZA_I.lastIndex = 0; let visto = false;
    while ((m = CABEZA_I.exec(s))) {
      const antes = s.slice(0, m.index + m[1].length), fin = m.index + m[0].length, resto = s.slice(fin), verbo = m[2], perdida = r('^' + V_PERDIDA + '$').test(verbo), fuerte = !perdida && r('^' + V_FUERTE + '$').test(verbo);
      if (ATADO.test(antes) && !ES_QUE.test(antes) || (pregunta && /^(?:puedo|podemos)/.test(verbo))) continue;   // «¿puedo usar mancuernas?» pregunta
      if (!fuerte && (!(FIN_NP.test(resto) || (!/^(?:uso|usamos|ocupo|ocupamos|puedo|podemos)|quedan?$/.test(verbo) && FIN_CAL.test(resto))) || QUEJA_I.test(resto) || (/quedan?$/.test(verbo) && r('^ ' + ADJ).test(m[4])))) continue;
      const neg = /\b(?:no|ni|tampoco|nunca|ya no)(?: (?:me|la|lo|las|los|aca|aqui|hoy|ahora|yo))* $/.test(antes) || /^no\b/.test(verbo), pos = perdida ? neg : !neg; if (perdida && neg || neg && /^(?:uso|usamos|ocupo|ocupamos)$/.test(verbo)) continue;   // «no me falta»: no se sabe
      visto = true; de(m[3], pos ? si : no); sigue(resto, pos);
    }
    POS_I.lastIndex = 0; while ((m = POS_I.exec(s))) {
      if (m[2] && si.concat(no).some(id => de2(m[2]).includes(id))) continue;
      if (/^(?:esta|estan)$/.test(m[4]) && !m[3]) continue; if (/^hay$/.test(m[4]) && !m[3]) continue; if (/\b(?:con|en|de|para|sobre|a) (?:(?:el|la|los|las|mi|mis) )?$/.test(s.slice(0, m.index + m[1].length))) continue;
      visto = true; de(m[2], m[5] || m[3] ? no : si);
    }
    function de2(np) { return (np.match(/@(\d+)@/g) || []).map(q => idDe(xs[+q.slice(1, -1)].id, true)); }
    // Solo la lista: artículos, números, conectores, pesos y para qué sirve.
    const pela = z => z.replace(r('(?: (?:' + PESO + '|' + GRUPO_I + '|' + ADJ + '))(?= |$)', 'g'), ' ').replace(/@\d+@/g, ' ').replace(r('(?:^| )(?:' + LIG1 + '|y|e|o|con|mas|tambien|ademas|oye|iarnold|hola|bueno|no mas|nada mas|en|,)(?= |$)', 'g'), ' ').replace(r('(?:^| )(?:' + LIG1 + '|y|e|o|con|mas|en|,)(?= |$)', 'g'), ' ').replace(/[ ,]+/g, ' ').trim();
    const sueltos = deApp.filter(id => !xs.some(x => x.id === id || idDe(x.id, true) === id) && !implementosEn(todo).some(x => x.id === id || idDe(x.id, true) === id) && !BARRAS.includes(id)), resto = pela(s), NO_NOMBRE = /\b(?:me|se|es|son|no|ni|esta|estan|muy|que|estoy|ando|siento|quiero|necesito|para|sin)\b/;
    if (!visto && entero && xs.length && !resto) { de(s, si); visto = true; }
    else if (sueltos.length) {   // la app reconoció un nombre que acá no está: vale si lo gobierna el verbo o si no hay nada más
      const q = r('(^| )(' + V_FUERTE + '|' + V_DEBIL + ')((?: ' + LIG1 + ')*)((?: (?!(?:que|me|se|no|muy|ganas|miedo|dolor\\w*|pena|problemas?)\\b)[a-z0-9]+){1,4}) ?(?:,|$|y )').exec(s);
      if ((q && !QUEJA_I.test(s) && !ATADO.test(s.slice(0, q.index + q[1].length)) && !/\b(?:no|ni|tampoco)(?: \w+)? $/.test(s.slice(0, q.index + q[1].length))) || (!visto && entero && !NO_NOMBRE.test(s) && !QUEJA_I.test(s) && !resto.replace(/\b(?:maquinas?|cardio)\b/g, ' ').trim())) { sueltos.forEach(id => { if (!no.includes(id)) si.push(id); }); if (!visto) de(s, si); visto = true; }
    }
    return { si: unicos(si).filter(id => !no.includes(id)), no: unicos(no) };
  }

  /* V18-3d: dejar de contar con un implemento: «no quiero usar la silla», «no voy a ocupar la banda», «hoy sin la silla» y, con saca = true, «saca la silla».
     Tiene que ser todo lo que dice la frase: artículo e implemento. «Saca los de banda» o «saca la rueda abdominal» (un ejercicio de hoy) son otra cosa. Devuelve los ids o []. */
  const DEJA_USAR = '(?:(?:ya )?(?:no|tampoco|nunca|prefiero no|mejor no) (?:(?:quiero|queremos|quisiera|voy a|vamos a|pienso|deseo|me gustaria|pretendo|hay que|quiero volver a|vuelvo a|volvere a|pueda) )?(?:usar|ocupar|utilizar|usare|ocupare|utilizare|usaremos|uses|ocupes|utilices|usemos|ocupemos|utilicemos|(?:seguir|sigas|sigamos) (?:usando|ocupando|utilizando)|contar con|cuentes con|consideres|incluyas)(?:la|lo|las|los)?|deja(?:r|re|me|mos)? (?:de (?:usar|ocupar|utilizar)|fuera)|(?:olvida(?:te)?(?: de)?|descarta|bota|ignora)|sin(?: usar| ocupar| utilizar)?)';
  const ART_I = '(?:(?:el|la|los|las|mi|mis|ese|esa|esos|esas|este|esta|un|una|ningun|ninguna|mas|tampoco) )*', COLA_I = '(?: (?:hoy|ahora|mas|nunca|tampoco|altiro|gracias|por (?:hoy|ahora|favor|el momento)|en (?:la|mi|esta) (?:rutina|sesion|lista)|de (?:la|mi|esta) (?:rutina|sesion|lista)|de (?:mis|los) (?:implementos|equipos)))*(?: (?:que|porque|pues|esta|se) .*)?';
  const CAL_I = '(?: (?:' + ADJ + '|(?:alt|baj|roj|negr|blanc|amarill|grues|delgad|pequen|median|doble|simple|azul|verde|liger|dur|suav)(?:[oa]|e)?s?)(?= |$))*';
  function dejaDeUsar(pool, h, conf, texto, idDe, saca) {
    const t = String(texto || '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim(), xs = implementosEn(t).filter(x => x.id !== 'peso_corporal'); if (!xs.length) return [];
    let s = '', p = 0; xs.forEach((x, k) => { s += t.slice(p, x.i) + '@' + k + '@'; p = x.fin; }); s += t.slice(p);
    const m = r('^(?:(?:oye|hola|iarnold|hoy|ahora|por|favor|ya|y|e|pero|mejor|entonces|bueno|yo|ok|quiero|quisiera|puedes|podrias|necesito|es que|que) )*(?:' + (saca ? SACA : DEJA_USAR) + ') ((?:de )?' + ART_I + '@\\d+@' + CAL_I + '(?:(?: ,| y| e| ni| o)*(?: sin)? ' + ART_I + '@\\d+@' + CAL_I + ')*)' + COLA_I + '$').exec(s); if (!m) return [];
    if (saca && (nombresEn(pool, t, h.circuito).some(x => x.hoy) || /\?barra/.test(xs.map(x => x.id).join()))) return [];   // «saca la barra» a secas pregunta por los que la usan, como antes
    const ids = (m[1].match(/@(\d+)@/g) || []).map(k => idDe(xs[+k.slice(1, -1)].id, false)); return ids.every(Boolean) ? unicos(ids) : [];
  }

  /* ---------- Conversar: lista cerrada ----------
     Saludo, gracias, despedida o un acuse suelto («ok», «perfecto»), y nada más en el mensaje. Un estado en primera persona y presente nunca lo es: suena a que se tomó nota de un malestar. */
  const EN_ESTADO = /\b(?:me (?:siento|noto|encuentro|veo|duele|duelen|molesta|molestan|arde|pasa|cuesta|falta|faltan|tiembla|tiemblan|da|dan)|siento|noto|ando|estoy|sigo|tengo|no doy|desde (?:ayer|anoche|anteayer|hace|el|la))\b/;
  const MALESTAR = /\b(?:no (?:doy|estoy)|me (?:siento|noto|encuentro|duele|duelen|falta|faltan|arde|tiembla|tiemblan)|siento|ando|estoy(?! (?:bien|feliz|content[oa]|conforme|list[oa]|asi)\b)|nada de (?:fuerzas?|energias?|ganas|aire))\b/;
  const conEstado = p => EN_ESTADO.test(p.replace(/\b(no )?estoy (?:bien|feliz|content[oa]|conforme|list[oa])\b/g, (m, no) => no ? m : ' '));   // «ya estoy bien» no es un malestar
  const LO_PASADO = /\b(?:me (?:gusto|encanto|sirvio|ayudo|parecio|fue (?:super |muy |harto |bastante )?(?:bien|mal|excelente|genial|mejor))|estuvo|termine|quede|quedo (?:muy |super )?(?:buen[oa]|bien|genial|bacan|excelente|perfect[oa]))\b/;   // «me gustó»: el dictado marca pocas veces la tilde
  const CORTESIA = r('(?:^| )(?:holi|hola|buena|buen[oa]s(?: (?:dias|tardes|noches))?|buen dia|que tal|como (?:estas|va|andas|te va)|saludos|(?:muchas |muchisimas |mil |mas )?gracias|te (?:pasaste|agradezco)|se agradece|muy amable|chao|chau|adios|bye|nos vemos(?: (?:luego|pronto|manana|el \\w+))?|hasta (?:luego|pronto|manana|la proxima|otro dia)|cuidate|que estes bien|un abrazo|ok|okey|vale|dale|listo|perfecto|genial|bacan|excelente|buenisimo|de acuerdo|entendido|ya|bueno|super|vamos|(?:todo|muy|esta) (?:bien|ok|okey|perfecto|excelente|genial|bacan|super|bueno)|que (?:bueno|bien|genial|bacan|buena|excelente)|ja(?:ja)+\\w*)(?= |$)', 'g');
  const cortesia = p => { const t = p.replace(/[,.]/g, ' ').replace(/\s+/g, ' ').trim(), x = t.replace(/\bgracias por(?: (?!(?:me|estoy|ando|siento|pero|no|tengo|y|que|quiero|cambia\w*)\b)[a-z]+){1,5}/g, 'gracias').replace(CORTESIA, ' ').replace(CORTESIA, ' '); return x !== t && !x.replace(/\b(?:iarnold|oye|y|amigo|maestro|profe|por|todo|muy|super|de corazon|de verdad|po)\b/g, ' ').trim(); };

  /* Vuelta G1 (26-12): una negación con excepción dice lo que SÍ hay. «No tengo nada más que X», «no me queda otra cosa aparte de X», «perdí todo menos X» pasan a «solo tengo X»;
     si lo negado tiene nombre («no hay mancuernas salvo X»), a «no hay mancuernas, tengo X». Es la única lectura de la excepción: la usan leerOrden, sinImplementos y, en la app, sinNegados.
     Trabaja sobre el texto tal como llegó y conserva las tildes de lo demás. Sin un implemento (o el propio cuerpo) detrás de la excepción, no toca nada. */
  const EXC_DE = '(?:aparte|a parte|fuera|ademas|a excepcion|con (?:la )?excepcion|mas alla|distint[oa]s? (?:de|a)|diferentes? (?:de|a))', EXCEPTO = '(?:' + EXC_DE + ' (?:de(?=l )|de )?|(?:salvo|excepto|menos|exceptuando|quitando|descontando|sin contar|que no (?:sean?|fuera[ns]?|fuesen?)|sino|mas que|otra cosa que) )(?:por |con )?';
  const HAY_ALGO = '(?:teng[oa]|tiene[ns]?|tenemos|tenia[ns]?|teniamos|tuve|tuvimos|hay|haya|habia[ns]?|hubo|(?:he|ha|han|hemos|habia[ns]?) (?:traido|quedado|dejado|encontrado|conseguido|tenido|habido|visto|pillado|llevado)|quedan?|quedo|quedaron|quedaba[ns]?|(?:cuent[oa]n?|contamos|contaba[ns]?|and[oa]n?|andamos|andaba[ns]?|estoy|estamos|estaba[ns]?|vine|sali|llegue) con|dispon(?:go|en?|emos) de|traje|trajimos|traigo|traen?|traia[ns]?|llevo|llevamos|llevaba[ns]?|veo|se ven?|veia[ns]?|vi|vimos|encontraba[ns]?|encuentro|encontre|consegui|dejaron|prestaron|pasaron|sobra|sobro|existe|poseo|pille|uso|usamos|ocupo|ocupamos|(?:puedo|podemos|quiero|queremos|voy a|vamos a|alcance a|pude|logre) (?:usar|ocupar|utilizar|traer|llevar|tener|contar con|conseguir|encontrar))';
  const PERDER = '(?:perdi|perdimos|vendi|vendimos|preste|prestamos|devolvi|devolvimos|regale|regalamos|bote|botamos|done|donamos|olvide|olvidamos|saque|guarde|guardaron|robaron|quitaron|sacaron|llevo|llevaron|botaron|vendieron|prestaron|(?:rompio|rompieron|perdio|perdieron|quedo|quedaron|olvido|olvidaron)|faltan?|deje|dejamos)';
  const CORTA_NP = '(?:y|e|pero|asi|ya|porque|pues|entonces|para|quiero|quisiera|necesito|dame|dime|haz\\w*|hagamos|arma\\w*|prepara\\w*|pon\\w*|cambia\\w*|saca\\w*|quita\\w*|manda\\w*|busca\\w*|sugiere\\w*|recomienda\\w*|inventa\\w*|genera\\w*|crea\\w*|propon\\w*|con (?:eso|esos|esas|ellos|ellas|lo|esto)|a ver|que me|como)';
  const EXC_NIEGA = r('\\b(?:(?:ya )?(?:no|ni|nunca|tampoco) (?:(?:me|nos|se|le|les|te|lo|la|aqui|aca|alla|ahi|ahora|hoy|ya) )*' + HAY_ALGO + '|(?:me )?(?:quede|estoy|ando|vine|sali|quedamos|estamos)? ?sin)((?: (?!(?:que|pero|porque|y|si|solo|tengo|hay)\\b)[a-z]+){0,8}?)(,? | mas (?:[a-z]+ )?(?=que ))(?:' + EXCEPTO + '|que )', 'g');
  const EXC_PIERDE = r('\\b(?:(?:me|nos|se|le|les|lo|la|los|las) )*' + PERDER + '((?: lo que (?:tenia|teniamos|habia|tengo|tenemos|hay|uso|usaba)| (?!(?:que|pero|porque|si|solo|tengo|hay)\\b)[a-z]+){1,9}?),? ' + EXCEPTO, 'g');
  const EXC_TODO = r('\\btod[oa]s?((?: (?!(?:que|pero|porque|y|si|solo|tengo|hay)\\b)[a-z]+){0,3}?),? ' + EXCEPTO + '((?:[a-z]+ ){1,9}?)(?:esta \\w+|(?:(?:me|nos|se|le|les|lo|la|los|las) )+' + PERDER + ')(?: (?:en|donde) (?:(?:la|el|mi|mis) )?[a-z]+)?(?= |,|$)', 'g');
  const GENERICO = r('^(?: (?:absolutamente|casi|practicamente|nada|ni|un|una|sol[oa]|alguna?|de|mas|otr[oa]s?|cosas?|ningun[oa]?s?|implementos?|equipos?|equipamiento|materiales?|elementos?|aparatos?|mucho|muchas|gran|para|entrenar|trabajar|hacer|ejercicios?|aqui|aca|alla|ahi|ahora|hoy|disponibles?|a|mano|conmigo|en|la|el|los|las|mi|mis|casa|que|usar|ocupar|tod[oa]s?|lo|demas|tenia|teniamos|tenemos|habia|tengo|hay|uso|usaba|pesas?|fierros?|maquinas?|resto|del|donde|(?:gimnasio|gym|hotel|hostal|edificio|departamento|depto|parque|plaza|oficina|pega|trabajo|colegio|club|sala|patio|pieza)))*$'), CUERPO_P = /\b(?:peso corporal|(?:el|mi)(?: propio)? (?:propio )?cuerpo|peso del cuerpo|peso de mi cuerpo)\b/;
  const EXC_SOLA = r('(^|, *|\\b(?:y|con|aqui|aca|alla|hay|tengo|tenemos|queda|e|ahora|hoy|pero|entonces|hoy) )nada (?:de nada )?(?:mas )?' + EXCEPTO.replace('mas que', 'que'), 'g');
  const CLIT = '(?:(?:me|nos|se|le|les|te|lo|la|los|las|aqui|aca|alla|ahi|ahora|hoy|ya) )*';
  const EXC_ANTES = r('(^|, *|\\b(?:y|e|pero|que|porque|aqui|aca|alla|ahi|hoy|ahora) +)((?:' + EXC_DE + ' (?:de(?=l )|de )?|(?:salvo|excepto|menos|exceptuando|quitando|descontando|sin contar|sacando) )(?:por |con |tener )?)([a-z0-9]+(?: [a-z0-9]+){0,8}?) *,? *(?:(?:en|donde) (?:[a-z]+ ){1,4}?)?' + CLIT + '(?:((?:no|ni|nunca|tampoco) ' + CLIT + HAY_ALGO + ')|(' + PERDER + '))(?= |,|$)', 'g');
  const EXC_FALTA = r('\\b(?:tengo|tenemos|hay|(?:cuento|contamos) con) (?:de )?tod[oa]s?,? (?:' + EXC_DE + ' (?:de(?=l )|de )?|(?:salvo|excepto|menos|exceptuando) )(?:por |con )?');
  function conExcepcion(texto) {
    let o = String(texto || '').normalize('NFC');
    const llano = s => [...s].map(c => { const x = c.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); return x.length === c.length ? /[.;:]/.test(x) ? ',' : /\s/.test(x) ? ' ' : x : c; }).join('');
    const nombra = s => { const x = llano(s).replace(/^ +/, '').split(/,/)[0], q = implementosEn(x)[0] || (IMPL_APP.some(([, re]) => { re.lastIndex = 0; return re.test(x); }) && { i: 0 }) || CUERPO_P.exec(x); return !!q && (q.i ?? q.index) < 34; };
    // Lo exceptuado, sin sus relativas («que dejé guardadas», «que le presté»): son de quién o de cuándo, no una pérdida.
    const sinRelativa = s => { const l = llano(s), re = r(' (?:que|donde|cuando)(?= (?!' + CORTA_NP + '\\b)[a-z]+)(?: (?!' + CORTA_NP + '(?: |,|$))[a-z0-9]+)+', 'g'); let x = '', p = 0; for (const m of l.matchAll(re)) { if (/\b(?:asi|ya|es|para|si|creo|antes|por|mas|hasta|desde)$/.test(l.slice(0, m.index)) || /, *[a-z ]*$/.test(l.slice(0, m.index)) && !nombra(l.slice(0, m.index).split(',').pop())) continue; x += s.slice(p, m.index) + ' ,'; p = m.index + m[0].length; } return x + s.slice(p); };
    // «Tengo de todo menos X»: le falta X, y nada más.
    { const l = llano(o), m = EXC_FALTA.exec(l); if (m && nombra(o.slice(m.index + m[0].length))) o = o.slice(0, m.index) + 'no tengo ' + o.slice(m.index + m[0].length).replace(/^l(?= )/, 'el'); }
    // Lo exceptuado va antes: «aparte de X no tengo nada», «salvo X, me robaron todo». Queda igual que con el orden corriente.
    { let l = llano(o), m; EXC_ANTES.lastIndex = 0;
      while ((m = EXC_ANTES.exec(l))) {
        const i0 = m.index + m[1].length, i1 = m.index + m[0].length, np = o.slice(i0 + m[2].length, i0 + m[2].length + m[3].length).replace(/^l(?= )/, 'el'), pierde = !!m[5]; let fin = i1, w; EXC_ANTES.lastIndex = i0 + 3; if (!nombra(np)) continue;
        while ((w = /^ +[a-z]+/.exec(l.slice(fin))) && GENERICO.test(' ' + w[0].trim()) && !/^ +(?:para|a|en)$/.test(w[0])) fin += w[0].length;
        const gap = l.slice(i1, fin); if (pierde ? /\btod[oa]s?\b|\blo demas\b|\bel resto\b/.test(gap) : /\b(?:nada|ningun[oa]?|cosas?|otr[oa]s?)\b/.test(gap)) o = o.slice(0, i0) + 'solo tengo ' + sinRelativa(np.trim()) + ' , ' + o.slice(fin);
        else if (!pierde && implementosEn(l.slice(i1).split(',')[0]).length) o = o.slice(0, i0) + 'tengo ' + np.trim() + ' , ' + o.slice(i0 + m[2].length + m[3].length); else continue;
        l = llano(o); EXC_ANTES.lastIndex = i0 + 10;
      } }
    for (const [re, k] of [[EXC_TODO, 2], [EXC_NIEGA, 1], [EXC_PIERDE, 0]]) {
      let l = llano(o), m; re.lastIndex = 0;
      while ((m = re.exec(l))) {
        const fin = m.index + m[0].length;
        if (k === 2) { if (GENERICO.test(m[1]) && nombra(m[2])) { o = o.slice(0, m.index) + 'solo tengo ' + m[2].trim().replace(/^l(?= )/, 'el') + ' , ' + o.slice(fin); l = llano(o); re.lastIndex = m.index + 10; } continue; }
        const gap = m[1], resto = o.slice(fin).replace(/^l(?= )/, 'el'), mas = k === 1 && / mas (?:([a-z]+) )?$/.exec(m[2] || ''), cola = nombra(resto) ? resto : mas && mas[1] && nombra(mas[1]) ? ' ' + mas[1] + ' ' + resto : null;
        if (cola === null || (k === 1 && m[0].endsWith('que ') && !mas && !/(?:mas|otra cosa) que $/.test(m[0]))) continue;
        const todo = k === 0 && !/\btod[oa]s?\b|\blo demas\b|\bel resto\b/.test(gap) ? false : GENERICO.test(gap.replace(/ (?:en|donde|por)(?: [a-z]+){1,6}$/, ''));   // el lugar, sea cual sea, no le pone nombre a lo negado
        if (todo) o = o.slice(0, m.index) + 'solo tengo ' + sinRelativa(cola);
        else if (implementosEn(gap).length) { const g = m.index + m[0].indexOf(gap, 0) + gap.length; o = o.slice(0, g) + ' , tengo ' + sinRelativa(cola); }
        else continue;
        l = llano(o); re.lastIndex = m.index + 10;
      }
    }
    { const l = llano(o), m = r('\\b(?:no|ni|tampoco) (?:(?:me|nos|aqui|aca|alla|ahora|hoy) )*' + HAY_ALGO + ' nada mas ?, ?(?=(?:solo|solamente|unicamente|puro|pura) )').exec(l); if (m && nombra(o.slice(m.index + m[0].length).replace(/^\S+ /, ''))) o = o.slice(0, m.index) + 'solo tengo ' + o.slice(m.index + m[0].length).replace(/^\S+ (?:tengo |hay )?/, ''); }
    { const l = llano(o); let m; EXC_SOLA.lastIndex = 0; if ((m = EXC_SOLA.exec(l)) && nombra(o.slice(m.index + m[0].length))) o = o.slice(0, m.index) + m[1].replace(/(?:hay|tengo|tenemos|queda|con) $/, '') + 'solo tengo ' + sinRelativa(o.slice(m.index + m[0].length).replace(/^l(?= )/, 'el')).replace(/ (?:tengo|hay|tenemos|me queda)(?= *(?:$|[,.]))/i, ''); }
    return o;
  }

  /* ---------- Vuelta G1 (26-12): lo que todavía no ocurre ----------
     Una condición («si el lunes no…»), una duda («tal vez me quede sin…»), un plan («pienso vender…») o un tiempo por venir («en marzo no voy a tener…») no son el inventario de hoy.
     Se mira por cláusulas del trozo entero, ANTES de partirlo en frases: así ni lo que va entre medio ni el corte separan la marca de su verbo.
     Las listas son palabras de la gramática y del calendario, completas; ninguna es de implementos ni de lugares. */
  const SEGUNDA = '(?:(?:no|me|nos|te|lo|la|le|se|es que|tu|de verdad) )*(?!(?:las|los|mas|tres|seis|dos|antes|despues|entonces|mis|tus|sus|es|otras|unas|(?:lun|mart|juev|viern|miercol)es|meses|semanas|clases|vacaciones|mancuernas|bandas|barras|pesas|sillas|poleas|maquinas|cuerdas|ligas|gomas)\\b)(?:[a-z]+[ae]s|se pued[ea]|es posible|fuera posible|parece|mal no recuerdo|no me equivoco)\\b';
  const ES_SI = /\b(?:ahora|hoy|aca|aqui|alla|ahi|eso|esta vez|yo|tambien|ya|claro que|creo que|digo que) $/;   // «ahora sí tengo»: afirma
  const CONDICION = r('(?:\\b(?:a ver|no se|depende(?: de)?|quien sabe|veamos|por) )?\\b(?:si|cuando(?! (?:(?:yo|no|me|lo|la|los|las|nos) )*[a-z]+(?:o|oy)\\b))(?! ' + SEGUNDA + ')(?! (?:una?|un[oa]s) [a-z]+(?: (?:y|,)|$))(?= )|\\ben (?:el )?caso (?:de |que )|\\b(?:suponiendo|supongamos|supon|imaginate|imaginemos|imagina|pongamos|digamos) que\\b|\\b(?:siempre y cuando|siempre que|con tal(?: de)? que|a menos que|salvo que|a no ser que|apenas|en cuanto|una vez que|el dia que|ojala|temo que|(?:temo|me da miedo)(?= [a-z]+(?:ar|er|ir)(?:me|nos|se)?\\b)|no vaya a ser que)\\b|(?:^| )de no (?=[a-z]+(?:ar|er|ir)\\b)', 'g');
  const DUDA_HAY = /\b(?:a lo mejor|tal ?vez|quizas?|capaz(?: que)?|puede (?:ser )?que|podria ser que|(?:es|sea|seria|muy|bien|mas|lo) (?:posible|probable) (?:es )?que|lo mas (?:posible|probable|seguro)|(?:posible|probable|eventual|seguramente)(?:mente)?|de repente|por ahi|en una de esas|a la mejor|igual y)\b/g;
  const OBTENER = '(?:vender|comprar|prestar|devolver|regalar|arrendar|conseguir|encargar|botar|donar|perder|recuperar|traer|llevar|deshacer|desarmar|guardar|quedar|tener|mudar|trasladar|ir)(?:me|nos|se|te|le)?(?:l[oa]s?)?';
  const DESEO = r('\\b(?:quiero|queremos|quisiera|me gustaria|nos gustaria|necesito|falta|debo|(?:tengo|tenemos) (?:ganas|que)) (?:en |de )*' + OBTENER + '(?= |$)', 'g');
  const PLAN = r('\\b(?:(?:pienso|piensan?|pensamos|planeo|planeamos|pretendo|espero|esperamos|intentare|(?:estoy|estamos|ando) (?:pensando|viendo|evaluando|planeando)|(?:tengo|tenemos) (?:pensado|planeado|la idea)|quieren?) (?:en |de |si |como )*|(?:voy|va|vamos|van) a )' + OBTENER + '(?= |$)', 'g');
  const FUTURO = '(?:(?:tendr|habr|podr|pondr|vendr|saldr|dispondr|querr|dejar|estar|quedar|faltar|contar|perder|vender|prestar|devolver|comprar|conseguir|encontrar|andar|recuperar|traer|quitar|llegar|trasladar|mudar|viajar|regalar|arrendar)(?:e|a|as|an|emos|ia|ias|ian|iamos)|ir(?:e|emos|an|ia|iamos)|ser(?:a|an|ia|ian))';
  const DIA_S = '(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)', MES = '(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)', EPOCA = '(?:verano|invierno|otono|primavera|vacaciones|navidad|ano nuevo|pascua|semana santa|fiestas?(?: patrias)?|feriados?|' + MES + ')', LAPSO = '(?:dias?|semanas?|mes|meses|anos?|temporadas?|vez|' + DIA_S + '|' + EPOCA + ')';
  const POR_VENIR = r('\\b(?:pasado )?manana\\b|\\b(?:el|este|para el|proximo) ' + DIA_S + '\\b|\\b(?:proxim|otr|subsiguiente|siguiente)[oa]?s? ' + LAPSO + '\\b|\\b' + LAPSO + ' (?:que vienen?|entrante|proxim[oa]|siguiente)\\b|\\b(?:en|para|hacia|durante|llegando)(?: (?:el|la|las|los))? ' + EPOCA + '\\b|\\b(?:el|la|las|los) ' + EPOCA + '\\b|\\b(?:dentro de|en|de aqui a|de aca a) (?:un|una|unos|unas|dos|tres|cuatro|cinco|seis|pocos|pocas|\\d+)(?: (?:par de|pocos|pocas))? (?:dias|semanas?|mes|meses|anos?)\\b|\\b(?:a|para) (?:fin|fines|mediados|principios) de (?:mes|ano|semana|' + MES + ')\\b|\\b(?:mas adelante|mas tarde|mas rato|algun dia|un dia de estos|pronto|a futuro|en el futuro|para la proxima)\\b', 'g');
  const YA_FUE = '(?:' + DIA_S + '|manana|semana|mes|ano|' + EPOCA + ')', NO_VIENE = r('\\b(?:estoy|estamos|ando|andamos|sigo|seguimos|es|sea|ya|ahora|recien|pleno|plena|plenas)(?: (?:ya|de|en|el|la|las|los|pleno|plena|plenas))* ' + EPOCA + '\\b|\\b(?:de|en|por|toda) la manana\\b|\\besta manana\\b|\\b(?:desde|hasta|antes de)(?: el| la| los| las|l)? ' + YA_FUE + '\\b|\\b(?:el |la )?' + YA_FUE + ' pasad[oa]\\b|\\b(?:en|el|la) ' + EPOCA + ' (?:pasad[oa]|anterior|antepasad[oa])\\b', 'g');
  const YA_PASO = r('\\b(?:zpaso|perdi|perdimos|vendi|vendimos|preste|prestamos|devolvi|devolvimos|bote|done|olvide|me (?:olvide|quede)|(?:me|nos|le|les) (?:robaron|quitaron|sacaron|regalaron|prestaron|pasaron|dieron|trajeron|llego|llegaron|dejaron|falto|faltaron)|se (?:me |nos |le )?(?:rompio|rompieron|perdio|perdieron|quedo|quedaron|olvido|olvidaron|corto|cortaron|quebro|echo a perder|llevo|llevaron)|compre|compramos|consegui|conseguimos|arrende|traje|trajimos|deje|dejamos|termine)\\b');
  const DE_AHORA = /\b(?:hoy|ahora(?! (?:el|en|para)\b)|altiro|por el momento)\b/;
  // Una duda delante de lo que falta en presente («quizás ya no tengo…», «de repente no hay…») no lo vuelve por venir: la tarjeta pregunta antes de guardar.
  const HOY_FALTA = r('\\b(?:no (?:me |nos )?(?:tengo|tenemos|hay|quedan?|cuento|contamos|estan?)|(?:estoy|estamos) sin|me faltan?)\\b');
  // Lo que dice es de tener, haber, conseguir o perder algo: lo único que puede ser un comentario sobre el equipo. «Y si hacemos…», «y si cambiamos…» proponen, y siguen su camino.
  const DEL_HABER = r('\\b(?:teng[oa]\\w*|tien\\w+|tenemos|tener\\w*|tendr\\w+|tuv\\w+|teni\\w+|hay|haya|habra|habria|hubiera|hubiese|(?:contar\\w*|cuent[oe]n?|contamos) con|dispon\\w+|qued\\w+|falt\\w+|fall\\w+|perd\\w+|pierd\\w+|vend\\w+|prest\\w+|devol\\w+|devuel\\w+|regal\\w+|arriend\\w+|arrend\\w+|rob\\w+|(?:quit|sac|dej|llev|bot|don)(?!amos|emos|as\\b|es\\b|ame|ala|alo|amela|amelo)\\w+|romp\\w+|quebr\\w+|quieb\\w+|encuentr\\w+|encontr\\w+|compr\\w+|consig\\w+|consegu\\w+|recuper\\w+|trai\\w+|tra(?:er|ig|j)\\w*|guard\\w+|olvid\\w+|entreg\\w+|retir\\w+|pid\\w+ (?:de vuelta|devuelt\\w+)|cerr\\w+|cierr\\w+|(?:and|est|entren|sig|segu|vien|veng|lleg|viv)\\w+ sin)\\b');
  const EQUIPO = t => implementosEn(t).length > 0 || IMPL_APP.some(([, re]) => { re.lastIndex = 0; return re.test(t); }) || /\b(?:gimnasio|gym|pesas?|maquinas?|equipos?|equipamiento|implementos?|fierros?|sin nada)\b/.test(t), COMENTA = t => DEL_HABER.test(t) || EQUIPO(t) && /\bsin\b/.test(t) && !r('\\b(?:' + PIDE + '|' + CAMB + '|' + SACA + '|' + ENTRENEMOS + ')\\b').test(t);
  // Por cada trozo (lista de palabras), qué palabras son de algo que no ocurre: 1 tiempo, 2 duda, 4 condición, 8 plan, 16 deseo. siAfirma: todo «si» del mensaje traía tilde. futuros: los verbos que traían la tilde de futuro.
  function noOcurre(trozos, futuros, siAfirma, pasados) {
    const PASO_YA = r('(?:' + YA_PASO.source + ')' + (pasados.length ? '|\\b(?:' + pasados.join('|') + ')\\b(?! (?:de|en) [a-z]+r(?:l[oa]s?)?\\b)' : ''));
    const marca = (re, s) => { re.lastIndex = 0; const m = re.exec(s); return m ? { i: m.index, fin: m.index + m[0].length } : null; };
    const FUT = r('\\b(?:' + [FUTURO, ...futuros].join('|') + ')\\b', 'g'), ABRE = r('^(?:y|e|pero|o|ni)? ?(?:' + [POR_VENIR, DUDA_HAY, CONDICION].map(x => '(?:' + x.source + ')').join('|') + ')');
    let sigue = 0;   // «si me cambio de casa, | ando sin barra»: la marca sola, o la condición sin su resultado, vale también para el trozo que viene
    return trozos.map(ps => {
      const s = ps.join(' '), out = ps.map(() => 0), cortes = [0]; let hereda = sigue, queda = 0; sigue = 0;
      for (const m of s.matchAll(/ (?=[a-z])/g)) { const x = s.slice(m.index + 1); if (/^(?:pero|porque|pues|aunque|sino|entonces|asi que|ya que|es que|y (?:hoy|ahora|aca|aqui|por ahora|mientras tanto))\b/.test(x) || (/^(?:y|e|pero|o) /.test(x) && ABRE.test(x))) cortes.push(m.index + 1); }
      cortes.push(s.length + 1);
      cortes.slice(0, -1).forEach((a, k) => {
        const g = s.slice(a, cortes[k + 1]).trimEnd(), pasado = PASO_YA.test(g), t0 = g.replace(NO_VIENE, m => '#'.repeat(m.length)), t = marca(POR_VENIR, t0) || marca(FUT, g), pinta = (i, fin, v) => { let p = 0; ps.forEach((w, j) => { if (p >= a + i && p < a + fin) out[j] |= v; p += w.length + 1; }); };
        if (!g) return;
        const propone = !t && PROPONE(g), c = propone ? null : [...g.matchAll(CONDICION)].find(m => !(siAfirma && /\bsi$/.test(m[0])) && !ES_SI.test(g.slice(0, m.index)) && !/^(?:si|cuando) (?:[a-z]+ ){0,3}zpaso\b/.test(g.slice(m.index).replace(/^(?:a ver|no se|por) /, '')) && !(/^(?:cuando|apenas|en cuanto|una vez que|el dia que)$/.test(m[0].trim()) && PASO_YA.test(g.slice(m.index).split(' ').slice(0, 7).join(' ')))), d = propone ? null : marca(DUDA_HAY, g), seguro = !t && (pasado || HOY_FALTA.test(g)), pl = marca(PLAN, g), de = marca(DESEO, g);
        const antes = i => i > 0 && !YA_PASO.test(g.slice(0, i)) && !DE_AHORA.test(g.slice(0, i));
        if (c) { pinta(c.index, g.length, 4); if (antes(c.index) && !/^por /.test(c[0])) pinta(0, c.index, 4); }
        if (d && !seguro) { pinta(d.i, g.length, 2); if (antes(d.i)) pinta(0, d.i, 2); }
        if (pl && !DE_AHORA.test(g)) pinta(0, g.length, 8); else if (de && !DE_AHORA.test(g)) pinta(0, g.length, 16);
        if (t && !pasado && !DE_AHORA.test(g)) pinta(0, g.length, 1); else if (t && (c || d)) pinta(t.i, t.fin, 1);
        if (hereda && k === 0 && !c && !pasado && !DE_AHORA.test(g) && !/^(?:pero|porque|sino|aunque|ya que|es que|aca|aqui)\b/.test(g)) { pinta(0, g.length, hereda); if (/^(?:por|en|con|de|a|al|segun|como|donde)\b/.test(g) && g.split(' ').length < 6) queda = hereda; }
        const solo = (...xs) => !tapar(g, xs.filter(Boolean)).replace(/\b(?:y|e|pero|oye|bueno|que|si|no|es|el|la|para|yo|o)\b/g, ' ').trim();
        if (k === cortes.length - 2) sigue = c && !d && /^(?:(?:y|e|pero|oye|bueno|que|ya|mira|fijate) )*$/.test(g.slice(0, c.index)) && !/^(?:a ver|no se|ojala)/.test(c[0]) ? 4 | (t ? 1 : 0) : d && solo(d, t) ? 2 : t && !pasado && solo(t) ? 1 : queda;
      });
      return out;
    });
  }
  // Verbos con la tilde del futuro («alcanzaré», «me quitarán»), antes de que se pierda la tilde.
  const conTildeFutura = texto => unicos((String(texto || '').toLowerCase().normalize('NFC').match(/[\p{L}]+/gu) || []).filter(w => /(?:ar|er|ir|dr|br)(?:é|á|ás|án)$/.test(w) && w.length > 4 && !/^(?:entré|entrené|retiré|logré|compré|mejoré|miré|paré|preparé|tiré|esperé|quizás?|detrás|atrás|además)$/.test(w)).map(sinTildes));

  // Y los del pasado («quebró», «vendí»), por la misma razón.
  const conTildePasada = texto => unicos((String(texto || '').toLowerCase().normalize('NFC').match(/[\p{L}]+/gu) || []).filter(w => w.length > 3 && /(?:ó|í|[^aei]é|[^r]é)$/.test(w) && !/^(?:aqu[ií]|all[ií]|as[ií]|ah[ií]|porqué|café|bebé|esté|olé|quizá|tras?pié)$/.test(w) && !/(?:ar|er|ir|dr|br)é$/.test(w) || /^(?:retiré|compré|logré)$/.test(w)).map(sinTildes)).concat((sinTildes(texto).match(/\b[a-z]{2,}(?:aron|ieron|eron)\b/g) || [])).filter(w => DEL_HABER.test(w));
  // Propone entrenar algo: «hacemos piernas», «trabajemos 20 minutos».
  const ENTRENEMOS = '(?:ha(?:ce|ga)mos|trabaj[ae]mos|entren[ae]mos|cambi[ae]mos|prob[ae]mos|part(?:i|a)mos con)', PROPONE = t => r('\\bsi (?:hoy |mejor |ahora )*' + ENTRENEMOS + '\\b(?! de\\b)').test(t) || [...t.matchAll(r('\\b(?:' + ENTRENEMOS + '|me toca|nos toca)(?: [a-z0-9]+){0,3}? (?:' + GRUPO + '|rutinas?|sesion|ejercicios?|circuito|\\d+ min\\w*|media hora|una hora|el ' + ORDINAL + ')\\b', 'g'))].some(m => !/\b(?:que|como|cual|donde|cuando|lo que)(?: [a-z]+)? $/.test(t.slice(0, m.index)));

  // Parte un mensaje sin comas en frases: antes de cada verbo que pide y de lo que abre otra idea. out.de: de qué trozo y desde qué palabra viene cada una.
  function frasesDe(t) {
    const out = []; out.trozos = []; out.de = []; const ITEM = '(?:(?:el |la |los |las )?(?:' + ORDINAL + '|[1-9])|(?:el|la) [a-z]{4,})';   // «el segundo, el tercero y el cuarto» es una lista, no tres frases
    const LISTA = r('^((?:[^,]*\\b(?:' + CAMB + '|' + SACA + ')\\b)?[^,]*) , (?:y )?(?=(?:' + ITEM + '|(?:el |la )?(?:' + NP + '))(?: ,| y | por |$))');
    const UN_L = '(?:(?:el|la) )?(?:' + ORDINAL + '|' + NP + '|[1-9])', PURA = r('^' + UN_L + '(?:(?: ,)?(?: y)? ' + UN_L + ')+$'), conEl = x => x.replace(/,/g, ' ').split(/ +(?:y +)?/).filter(w => w && !/^(?:el|la|y)$/.test(w)).map(w => 'el ' + w).join(' y ');   // «uno, dos y cuatro» → «el uno y el dos y el cuatro»
    const enLista = s => {
      const m = V_CAMBIA.exec(s); if (!m) return s; let a = s.slice(0, m.index), b = s.slice(m.index), q = /^(.*?)( por .*| sin .*| con .*| ,(?! (?:y )?(?:(?:el|la) )?[a-z0-9]+(?: |$)).*)?$/.exec(b.slice(m[0].length).trim());
      if (PURA.test(a.trim())) a = conEl(a.trim()) + ' '; if (q && PURA.test(q[1].trim())) return a + m[0] + ' ' + conEl(q[1]) + (q[2] || '');
      for (let k = 0; k < 12; k++) { const j = b.replace(LISTA, (x, y) => /\b(?:por|no|digo|perdon|mejor)\b/.test(y) || !y.slice(m[0].length).trim() ? x : y + ' y '); if (j === b) break; b = j; } return a + b; };
    enLista(t.replace(/\s+/g, ' ')).replace(r(' , (?:y )?(?=' + ITEM + ' (?:,|y|por) )', 'g'), ' y ').split(',').forEach(tr => {
      let cur = [], usadas = 0; const ps = tr.trim().split(' ').filter(Boolean), nT = out.trozos.push(ps) - 1, corta = () => { if (cur.length) { out.push(cur.join(' ')); out.de.push([nT, usadas]); usadas += cur.length; } cur = []; };
      ps.forEach((w, i) => {
        const resto = ps.slice(i).join(' '), ant = cur[cur.length - 1], verbo = r('^(?:' + CAMB + '|' + SACA + '|' + PIDE + ')\\b').test(resto) && !/^(?:quiero|quisiera) decir\b/.test(resto) || /^mejor (?:un|uno|una|otro|otra|algo)\b/.test(resto);
        const abre = /^(?:pero|porque|aunque|entonces|asi que|ya que|es que|pues)\b/.test(resto) || /^(?:estoy|ando|hoy (?:no|ando|estoy|quiero|cambia|dame|tengo|hice|solo)|ahora (?:cambia|dame|quiero|pon)|(?:ya )?no (?:tengo|puedo|me)|me (?:aburr|cans|gust|cuest|fue|falta|sient)|(?:y )?(?:acort|recort|achic|reduz|reduc|abrevi|alarg|prolong|extiend)(?:a|e|ela|elo)(?:me)?(?:la|lo)?|dejal[oa]|dejame|deja|tengo|que (?:no )?(?:sea|sean|dure|use|usen|tenga))\b/.test(resto) || /^y (?:me|ahora|hoy|despues|luego|quiero|dame|pon|ponme|cambia\w*|deja\w*|que|no|solo|tengo)\b/.test(resto) || /^(?:y )?(?:dime|cuentame|explicame) (?:cuant|cual|que|como|por que|donde)/.test(resto) || (/^cuant[oa]s? (?:me|falta|queda|rondas|series|minutos|tiempo)/.test(resto) && !/^(?:dime|saber|se|de|en|a|para|por|con|y|cada)$/.test(ant)) || /^y (?:cuant[oa]s?|cual(?:es)?|como|por que|donde)\b/.test(resto) || r('^y (?:' + CAMB + '|' + SACA + ')\\b').test(resto);
        const cuenta = verbo && r('^(?:(?:inter)?cambiar|re?emplazar|su(?:b|bs)?stituir|sacar|quitar|eliminar)' + PRON + '\\b').test(resto) && [PRETERITO, MARCA_PASADO, IMPERFECTO, OTRO_QUIERE].some(x => x.test(cur.join(' '))) || (w === 'queria' && MARCA_PASADO.test(cur.join(' ')));   // «me tocó | cambiar» va junto
        if (cur.length && !cuenta && !NIEGA_CRUZA(cur.join(' '), resto) && ((verbo && !PEGA.has(ant) && !(/^(?:cambie|saque|quite|reemplace)\b/.test(w) && MARCA_PASADO.test(cur.join(' ')))) || (abre && !(/^me falta/.test(resto) && /\bcuant[oa]s?\b/.test(cur.join(' '))) && !/^(?:que|quiero|y|no|si|de|para|por|el|la|los|las|lo|me)$/.test(ant)))) corta();
        cur.push(w);
      }); corta();
    });
    return out;
  }
  // «saca X y pon Y», «pon X en vez de Y», «en vez de Y quiero X» → «cambia Y por X».
  function enUnaForma(t) {
    const art = a => a === 'de la' ? 'la ' : a === 'del' ? 'el ' : a === 'de los' ? 'los ' : a === 'de las' ? 'las ' : '', P = '(?:' + PIDE + '|' + SUMA + '|mejor)', EN = 'en (?:vez|lugar|cambio) (del|de los|de las|de la|de)';
    t = t.replace(r('(^ ?|, ?|\\b(?:y|hoy|ahora|creo que) )tengo que (?=(?:cambiar|re?emplazar|su(?:b|bs)?stituir|sacar|quitar)' + PRON + '\\b)', 'g'), '$1quiero ').replace(r('(\\bpor\\b.*?) (?:,|y|,? ?pero) ((?:el |la )?(?:' + ORDINAL + '|' + NP + ')) no(?= ?(?:,|$))'), '$1 , no toques $2').replace(/(\b(?:tod[oa]s?|circuito)\b[^,]*?) ?(?:,|y|,? ?pero) ((?:el|la) [a-z]+(?: [a-z]+)?) no(?= ?(?:,|$))/, '$1 , no toques $2');   // «y el tercero no», «todo, pero la plancha no»
    t = t.replace(/ (?:,|pero|y|,? pero) ((?:de |con |por )?(?:(?:el|la|los|las) )?[a-z]+(?: [a-z]+)?) no(?= ?(?:,|$))/g, (m, x) => / no$/.test(x) || r('\\b(?:' + CAMB + '|' + SACA + '|' + ORDINAL + ')\\b').test(x) ? m : ' pero que no sea ' + x);   // «pero piernas no»
    const sinPor = y => !/\bpor\b/.test(y), GRADO = '((?:un poco |algo |bastante )?(?:mas|menos) [a-z]+)', PONE = '\\b(?:pon|haz|deja|quiero|necesito)(?:me)?', grado = (m, x, g) => (FACIL.test(g) || DIFICIL.test(g)) && !/\b(?:rutina|sesion|circuito|entrenamiento|algo|uno|una)\b/.test(x) ? 'cambia ' + x + ' por uno ' + g : m;
    // «ponme el segundo más fácil», «hazme más difícil la plancha»
    return t.replace(r(PONE + ' ((?:el|la|los|las) [^,]+?) ' + GRADO + '(?= ?(?:,|$))'), grado).replace(r(PONE + ' ' + GRADO + ' ((?:el|la|los|las) [^,]+?)(?= ?(?:,|$))'), (m, g, x) => grado(m, x, g)).replace(/\b(?:pon|haz|deja|pasa)(?:me)?(?:l[oa]s?)? ((?:todo|todos|todas)(?: el circuito| los ejercicios)?|el circuito) (?=(?:sin|con|a) )/g, 'cambia $1 ').replace(/\bpasa(?:me)?(l[oa]s?) a(?:l)? /g, 'cambia$1 por ')
      .replace(r('\\b' + P + ' ((?:(?!\\ben\\b)[^,])+?) en (?:el (?:ejercicio |lugar |puesto |numero )?|la |lugar |puesto )(' + ORDINAL + '|' + NP + ')(?= ?(?:,|$))'), (m, x, n) => 'cambia el ' + n + ' por ' + x)   // «pon otro en el dos»
      .replace(r('\\b' + EN + ' ((?:(?!\\b(?:' + PIDE + '|mejor)\\b)[^,])+?),? (?:y |yo |hoy )*' + P + ' (?:hacer |que sea |que pongas |que me (?:des|pongas) )?([^,]+)'), (m, a, y, x) => 'cambia ' + art(a) + y.trim() + ' por ' + x)
      .replace(r('\\b' + P + ' (?:hacer |que me (?:des|pongas) )?([^,]+?) ' + EN + ' ([^,]+)'), (m, x, a, y) => r('\\b' + CAMB + '\\b').test(x) ? m : 'cambia ' + art(a) + y + ' por ' + x)
      .replace(r('\\b' + SACA + ' ([^,]+?),? (?:y |mejor )*(?:' + PIDE + '|' + SUMA + ') ([^,]+)'), (m, y, x) => sinPor(y) ? 'cambia ' + y + ' por ' + x : m);
  }

  /* Duración de lo que hay hoy: «déjame la rutina en veinte minutos», «acórtala», «que dure media hora». Devuelve {ajuste, minutos, duda} o null. */
  const REF_RUT = '(?:la|mi|esta|el|este|esa|toda la|todo el) (?:rutina|sesion|circuito|entrenamiento|entreno|pauta)(?: de hoy)?';
  const V_ACORTA = /\b(?:acort|recort|achic|reduc|reduz|abrevi|resum)\w*/, V_ALARGA = /\b(?:alarg|prolong|extiend|extend|aument)\w*|\bestira(?:la|mela)\b/;
  function leerDuracion(pool, h, t) {
    // «Quítale una ronda», «hoy solo dos rondas»: es acortar. Cuánto, se elige entre las rondas que se pueden.
    if (/\brondas?\b/.test(t) && !/\b(?:descans\w*|pausas?)\b/.test(t)) return r('\\b(?:' + SACA + '|baja\\w*|resta\\w*|menos|solo|acort\\w*|recort\\w*)\\b').test(t) ? { ajuste: 'acortar', minutos: 0, duda: '' } : r('\\b(?:' + SUMA + '|agregale|sumale|sube\\w*|otra ronda|rondas? mas|mas rondas?)\\b').test(t) ? { ajuste: 'alargar', minutos: 0, duda: '' } : null;
    if (/\b(?:descans\w*|pausas?|series?|segundos?|repeticion\w*|reps|rondas?|peso|carga|ultim[oa]s? \d+)\b/.test(t) || nombresEn(pool, t, h.circuito).some(x => x.hoy) || lugaresEn(t, h.circuito.length).pos.length) return null;
    const x = numerosEnCifras(t.replace(/\b(cinco|ocho|diez)(?= min)/g, m => String(NUM_PAL[m]))), ref = r('\\b' + REF_RUT + '\\b').test(x), unica = /\b(?:una|otra) (?:rutina|sesion)\b/.test(x);
    let min = intencionLocal(x).minutos; const suelto = /\b(?:en|a|de|dure|hasta) (\d{2,3}|diez|quince|veinte|veinticinco|treinta|cuarenta|cincuenta|sesenta)(?: y (cinco))?\b(?! ?(?:kg|kilos?|rep|series?|seg))/.exec(x);
    if (!min && suelto) min = /^\d/.test(suelto[1]) ? +suelto[1] : DECENAS[suelto[1]] + (suelto[2] ? 5 : 0);
    const acorta = V_ACORTA.test(x), alarga = V_ALARGA.test(x), CORTA = /\bmas (?:cort|breve|rapid)\w*|\bdure (?:un poco |bastante )?menos\b|\bmenos (?:larg\w*|tiempo)\b/, LARGA = /\bmas (?:larg\w*|tiempo)\b|\bdure (?:un poco |bastante )?mas\b|\bmenos cort\w*/;
    const deja = /\b(?:deja|dejar|haz|hazme|ajusta|ajustar|baja|sube|hace|pon|ponme|pasa|cambia|adapta)(?:me)?(?:la|lo)?\b/.test(x), clitico = /\b(?:deja|haz|ajusta|baja|sube|pasa|adapta|pon)(?:me)?(?:la|lo)\b/.test(x), dure = /\bque (?:me |la rutina |la sesion |el entrenamiento )?(?:dure|quede|sea) (?:solo |unos |como )?(?:en |de )?(?:\d|media|una hora|un cuarto|menos|mas)|\b(?:dure|durar)\b/.test(x);
    const da = (ajuste, minutos, duda) => ({ ajuste, minutos: minutos || 0, duda: duda || '' });
    const mas = /\b(?:\d+ ?min\w*|media hora|un cuarto de hora|una hora) (mas|menos)\b/.exec(x);
    if (mas && (ref || clitico || acorta || alarga || V_PIDE.test(x) || /\b(?:de|a la) rutina\b/.test(x) || /\btengo\b/.test(x)) && !/\bmas (?:o menos|tarde)\b/.test(x)) return da(mas[1] === 'mas' ? 'alargar' : 'acortar', min);
    if (acorta || alarga) {
      const objeto = ref || /\b\w+(?:la|lo)\b/.test((x.match(V_ACORTA) || x.match(V_ALARGA))[0]) || min; if (!objeto) return null;
      if (!min) return da(acorta ? 'acortar' : 'alargar', 0);
      if (/\b(?:a|hasta|de) (?:los |unos |solo |como )*(?:\d|media|una|un cuarto|diez|quince|veint|trein|cuaren|cincuen|sesen)/.test(x) || dure) return da('dejar_en', min);
      return da(acorta ? 'acortar' : 'alargar', min, /\ben (?:los |unos |solo )*(?:\d|media|una|un cuarto|veint|trein|quince)/.test(x) ? 'en' : '');
    }
    const comp = CORTA.test(x) ? 'acortar' : LARGA.test(x) ? 'alargar' : '';
    if (comp && (ref || clitico || unica || dure || /\b(?:algo|tengo|rutina|sesion)\b/.test(x)) && !/\botra\b/.test(x)) return min ? da('dejar_en', min) : da(comp, 0);
    if (min && (dure || clitico && /\b(?:en|a|de) /.test(x) || ref && (deja || /\b(?:en|a) (?:solo |unos |como )*(?:\d|media|una hora|un cuarto|diez|quince|veint|trein|cuaren|cincuen|sesen)/.test(x)))) return da('dejar_en', min);
    if (!min && deja && ref && /\b(?:en|a|de)$/.test(x.trim())) return da('dejar_en', 0);
    if (!min && /\b(?:poco|menos) tiempo\b|\bapurad[oa]\b|\bno tengo (?:mucho |tanto )?tiempo\b/.test(x)) return da('acortar', 0);
    return null;
  }

  /* De un texto saca una orden (forma de DISENO §2). NO decide seguridad: la app corre antes la capa de alarma y de dolor.
     textos = {oido, limpio}. extra (todo opcional): {perfil, confirmados, implementos, pedido, zonas}. Nunca lanza. */
  function ordenLocal(pool, hoy, textos, extra) {
    try {
      const x = typeof textos === 'string' ? { oido: textos } : objeto(textos), oido = String(x.oido || x.limpio || ''), limpio = String(x.limpio || ''), e = objeto(extra);
      const a = leerOrden(pool, hoy, oido, e, false); if (!limpio.trim() || a.firme) return a.orden;
      // La versión limpia solo manda si entiende un cambio que lo oído no dejó ver. Lo ambiguo de lo oído no se resuelve adivinando.
      const b = leerOrden(pool, hoy, limpio, e, true), nota = o => o.intencion !== 'cambiar_ejercicios' ? (o.intencion === 'no_entendido' ? 0 : 1) : 2 + (o.cuales.modo !== 'ninguno' ? 2 : 0) + (o.cuales.modo !== 'ninguno' && !o.por.cortado ? 1 : 0);
      if (r('\\b' + PASO + '\\b').test(marcarPasado(oido)) || a.orden.cuales.duda || a.orden.cuales.ausente || a.orden.queda || (a.orden.intencion === 'cambiar_ejercicios' && a.orden.cuales.modo !== 'ninguno')) return a.orden;
      return (b.orden.intencion === 'cambiar_ejercicios' && nota(b.orden) > nota(a.orden)) || (a.orden.intencion === 'no_entendido' && !['no_entendido', 'conversar'].includes(b.orden.intencion)) ? b.orden : a.orden;
    } catch (err) { return ordenVacia(); }
  }
  // Devuelve {orden, firme}. firme: la lectura no depende de la limpieza (no tocar, pasado, pregunta, pauta, duración).
  function leerOrden(pool, hoy, texto, e) {
    texto = conExcepcion(texto);   // vuelta G1: «no tengo nada más que X» se lee como «solo tengo X», aquí y en los otros dos lugares
    const h = hoySano(hoy), n = h.circuito.length, perfil = objeto(e.perfil), conf = confirmadosValidos(pool, e.confirmados), o = ordenVacia(), previoPedido = objeto(e.pedido);
    let noEx = NADA_EXCLUIDO(), exRutina = NADA_EXCLUIDO(), noNada = false;
    const fin = (intencion, x, firme) => {
      o.intencion = intencion; Object.assign(o, x || {}); if (intencion === 'cambiar_ejercicios') o.por = conExclusion(pool, o.por, noEx, noNada);
      if (intencion === 'armar_rutina' && !o.rutina.ajuste) { o.por = Object.assign(ordenVacia().por, { excluye: exRutina }); o.rutina.grupos = (o.rutina.grupos || []).filter(g => !exRutina.grupos.includes(g)); }
      return { orden: validarOrden(pool, h, o).orden, firme: !!firme }; };
    // El hombro adolorido es una zona que cuidar, no un grupo que pidió. La alarma y la escala de dolor las ve la app antes.
    let duele = false; const sinZona = x => x.replace(DUELE_HOMBRO, m => { if (!/^(?:ya )?(?:no|ni|tampoco) /.test(m)) duele = true; return ' , '; });
    const sinQueja = x => x.replace(QUEJA_AL_REVES, () => { duele = true; return ' , '; }).replace(PARTE_QUEJA, (m, ...x) => {
      const pos = x[x.length - 2], todo = x[x.length - 1];
      if (/^(?:no|ni|nunca|sin que) /.test(m) || (/^(?:uno|una|algo|otr[oa]|ejercicios?) /.test(m) && !/\b(?:me|nos) /.test(m))) return m;   // «que no me cargue», «uno que exige piernas»: eso sí lo pide
      if (/hombro/.test(m)) duele = true; if (/^(?:que|ejercicios? que) /.test(m) && /\b(?:el|la|los|las)(?: ejercicios?)? $/.test(todo.slice(0, pos))) return m;   // «cambia el que me cansa las piernas»: ahí el músculo dice cuál sale
      return m.replace(FIN_QUEJA, '');   // queda la queja, sin el músculo: así no se lee como destino
    });
    const t = sinQueja(sinZona(corregirDictado(marcarPasado(texto)))).replace(/\bpor favor\b|\bporfa(?:vor)?\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (duele) o.zonas = ['hombro'];
    if (!t.replace(/[ ,]/g, '')) return fin('no_entendido');
    const plano = t.replace(r('\\b' + PASO + '\\b', 'g'), ' ').replace(/\s+/g, ' ').trim();
    if (A_PAUTA.test(plano.replace(/^[ ,]+|[ ,]+$/g, '')) && !NO_TOCAR.test(plano)) return fin('volver_a_la_pauta', { queda: V_CAMBIA.test(plano) }, true);

    // El dictado se come la primera palabra: «la plancha por burpees», «el tercero por uno de espalda».
    let tt = enUnaForma(t).replace(/^que (?=(?:el|la|los|las) .+ sean? )/, 'quiero que ');
    const sv = !V_CAMBIA.test(tt) && !V_PIDE.test(tt) && !r('\\b' + PASO + '\\b').test(tt) && !PREGUNTA_INI.test(tt) && /^(?:ejercicio )?((?:el |la |los |las )?[^,]+?) por ([^,]+?)(?: , no toques [^,]+)?$/.exec(tt);
    if (sv) { const a = leerCuales(pool, h, sv[1], conf), b = leerPor(pool, perfil, conf, h, sv[2]); if (a.hay && !a.cuales.duda && (!a.cuales.ausente || h.todos.includes(a.cuales.ausente)) && !a.resto.replace(RELLENO_C, ' ').replace(/[ ,]+/g, '') && (b.hay || b.por.opciones.length)) tt = 'cambia ' + tt; }
    if (V_CAMBIA.test(tt)) { tt = sinParteDolor(tt, () => { duele = true; }); if (duele) o.zonas = ['hombro']; }   // V18-3d: el dolor que cuenta no es el destino del cambio
    const partes = frasesDe(tt), marcas = noOcurre(partes.trozos, conTildeFutura(texto), /(?:^|[^\p{L}])s[ií](?!\p{L})/iu.test(texto) && !/(?:^|[^\p{L}])si(?!\p{L})/iu.test(texto.normalize('NFC')), conTildePasada(texto));
    // Si lo marcado no dice nada del equipo (tenerlo, conseguirlo o perderlo), no es un comentario de esta clase: es una propuesta o un pedido, y nada se aparta.
    if (!partes.trozos.some((ps, i) => { const x = ps.filter((_, j) => marcas[i][j]).join(' '); return COMENTA(x) && (EQUIPO(x) || EQUIPO(plano) && /\b(?:tod[oa]s?|nada|l[oa]s?|cosas?)\b/.test(x)); })) marcas.forEach(m => m.fill(0));
    const frases = partes.map((tx, k) => {
      const paso = r('\\b' + PASO + '\\b').test(tx), limpia = tx.replace(r('\\b' + PASO + '\\b', 'g'), ' ').replace(/\s+/g, ' ').trim(), igual = PIDE_IGUAL.test(limpia), mp = MARCA_PASADO.test(limpia);
      const cambia = V_CAMBIA.exec(limpia) || (/^cambio (?=(?:el|la|los|las|todo) )/.exec(limpia)), pide0 = V_PIDE.exec(limpia), noQuiere = !!pide0 && /\b(?:no|tampoco)(?: (?:me|te|lo|la|le))* $/.test(limpia.slice(0, pide0.index)), pide = noQuiere ? null : pide0, gob = cambia ? gobierno(tx.slice(0, Math.max(0, tx.indexOf(cambia[0]))), cambia[0], mp) : '';
      const yaFue = /\b(?:acabo de|ya|recien|he|ha|habia) (?:me )?(?:cambiar|cambie|reemplazar|sacar)\b/.test(limpia), subj = cambia && /^(?:cambie|cambiamos|saque|quite|reemplace)$/.test(cambia[0]);
      let tipo = 'otra';
      if (NO_TOCAR.test(limpia) && !igual) tipo = 'negada'; else if (gob === 'pasado' || (mp && !cambia && pide && pide[0] === 'queria')) tipo = 'pasada'; else if (gob === 'duda' || (QUIZAS_NO.test(limpia) && !igual)) tipo = 'duda'; else if (TAL_CUAL.test(limpia)) tipo = 'negada';
      else if (yaFue || (paso && !cambia && !(pide && !mp) && !(QUEJA_FUERTE.test(limpia) && !mp)) || (mp && !(cambia && !subj) && !pide)) tipo = 'pasada';
      else if (/^(?:si|cuando) (?:me |lo |la |yo )*cambi(?:o|as|a|e)\b/.test(limpia) || (PREGUNTA_INI.test(limpia) && !igual)) tipo = 'pregunta';
      else if (cambia) tipo = 'cambia'; else if (pide) tipo = 'pide';
      const [nT, d0] = partes.de[k], ws = tx.split(' '), mk = ws.map((_, j) => marcas[nT][d0 + j]);
      const real = mk.some(Boolean) ? ws.map((w, j) => mk[j] ? ',' : w).join(' ').replace(r('\\b' + PASO + '\\b', 'g'), ' ').replace(/(?: ?, ?)+/g, ' , ').replace(/\s+/g, ' ').replace(/^[ ,]+|[ ,]+$/g, '') : COMENTA(limpia) && EQUIPO(limpia) ? limpia.replace(DUDA_HAY, ' ').replace(/\s+/g, ' ').trim() : limpia;   // lo que sí ocurre: lo único que cuenta como inventario
      return { t: limpia, real, no: mk.reduce((a, x) => a | x, 0), tipo, cambia, pide, noQuiere, dia: DIA_FUTURO.test(limpia.replace(/\b(?:en|por|de|esta) la manana\b|\besta manana\b/g, ' ')) };
    });
    const pedidos = frases.filter(f => f.tipo === 'cambia' || f.tipo === 'pide'), otras = frases.filter(f => f.tipo === 'otra');
    if (cortesia(plano)) return fin('conversar', null, true);
    /* Vuelta G1: todo lo que dice del equipo o del entrenamiento es de algo que no ocurre todavía. Un acuse, y nada más. Un pedido lo corta, salvo que cuelgue de esa misma condición por venir
       («si el lunes me quedo sin barra dame otra») o sea el plan mismo («quiero comprarme una banda»). */
    const suelto = f => f.tipo !== 'cambia' && f.tipo !== 'pide' || !!(f.no & 24) && !r('\\b' + PIDE + '\\b').test(f.t.replace(PLAN, ' ').replace(DESEO, ' ')) && !f.cambia || !!(f.no & 4) && !!(f.no & 1) || !!f.cambia && !!(f.no & 6) && r('\\b(?:me|nos|se|le) (?:quita|saca|cambia|cambiar de)\\b').test(f.t) && !/\b(?:primer|segund|tercer|cuart|quint|sext|septim|octav|ultim|ejercicio|por )/.test(f.t);
    // «si tuviera mancuernas», sin más, es una frase a medio decir: se queda con la pregunta de siempre. Lo mismo el puro deseo de tener algo.
    if (frases.some(f => f.no & 15) && !/^(?:y )?si (?:yo )?[a-z]+(?:iera|iese|ara)(?: [a-z]+){0,4}$/.test(plano) && !/[?¿]/.test(String(texto)) && !/\b(?:que|como|cual(?:es)?|cuanto|con que|por cual) (?:(?:me|nos) )?(?:hago|hacemos|hacer|uso|usamos|puedo|podemos|podria|conviene|convendria|propones|recomiendas|sugieres|aconsejas|das|armas|pones|preparas|ofreces|toca|tocaria|sirve|serviria|pongo a)\b/.test(plano.replace(/\b(?:vemos|ver|veremos|vamos viendo|pensamos|buscamos|conversamos|hablamos|decidimos|definimos|digo|dices|cuento)(?: (?:de|sobre))? (?:que|como|cual|con que) /g, ' ')) && !frases.some(f => f.tipo === 'pregunta' && !(f.no & 4)) && frases.every(suelto) && !MALESTAR.test(plano.replace(/\b(?:ando|estoy|me faltan?) (?!mal\b)/g, ' ')) && frases.some(f => f.no && DEL_TEMA(f.t)) && !frases.some(f => DEL_TEMA(f.real))) return fin('conversar', null, true);
    // Una pregunta no pide cambios, salvo que además venga un pedido con su verbo de cambiar.
    if (frases.some(f => f.tipo === 'pregunta') && !pedidos.some(f => f.tipo === 'cambia')) {
      const q = frases.find(f => f.tipo === 'pregunta').t, ns = nombresEn(pool, q, h.circuito), l = lugaresEn(q, n).pos;
      return fin('preguntar_informacion', { sobre: /\b(?:falta\w*|queda\w*|llevo|termin\w*|avance)\b/.test(q) && !OTRA_MEDIDA.test(q) && !PARA_OTRO.test(q) ? 'avance' : /\bcuant[oa]s?\b/.test(q) && !/\b(?:trabaj|ejercit|musculo)\w*/.test(q) ? '' : ns.length ? ns[0].ids[0] : l.length ? h.circuito[l[0] - 1] : '' }, true);
    }
    // «cambia el segundo… pero hoy no», «mejor no»: se arrepintió o es para otro día. No se adivina.
    if ((frases.some(f => f.tipo === 'duda') && !pedidos.length) || (pedidos.length && /\b(?:hoy|ahora|todavia|aun|mejor) no[ ,]*$/.test(plano))) return fin('no_entendido', { falta: AHORA }, true);
    // Un relato y después «hazlo de nuevo»: pide algo, pero no se adivina qué. Los de hoy que nombró van como primeros botones.
    if (frases.some(f => f.tipo === 'pasada') && pedidos.every(f => f.tipo === 'pide' && retoma(f.t)) && retoma(plano.trim())) {
      const ps = unicos(frases.flatMap(f => { const q = leerCuales(pool, h, f.t.replace(MARCA_PASADO, ' ').split(' por ')[0].trim(), conf); return q.hay && q.cuales.modo === 'posiciones' ? q.cuales.posiciones : []; }));
      return fin('no_entendido', { falta: AHORA, cuales: Object.assign(ordenVacia().cuales, ps.length && ps.length < 3 ? { modo: 'posiciones', posiciones: ps } : {}) }, true);
    }
    // Lo que dice que NO quiere, dicho aparte del cambio: «no quiero barra, cambia el segundo», «cambia el segundo pero no por uno de piernas».
    const saca = x => separaNegado(pool, h, conf, x).t, negados = frases.filter(f => f.tipo === 'otra' && !/\b(?:tod[oa]s?|resto|demas|circuito)\b.*\b(?:menos|salvo|excepto)\b/.test(f.t)).map(f => separaNegado(pool, h, conf, f.real.replace(ZONA_HOMBRO, ' '))).filter(x => x.hay);
    noEx = negados.reduce((a, x) => juntaEx(a, x.ex), NADA_EXCLUIDO()); noNada = negados.some(x => x.nada);
    // Una rutina guarda también lo que negó en la misma frase («una rutina sin barra»); «sin implementos» deja fuera los que tiene.
    exRutina = frases.filter(f => f.tipo === 'pide').map(f => separaNegado(pool, h, conf, f.t)).concat(negados).reduce((a, x) => juntaEx(a, x.nada ? juntaEx(x.ex, { grupos: [], implementos: conf.filter(i => i !== 'mat' && i !== 'peso_corporal'), ejercicios: [] }) : x.ex), NADA_EXCLUIDO());
    if (frases.some(f => f.tipo === 'negada') && !pedidos.length) return fin(conEstado(plano) ? 'no_entendido' : 'conversar', null, true);

    /* Lo que nombran las frases que no piden: antecedente («no tengo la barra…»), queja o tema («la plancha, ponme otra cosa»). */
    const sinPor = xs => xs.map(f => leerCuales(pool, h, f.t, conf)).filter(c => c.hay), previo = { pos: [], implemento: '' };
    frases.filter(f => f.tipo !== 'cambia' && f.tipo !== 'pide').forEach(f => { const c = leerCuales(pool, h, f.t, conf); if (!c.hay) return; const ps = resolverCuales(pool, h, c.cuales); if (c.cuales.modo === 'implemento') previo.implemento = c.cuales.implemento; if (f.tipo !== 'pregunta') previo.pos = unicos(previo.pos.concat(ps)); });

    /* Implementos que dice tener o no tener. */
    const NO_TIENE = /\b(?:no|ni|tampoco) (?:tengo|hay|traje|esta|estan|ando con|cuento con|tenemos|me queda)\b|\b(?:se me|me) (?:quedo|quedaron|rompio|perdio|olvido|olvidaron)\b|\bsin (?:la|el|mi|mis|las|los)\b|\bno (?:puedo|quiero) (?:usar|ocupar)\b/;
    const TIENE = /\b(?:tengo|hay|traje|tenemos|cuento con|ando con|estoy con|me queda[n]?|consegui|compre|solo con)\b/, soloEsos = r('\\bsolo\\b|\\bestoy en\\b|\\b(?:hotel|gimnasio|gym|parque|plaza|oficina|edificio)\\b|\\bnada mas\\b|\\bno ?mas\\b');
    const tengo = [], noTengo = []; let nadaDe = false;
    otras.forEach(f => {
      const si = sinImplementos(f.real);
      if (si === 'todo') { nadaDe = true; return; }
    });
    // Lo que contó en pasado cuenta solo si es conseguir o perder: «me compré una banda», «se me rompió la silla».
    const deApp = (Array.isArray(e.implementos) ? e.implementos : []).filter(i => typeof i === 'string' && pool.IMPLEMENTOS.some(x => x.id === i)), CONSIGUE = r('\\b(?:compr(?:e|amos)|consegui|conseguimos|arrende|me (?:regalaron|prestaron|pasaron|dieron|trajeron|llego|llegaron)|' + V_PERDIDA + '|vendi|preste)\\b');
    const idDe = (id, propio) => id === '?barra' ? (propio && (deApp.filter(b => BARRAS.includes(b)).length === 1 ? deApp.find(b => BARRAS.includes(b)) : /\b(?:parque|plaza)\b/.test(plano) && 'barras_plaza')) || cualBarra(pool, h, conf, true) : id === '?pesas' ? (propio ? 'mancuernas' : null) : id[0] === '?' ? null : id;
    const dec = declaraEn(frases.filter(f => (f.tipo === 'otra' && sinImplementos(f.real) !== 'todo') || (f.tipo === 'pasada' && CONSIGUE.test(f.real))).map(f => f.real).filter(Boolean).join(' , '), deApp, idDe, plano, frases.every(f => f.tipo === 'otra' || cortesia(f.t)), /[?¿]/.test(String(texto)));
    tengo.push(...dec.si); noTengo.push(...dec.no);
    // V18-3d: «saca la silla» es dejar de contar con ella, no cambiar un ejercicio. Con otro pedido al lado, solo si hoy ningún ejercicio la usa; y lo que no se hizo se avisa.
    const quita = new Map(pedidos.map(f => [f, dejaDeUsar(pool, h, conf, f.real, idDe, f.tipo === 'cambia')]).filter(y => y[1].length)), soloQuita = pedidos.every(f => quita.has(f));
    if (!soloQuita) [...quita].forEach(([f, ids]) => { if (f.tipo === 'pide' || ids.some(i => resolverCuales(pool, h, { modo: 'implemento', implemento: i }).length)) quita.delete(f); });
    quita.forEach(ids => noTengo.push(...ids)); if (quita.size) for (let k = pedidos.length - 1; k >= 0; k--) if (quita.has(pedidos[k])) pedidos.splice(k, 1);
    // «No quiero usar la silla» sin más pedidos. Con un pedido al lado sigue siendo una condición de ese pedido, no del inventario.
    if (!pedidos.length && otras.every(f => dejaDeUsar(pool, h, conf, f.real, idDe, false).length || !(x => x.minutos || x.foco.length)(intencionLocal(f.t)))) otras.forEach(f => noTengo.push(...dejaDeUsar(pool, h, conf, f.real, idDe, false)));
    if (nadaDe) noTengo.push(...conf.filter(i => i !== 'peso_corporal'));
    o.implementos = { tengo: unicos(tengo), no_tengo: unicos(noTengo).filter(i => i !== 'peso_corporal'), solo_esos: nadaDe || (tengo.length > 0 && soloEsos.test(plano)) };
    if (o.implementos.no_tengo.length === 1 && !previo.implemento) previo.implemento = o.implementos.no_tengo[0];

    /* 1) Cuánto dura lo de hoy. Va antes que «rutina»: «déjame la rutina en veinte minutos» no pide otra. */
    const cuenta = f => f.tipo !== 'pasada' && f.tipo !== 'negada' && f.tipo !== 'pregunta' && !f.dia, dur = frases.filter(cuenta).map(f => leerDuracion(pool, h, f.t)).filter(Boolean), hayDur = dur.find(d => d.minutos) || dur[0];
    const FOC = f => intencionLocal(quitarImplementos(saca(f.t))).foco;

    /* 2) Cambiar ejercicios. */
    const cambios = []; let pend = null;
    const lee = (tx) => leerPor(pool, perfil, conf, h, tx);
    const corteDe = s => /\b(?:por|x)\b(?! (?:mientras|lo menos))|\b(?:para|pa|a|con)\b(?= (?:uno|una|unos|unas|otro|otra|otros|otras|algo|algun\w*|ejercicios|peso corporal|solo peso)\b)/.exec(s);
    let habla = false;
    pedidos.forEach(f => {
      if (f.tipo === 'cambia') {
        habla = true; const antes = f.t.slice(0, f.cambia.index).trim(), tras = f.t.slice(f.cambia.index + f.cambia[0].length).trim(), k = corteDe(tras); let izq = k ? tras.slice(0, k.index) : tras, der = k ? tras.slice(k.index + k[0].length) : null;
        if (r('^(?!(?:todo )?(?:el |mi |este |ese )?circuito\\b)(?:' + REF_RUT + '|(?:una |otra |de )?(?:rutina|sesion|entrenamiento))\\b').test(izq.trim()) && !/\bejercicios\b/.test(izq)) { cambios.push({ rutina: true, der: der || '' }); return; }
        if (der !== null && /\S (?:pero )?(?:que )?(?:no|menos|salvo|excepto) ?$/.test(izq)) { izq = izq.replace(/ (?:pero )?(?:que )?(?:no|menos|salvo|excepto) ?$/, ''); der = 'que no sea ' + der; }   // «el segundo no por uno de piernas»
        let c = /\bno ?$/.test(izq) ? { hay: true, resto: '', cuales: Object.assign(ordenVacia().cuales, { duda: 'nombre' }) } : leerCuales(pool, h, izq, conf, previo);   // «el segundo y el tercero no»: se pregunta
        if (c.ajeno) { cambios.push({ ajeno: true }); return; }
        if (!c.hay && antes) { const c2 = leerCuales(pool, h, antes, conf, previo); if (c2.hay) c = Object.assign(c2, { resto: c.resto }); }
        // «…por uno de core y el tercero también»: más ejercicios para el mismo destino; con otro «por», es otro cambio.
        let der1 = der, mas = null;
        if (der !== null) { const y = /(?:^|\s)(?:y|,|tambien) (?:tambien )?(?=(?:el|la|los|las) )/.exec(der); if (y && y.index > 0) { const cola = der.slice(y.index + y[0].length), kk = corteDe(cola), c3 = leerCuales(pool, h, kk ? cola.slice(0, kk.index) : cola, conf, previo); if (c3.hay && !c3.cuales.duda && !c3.cuales.ausente && c3.cuales.modo !== 'grupo' && !(c3.cuales.modo === 'implemento')) { der1 = der.slice(0, y.index); mas = { c: c3, der: kk ? cola.slice(kk.index + kk[0].length) : null }; } } }
        // V18-3d: «…por uno de core no el tercero», «…perdón el tercero»: la corrección es de cuál sale, no del destino. Se pregunta.
        const co = der1 !== null && !mas && CORRIGE.exec(' ' + der1 + ' '), qc = co && r('^ (?:(?:el|la|al) )?(?:ejercicio |numero )?(?:' + ORDINAL + '|' + NP + ')\\b').test(co[3]) && !lugaresEn(co[1], n).pos.length && leerCuales(pool, h, co[3], conf, previo);
        if (qc && qc.hay && c.hay && resolverCuales(pool, h, qc.cuales).length) { der1 = co[1].trim(); c = { hay: true, resto: '', cuales: Object.assign(ordenVacia().cuales, { duda: 'nombre', opciones: unicos(resolverCuales(pool, h, c.cuales).concat(c.cuales.opciones, resolverCuales(pool, h, qc.cuales))).sort((a, b) => a - b) }) }; }
        const saca = r('^' + SACA + '$').test(f.cambia[0]);
        // Sin «por»: lo que sobra después de nombrar cuáles puede traer el destino («cambia el segundo sin implementos»).
        const sobra = der === null && c.hay ? c.resto.replace(/^(?:ejercicios?|hoy|ahora)\b/, '').trim() : '', ls = sobra && sobra.replace(RELLENO_C, ' ').replace(/[ ,]+/g, '') || /\b(?:sin|con)\b.*\b(?:implementos?|equipos?)\b/.test(sobra) ? lee(sobra) : null;
        const sirve = !!ls && (ls.hay ? abreDestino(sobra) || !!(ls.por.ejercicio && DE_DESTINO.test(sobra)) || ls.zonas.length > 0 : ls.por.excluye.grupos.length > 0);   // «cambia el segundo que no me haga doler la espalda»: hay algo que cuidar
        const cb = { c, der: der1 === null ? sobra : der1, por: der1 !== null ? lee(der1) : sirve ? ls : null, dudoso: !!(ls && ls.hay && !sirve) || (saca && der === null), dia: f.dia };
        // «cambia todos los ejercicios sin implementos»: ¿los que van sin, o a otros sin? Se pregunta cuáles y se guarda el resto.
        if (der === null && c.hay && ls && ls.hay && /\b(?:ejercicios|los) sin\b/.test(izq)) cb.c = { hay: true, resto: '', cuales: Object.assign(ordenVacia().cuales, { duda: 'nombre' }) };
        // «cambia la plancha por la plancha»: el mismo que sale no es un destino.
        const ps0 = resolverCuales(pool, h, c.cuales), limpia0 = s => palabrasDe(s).join(' '); if (der1 !== null && ps0.some(p => limpia0(der1) === limpia0(nomEj(pool, h.circuito[p - 1])))) cb.por = { por: Object.assign(ordenVacia().por, { cortado: true }), zonas: [], hay: false, cortado: true };
        // V18-3d: «cambia el primero por plancha», con Plancha ya puesta en otro lugar: ese es el que nombró. No se cambia por otro de la familia sin decirlo.
        const sing0 = s => palabrasDe(s).map(singular).join(' '), otraYa = der1 !== null && cb.por && cb.por.por.ejercicio && ps0.length && h.todos.find(id => id !== cb.por.por.ejercicio && !ps0.some(p => h.circuito[p - 1] === id) && sing0(nomEj(pool, id)) === sing0(der1));
        if (otraYa) cb.por = { por: Object.assign(ordenVacia().por, { opciones: [otraYa, cb.por.por.ejercicio], cortado: true, excluye: cb.por.por.excluye }), zonas: cb.por.zonas, hay: false, cortado: true };
        cambios.push(cb);
        if (mas) { const ya = resolverCuales(pool, h, c.cuales), suyas = resolverCuales(pool, h, mas.c.cuales), sin = ya.filter(p => !suyas.includes(p)); if (mas.der !== null && sin.length && sin.length < ya.length) cb.c = { hay: true, resto: '', cuales: Object.assign(ordenVacia().cuales, { modo: 'posiciones', posiciones: sin }) };   // «el segundo y el cuarto: el segundo por X y el cuarto por Y»
          const m2 = { c: mas.c, por: mas.der !== null ? lee(mas.der) : cb.por, dia: f.dia }; if (mas.der === null || JSON.stringify(m2.por.por) === JSON.stringify(cb.por && cb.por.por)) cb.c = unir(cb.c, mas.c); else cambios.push(m2); }
      } else {
        const tras = f.t.slice(f.pide.index + f.pide[0].length).trim();
        // «quiero que el tercero sea de espalda»
        const s = /^que (.+?) (?:sean?|fuera|fueran) (.+)$/.exec(tras), cs = s && leerCuales(pool, h, s[1], conf, previo);
        if (cs && cs.hay) { habla = true; cambios.push({ c: cs, por: lee(s[2]), dia: f.dia }); return; }
        pend = pend ? { t: pend.t + ' ' + tras, dia: pend.dia || f.dia, antes: pend.antes } : { t: tras, dia: f.dia, antes: !cambios.length && pedidos.some(y => y.tipo === 'cambia') };
      }
    });
    // «Quiero brazos 20 minutos», «dame otra rutina»: eso pide una rutina, no el destino de un cambio.
    const comoRutina = x => { const it = intencionLocal(numerosEnCifras(quitarImplementos(saca(x.t)))), dice = /\b(?:rutina|sesion|entrenamiento)\b/.test(x.t), uno = /\b(?:algo|uno|una|otr[oa]s?|ejercicios?|parecid\w*)\b|^que /.test(x.t); return !x.dia && (it.minutos || dice || (x.antes && it.foco.length && !uno)) ? { grupos: it.foco, minutos: it.minutos || 0 } : null; };
    const AJUSTA = r('\\b' + REF_RUT + '\\b|\\b(?:deja|haz|ajusta|baja|sube|pasa|adapta|pon)(?:me)?(?:la|lo)\\b'), pideDur = frases.filter(cuenta).filter(f => AJUSTA.test(f.t) || V_ACORTA.test(f.t) || V_ALARGA.test(f.t)).map(f => ({ f, d: leerDuracion(pool, h, f.t) })).find(y => y.d);
    function unir(a, b) { return a.hay && !a.cuales.duda ? { hay: true, resto: '', varios: a.varios || b.varios || !!(a.cuales.ausente && b.cuales.ausente && a.cuales.ausente !== b.cuales.ausente), cuales: Object.assign(ordenVacia().cuales, juntar(pool, h, [a.cuales, b.cuales])) } : a; }
    // Lo que una frase que no pide dice del destino: «cambia el segundo | que sea sin implementos», «| más fácil».
    const colas = otras.filter(f => /^(?:que (?:no )?(?:sea|sean|use|usen|tengan?|trabajen?|(?:me )?cueste)\b|(?:algo |uno |una )?(?:mas|menos|sin|con) )/.test(f.t)).map(f => f.t.replace(/^que (?:sea|sean) /, '')).concat(otras.filter(f => /\bsino\b/.test(f.t) && separaNegado(pool, h, conf, f.t).hay).map(f => f.t.split(/\bsino\b/)[1].replace(/^ (?:por|que sean?) /, ' ').trim()).filter(Boolean));
    const utiles = cambios.filter(c => c.c), vale = c => c.c.hay && !c.c.cuales.duda && (!c.c.cuales.ausente || h.todos.includes(c.c.cuales.ausente)), destino = c => c.por ? JSON.stringify([c.por.por, c.por.zonas]) : '';
    // «Cambia el primero y cambia el segundo»: mismo pedido dicho dos veces. Con destinos distintos no se juntan; si solo el último trae destino, es el de todos.
    const seCorrige = frases.some((f, k) => k > frases.findIndex(y => y.tipo === 'cambia') && /^(?:no|digo|perdon|espera|mentira|mejor)(?:$| cambi)/.test(f.t));
    if (utiles.length > 1 && seCorrige && utiles.every(vale)) { const c = utiles[0], ps = resolverCuales(pool, h, juntar(pool, h, utiles.map(y => y.c.cuales))); c.c = { hay: true, resto: '', cuales: Object.assign(ordenVacia().cuales, { duda: 'nombre', opciones: ps }) }; utiles.splice(1); cambios.splice(0, cambios.length, ...cambios.filter(y => y === c || !y.c)); }
    while (utiles.length > 1 && vale(utiles[0]) && vale(utiles[1]) && !utiles[0].dia === !utiles[1].dia && !utiles[0].dudoso === !utiles[1].dudoso && (destino(utiles[0]) === destino(utiles[1]) || !utiles[0].por)) { const [a, b] = utiles.splice(0, 2), x = Object.assign({}, b, { c: unir(a.c, b.c) }); utiles.unshift(x); cambios.splice(cambios.indexOf(a), 1); cambios.splice(cambios.indexOf(b), 1, x); }
    // «Cambia el halo por core y el primero por piernas»: el que está fuera del circuito no se cambia, así que se sigue con el otro y se avisa.
    const nada = c => vale(c) && !resolverCuales(pool, h, c.c.cuales).length;
    if (utiles.length > 1 && nada(utiles[0])) { const k = utiles.findIndex(c => vale(c) && !nada(c)); if (k > 0) { const a = utiles.splice(0, k)[0], b = utiles[0]; b.c = unir(a.c, b.c); if (k > 1) b.c.varios = true; cambios.splice(cambios.indexOf(a), 1); } }
    if (utiles.length) {
      const c = utiles[0];
      if (!c.c.hay) {   // el verbo no dijo cuál: ¿lo nombró una frase vecina?
        let v = sinPor(otras.filter(f => !NO_TIENE.test(f.t) && !TIENE.test(f.t)));
        if (!v.length && c.c.vacio && frases.some(f => f.tipo === 'cambia' && /l[oa]s?$/.test(f.cambia[0]))) v = sinPor(frases.filter(f => f.tipo === 'pasada').map(f => ({ t: f.t.split(' por ')[0] })));   // «ayer me costó el segundo, cámbialo»
        if (v.length === 1) c.c = v[0];
        else if (!c.c.vacio && !c.por && !v.length) { const pc = previoPedido, pp = pc.posicion === 'ultimo' ? n : pc.posicion || h.circuito.indexOf(pc.actual) + 1; if (pp > 0) c.c = { hay: true, resto: '', cuales: Object.assign(ordenVacia().cuales, pp <= n ? { modo: 'posiciones', posiciones: [pp] } : { duda: 'rango' }) }; else return fin('no_entendido'); }   // «cambia la luz»
      }
      if (!c.por && pend && !comoRutina(pend)) { const l = lee(pend.t); if (l.hay || l.cortado && l.por.opciones.length) { c.por = l; pend = null; c.dudoso = false; } }
      if (colas.length) { const l = lee((c.der ? c.der + ' ' : '') + colas.join(' ')); if (l.hay || c.por) { c.por = l; c.dudoso = false; } }   // «por uno más difícil | que use barra» se lee junto
      // «cambia el tercero… no, el segundo»: se corrigió a medias. Se pregunta.
      const kc = frases.findIndex(f => f.tipo === 'cambia'), otros = frases.slice(kc + 1).filter(f => f.tipo === 'otra').map(f => leerCuales(pool, h, f.t.replace(/^(?:no|digo|perdon|mejor|o|sino) /, ''), conf)).filter(q => q.hay && q.cuales.modo === 'posiciones' && !q.resto.replace(RELLENO_C, ' ').replace(/[ ,]+/g, '')).flatMap(q => q.cuales.posiciones);
      if (kc >= 0 && otros.length) { const u = unicos(resolverCuales(pool, h, c.c.cuales).concat(otros)).sort((a, b) => a - b); if (u.length > 1) c.c = { hay: true, resto: '', cuales: Object.assign(ordenVacia().cuales, { duda: 'nombre', opciones: u }) }; }
      // Además pidió una rutina o cambiar la duración: la orden lleva las dos cosas y planear pregunta cuál.
      const rt = cambios.find(y => y.rutina), it2 = rt && intencionLocal(numerosEnCifras(rt.der)), otraCosa = pideDur ? Object.assign({}, pideDur.d) : pend && comoRutina(pend) ? Object.assign({ duda: 'otra' }, comoRutina(pend)) : rt ? { duda: 'otra', grupos: it2.foco, minutos: it2.minutos || 0 } : hayDur && hayDur.minutos ? Object.assign({}, hayDur) : null;
      const queda = quita.size > 0 || cambios.length > 1 + (rt ? 1 : 0) || frases.some(f => f.tipo === 'pregunta') || !!(pend && !comoRutina(pend) && pedidoRutina(pend.t).pide) || !!(pend && pend.dia);
      const por = c.por ? c.por.por : Object.assign(ordenVacia().por, c.dudoso ? { cortado: true } : {}), zonas = unicos([...o.zonas, ...(c.por ? c.por.zonas : []), ...(Array.isArray(e.zonas) ? e.zonas : []), ...(Array.isArray(previoPedido.zonas) ? previoPedido.zonas : [])]);
      // «no me cambies la plancha pero cambia lo demás»: lo que dijo que no, no entra.
      const no = unicos(frases.filter(f => f.tipo === 'negada').map(f => { const q = NO_TOCAR.exec(f.t); const x = leerCuales(pool, h, q ? f.t.slice(q.index + q[0].length) : f.t, conf); return x.hay || !q ? x : leerCuales(pool, h, f.t.slice(0, q.index), conf); }).filter(q => q.hay).flatMap(q => resolverCuales(pool, h, q.cuales)));
      if (no.length) { const ps = resolverCuales(pool, h, c.c.cuales).filter(p => !no.includes(p)); c.c.cuales = Object.assign(ordenVacia().cuales, ps.length ? { modo: 'posiciones', posiciones: ps } : {}); }
      return fin('cambiar_ejercicios', { cuales: c.c.cuales, por, zonas, queda: queda || utiles.some(y => y.c.varios), rutina: Object.assign(o.rutina, otraCosa || {}, { cuando: utiles.some(y => y.dia) || frases.some(f => f.dia && f.tipo === 'otra') ? 'otro_dia' : '' }) });
    }
    // «menos repeticiones en la sentadilla», «agrega un ejercicio»: el motor no hace eso, y no es ni un cambio ni otra rutina.
    if (!hayDur && (cambios.some(c => c.ajeno) || (pend && OBJETO_AJENO.test(pend.t.replace(/^(?:(?:mas|menos|otr[oa]s?|un|una|\d+) )+/, '')) && !/\b(?:rutina|sesion|minutos?)\b/.test(plano) && !/^(?:solo )?(?:una|\d+) horas?\b/.test(pend.t)) || (!pedidos.some(f => f.tipo === 'cambia') && /\b(?:agreg\w+|sum(?:a|ame|ale|ar)|anad\w+)\b|\bmas ejercicios\b/.test(plano)))) return fin('no_entendido', null, true);
    if (pideDur && pend && comoRutina(pend) && leerDuracion(pool, h, pend.t) === null) return fin('armar_rutina', { rutina: Object.assign({}, comoRutina(pend), pideDur.d, { cuando: 'hoy', duda: 'otra' }) }, true);   // «déjala en 20 y dame una de brazos»
    // «Tengo poco tiempo, dame espalda 20 minutos»: el tiempo es el motivo de la rutina. Sin minutos no se sabe si quiere acortar o cambiar: se pregunta.
    const corto = hayDur && !hayDur.minutos && !pideDur && pend && !pend.dia && intencionLocal(numerosEnCifras(quitarImplementos(pend.t)));
    if (corto && corto.foco.length && !corto.minutos) return fin('armar_rutina', { rutina: { grupos: corto.foco, minutos: 0, cuando: 'hoy', ajuste: hayDur.ajuste, duda: 'otra' } }, true);
    if (hayDur && !(corto && corto.foco.length) && !(hayDur.minutos && pedidos.concat(otras).some(f => FOC(f).length))) return fin('armar_rutina', { rutina: { grupos: [], minutos: hayDur.minutos, cuando: 'hoy', ajuste: hayDur.ajuste, duda: hayDur.duda } }, true);
    const rut = cambios.find(c => c.rutina);
    if (rut) { const it = intencionLocal(numerosEnCifras(rut.der)); return fin('armar_rutina', { rutina: { grupos: it.foco, minutos: it.minutos || 0, cuando: '', ajuste: '', duda: it.minutos && !it.foco.length ? 'otra' : '' } }, true); }

    /* 3) Pide otra cosa sin decir «cambia»: «me aburrió la plancha, ponme algo para el abdomen». Es rutina solo si dice rutina, minutos, o no nombra nada de hoy. */
    const RUT = /\b(?:rutina|sesion|entrenamiento|circuito|minutos?|hora)\b/, temas = otras.filter(f => !TIENE.test(f.t) || QUEJA.test(f.t)).map(f => ({ f, c: leerCuales(pool, h, f.t, conf) })).filter(y => y.c.hay && !(y.c.cuales.modo === 'grupo' && !QUEJA.test(y.f.t)) && !(y.c.cuales.modo === 'implemento'));
    if (pend && !RUT.test(pend.t) && !RUT.test(plano)) {
      const l = lee(pend.t), pideOtro = /\b(?:otr[oa]s?|algo|uno|una|un ejercicio|mas|menos)\b/.test(pend.t);
      if (temas.length === 1 && (pideOtro || l.hay)) {
        const tm = temas[0], solo = !tm.c.resto.replace(RELLENO_C, ' ').replace(/[ ,]+/g, '');
        if (solo || QUEJA.test(tm.f.t)) return fin('cambiar_ejercicios', { cuales: tm.c.cuales, por: l.por, zonas: unicos(o.zonas.concat(l.zonas)) });
        return fin('cambiar_ejercicios', { por: l.por, zonas: unicos(o.zonas.concat(l.zonas)) });   // nombró uno, pero no queda claro que sea ese el que sale
      }
      const suyo = leerCuales(pool, h, pend.t, conf), noQuiere = /\bno (?:quiero|quisiera)\b/.test(plano);
      // «dame otro», «algo más fácil», «quiero hacer burpees»: falta cuál sale. «quiero espalda» sigue siendo rutina.
      const nuevo = l.por.ejercicio || l.por.opciones.length;
      if (!pedidoRutina(plano).pide && n && !noQuiere && (temas.length || /^(?:hacer )?(?:un |una )?otr[oa]s?\b/.test(pend.t) || (l.hay && (l.por.criterio === 'mas_facil' || l.por.criterio === 'mas_dificil')) || (nuevo && !(suyo.hay && suyo.cuales.modo === 'posiciones')))) return fin('cambiar_ejercicios', { por: l.por, zonas: unicos(o.zonas.concat(l.zonas)) });
    }
    // «no quiero hacer la plancha», «el tercero no me acomoda»: no dijo qué quiere en su lugar.
    const quejas = frases.filter(f => (f.tipo === 'otra' || f.tipo === 'pide' || f.tipo === 'pasada' && QUEJA_FUERTE.test(f.t) && !MARCA_PASADO.test(f.t)) && QUEJA_FUERTE.test(f.t)).map(f => leerCuales(pool, h, f.t, conf)).filter(c => c.hay && c.cuales.modo === 'posiciones');
    if (quejas.length === 1 && !RUT.test(plano)) return fin('cambiar_ejercicios', { cuales: quejas[0].cuales, por: Object.assign(ordenVacia().por, { cortado: true }) });

    /* 4) Rutina nueva, implementos, charla. */
    const vivo = frases.filter(f => f.tipo !== 'pasada' && f.tipo !== 'negada').map(f => f.t).join(' , '), cifras = numerosEnCifras(frases.filter(f => f.tipo !== 'pasada' && f.tipo !== 'negada').map(f => saca(f.t).trim()).filter(Boolean).join(' , ')).replace(r('\\b(' + PIDE + '|prepara\\w*|arma\\w*) una hora\\b(?! y )', 'g'), '$1 60 minutos'), bruto = /\b(\d{2,3})\b(?! ?(?:kg|kilo|rep|seg|series?))/.exec(cifras), it = intencionLocal(cifras), pd = pedidoRutina(cifras, it.minutos || (it.foco.length && bruto && +bruto[1] >= 10 && +bruto[1] <= 180 ? +bruto[1] : null));
    const declara = o.implementos.tengo.length || o.implementos.no_tengo.length || o.implementos.solo_esos;
    // «Tengo solo 10 minutos»: menos de lo que dura la rutina más corta que se puede armar. Se ofrece acortar lo de hoy.
    const pocos = /\b(\d{1,2}) ?min/.exec(cifras.replace(/\b(cinco|ocho|diez|doce)(?= min)/g, m => String(NUM_PAL[m] || 12))); if (!pd.otroDia && !cambios.length && !it.foco.length && !(it.minutos >= MIN_MIN) && pocos && +pocos[1] > 0 && +pocos[1] < MIN_MIN && (TIENE.test(vivo) || pd.pide)) return fin('armar_rutina', { rutina: { grupos: [], minutos: 0, cuando: 'hoy', ajuste: 'acortar', duda: 'pocos' } });
    if (pd.otroDia) return fin('armar_rutina', { rutina: { grupos: pd.otroDia.foco, minutos: pd.otroDia.minutos || 0, cuando: 'otro_dia', ajuste: '', duda: '' } });
    if (pd.pide || pd.sinGrupo || pd.suelto.length) return fin('armar_rutina', { rutina: { grupos: pd.pide ? pd.foco : pd.suelto, minutos: pd.minutos || 0, cuando: '', ajuste: '', duda: pd.pide && !pd.claro ? 'otra' : '' } });
    if (declara && !frases.every(f => f.tipo === 'negada')) return fin('declarar_implementos', null, quita.size > 0);   // firme: la versión limpia de la app cambia «quita» por «cambia»
    // Lo único que es «conversar»: un relato (o una pregunta sobre lo que pasó) y la cortesía sola. Lo demás no se entendió, y se dice.
    if (!pedidos.length && !conEstado(plano) && (frases.some(f => f.tipo === 'pasada') || LO_PASADO.test(plano))) return fin('conversar', !/\bgracias\b|\b(?:por que|que hago)\b/.test(plano) && !frases.some(f => PREGUNTA_INI.test(f.t)) ? { falta: RELATO } : null, true);
    return fin('no_entendido');
  }

  /* ---------- De la orden al plan ---------- */
  // Un botón trae un «parche»: un trozo de orden que completa la que estaba en espera.
  function aplicarParche(pool, hoy, orden, parche) {
    const o = validarOrden(pool, hoy, orden).orden, p = objeto(parche); o.falta = '';
    Object.keys(p).forEach(k => { if (!Object.prototype.hasOwnProperty.call(o, k)) return; o[k] = p[k] && typeof p[k] === 'object' && !Array.isArray(p[k]) ? Object.assign({}, o[k], p[k]) : p[k]; });
    return validarOrden(pool, hoy, o).orden;
  }
  const NOM_CRIT = { mas_facil: 'más fácil', mas_dificil: 'más difícil', parecido: 'parecido' };
  // Concuerda con los que calzan hoy (ps), no con cómo lo dijo la persona. Con dicho = true repite el pedido en plural, para aclarar después que hoy es uno solo.
  function textoCuales(pool, h, orden, ps, dicho) {
    const EJ = ps.length === 1 && !dicho ? 'el ejercicio ' : 'los ejercicios ';
    const c = orden.cuales, uno = p => 'el ' + p + '.º (' + nomEj(pool, h.circuito[p - 1]) + ')';
    if (c.modo === 'implemento') return c.implemento === 'peso_corporal' ? EJ + 'sin implementos' : EJ + 'con ' + nomImplM(pool, c.implemento);
    if (c.modo === 'grupo') return EJ + 'de ' + nomFocos([c.grupo]);
    return c.modo === 'todos' ? 'todo el circuito' : yLista(ps.map(uno));
  }
  // Lo excluido en palabras: «de piernas ni con barra». Varios ejercicios de una misma familia se nombran por su primera palabra.
  function textoNo(pool, x) {
    const ns = x.ejercicios.map(id => nomEj(pool, id)), fam = {}; ns.forEach(s => { const k = singular(palabrasDe(s)[0]); (fam[k] = fam[k] || []).push(s); });
    return [...(x.grupos.length ? ['de ' + x.grupos.map(g => nomFocos([g])).join(' ni de ')] : []), ...(x.implementos.length ? [x.implementos.map(i => i === 'peso_corporal' ? 'sin implementos' : 'con ' + nomImplM(pool, i)).join(' ni ')] : []), ...Object.keys(fam).map(k => fam[k].length > 1 ? fam[k][0].split(' ')[0].toLowerCase() : fam[k][0])].join(' ni ');
  }
  const minTxt = m => m + (m === 1 ? ' minuto' : ' minutos');
  function textoPor(pool, por, n) {
    const x = por.excluye, no = { grupos: x.grupos, ejercicios: x.ejercicios, implementos: por.sin_implemento ? x.implementos.filter(i => i === 'peso_corporal') : x.implementos };
    return textoDestino(pool, por, n) + (hayExcluido(no) && !por.ejercicio ? ', que no sea' + (n > 1 ? 'n ' : ' ') + textoNo(pool, no) : '');
  }
  function textoDestino(pool, por, n) {
    if (por.ejercicio) return nomEj(pool, por.ejercicio); const s = n > 1 ? 's' : '', x = [];
    if (conM(por)) x.push('de ' + nomMusc(por.musculos) + (por.grupos.length ? ' o de ' + nomFocos(por.grupos) : '')); else if (por.grupos.length) x.push('de ' + nomFocos(por.grupos));
    if (por.criterio === 'mas_facil' || por.criterio === 'mas_dificil') x.push(n > 1 ? NOM_CRIT[por.criterio].replace(/l$/, 'les') : NOM_CRIT[por.criterio]);
    if (por.con_implemento) x.push(por.con_implemento === 'peso_corporal' ? 'sin implementos' : 'con ' + nomImplM(pool, por.con_implemento));
    if (por.sin_implemento) x.push('sin ' + unicos([por.sin_implemento, ...por.excluye.implementos.filter(i => i !== 'peso_corporal')]).map(i => nomImplM(pool, i)).join(' ni '));
    if (!x.length) x.push('parecido' + s);
    return 'otro' + s + ' ' + x.join(', ');
  }
  /* pool, perfil (con fueraHoy), confirmados, hoy = {circuito, todos}, orden, contexto. No escribe nada y nunca lanza.
     contexto (todo opcional): {duracion: entrada de ajustarDuracion, usados: [ids], zonas: [], previa: {foco, minutos}}. */
  function planear(pool, perfil, confirmados, hoy, orden, contexto) {
    const h = hoySano(hoy), cx = objeto(contexto), v = validarOrden(pool, h, orden), o = v.orden, pf = objeto(perfil), n = h.circuito.length;
    const plan = (tipo, entendi, x) => Object.assign({ tipo, entendi, texto: '', items: [], faltan: [], ajuste: null, rutina: null, implementos: null, sigue: null, pregunta: null, avisos: [], orden: o }, x);
    const preg = (que, texto, opciones, entendi, x) => plan('pregunta', entendi || '', Object.assign({ texto, pregunta: { que, texto, opciones } }, x));
    const ex = o.por.excluye, exIds = hayExcluido(ex) ? pool.EJERCICIOS.filter(e => excluido(e, ex)).map(e => e.id) : [], pero = hayExcluido(ex) ? ', pero no por ' + (ex.grupos.length || ex.implementos.length ? 'algo ' : '') + textoNo(pool, ex) : '';
    const NADA = 'No cambié nada en Hoy.', conf = confirmadosValidos(pool, confirmados).filter(i => !o.implementos.no_tengo.includes(i) && !(o.intencion === 'armar_rutina' && ex.implementos.includes(i))), info = (texto, entendi, x) => plan('info', entendi || '', Object.assign({ texto }, x));
    const p = resolver();
    if (o.queda && p.tipo !== 'nada') p.avisos.push('Pediste algo más en el mismo mensaje: esto es solo una parte. Lo otro, pídemelo después.');
    return p;

    function resolver() { try {
      if (o.seguridad !== 'ninguna') return plan('nada', '');   // lo atiende la capa de seguridad de la app
      const nuevos = o.implementos.tengo.filter(i => !confirmadosValidos(pool, confirmados).includes(i));
      const cambia = o.intencion === 'cambiar_ejercicios', arma = o.intencion === 'armar_rutina';
      // Dijo que tiene algo que no está confirmado: eso va primero, y lo pedido queda en «sigue» para volver a planearlo.
      if ((cambia || arma) && o.rutina.cuando !== 'otro_dia' && (nuevos.length || (arma && !o.rutina.ajuste && (o.implementos.no_tengo.length || (o.implementos.solo_esos && o.implementos.tengo.length))))) return declarar(aplicarParche(pool, h, o, { implementos: { tengo: [], solo_esos: false, no_tengo: [] } }));
      if (o.intencion === 'declarar_implementos') return o.implementos.tengo.length || o.implementos.no_tengo.length || o.implementos.solo_esos ? declarar(null) : info('Dime qué implementos tienes. ' + NADA);
      if (o.intencion === 'conversar') return o.falta === RELATO ? plan('nada', RELATO, { texto: NADA + ' Si quieres que cambie algo ahora, dímelo.' }) : plan('nada', 'No pediste cambios.', { texto: NADA });
      if (o.intencion === 'volver_a_la_pauta') return plan('pauta', 'Quieres deshacer los cambios de hoy.');
      if (o.intencion === 'preguntar_informacion') return informar();
      const dos = dosCosas(cambia, arma); if (dos) return dos;
      if (arma) return planRutina();
      if (cambia) { const x = planCambios(), a = avisoFuera(); return a && x.tipo !== 'nada' && o.rutina.cuando !== 'otro_dia' ? Object.assign(x, { avisos: [a, ...x.avisos] }) : x; }
      return preg('que_hacer', o.falta === AHORA ? AHORA : 'No te entendí. ¿Qué quieres hacer?', [...(o.falta === AHORA ? o.cuales.posiciones.slice(0, 2).map(p => ({ t: 'Cambiar ' + textoCuales(pool, h, { cuales: { modo: 'posiciones' } }, [p]), parche: { intencion: 'cambiar_ejercicios', cuales: { modo: 'posiciones', posiciones: [p] } } })) : []), ...(n ? [{ t: 'Cambiar un ejercicio', parche: Object.assign({ intencion: 'cambiar_ejercicios' }, o.falta === AHORA ? { cuales: ordenVacia().cuales } : {}) }] : []), ...(objeto(cx.duracion).tipo ? [{ t: 'Acortar la rutina', parche: { intencion: 'armar_rutina', rutina: { ajuste: 'acortar', minutos: 0 } } }] : []), { t: 'Otra rutina', parche: { intencion: 'armar_rutina', rutina: { ajuste: '', minutos: 0, duda: '' } } }, { t: 'Nada, sigue igual', parche: { intencion: 'conversar' } }]);
    } catch (e) { return plan('info', '', { texto: 'No pude resolver ese pedido. ' + NADA }); } }

    // Lo que calza con lo dicho y está fuera del circuito numerado. Si no se dice, la persona confirma creyendo que cambió todo.
    function avisoFuera() {
      const c = o.cuales, xs = c.modo === 'ninguno' ? [] : fueraDelCircuito(pool, h, c), v = xs.length > 1, u = xs.map(id => nomEj(pool, id)); if (!xs.length) return '';
      if (c.modo === 'todos') return 'El calentamiento y el cierre quedan igual: solo cambio ' + (n === 1 ? 'el ejercicio' : 'los ejercicios') + ' con número.';
      const lista = yLista(u.length > 5 ? [...u.slice(0, 4), 'otros ' + (u.length - 4)] : u), hay = resolverCuales(pool, h, c).length > 0 && c.modo !== 'posiciones' ? 'también ' : '', solo = xs.length === 1 && xs[0] === c.ausente;
      const que = solo || (c.implemento && c.grupo) ? '' : c.implemento === 'peso_corporal' ? hay + (v ? 'van' : 'va') + ' sin implementos' : c.implemento ? hay + (v ? 'usan ' : 'usa ') + nomImplM(pool, c.implemento) : c.grupo ? hay + (v ? 'trabajan ' : 'trabaja ') + nomFocos([c.grupo]) : '';
      return lista + (que ? ' ' + que + ', pero ' : ' ') + (v ? 'están' : 'está') + ' fuera del circuito numerado (calentamiento o cierre): ' + (v ? 'esos no los cambio.' : 'ese no lo cambio.');
    }
    // Dos intenciones en un mensaje: se pregunta cuál. Cada botón deja la orden en una sola.
    function dosCosas(cambia, arma) {
      const x = o.rutina, otra = x.grupos.length || x.minutos || x.duda === 'otra', VACIA = { grupos: [], minutos: 0, ajuste: '', duda: '' };
      if (x.cuando === 'otro_dia' || !(cambia ? otra || x.ajuste : arma && x.ajuste && x.duda === 'otra' && x.grupos.length + (o.rutina.minutos ? 1 : 0))) return null;
      const min = x.minutos ? minTxt(x.minutos) : '', aj = !x.ajuste ? null : { t: x.ajuste === 'dejar_en' ? 'dejar lo de hoy en ' + (min || 'otro tiempo') : (x.ajuste === 'acortar' ? 'acortar' : 'alargar') + ' lo de hoy' + (min ? ' ' + min : ''), p: { intencion: 'armar_rutina', rutina: { grupos: [], duda: x.duda === 'en' ? 'en' : '' } } };
      const ru = { t: (x.grupos.length ? 'una rutina de ' + nomFocos(x.grupos) : 'otra rutina') + (min && !aj ? ' de ' + min : ''), p: { intencion: 'armar_rutina', rutina: aj ? { ajuste: '', duda: '', minutos: 0 } : { duda: '' } } };
      const ps = resolverCuales(pool, h, o.cuales), por = o.por, cb = { t: 'cambiar ' + (ps.length ? textoCuales(pool, h, o, ps) : o.cuales.ausente ? nomEj(pool, o.cuales.ausente) : 'un ejercicio') + (por.cortado || !(conM(por) || por.grupos.length || por.con_implemento || por.sin_implemento || por.criterio || por.ejercicio) ? '' : ' por ' + textoPor(pool, por, ps.length)), p: { rutina: VACIA } };
      const van = cambia ? [aj || ru, cb] : [aj, ru], SIN = Object.assign(ordenVacia(), { por: Object.assign(ordenVacia().por, { excluye: ex }) }), mayus = s => s[0].toUpperCase() + s.slice(1);
      return preg('que_hacer', 'Me pediste dos cosas: ' + van[0].t + ' y ' + van[1].t + '. ¿Cuál hago?', [...van.map(y => ({ t: mayus(y.t), parche: Object.assign({ queda: false }, y.p, y === cb ? {} : { cuales: SIN.cuales, por: SIN.por }) })), { t: 'Nada, sigue igual', parche: { intencion: 'conversar', queda: false } }]);
    }
    function declarar(sigue) {
      const i = o.implementos, x = [];
      if (i.tengo.length) x.push((i.solo_esos ? 'ahora tienes solo ' : 'tienes ') + yLista(i.tengo.map(y => nomImplM(pool, y))));
      if (i.no_tengo.length && !(i.solo_esos && i.tengo.length)) x.push('no tienes ' + yLista(i.no_tengo.map(y => nomImplM(pool, y))));
      return plan('implementos', 'Me dices que ' + (x.length ? x.join(' y ') : 'trabajas solo con tu peso corporal') + '.', { implementos: { tengo: i.tengo.slice(), no_tengo: i.no_tengo.slice(), solo_esos: i.solo_esos }, sigue });
    }
    function informar() {
      const e = pool.EJERCICIOS.find(x => x.id === o.sobre), d = objeto(cx.duracion), NM = { triceps: 'tríceps', gluteos: 'glúteos' };
      if (e) return info(e.nombre + ' trabaja ' + yLista(e.musculos.map(m => NM[m] || m)) + '. En la pestaña Ejercicios está cómo se hace. ' + NADA, 'Preguntas por ' + e.nombre + '.');
      if (o.sobre === 'avance' && d.tipo === 'pauta' && d.rondas > 0) { const l = Math.min(d.rondas, Number(d.hechas) || 0), q = d.rondas - l; return info((l ? 'Llevas ' + l + ' de ' + rondasTxt(d.rondas) + ': ' + (q ? 'te queda' + (q > 1 ? 'n ' : ' ') + q + ' y el finalizador.' : 'te queda el finalizador.') : 'Hoy son ' + rondasTxt(d.rondas) + ' y todavía no marcas ninguna.') + ' ' + NADA, 'Preguntas cuánto te falta.'); }
      if (o.sobre === 'avance' && d.tipo === 'ia') { const xs = duracionHoy(pool, d).pri.filter(x => !x.fuera), t = xs.reduce((s, x) => s + x.series, 0), l = xs.reduce((s, x) => s + Math.min(x.series, x.hechas), 0); return info('Llevas ' + l + ' de ' + t + ' series del bloque principal. ' + NADA, 'Preguntas cuánto te falta.'); }
      return info('Esa pregunta todavía no la sé responder. ' + NADA);
    }
    function planRutina() {
      const x = o.rutina, d = objeto(cx.duracion), hayHoy = d.tipo === 'pauta' || d.tipo === 'ia', prev = objeto(cx.previa), grupos = x.grupos.length ? x.grupos : (Array.isArray(prev.foco) ? prev.foco.filter(f => pool.FOCOS.includes(f)) : []);
      if (x.cuando === 'otro_dia') return plan('otro_dia', 'Quieres ' + (x.grupos.length ? nomFocos(x.grupos) : 'una rutina') + (x.minutos ? ', ' + x.minutos + ' minutos,' : '') + ' para otro día.', { texto: 'Yo armo la rutina del día. ' + NADA, rutina: { foco: x.grupos.slice(), minutos: x.minutos || null } });
      const otra = m => ({ t: 'Otra rutina de ' + m + ' minutos', parche: { rutina: { ajuste: '', duda: '', minutos: m } } });
      // «llena»: la pauta completa que fijó el profesional. Si hoy va acortada, se puede volver a subir hasta ahí; más, no.
      const tope = d.tipo === 'pauta' ? topePauta(d) : 0, acortada = tope > d.rondas, llena = acortada ? Math.round(duracionHoy(pool, d).con(tope) / 60) : 0;
      if (x.ajuste && hayHoy) {
        const acorta = x.ajuste === 'acortar', base = Math.round((d.tipo === 'ia' || (d.rondas > 0 && Array.isArray(d.items)) ? duracionHoy(pool, d).segundos : 0) / 60), quiere = x.ajuste === 'dejar_en' ? 'Quieres que lo de hoy dure ' + (x.minutos ? minTxt(x.minutos) : 'otro tiempo') : 'Quieres ' + (acorta ? 'acortar' : 'alargar') + ' lo de hoy' + (x.minutos ? ' ' + minTxt(x.minutos) : '');
        if (d.tipo === 'pauta' && x.ajuste === 'alargar' && (!acortada || (x.minutos && base + x.minutos > llena + TOL_SEG / 60))) return profesional(base + (x.minutos || 0), llena || base);
        if (!base) { const a = ajustarDuracion(pool, d, { ajuste: x.ajuste, minutos: x.minutos || 1 }); return info(a.faltan[0] + ' ' + NADA, quiere + '.'); }
        if (!x.minutos) {   // solo se ofrecen duraciones que de verdad se pueden
          const metas = d.tipo === 'pauta' ? x.ajuste === 'alargar' ? Array.from({ length: tope - d.rondas }, (_, i) => Math.round(duracionHoy(pool, d).con(d.rondas + 1 + i) / 60)) : Array.from({ length: Math.max(0, d.rondas - 1) }, (_, i) => Math.round(duracionHoy(pool, d).con(d.rondas - 1 - i) / 60)) : [5, 10, 15, 20].map(k => Math.round(base / 5) * 5 + (x.ajuste === 'alargar' ? k : -k));
          const ops = []; metas.filter(m => m > 0 && m <= MAX_MIN).forEach(m0 => { const m = Math.max(MIN_MIN, m0), a = ajustarDuracion(pool, d, { ajuste: 'dejar_en', minutos: m }); if (a.ok && !ops.some(y => y.m === a.despues.minutos)) ops.push({ m: a.despues.minutos, t: a.despues.minutos + ' minutos' + (a.despues.rondas ? ' (' + rondasTxt(a.despues.rondas) + ')' : ''), parche: { rutina: { ajuste: 'dejar_en', duda: '', minutos: m } } }); });
          const nadaBt = { t: 'Nada, sigue igual', parche: { intencion: 'conversar' } };
          if (x.duda === 'pocos') return preg('minutos', 'Hoy son unos ' + base + ' minutos' + (ops.length ? '' : ', y ya va en su mínimo') + '. Otra rutina la armo desde ' + MIN_MIN + '. ¿Qué hago?', [...ops.slice(0, 3).map(({ t, parche }) => ({ t: 'Dejar lo de hoy en ' + t, parche })), otra(MIN_MIN), nadaBt], 'Tienes menos de ' + MIN_MIN + ' minutos.');
          if (!ops.length) return info((acorta ? 'No puedo acortar más lo de hoy: ya va en su mínimo. ' : 'No puedo ajustar lo de hoy. ') + NADA, quiere + '.');
          return preg('minutos', 'Hoy son unos ' + base + ' minutos. ¿En cuántos la dejo?', [...ops.slice(0, 3).map(({ t, parche }) => ({ t, parche })), nadaBt], quiere + '.');
        }
        if (x.duda === 'en' && acorta && x.minutos < base && x.minutos >= MIN_MIN) {   // «acórtala en 20»: ¿a 20 o 20 menos?
          if (base - x.minutos >= MIN_MIN && base - x.minutos !== x.minutos) return preg('minutos', 'Hoy son unos ' + base + ' minutos. ¿Cuánto quieres que dure?', [x.minutos, base - x.minutos].map(m => ({ t: m + ' minutos', parche: { rutina: { ajuste: 'dejar_en', duda: '', minutos: m } } })), quiere + '.');
          return ajuste({ ajuste: 'dejar_en', minutos: x.minutos }, 'Quieres que lo de hoy dure ' + x.minutos + ' minutos.');
        }
        if (d.tipo === 'pauta' && x.ajuste === 'dejar_en' && x.minutos > (llena || base) + TOL_SEG / 60) return profesional(x.minutos, llena || base);
        return ajuste({ ajuste: x.ajuste, minutos: x.minutos }, quiere + '.');
      }
      if (x.ajuste && !hayHoy) return x.minutos && x.ajuste === 'dejar_en' ? armarla(x.minutos, grupos) : preg('minutos', 'Hoy no hay una rutina que ajustar. Si quieres, armo una: ¿de cuántos minutos?', [20, 30, 45].map(otra).map(y => ({ t: y.parche.rutina.minutos + ' minutos', parche: y.parche })));
      if (!x.ajuste && ex.grupos.length && !x.grupos.length) return preg('que_hacer', '¿Qué quieres trabajar? Entendí que no quieres nada ' + textoNo(pool, { grupos: ex.grupos, implementos: [], ejercicios: [] }) + '.', pool.FOCOS.filter(f => f !== 'cuerpo_completo' && !ex.grupos.some(g => g === f || pool.EJERCICIOS.filter(e => tocaFoco(e, [f])).every(e => tocaFoco(e, [g])))).slice(0, 4).map(f => ({ t: nomFocos([f])[0].toUpperCase() + nomFocos([f]).slice(1), parche: { rutina: { grupos: [f] } } })), 'Quieres una rutina, pero no ' + textoNo(pool, ex) + '.');
      if (!x.minutos && prev.minutos >= MIN_MIN && x.grupos.length) return armarla(prev.minutos, grupos, 'No dijiste el tiempo: mantuve los ' + prev.minutos + ' minutos de antes.');
      if (!x.minutos) return preg('minutos', '¿Cuánto tiempo tienes?' + (grupos.length ? '' : ' Si me dices además qué quieres trabajar, va de eso; si no, de cuerpo completo.'), [20, 30, 45].map(m => ({ t: m + ' minutos', parche: { rutina: { minutos: m } } })), 'Quieres una rutina' + (grupos.length ? ' de ' + nomFocos(grupos) : '') + '.');
      if (x.duda === 'otra' && hayHoy) return preg('que_hacer', 'Tienes ' + x.minutos + ' minutos. ¿Ajusto lo de hoy o armo otra rutina?', [{ t: 'Ajusta lo de hoy', parche: { rutina: { ajuste: 'dejar_en', duda: '' } } }, otra(x.minutos)]);
      return armarla(x.minutos, grupos);

      function ajuste(p, dice) { const a = ajustarDuracion(pool, d, p); return a.ok ? plan('duracion', dice, { ajuste: a, texto: a.texto, avisos: a.faltan.slice() }) : a.soloProfesional ? profesional(p.minutos, llena || a.antes.minutos) : info(a.faltan[0] + ' ' + NADA, dice); }
      function profesional(m, base) {
        const ms = m > base && m <= MAX_MIN ? [m] : [30, 45, 60].filter(y => y > base);
        return preg('que_hacer', 'Hoy tu pauta es de unos ' + base + ' minutos, y sumarle más lo define tu profesional: yo no la alargo. Si quieres, te armo otra rutina, solo por hoy.', [...(acortada ? [{ t: 'Volver a la pauta completa: ' + llena + ' minutos', parche: { rutina: { ajuste: 'dejar_en', duda: '', minutos: llena } } }] : []), ...ms.map(otra)], 'Quieres que lo de hoy dure más.');
      }
      function armarla(m, g, aviso) {
        const focos = g.length ? g : ['cuerpo_completo'], a = armar(exIds.length ? Object.assign({}, pool, { EJERCICIOS: pool.EJERCICIOS.filter(e => e.bloque !== 'pri' || !exIds.includes(e.id)) }) : pool, pf, conf, { intencion: { foco: focos, minutos: m } }, { usados: cx.usados }), dice = 'Quieres una rutina de ' + nomFocos(focos) + ' de ' + m + ' minutos' + (hayExcluido(ex) ? ', que no sea ' + textoNo(pool, ex) : '') + '.', malos = a.ok ? a.bloques.filter(b => b.nombre === 'Bloque principal').flatMap(b => b.items.map(i => i.id)).filter(id => exIds.includes(id)) : [];
        const av = [...(aviso ? [aviso] : []), ...(x.grupos.length || !g.length ? [] : ['No dijiste el grupo: mantuve ' + nomFocos(g) + '.']), ...(g.length ? [] : ['No dijiste qué trabajar: va de cuerpo completo.']), ...a.avisos];
        if (malos.length) return info('No pude armarla sin algo ' + textoNo(pool, ex) + ': entraría ' + yLista(malos.map(id => nomEj(pool, id))) + '. ' + NADA, dice);
        return a.ok ? plan('rutina', dice, { rutina: a, avisos: av }) : info((a.avisos[0] || 'Con lo que tienes no alcanzo a armar lo que pides.') + ' ' + NADA, dice);
      }
    }
    function planCambios() {
      if (o.rutina.cuando === 'otro_dia') return info('Los cambios valen solo por hoy, así que no cambié nada. Ese día me lo pides.', 'Quieres cambiar ejercicios otro día.');
      if (!n) return info('Hoy no hay ejercicios con número que cambiar. ' + NADA, 'Quieres cambiar ejercicios.');
      const c = o.cuales, boton = p => ({ t: p + '. ' + nomEj(pool, h.circuito[p - 1]), parche: { cuales: { modo: 'posiciones', posiciones: [p], opciones: [], duda: '', ausente: '' } } }), por = o.por;
      const destino = por.cortado || !(conM(por) || por.grupos.length || por.con_implemento || por.sin_implemento || por.criterio || por.ejercicio) ? pero : ' por ' + textoPor(pool, por, 1);
      if (c.modo === 'ninguno') {
        const hay = 'Hoy hay ' + n + (n === 1 ? ' ejercicio con número' : ' ejercicios con número'), cual = '¿Cuál cambio' + destino + '?';
        const texto = c.ausente ? nomEj(pool, c.ausente) + ' no está hoy. ' + cual : c.duda === 'medio' ? 'Hoy hay ' + n + ': no hay uno al medio. ' + cual : c.duda === 'rango' ? hay + '. ' + cual : c.duda === 'nombre' || c.duda === 'cantidad' ? (c.opciones.length === 1 && c.duda === 'nombre' ? 'Entendí ' + textoCuales(pool, h, { cuales: { modo: 'posiciones' } }, c.opciones) + ', pero no cuál era el otro. ' : c.opciones.length > 1 ? 'Hoy hay ' + c.opciones.length + ' que calzan con lo que dijiste. ' : '') + cual : cual;
        if (c.ausente && h.todos.includes(c.ausente)) return info(nomEj(pool, c.ausente) + ' está fuera del circuito numerado (calentamiento o cierre): ese no lo cambio. ' + NADA, 'Quieres cambiar ' + nomEj(pool, c.ausente) + '.');
        const ops = c.opciones.length > 1 ? c.opciones : resolverCuales(pool, h, { modo: 'todos' }), todos = { modo: c.opciones.length > 1 ? 'posiciones' : 'todos', posiciones: c.opciones.length > 1 ? c.opciones.slice() : [], opciones: [], duda: '', ausente: '' };
        if (c.opciones.length === 1 && c.duda === 'nombre') { const u = c.opciones[0]; return preg('cuales', texto, [Object.assign(boton(u), { t: 'Solo ' + boton(u).t }), ...ops.filter(p => p !== u).map(p => ({ t: 'También ' + boton(p).t, parche: { cuales: Object.assign({}, boton(u).parche.cuales, { posiciones: [u, p].sort((a, b) => a - b) }) } }))], 'Quieres cambiar más de un ejercicio' + (destino && destino !== pero ? ' por ' + textoPor(pool, por, 2) : destino) + '.'); }
        return preg('cuales', texto, [...ops.map(boton), ...(ops.length > 1 && !por.ejercicio && c.duda !== 'medio' ? [{ t: c.opciones.length > 1 ? 'Todos esos' : 'Todos', parche: { cuales: todos } }] : [])], 'Quieres cambiar un ejercicio' + destino + '.');
      }
      const ps = resolverCuales(pool, h, c), cuales = textoCuales(pool, h, o, ps);
      if (!ps.length) return info('Hoy ningún ejercicio ' + (fueraDelCircuito(pool, h, c).length ? 'con número ' : '') + (c.modo === 'grupo' ? 'trabaja ' + nomFocos([c.grupo]) : c.implemento === 'peso_corporal' ? 'va sin implementos' : 'usa ' + nomImplM(pool, c.implemento)) + '. ' + NADA, 'Quieres cambiar ' + cuales + '.');
      const zonas = unicos([...o.zonas, ...(Array.isArray(cx.zonas) ? cx.zonas : [])]);
      // Cambiar «los de kettlebell» por otros de kettlebell no es lo que pidió, salvo que lo diga.
      const propio = c.modo === 'implemento' && c.implemento !== 'peso_corporal' ? c.implemento : '';
      const prueba = x => reemplazarVarios(pool, pf, conf, h, { posiciones: ps, foco: x.grupos, musculos: x.musculos, con: x.con_implemento, sin: x.sin_implemento || (propio && x.con_implemento !== propio ? propio : ''), criterio: x.criterio, ejercicio: x.ejercicio, zonas, evitar: exIds });
      const pedido = textoCuales(pool, h, o, ps, true), cualCambio = '¿Por ' + (ps.length > 1 ? 'cuáles' : 'cuál') + ' cambio ' + cuales + '?';
      const hoyEs = c.modo === 'posiciones' ? '' : (ps.length > 1 ? ': hoy son ' : '. Hoy es uno solo: ') + yLista(ps.map(p => p + '. ' + nomEj(pool, h.circuito[p - 1])));
      const LIMPIO = { grupos: [], con_implemento: '', sin_implemento: '', criterio: '', ejercicio: '', opciones: [], cortado: false, musculos: [] }, pasa = x => ({ por: Object.assign({}, LIMPIO, x) });
      // Si dijo qué no quiere, se ofrecen grupos que sí se pueden.
      const otrosGrupos = () => ex.grupos.length || ex.ejercicios.length ? pool.FOCOS.filter(f => f !== 'cuerpo_completo' && !ex.grupos.includes(f) && prueba(Object.assign({}, LIMPIO, { grupos: [f] })).items.length).slice(0, 3).map(f => ({ t: 'De ' + nomFocos([f]), x: { grupos: [f] } })) : [];
      const salidas = () => [{ t: 'Sin implementos', x: { con_implemento: 'peso_corporal' } }, ...(ex.grupos.length || ex.ejercicios.length ? [] : conf).filter(i => i !== 'peso_corporal' && i !== 'mat' && i !== propio).slice(0, 3).map(i => ({ t: 'Con ' + nomImplM(pool, i), x: { con_implemento: i } })), ...otrosGrupos(), { t: ps.length > 1 ? 'Parecidos, elige tú' : 'Uno parecido, elige tú', x: { criterio: 'parecido' } }]
        .filter(y => prueba(Object.assign({}, LIMPIO, y.x)).items.length).map(y => ({ t: y.t, parche: pasa(y.x) }));   // un botón que no lleva a nada no se ofrece
      const pregunta = (texto, ops) => ops.length ? preg('por', texto, ops, 'Quieres cambiar ' + cuales + pero + '.') : info('No tengo con qué reemplazar ' + cuales + pero + ' con lo que tienes y tu evaluación. ' + NADA, 'Quieres cambiar ' + cuales + pero + '.');
      if (por.cortado && por.opciones.length) {
        const ix = porId(pool), orig = ps.map(p => ix[h.circuito[p - 1]]).filter(Boolean), cerca = e => orig.reduce((s, x) => s + (x.patron === e.patron ? 3 : 0) + e.musculos.filter(m => x.musculos.includes(m)).length, 0);
        const van = por.opciones.filter(id => prueba(Object.assign({}, LIMPIO, { ejercicio: id })).items.length).map(id => ix[id]).sort((a, b) => cerca(b) - cerca(a) || a.nivel - b.nivel), igual = salidas().filter(y => y.parche.por.criterio === 'parecido'), yaEsta = por.opciones.filter(id => h.todos.includes(id) && !ps.some(p => h.circuito[p - 1] === id));
        if (van.length) return pregunta('Quieres cambiar ' + pedido + pero + hoyEs + '. ' + (yaEsta.length ? yLista(yaEsta.map(id => nomEj(pool, id))) + (yaEsta.length > 1 ? ' ya están' : ' ya está') + ' en tu sesión de hoy. ' : '') + '¿Por cuál?' + (van.length > 4 ? ' Estos son los más cercanos; si quieres otro, dime su nombre.' : ''), [...van.slice(0, 4).map(e => ({ t: e.nombre, parche: pasa({ ejercicio: e.id }) })), ...igual]);
        // Ninguno de esa familia se puede: se dice por qué.
        const es = por.opciones.map(id => ix[id]), ya = es.filter(e => h.todos.includes(e.id)), resto = es.filter(e => !h.todos.includes(e.id)), falta = unicos(resto.flatMap(e => e.implementos.filter(i => i !== 'peso_corporal' && !conf.includes(i)))), otros = resto.filter(e => e.implementos.every(i => i === 'peso_corporal' || conf.includes(i)));
        const por1 = otros[0] && (motivoRechazo(pool, pf, conf, otros[0]) || prueba(Object.assign({}, LIMPIO, { ejercicio: otros[0].id })).faltan.map(f => f.motivo)[0]);
        const dice = 'De lo que pides no puedo poner ninguno. ' + (ya.length ? yLista(ya.map(e => e.nombre)) + (ya.length > 1 ? ' ya están hoy. ' : ' ya está hoy. ') : '') + (falta.length ? (resto.length > 1 ? (ya.length ? 'Los demás piden ' : 'Piden ') : ya.length ? 'El otro pide ' : 'Pide ') + (falta.length > 1 ? 'alguno de estos, que no tengo anotado que tengas: ' : 'algo que no tengo anotado que tengas: ') + falta.slice(0, 4).map(i => nomImplM(pool, i)).join(', ') + (falta.length > 4 ? ', entre otros' : '') + '. ' : '') + (por1 ? (/[.]$/.test(por1) ? por1 : nomEj(pool, otros[0].id) + ' no entra: ' + por1 + '.') + ' ' : '');
        const op = salidas(); return op.length ? preg('por', dice + cualCambio, op, 'Quieres cambiar ' + cuales + '.') : info(dice + NADA, 'Quieres cambiar ' + cuales + '.');
      }
      if (por.cortado) return pregunta('Entendí que quieres cambiar ' + pedido + pero + hoyEs + '. ¿Por ' + (ps.length > 1 ? 'cuáles los' : 'cuál lo') + ' cambio?', salidas());
      if (por.con_implemento && !conf.includes(por.con_implemento)) {
        const nom = nomImplM(pool, por.con_implemento);
        if (o.implementos.no_tengo.includes(por.con_implemento)) return pregunta('Me dices que no tienes ' + nom + '. ' + cualCambio, salidas());
        return preg('por', 'No tengo anotado que tengas ' + nom + '. ¿Lo tienes ahora?', [{ t: 'Sí, tengo ' + nom, parche: { implementos: { tengo: [por.con_implemento] } } }, ...salidas()], 'Quieres cambiar ' + cuales + ' por ' + textoPor(pool, por, ps.length) + '.');
      }
      const res = prueba(por), dice = 'Quieres cambiar ' + cuales + ' por ' + textoPor(pool, por, ps.length) + '.', avisos = [];
      if (Array.isArray(cx.descartes) && cx.descartes.some(d => /^(?:cuales|por)\./.test(objeto(d).campo))) avisos.push('Hubo una parte que no pude leer: revisa que la lista sea lo que pediste.');
      if (!res.items.length && hayExcluido(ex)) { const op = salidas(); if (op.length) return preg('por', unicos(res.faltan.map(f => f.motivo)).join(' ') + ' ' + cualCambio, op, dice); }
      if (!res.items.length) return info(unicos(res.faltan.map(f => f.motivo)).join(' ') + ' ' + NADA, dice, { faltan: res.faltan });
      if (res.items.some(i => exIds.includes(i.a))) return info('No pude resolver ese pedido. ' + NADA, dice);   // nunca lo que dijo que no
      return plan('cambios', dice, { items: res.items, faltan: res.faltan, avisos });
    }
  }

  /* Con una pregunta abierta, el texto se lee primero como respuesta. Devuelve el parche, o null si no la contesta (es un mensaje nuevo). */
  function responderPregunta(pool, hoy, orden, pregunta, textos, extra) {
    try {
      const x = typeof textos === 'string' ? { oido: textos } : objeto(textos), q = objeto(pregunta), ops = Array.isArray(q.opciones) ? q.opciones : [], e = objeto(extra), conf = confirmadosValidos(pool, e.confirmados), h = hoySano(hoy), n = h.circuito.length;
      const t = corregirDictado(marcarPasado(x.oido || x.limpio || '')).replace(/,/g, ' ').replace(/\s+/g, ' ').trim(); if (!t || t.length > 120 || r('\\b' + PASO + '\\b').test(t) || PREGUNTA_INI.test(t)) return null;
      const igual = ops.filter(y => corregirDictado(y.t).replace(/,/g, ' ').replace(/^\d+\.? ?/, '').replace(/\s+/g, ' ').trim() === t); if (igual.length === 1) return igual[0].parche;
      if ((NO_TOCAR.test(t) || TAL_CUAL.test(t) || /^(?:nada|ninguno|ninguna|no)\b/.test(t)) && !MALESTAR.test(t)) return { intencion: 'conversar' };   // «no me siento bien» y «nada de fuerza» no son un «no» a la pregunta
      if (q.que === 'cuales') {
        const s = t.replace(V_CAMBIA, ' ').trim(); if (/\bpor\b/.test(s) || V_PIDE.test(s)) return null;
        const c = leerCuales(pool, h, s.replace(r('^(' + NP + ')$'), 'el $1'), conf); if (c.hay && c.cuales.duda === 'nombre' && c.cuales.opciones.length > 1 && CORRIGE.test(' ' + s + ' ')) return { cuales: c.cuales };   // «el segundo, no el tercero»: se vuelve a preguntar, solo con esos
        if (!c.hay || c.cuales.duda || c.cuales.ausente || c.cuales.modo === 'ninguno') return null;
        return { cuales: c.cuales };
      }
      if (q.que === 'por') {
        // Con ejercicios en los botones: «la de rodillas apoyadas», «la segunda».
        const ej = ops.filter(y => objeto(objeto(y.parche).por).ejercicio), s = t.replace(/^(?:(?:por|quiero|dame|pon|ponme|mejor|cambialo) )+/, '');
        if (ej.length && !V_CAMBIA.test(t)) {
          const l = lugaresEn(s, ej.length); if (l.pos.length === 1 && !l.fuera.length && !l.duda && !l.resto.replace(RELLENO_C, ' ').replace(/[ ,]+/g, '')) return ej[l.pos[0] - 1].parche;
          const ws = palabrasDe(s).map(singular).filter(w => !/^(?:que|es|esa|ese|uno|si)$/.test(w)), van = ws.length ? ej.filter(y => { const n2 = palabrasDe(y.t).map(singular); return ws.every(w => n2.includes(w)); }) : []; if (van.length === 1) return van[0].parche;
        }
        if (V_CAMBIA.test(t)) return null; const l = leerPor(pool, objeto(e.perfil), conf, h, t.replace(/^(?:(?:que sean?|por|quiero|dame|pon|ponme|mejor|con unos?) )+/, m => /con/.test(m) ? 'con ' : ''));
        if (RUTINA_DICHA.test(t)) return null; const antes = validarOrden(pool, h, orden).orden.por.excluye, x = l.por, ya = { grupos: antes.grupos.filter(g => !x.grupos.includes(g)), implementos: antes.implementos.filter(i => i !== x.con_implemento), ejercicios: antes.ejercicios.filter(i => i !== x.ejercicio) };   // lo que ya dijo que no quería sigue valiendo, salvo que ahora lo pida
        if (l.hay) return { por: Object.assign({}, x, { cortado: false, excluye: juntaEx(ya, x.excluye) }) }; return x.opciones.length || hayExcluido(x.excluye) ? { por: Object.assign({}, x, { excluye: juntaEx(ya, x.excluye) }) } : null;
      }
      if (q.que === 'que_hacer') {   // «la rutina», «la segunda»
        const ws = palabrasDe(t).map(singular).filter(w => !/^(?:que|quiero|mejor|solo|haz)$/.test(w)), van = ws.length ? ops.filter(y => { const n2 = palabrasDe(y.t).map(singular); return ws.every(w => n2.includes(w)); }) : [], ord = /^la (primera|segunda)$/.exec(t);
        if (ord && /^Me pediste dos cosas/.test(q.texto)) return ops[ord[1] === 'primera' ? 0 : 1].parche;
        return van.length === 1 && !V_CAMBIA.test(t) ? van[0].parche : null;
      }
      if (q.que === 'minutos') {
        const c = numerosEnCifras(t + ' minutos'), m = intencionLocal(c), s = /\b(\d{2,3})\b/.exec(c), min = m.minutos || (s ? +s[1] : 0); if (!min || V_CAMBIA.test(t)) return null;
        const aj = objeto(objeto(orden).rutina).ajuste; return { rutina: Object.assign({ minutos: min, duda: '', ajuste: aj ? 'dejar_en' : '' }, m.foco.length ? { grupos: m.foco } : {}) };
      }
      return null;
    } catch (err) { return null; }
  }
  const RUTINA_DICHA = /\b(?:rutina|sesion|entrenamiento)\b/;

  const MOTOR = { validarOrden, resolverCuales, reemplazarVarios, ajustarDuracion, duracionHoy, claveFonetica, corregirDictado, implementosEn, ordenLocal, planear, aplicarParche, responderPregunta, queCambio, peorTexto, pedidoRutina, tramoDolor, quitarRoto, numerosEnCifras, nivelAlarma, respuestaDuda, quitarImplementos, sinImplementos: t => sinImplementos(conExcepcion(t)), conExcepcion, usarFichas, musculosEn, zonasDolor, dolorDicho, idsDeZonas, separarPedido, rutinaDeHoy, hayMarcas, marcarFuera, pideAlta, esAvisoNuevo, contarSeries, siNo, TOL_SEG, MIN_MIN, MAX_MIN, confirmadosValidos, motivoRechazo, candidatos, duracion, armar, revalidar, aplicarRespuesta, prompt, promptFoto, filtrarReconocidos, intencionLocal, avance, fechaLocal, ZONAS, cargaZona, reemplazar, sanearCambio, nivelDe, regresion, reglaDolor, hablaDeDolor, numeroDolor, senalAlarma, levantaAlarma };
  if (typeof module !== 'undefined' && module.exports) module.exports = MOTOR;
  else root.IARNOLD_MOTOR = MOTOR;
})(typeof window !== 'undefined' ? window : globalThis);
