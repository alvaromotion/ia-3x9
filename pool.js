/* IArnold — POOL PROVISORIO (V03, ampliado en la V09 tanda A, 2026-12-18)
   PROVISORIO: lo armó un chat de trabajo para la demo. El contenido real
   (ejercicios, rangos, contraindicaciones) lo define el kinesiólogo.
   45 ejercicios, todos con ficha (EX) y video:
   - 23 que ya tienen ficha y video en las apps «Rutina en casa» (15) y
     «Sesión de movilidad» (8). Los ids son las claves del objeto EX de esas
     apps; el nombre es el de la ficha en español.
   - 22 nuevos de la V03 (mancuernas, banco, banda, peso corporal), con fichas
     en fichas.js y videos comprobados; ver el bloque V03 más abajo.
   Los músculos salen del campo «m» de cada ficha.
   Del pool V01 se dejaron fuera, porque no tenían ficha ni video, estos 19.
   La V03 recuperó varios con ficha y video nuevos (flexiones, press con
   mancuernas, aperturas, elevaciones laterales, pájaros, face pull,
   separación de banda, rotación externa, remo con banda, puente, bicho
   muerto); siguen fuera hasta que el kinesiólogo los defina los marcados con *:
   Flexiones de brazos; Flexiones con manos en el banco; Flexiones diamante*;
   Press de pecho con mancuernas en banco; Aperturas con mancuernas en banco;
   Press de pecho de pie con banda; Elevaciones laterales con mancuernas;
   Pájaros con mancuernas; Face pull con banda; Separación de banda frente al
   pecho; Rotación externa de hombro con banda; Press de hombro sentado con
   mancuernas*; Flexión en pica*; Dominadas*; Fondos en silla*; Remo sentado
   con banda (vuelve como remo de pie); Puente de glúteo; Bicho muerto (dead
   bug); Saltar la cuerda*.
   V09 tanda A: +29 ejercicios al final de EJERCICIOS (74 en total), entre ellos
   dominadas, fondos en silla y saltar la cuerda (ver el bloque V09). Siguen fuera
   la flexión en pica y el press de hombro sentado con mancuernas.
   V10 tanda B: +26 ejercicios (100 en total) y 6 implementos nuevos de gimnasio y de plaza,
   parque u hotel (máquinas, polea, barra olímpica, barras de plaza, TRX, escalón); ver el bloque V10.
   Corre igual en la página (window.IARNOLD_POOL) y en node (module.exports). */
(function (root) {
  const IMPLEMENTOS = [
    { id: 'peso_corporal', nombre: 'Peso corporal', siempre: true },
    { id: 'mat', nombre: 'Mat o colchoneta' },
    { id: 'mancuernas', nombre: 'Mancuernas' },
    { id: 'kettlebell', nombre: 'Kettlebell' },
    { id: 'barra_z', nombre: 'Barra Z con discos' },
    { id: 'banda', nombre: 'Banda elástica' },
    { id: 'banco', nombre: 'Banco plano' },
    { id: 'barra_dominadas', nombre: 'Barra de dominadas' },
    { id: 'cuerda', nombre: 'Cuerda de saltar' },
    { id: 'silla', nombre: 'Silla firme' },
    // V10 tanda B: gimnasio y plaza, parque u hotel
    { id: 'maquinas', nombre: 'Máquinas guiadas' },
    { id: 'polea', nombre: 'Polea' },
    { id: 'barra_olimpica', nombre: 'Barra olímpica con rack' },
    { id: 'barras_plaza', nombre: 'Barras de plaza o paralelas' },
    { id: 'trx', nombre: 'TRX o anillas' },
    { id: 'escalon', nombre: 'Escalón o cajón' }
  ];

  /* Etiquetas de contraindicación (qué carga o posición implica el ejercicio). */
  const ETIQUETAS = {
    empuje_sobre_cabeza: 'Empuje con carga por sobre la cabeza',
    carga_hombro_flexion: 'Apoyo del peso del cuerpo con los brazos sobre la cabeza',
    colgado: 'Colgarse de una barra',
    fondos: 'Fondos (hombro en extensión con carga)',
    impacto: 'Saltos o impacto',
    flexion_lumbar_cargada: 'Carga sobre la espalda baja en bisagra'
  };

  /* Restricciones clínicas: cada una bloquea etiquetas. */
  const RESTRICCIONES = {
    hombro_sin_overhead: {
      nombre: 'Hombro izquierdo: nada de empujes sobre la cabeza ni colgarse',
      bloquea: ['empuje_sobre_cabeza', 'carga_hombro_flexion', 'colgado', 'fondos']
    },
    rodilla_sin_impacto: { nombre: 'Rodilla: sin saltos ni impacto', bloquea: ['impacto'] },
    lumbar_sin_carga: { nombre: 'Espalda baja: sin carga en bisagra', bloquea: ['flexion_lumbar_cargada'] }
  };

  /* Perfil de ejemplo: FICTICIO, no corresponde a ninguna persona. */
  const PERFIL_EJEMPLO = {
    id: 'demo',
    etiqueta: 'Perfil de ejemplo (ficticio)',
    nivel: 2,
    restricciones: ['hombro_sin_overhead'],
    nota: 'Evaluación inventada para la demo: molestia de hombro izquierdo al elevar el brazo con carga.'
  };

  const yt = v => (v ? 'https://www.youtube.com/watch?v=' + v : null);
  // E(id, nombre, implementos, patrón, músculos, nivel, contra, [series min, base, max], trabajo, descanso s, bloque, video, unilateral)
  // trabajo: {r:[min,max]} repeticiones o {s:n} segundos. bloque: cal | pri | calma
  function E(id, nombre, imp, patron, musculos, nivel, contra, series, trabajo, descanso, bloque, v, uni) {
    return { id, nombre, implementos: imp, patron, musculos, nivel, contra, series: { min: series[0], base: series[1], max: series[2] }, trabajo, descanso, bloque, video: yt(v), uni: !!uni };
  }

  const EJERCICIOS = [
    // Calentamiento
    E('cross', 'Marcha cruzada de pie', [], 'movilidad', ['core', 'cadera'], 1, [], [1, 2, 3], { s: 40 }, 10, 'cal', '1IqGkECEIDU'),
    E('revlunge', 'Zancada atrás con alcance contrario', [], 'movilidad', ['cadera', 'gluteos', 'espalda'], 1, [], [1, 2, 3], { s: 30 }, 10, 'cal', 'E5YGEX-50aQ', true),
    E('latlunge', 'Zancada lateral con alcance cruzado', [], 'movilidad', ['piernas', 'gluteos', 'cadera'], 1, [], [1, 2, 3], { s: 30 }, 10, 'cal', 'PaCCaAh2kmc', true),
    E('wgs', 'El mejor estiramiento del mundo', [], 'movilidad', ['cadera', 'piernas', 'espalda'], 1, [], [1, 2, 3], { s: 30 }, 10, 'cal', '-CiWQ2IvY34', true),
    E('halo', 'Halo con kettlebell', ['kettlebell'], 'movilidad', ['hombros', 'espalda', 'core'], 2, ['empuje_sobre_cabeza'], [1, 2, 3], { r: [8, 10] }, 20, 'cal', 'wJcmanVh5EE'),
    E('hinge', 'Bisagra de cadera sin peso', [], 'bisagra', ['gluteos', 'piernas'], 1, [], [1, 2, 3], { r: [8, 12] }, 15, 'cal', 'pCrNlGFo7h4'),
    // Pecho
    E('floor', 'Press de pecho en el suelo', ['barra_z'], 'empuje_horizontal', ['pecho', 'triceps', 'hombros'], 2, [], [3, 4, 5], { r: [8, 12] }, 90, 'pri', 'IDJ-wKQnYlU'),
    // Empujes sobre la cabeza (los bloquea el perfil de ejemplo)
    E('ohp', 'Press militar de pie', ['barra_z'], 'empuje_vertical', ['hombros', 'triceps', 'core'], 2, ['empuje_sobre_cabeza'], [3, 4, 5], { r: [6, 10] }, 90, 'pri', '8GTjlUPUPKQ'),
    E('kbpress', 'Press con kettlebell a una mano', ['kettlebell'], 'empuje_vertical', ['hombros', 'triceps', 'core'], 2, ['empuje_sobre_cabeza'], [3, 3, 4], { r: [6, 10] }, 75, 'pri', 'qmEve4dXzgE', true),
    // Espalda
    E('row', 'Remo inclinado con barra', ['barra_z'], 'tiron_horizontal', ['espalda', 'brazos'], 2, ['flexion_lumbar_cargada'], [3, 4, 5], { r: [8, 12] }, 90, 'pri', 'e6_W73Vs5yk'),
    E('kbrow', 'Remo a una mano con kettlebell', ['kettlebell'], 'tiron_horizontal', ['espalda', 'brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'xzeal97COTc', true),
    // Piernas
    E('squat', 'Sentadilla sin peso', [], 'sentadilla', ['piernas', 'gluteos'], 1, [], [3, 3, 4], { r: [12, 20] }, 60, 'pri', 'NE1u1y7vJ2s'),
    E('goblet', 'Sentadilla goblet', ['kettlebell'], 'sentadilla', ['piernas', 'gluteos', 'core'], 1, [], [3, 4, 5], { r: [8, 12] }, 90, 'pri', 'NE1u1y7vJ2s'),
    E('lunge', 'Zancada hacia atrás goblet', ['kettlebell'], 'zancada', ['piernas', 'gluteos'], 2, [], [3, 3, 4], { r: [8, 10] }, 75, 'pri', 'qd4uoK5iXGI', true),
    E('rdl', 'Peso muerto rumano con barra', ['barra_z'], 'bisagra', ['piernas', 'gluteos', 'espalda'], 2, ['flexion_lumbar_cargada'], [3, 4, 5], { r: [8, 12] }, 90, 'pri', 'pCrNlGFo7h4'),
    E('swing', 'Swing con kettlebell', ['kettlebell'], 'bisagra', ['gluteos', 'piernas', 'core', 'cardio'], 2, ['flexion_lumbar_cargada'], [3, 4, 5], { r: [15, 20] }, 60, 'pri', 'njsTlHiI2BE'),
    // Core y brazos
    E('plank', 'Plancha', [], 'core', ['core'], 1, [], [2, 3, 4], { s: 40 }, 45, 'pri', 'LKd2gK40YCY'),
    E('side', 'Plancha lateral', [], 'core', ['core'], 1, [], [2, 3, 4], { s: 30 }, 30, 'pri', 'kyOeSuh7LLo', true),
    E('curl', 'Curl con barra Z', ['barra_z'], 'aislamiento', ['brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'jkwxFce71ao'),
    // Vuelta a la calma
    E('couch', 'Estiramiento del sofá', [], 'elongacion', ['piernas', 'cadera'], 1, [], [1, 1, 2], { s: 45 }, 10, 'calma', 'nTJaGnjUkTY', true),
    E('hkhf', 'Flexor de cadera semiarrodillado con inclinación lateral', [], 'elongacion', ['cadera', 'core'], 1, [], [1, 1, 2], { s: 40 }, 10, 'calma', 'EzEwkAau3vo', true),
    E('pigeon', 'Postura de la paloma', [], 'elongacion', ['gluteos', 'cadera'], 1, [], [1, 1, 2], { s: 45 }, 10, 'calma', 'HSE2XCoMosk', true),
    E('downdog', 'Perro boca abajo', [], 'elongacion', ['piernas', 'hombros'], 1, ['carga_hombro_flexion'], [1, 1, 2], { s: 45 }, 10, 'calma', 'rTuyAMRbJTY'),

    /* V03 — 22 fichas nuevas para lugares fuera de casa (mancuernas, banco, banda,
       peso corporal). PROVISORIAS: redactadas por un chat de trabajo; videos
       comprobados por oEmbed y miniatura (_trabajo/videos_v03.md), contenido sin
       revisar por el kinesiólogo. Ninguna empuja carga por sobre la cabeza: las
       elevaciones llegan solo a la altura del hombro y el press inclinado es a
       unos 30°. No hay press de hombro en el pool. */
    // Mancuernas y banco
    E('dbrow', 'Remo a una mano con mancuerna en banco', ['mancuernas', 'banco'], 'tiron_horizontal', ['espalda', 'brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'h1NrojgfW9Q', true),
    E('dbcurl', 'Curl de bíceps con mancuernas', ['mancuernas'], 'aislamiento', ['brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'LAO7HuppUm0'),
    E('skull', 'Press francés acostado con mancuernas', ['mancuernas', 'banco'], 'aislamiento', ['triceps'], 2, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', '4YSHZBrq4Ag'),
    E('revfly', 'Pájaros con mancuernas', ['mancuernas', 'banco'], 'tiron_horizontal', ['hombros', 'espalda'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'OpHqGI6A1bY'),
    E('bandrow', 'Remo de pie con banda', ['banda'], 'tiron_horizontal', ['espalda', 'brazos'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'cRmuo81YQes'),
    E('bandcurl', 'Curl con banda', ['banda'], 'aislamiento', ['brazos'], 1, [], [3, 3, 4], { r: [12, 15] }, 45, 'pri', 'eBXEQ3v8fSY'),
    E('dbbench', 'Press de pecho con mancuernas en banco', ['mancuernas', 'banco'], 'empuje_horizontal', ['pecho', 'triceps', 'hombros'], 2, [], [3, 4, 5], { r: [8, 12] }, 90, 'pri', 'jWnGhz1f5D4'),
    E('dbincline', 'Press inclinado con mancuernas', ['mancuernas', 'banco'], 'empuje_horizontal', ['pecho', 'hombros', 'triceps'], 2, [], [3, 3, 4], { r: [8, 12] }, 90, 'pri', 'qhKStczz27Q'),
    E('dbfly', 'Aperturas con mancuernas en banco', ['mancuernas', 'banco'], 'aislamiento', ['pecho'], 2, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', 'OrlXQdNwNwM'),
    E('latraise', 'Elevaciones laterales con mancuernas', ['mancuernas'], 'aislamiento', ['hombros'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'OCoQIC9ojAA'),
    E('frontraise', 'Elevaciones frontales con mancuernas', ['mancuernas'], 'aislamiento', ['hombros'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'ZLG2Ed8C87A'),
    E('dbgoblet', 'Sentadilla goblet con mancuerna', ['mancuernas'], 'sentadilla', ['piernas', 'gluteos', 'core'], 1, [], [3, 4, 5], { r: [8, 12] }, 90, 'pri', '5HHITKuLxUs'),
    E('dbrdl', 'Peso muerto rumano con mancuernas', ['mancuernas'], 'bisagra', ['piernas', 'gluteos', 'espalda'], 2, ['flexion_lumbar_cargada'], [3, 4, 5], { r: [8, 12] }, 90, 'pri', 'yxLk9X5C7RU'),
    // Banda elástica
    E('bandpress', 'Press de pecho de pie con banda', ['banda'], 'empuje_horizontal', ['pecho', 'triceps', 'hombros'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'RggxzqQo3LU'),
    E('facepull', 'Face pull con banda', ['banda'], 'tiron_horizontal', ['hombros', 'espalda'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'w06tVYSLH20'),
    E('pullapart', 'Separación de banda frente al pecho', ['banda'], 'tiron_horizontal', ['hombros', 'espalda'], 1, [], [2, 3, 4], { r: [15, 20] }, 45, 'pri', 'brWneMgR-7k'),
    E('extrot', 'Rotación externa de hombro con banda', ['banda'], 'aislamiento', ['hombros'], 1, [], [2, 3, 3], { r: [12, 15] }, 45, 'pri', 'Apblij6igsE', true),
    E('bandwalk', 'Caminata lateral con banda', ['banda'], 'aislamiento', ['gluteos', 'cadera'], 1, [], [2, 3, 4], { r: [10, 12] }, 45, 'pri', 'HgUZkJs1qeM', true),
    // Peso corporal (y banco)
    E('pushup', 'Flexiones de brazos', [], 'empuje_horizontal', ['pecho', 'triceps', 'hombros'], 1, [], [3, 4, 5], { r: [8, 15] }, 75, 'pri', 'Yb-GsrtBOcA'),
    E('inclinepush', 'Flexiones con manos en el banco', ['banco'], 'empuje_horizontal', ['pecho', 'triceps'], 1, [], [3, 4, 5], { r: [10, 15] }, 60, 'pri', '1Mg8k6WTAtI'),
    E('bridge', 'Puente de glúteo', [], 'bisagra', ['gluteos', 'piernas'], 1, [], [3, 3, 4], { r: [12, 15] }, 45, 'pri', 'uuiN9NRFMBo'),
    E('deadbug', 'Bicho muerto', [], 'core', ['core'], 1, [], [2, 3, 4], { r: [8, 12] }, 45, 'pri', 'aGy7ilK9rg4'),

    /* V09 tanda A — 29 ejercicios con implementos que ya existían (barra de dominadas,
       cuerda, silla, banda, mancuernas, kettlebell, banco, peso corporal). PROVISORIOS:
       elegidos y etiquetados por un chat de trabajo; videos comprobados por oEmbed y
       miniatura (_trabajo/videos_v09.md), sin revisión del kinesiólogo. Van al final a propósito:
       el desempate del motor usa el orden del pool. Ante la duda se etiquetó contraindicado:
       - colgarse de la barra (dominadas, retracción escapular, elevación de rodillas): colgado;
       - jalón con banda (tirón con el brazo sobre la cabeza) y flexiones con pies en la silla
         (más carga del hombro en flexión): carga_hombro_flexion, a falta de una etiqueta exacta;
       - saltos y cuerda: impacto. */
    // Barra de dominadas y tirón vertical
    E('pullup', 'Dominadas pronas', ['barra_dominadas'], 'tiron_vertical', ['espalda', 'brazos'], 3, ['colgado'], [3, 3, 4], { r: [4, 8] }, 120, 'pri', '8mhDd9Ahl1M'),
    E('chinup', 'Dominadas supinas', ['barra_dominadas'], 'tiron_vertical', ['espalda', 'brazos'], 3, ['colgado'], [3, 3, 4], { r: [4, 8] }, 120, 'pri', 'SG_gvhrRokw'),
    E('negpull', 'Dominadas negativas', ['barra_dominadas'], 'tiron_vertical', ['espalda', 'brazos'], 2, ['colgado'], [3, 3, 4], { r: [3, 5] }, 90, 'pri', '-gWX9XacAl0'),
    E('scappull', 'Retracción escapular colgado en barra', ['barra_dominadas'], 'tiron_vertical', ['espalda', 'hombros'], 2, ['colgado'], [2, 3, 3], { r: [8, 12] }, 60, 'pri', 'QXZ5vZrjApY'),
    E('hangknee', 'Elevación de rodillas colgado en barra', ['barra_dominadas'], 'core', ['core'], 2, ['colgado'], [2, 3, 4], { r: [8, 12] }, 60, 'pri', 'naR7Qldgxrg'),
    E('bandpulldown', 'Jalón con banda', ['banda'], 'tiron_vertical', ['espalda', 'brazos'], 1, ['carga_hombro_flexion'], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'cX1AoSUeIwg'),
    // Cuerda y cardio
    E('jumprope', 'Saltar la cuerda', ['cuerda'], 'cardio', ['cardio', 'piernas'], 1, ['impacto'], [3, 4, 5], { s: 60 }, 45, 'pri', '9X5TFAetIOA'),
    E('ropealt', 'Saltar la cuerda alternando pies', ['cuerda'], 'cardio', ['cardio', 'piernas'], 2, ['impacto'], [3, 4, 5], { s: 60 }, 45, 'pri', '8l7wgqBGm2k'),
    E('jumpjack', 'Saltos de tijera', [], 'cardio', ['cardio', 'piernas'], 1, ['impacto'], [1, 2, 3], { s: 30 }, 10, 'cal', 'CcSADh4EbXc'),
    E('mountain', 'Escaladores', [], 'cardio', ['cardio', 'core'], 1, [], [3, 3, 4], { s: 30 }, 30, 'pri', 'oxxWdKbz6ME'),
    E('burpee', 'Burpees', [], 'cardio', ['cardio', 'piernas', 'core'], 2, ['impacto'], [3, 3, 4], { r: [6, 10] }, 60, 'pri', 'IYusabTdFEo'),
    // Silla
    E('chairdip', 'Fondos en silla', ['silla'], 'empuje_vertical', ['triceps', 'pecho', 'hombros'], 2, ['fondos'], [3, 3, 4], { r: [8, 12] }, 60, 'pri', 'SFqqH-fPawk'),
    E('chairsquat', 'Sentadilla a la silla', ['silla'], 'sentadilla', ['piernas', 'gluteos'], 1, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', 'u6hh6vOgXNI'),
    E('bulgarian', 'Sentadilla búlgara con pie en la silla', ['silla'], 'zancada', ['piernas', 'gluteos'], 2, [], [3, 3, 4], { r: [8, 12] }, 75, 'pri', 'K57pFJvBoTc', true),
    E('declinepush', 'Flexiones con pies en la silla', ['silla'], 'empuje_horizontal', ['pecho', 'hombros', 'triceps'], 2, ['carga_hombro_flexion'], [3, 3, 4], { r: [6, 12] }, 75, 'pri', '4vzeg9wCbtg'),
    // Piernas: sentadillas y zancadas
    E('squatjump', 'Sentadilla con salto', [], 'sentadilla', ['piernas', 'gluteos', 'cardio'], 2, ['impacto'], [3, 3, 4], { r: [8, 12] }, 60, 'pri', '2VoHEWxXG4s'),
    E('wallsit', 'Sentadilla isométrica en la pared', [], 'sentadilla', ['piernas'], 1, [], [2, 3, 4], { s: 40 }, 45, 'pri', '4W6u3Q_Nj2s'),
    E('sumo', 'Sentadilla sumo con kettlebell', ['kettlebell'], 'sentadilla', ['piernas', 'gluteos'], 1, [], [3, 4, 5], { r: [10, 12] }, 75, 'pri', '5oBuYTJodAw'),
    E('fwdlunge', 'Zancada hacia adelante', [], 'zancada', ['piernas', 'gluteos'], 1, [], [3, 3, 4], { r: [8, 12] }, 60, 'pri', '1U4ZDHgX5HQ', true),
    E('walklunge', 'Zancadas caminando con mancuernas', ['mancuernas'], 'zancada', ['piernas', 'gluteos'], 2, [], [3, 3, 4], { r: [8, 12] }, 75, 'pri', 'bG5T65o7wW8', true),
    E('kbdl', 'Peso muerto con kettlebell', ['kettlebell'], 'bisagra', ['gluteos', 'piernas', 'espalda'], 1, ['flexion_lumbar_cargada'], [3, 4, 5], { r: [10, 12] }, 75, 'pri', 'Jc9KDxhc_68'),
    E('hipthrust', 'Hip thrust con la espalda en el banco', ['banco'], 'bisagra', ['gluteos', 'piernas'], 1, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', 'fECm0V7ePFk'),
    // Core
    E('birddog', 'Perro-pájaro', [], 'core', ['core'], 1, [], [2, 3, 4], { r: [8, 10] }, 30, 'pri', 'rPs38xfvAD0', true),
    E('pallof', 'Press Pallof con banda', ['banda'], 'core', ['core'], 1, [], [2, 3, 4], { r: [10, 12] }, 45, 'pri', 'qrjDv2wGL4I', true),
    // Brazos y espalda
    E('renegade', 'Remo renegado con mancuernas', ['mancuernas'], 'tiron_horizontal', ['espalda', 'core', 'brazos'], 2, [], [3, 3, 4], { r: [6, 10] }, 75, 'pri', 'U9sM_4Yf0TQ', true),
    E('hammer', 'Curl martillo con mancuernas', ['mancuernas'], 'aislamiento', ['brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'znTSJ_2zJN0'),
    E('bandpushdown', 'Extensión de tríceps con banda', ['banda'], 'aislamiento', ['triceps'], 1, [], [3, 3, 4], { r: [12, 15] }, 45, 'pri', 'Om22Y8Z5MXo'),
    // Vuelta a la calma
    E('hamstr', 'Estiramiento de isquiotibiales sentado', [], 'elongacion', ['piernas'], 1, [], [1, 1, 2], { s: 45 }, 10, 'calma', 'FyNxSg4YyDA', true),
    E('twist', 'Rotación de columna acostado', [], 'elongacion', ['espalda', 'cadera'], 1, [], [1, 1, 2], { s: 40 }, 10, 'calma', 'dLeYkkpDJDc', true),
    /* V10 tanda B (2026-12-18): 26 ejercicios con implementos nuevos de gimnasio y de plaza, parque u hotel.
       PROVISORIOS: los define el kinesiólogo. Ante la duda, contraindicado:
       - press de hombros en máquina: empuje_sobre_cabeza. Jalón al pecho: carga_hombro_flexion (como el jalón con banda).
       - sentadilla trasera con barra: carga_hombro_flexion A FALTA DE ETIQUETA EXACTA (sostener la barra en la espalda
         exige rotación externa y abducción del hombro con carga). Flexiones con TRX: carga_hombro_flexion (inestabilidad).
       - remo invertido en barra baja: colgado. Fondos y elevación de rodillas en paralelas: fondos (todo el peso en los hombros).
       - peso muerto con barra: flexion_lumbar_cargada. El implemento nuevo va primero en «implementos». */
    // Máquinas guiadas
    E('legpress', 'Prensa de piernas', ['maquinas'], 'sentadilla', ['piernas', 'gluteos'], 1, [], [3, 3, 4], { r: [10, 15] }, 75, 'pri', 'D63zdwUzhXQ'),
    E('legext', 'Extensión de cuádriceps en máquina', ['maquinas'], 'aislamiento', ['piernas'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'DI34ngDC8FU'),
    E('legcurl', 'Curl femoral en máquina', ['maquinas'], 'aislamiento', ['piernas'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'JZtH3nYax5s'),
    E('chestpress', 'Press de pecho en máquina', ['maquinas'], 'empuje_horizontal', ['pecho', 'triceps', 'hombros'], 1, [], [3, 3, 4], { r: [10, 12] }, 75, 'pri', 'N7DjfGB8-xY'),
    E('machshoulder', 'Press de hombros en máquina', ['maquinas'], 'empuje_vertical', ['hombros', 'triceps'], 1, ['empuje_sobre_cabeza'], [3, 3, 4], { r: [10, 12] }, 75, 'pri', 'A20O8ZMn190'),
    // Polea
    E('latpull', 'Jalón al pecho en polea', ['polea'], 'tiron_vertical', ['espalda', 'brazos'], 1, ['carga_hombro_flexion'], [3, 3, 4], { r: [10, 12] }, 75, 'pri', 'x2Y6Mb41zjY'),
    E('cablerow', 'Remo sentado en polea', ['polea'], 'tiron_horizontal', ['espalda', 'brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 75, 'pri', 'JtTusrYzAos'),
    E('cablepush', 'Extensión de tríceps en polea', ['polea'], 'aislamiento', ['triceps', 'brazos'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'HAS8uy73HqM'),
    E('cableface', 'Face pull en polea', ['polea'], 'tiron_horizontal', ['hombros', 'espalda'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'UaZPhyztYNU'),
    E('cablecurl', 'Curl de bíceps en polea', ['polea'], 'aislamiento', ['brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'OGI2K-Qc2z0'),
    // Barra olímpica con rack
    E('backsquat', 'Sentadilla trasera con barra', ['barra_olimpica'], 'sentadilla', ['piernas', 'gluteos', 'core'], 2, ['carga_hombro_flexion'], [3, 4, 5], { r: [6, 10] }, 120, 'pri', 'dsCuiccYNGs'),
    E('benchpress', 'Press de banca con barra', ['barra_olimpica', 'banco'], 'empuje_horizontal', ['pecho', 'triceps', 'hombros'], 2, [], [3, 4, 5], { r: [6, 10] }, 120, 'pri', 'xxVztNVtoSE'),
    E('deadlift', 'Peso muerto convencional con barra', ['barra_olimpica'], 'bisagra', ['gluteos', 'piernas', 'espalda'], 2, ['flexion_lumbar_cargada'], [3, 4, 5], { r: [5, 8] }, 120, 'pri', '1-UFXJeP564'),
    E('bbhipthrust', 'Hip thrust con barra', ['barra_olimpica', 'banco'], 'bisagra', ['gluteos', 'piernas'], 2, [], [3, 4, 5], { r: [8, 12] }, 90, 'pri', 'tu3w5HbLgoU'),
    // Barras de plaza o paralelas
    E('barpush', 'Flexiones inclinadas con manos en la barra', ['barras_plaza'], 'empuje_horizontal', ['pecho', 'triceps'], 1, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', '5_qX6X_E-fM'),
    E('invrow', 'Remo invertido en barra baja', ['barras_plaza'], 'tiron_horizontal', ['espalda', 'brazos'], 2, ['colgado'], [3, 3, 4], { r: [8, 12] }, 75, 'pri', 'GUJ8lC8aA7w'),
    E('pardip', 'Fondos en paralelas', ['barras_plaza'], 'empuje_vertical', ['triceps', 'pecho', 'hombros'], 3, ['fondos'], [3, 3, 4], { r: [6, 10] }, 90, 'pri', 'DcS44T6Y5GQ'),
    E('parknee', 'Elevación de rodillas en paralelas', ['barras_plaza'], 'core', ['core'], 2, ['fondos'], [2, 3, 4], { r: [8, 12] }, 60, 'pri', 'DXBxJtzs4ws'),
    // TRX o anillas
    E('trxrow', 'Remo con TRX', ['trx'], 'tiron_horizontal', ['espalda', 'brazos'], 1, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', 'ayczi-0DrAU'),
    E('trxsquat', 'Sentadilla con TRX', ['trx'], 'sentadilla', ['piernas', 'gluteos'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'oV4C7bt2JgA'),
    E('trxpush', 'Flexiones con TRX', ['trx'], 'empuje_horizontal', ['pecho', 'triceps', 'core'], 2, ['carga_hombro_flexion'], [3, 3, 4], { r: [8, 12] }, 75, 'pri', 'eN2NdqBxBPg'),
    E('trxcurl', 'Curl de bíceps con TRX', ['trx'], 'aislamiento', ['brazos'], 1, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', 'kW8_aI8z7rE'),
    // Escalón o cajón
    E('stepup', 'Subida al escalón', ['escalon'], 'zancada', ['piernas', 'gluteos'], 1, [], [3, 3, 4], { r: [8, 12] }, 60, 'pri', 'y6bVbtICZ7I', true),
    E('stepdown', 'Bajada controlada del escalón', ['escalon'], 'zancada', ['piernas', 'gluteos'], 1, [], [2, 3, 4], { r: [6, 10] }, 60, 'pri', 'X0QRvoKJEkc', true),
    E('calfraise', 'Elevación de talones en escalón', ['escalon'], 'aislamiento', ['piernas'], 1, [], [3, 3, 4], { r: [12, 20] }, 45, 'pri', 'PyD1G3P7ml4'),
    E('calfstretch', 'Estiramiento de pantorrilla en escalón', ['escalon'], 'elongacion', ['piernas'], 1, [], [1, 1, 2], { s: 40 }, 10, 'calma', 'gTv3p0hostM', true)
  ];

  const FOCOS = ['pecho', 'hombros', 'espalda', 'piernas', 'gluteos', 'core', 'brazos', 'cardio', 'cuerpo_completo'];

  const POOL = { version: 'provisorio-v10', provisorio: true, IMPLEMENTOS, ETIQUETAS, RESTRICCIONES, PERFIL_EJEMPLO, EJERCICIOS, FOCOS };
  if (typeof module !== 'undefined' && module.exports) module.exports = POOL;
  else root.IARNOLD_POOL = POOL;
})(typeof window !== 'undefined' ? window : globalThis);
