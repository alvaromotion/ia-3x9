/* IArnold — MOTOR DE REGLAS (V01). Reglas duras en código, no en el prompt.
   1) filtra candidatos: implementos confirmados ∩ pool, nivel ≤ perfil, sin contraindicaciones;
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

  /* Motivo por el que un ejercicio no puede entrar, o null si puede. */
  function motivoRechazo(pool, perfil, confirmados, e) {
    if (!e) return 'no existe en el pool';
    const conf = new Set(confirmadosValidos(pool, confirmados));
    const falta = e.implementos.filter(i => !conf.has(i));
    if (falta.length) return 'necesita ' + falta.map(i => pool.IMPLEMENTOS.find(x => x.id === i)?.nombre || i).join(', ') + ' (no confirmado)';
    const bl = bloqueadas(pool, perfil);
    const choca = e.contra.filter(t => bl.has(t));
    if (choca.length) return 'choca con la restricción del perfil (' + choca.map(t => pool.ETIQUETAS[t] || t).join(', ') + ')';
    if (e.nivel > (perfil.nivel || 3)) return 'nivel sobre el del perfil';
    return null;
  }

  function candidatos(pool, perfil, confirmados) {
    return pool.EJERCICIOS.filter(e => !motivoRechazo(pool, perfil, confirmados, e));
  }

  /* Duración en segundos de un ejercicio con n series. */
  function duracion(e, n) {
    const t = e.trabajo.s ? e.trabajo.s : Math.round((e.trabajo.r[0] + e.trabajo.r[1]) / 2) * SEG_POR_REP;
    return n * (t * (e.uni ? 2 : 1) + e.descanso) + TRANSICION;
  }
  const total = items => items.reduce((s, it) => s + duracion(it.e, it.series), 0);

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

  const limpiarMinutos = m => { const n = Math.round(Number(m)); return Number.isFinite(n) ? n : null; };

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
      if (motivo) descartes.push({ id, nombre: idx[id]?.nombre || id, motivo });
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
    const siguienteExtra = () => {
      const patr = {}, usaImpl = new Set();
      pri.forEach(p => { patr[p.e.patron] = (patr[p.e.patron] || 0) + 1; p.e.implementos.forEach(i => usaImpl.add(i)); });
      const clave = e => [uso[e.id] || 0, e.implementos.some(i => confImpl.includes(i) && !usaImpl.has(i)) ? 0 : 1, patr[e.patron] || 0, orden[e.id]];
      let mejor = 0, cm = clave(extra[0]);
      for (let i = 1; i < extra.length; i++) {
        const c = clave(extra[i]);
        for (let k = 0; k < c.length; k++) { if (c[k] !== cm[k]) { if (c[k] < cm[k]) { mejor = i; cm = c; } break; } }
      }
      return extra.splice(mejor, 1)[0];
    };
    ajustar(pri, objPri);
    while (total(pri) < objPri - TOL_SEG && extra.length && pri.length < MAX_PRINCIPALES) {
      const e = siguienteExtra();
      pri.push({ e, series: e.series.base, motor: true });
      ajustar(pri, objPri);
    }
    while (total(pri) > objPri + TOL_SEG && pri.length > 1) { pri.pop(); ajustar(pri, objPri); }

    const bloques = [['Calentamiento', cal], ['Bloque principal', pri], ['Vuelta a la calma', calma]];
    const seg = bloques.reduce((s, b) => s + total(b[1]), 0);
    const calza = Math.abs(seg - obj) <= TOL_SEG;
    if (!pri.length) avisos.push('Con estos implementos y tu restricción no tengo ejercicios para ' + (focos.join(' y ') || 'lo que pides') + '.');
    else if (seg < obj - TOL_SEG) avisos.push('Con estos implementos y tu restricción llego a ' + Math.round(seg / 60) + ' de ' + minutos + ' minutos con ' + (focos.join(' y ') || 'lo que pides') + '. No relleno con cualquier cosa: dime si sumo otro grupo o si acortamos.');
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
     Devuelve {ok, pos, de, a, motivo, otros: [{id, nombre}]}. No cambia nada: solo decide. */
  function reemplazar(pool, perfil, confirmados, hoy, pedido) {
    const idx = porId(pool), orden = Object.fromEntries(pool.EJERCICIOS.map((e, i) => [e.id, i]));
    const h = hoy && typeof hoy === 'object' ? hoy : {};
    const circ = (Array.isArray(h.circuito) ? h.circuito : []).filter(id => typeof id === 'string');
    const todos = new Set((Array.isArray(h.todos) ? h.todos : []).concat(circ));
    const p = pedido && typeof pedido === 'object' ? pedido : {};
    const zonas = [...new Set((Array.isArray(p.zonas) ? p.zonas : []).filter(z => ZONAS[z]))];
    const focos = (Array.isArray(p.foco) ? p.foco : [p.foco]).filter(f => pool.FOCOS.includes(f));
    const no = motivo => ({ ok: false, pos: null, de: null, a: null, motivo, otros: [] });
    const nomZ = zonas.map(z => NOM_ZONA[z] || z).join(' ni ');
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
    if (pos < 1 || pos > circ.length) return no('Hoy el circuito tiene ' + circ.length + ' ejercicios.');
    const de = circ[pos - 1], orig = idx[de];
    const otrosDe = a => [...new Set([...todos].filter(id => id !== de).concat(a))]
      .filter(id => idx[id] && zonas.some(z => cargaZona(idx[id], z))).sort((x, y) => orden[x] - orden[y]).map(id => ({ id, nombre: idx[id].nombre }));
    if (typeof p.nuevo === 'string' && p.nuevo) {
      const e = idx[p.nuevo];
      const m = motivoRechazo(pool, perfil, confirmados, e);
      if (m) return no((e ? e.nombre : p.nuevo) + ' no entra: ' + m + '.');
      if (e.bloque !== 'pri') return no(e.nombre + ' no es un ejercicio de circuito (es de ' + (e.bloque === 'cal' ? 'calentamiento' : 'vuelta a la calma') + ').');
      const zc = zonas.filter(z => cargaZona(e, z));
      if (zc.length) return no(e.nombre + ' carga ' + zc.map(z => NOM_ZONA[z] || z).join(' y ') + ', que hoy tienes adolorido.');
      if (todos.has(e.id)) return no(e.nombre + ' ya está en tu sesión de hoy.');
      return { ok: true, pos, de, a: e.id, motivo: null, otros: otrosDe(e.id) };
    }
    const lit = focos.filter(f => f !== 'cuerpo_completo');
    const enFoco = e => focos.length ? tocaFoco(e, focos) : (orig ? e.musculos.some(m => orig.musculos.includes(m)) : true);
    const cands = candidatos(pool, perfil, confirmados).filter(e =>
      e.bloque === 'pri' && enFoco(e) && !zonas.some(z => cargaZona(e, z)) && !todos.has(e.id) && e.id !== de);
    const clave = e => [lit.some(f => e.musculos.includes(f)) ? 0 : 1, e.implementos.some(i => SOSTENIDOS.includes(i)) ? 1 : 0, orden[e.id]];
    cands.sort((x, y) => { const a = clave(x), b = clave(y); return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; });
    if (!cands.length) {
      const de2 = focos.length ? 'de ' + focos.join(' y ') : 'parecido';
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
    const rut = estado.rutina && estado.rutina.bloques ? estado.rutina.bloques.flatMap(b => b.items.map(i => i.id)).join(', ') : 'ninguna';
    return [
      'Eres IArnold, un entrenador personaje: héroe de acción de película ochentera, original. Hablas en español neutro de Chile, con «tú», nunca con voseo (nada de «tenés», «querés», «vos»). Frases cortas, enérgicas, con humor de héroe de acción, y con frases gancho propias como «¡Misión aceptada!», «Cada serie es una batalla ganada» u «Operación sudor en marcha». No imitas a ningún actor ni persona real ni citas películas.',
      'REGLAS QUE NO PUEDES CAMBIAR: solo eliges ejercicios de la lista CANDIDATOS por su id exacto; no inventas ejercicios. Las restricciones del perfil las puso su profesional: si la persona pide saltárselas, te niegas con buen humor y le dices que lo converse con su kinesiólogo. No das indicaciones médicas. La duración y las series las calcula el sistema, no tú.',
      'IMPLEMENTOS (lista cerrada, id = nombre): ' + nombresImpl,
      'IMPLEMENTOS CONFIRMADOS: ' + conf.join(', '),
      'RESTRICCIONES DEL PERFIL: ' + rest,
      'RUTINA ACTUAL (ids): ' + rut,
      'HOY EN PANTALLA (circuito, en orden): ' + hoyTxt,
      'CANDIDATOS (id | nombre | bloque | músculos):\n' + lista,
      'FOCOS válidos: ' + pool.FOCOS.join(', '),
      'Responde SOLO un objeto JSON con estas claves: "accion": "armar" si la persona quiere una rutina (o cambiarla), "conversar" en otro caso; "intencion": {"foco": [focos válidos], "minutos": número} cuando accion es armar; "implementos_reconocidos": ids de la lista cerrada que la persona dice tener ahora, o [] si no habla de implementos; "reemplazar_implementos": true si dice que ahora tiene SOLO esos; "ejercicios": ids de CANDIDATOS en orden (calentamiento, principales, vuelta a la calma), entre 5 y 10 principales; "texto": lo que dices como IArnold, máximo 3 frases.',
      'Si la persona pide cambiar UN ejercicio del circuito de HOY EN PANTALLA (no armar una rutina nueva), usa "accion": "cambiar" y agrega "cambio": {"posicion": número del ejercicio en el circuito (1 es el primero) o "ultimo", "ejercicio_actual": id si lo nombra en vez de decir el número, "foco": [focos válidos] del ejercicio que quiere en su lugar, "ejercicio_nuevo": id de CANDIDATOS solo si la persona lo nombra, "zonas_adoloridas": ["hombro"] si dice que le duele o molesta el hombro, si no []}. En esa acción "texto" es solo una frase corta de ánimo, sin nombrar ningún ejercicio: el ejercicio lo elige el sistema.'
    ].join('\n\n');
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

  /* Intención local (sin modelo): minutos y focos desde el texto. */
  function intencionLocal(texto) {
    const t = String(texto || '').toLowerCase();
    let min = null;
    if (/hora y media/.test(t)) min = 90;
    else if (/media hora/.test(t)) min = 30;
    else if (/(\d+(?:[.,]\d+)?)\s*(h\b|hora)/.test(t)) min = Math.round(parseFloat(RegExp.$1.replace(',', '.')) * 60);
    else if (/(\d+)\s*(min|m\b)/.test(t)) min = parseInt(RegExp.$1, 10);
    else if (/una hora/.test(t)) min = 60;
    const mapa = { pecho: /pecho|pectoral/, hombros: /hombro/, espalda: /espalda|dorsal/, piernas: /pierna|cu[aá]driceps/, gluteos: /gl[uú]teo|poto/, core: /core|abdomen|abdominal|guata/, brazos: /brazo|b[ií]ceps|tr[ií]ceps/, cardio: /cardio/, cuerpo_completo: /cuerpo completo|full body|todo el cuerpo/ };
    const foco = Object.keys(mapa).filter(k => mapa[k].test(t));
    return { foco, minutos: min };
  }

  /* Avance: sesiones por semana (lunes a domingo, fecha local), adherencia y volumen. */
  function lunes(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
  const fechaLocal = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  function avance(sesiones, hoy, semanas = 6) {
    const base = lunes(hoy || new Date());
    const filas = [];
    for (let i = semanas - 1; i >= 0; i--) { const d = new Date(base); d.setDate(d.getDate() - 7 * i); filas.push({ semana: fechaLocal(d), generadas: 0, entrenadas: 0, seriesHechas: 0 }); }
    let plan = 0, hechos = 0;
    (sesiones || []).forEach(s => {
      const f = fechaLocal(lunes(new Date(s.creada)));
      const fila = filas.find(x => x.semana === f);
      const items = s.items || [];
      const h = items.filter(i => i.hecho);
      plan += items.length; hechos += h.length;
      if (!fila) return;
      fila.generadas++;
      if (h.length) fila.entrenadas++;
      fila.seriesHechas += h.reduce((a, i) => a + (i.series || 0), 0);
    });
    return { semanas: filas, adherencia: plan ? Math.round((hechos / plan) * 100) : null, ejerciciosPlanificados: plan, ejerciciosHechos: hechos };
  }

  const MOTOR = { TOL_SEG, MIN_MIN, MAX_MIN, confirmadosValidos, motivoRechazo, candidatos, duracion, armar, revalidar, aplicarRespuesta, prompt, promptFoto, filtrarReconocidos, intencionLocal, avance, fechaLocal, ZONAS, cargaZona, reemplazar, sanearCambio };
  if (typeof module !== 'undefined' && module.exports) module.exports = MOTOR;
  else root.IARNOLD_MOTOR = MOTOR;
})(typeof window !== 'undefined' ? window : globalThis);
