/* IArnold — POOL PROVISORIO (V03, ampliado en la V09 tanda A, la V10 tanda B, la V11, la V12, la V13, la V14 y la V15; hoy 253 ejercicios, 2026-12-20)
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
   V11: +39 ejercicios de gimnasio (139 en total), sin implementos nuevos: máquinas guiadas, polea,
   barra olímpica, más pecho sin banco y core con implemento de gimnasio; ver el bloque V11. Todo sigue PROVISORIO.
   V12: +42 ejercicios para los implementos con pocos (plaza, TRX, escalón, cuerda, silla, barra Z,
   kettlebell, banda, barra de dominadas, sin implemento); se publicó por tandas (181 en total).
   V12 videos: se revisaron 31 videos con duda; 3 se cambiaron (jalón al pecho, hip thrust, fondos en paralelas).
   PROVISORIOS: el contenido real lo define el kinesiólogo. Videos en _trabajo/videos_v12.md.
   V13: +13 ejercicios donde un implemento corriente tenía 0 o 1 en un grupo muscular (mancuernas: pecho en el
   suelo, pantorrillas, glúteos, core, espalda, tríceps y cardio; espalda sin implemento; pecho y core con banda;
   core en banco; espalda en máquina): 194 en total. PROVISORIOS: el contenido real lo define el kinesiólogo.
   Videos en _trabajo/videos_v13.md.
   V13 (v16): superman, nadador y flexión lateral llevan flexion_lumbar_cargada ante la duda, como backext y los abdominales con carga.
   V14 (v17): +14 ejercicios en huecos de implemento × grupo muscular (barra Z: sentadilla y zancada; kettlebell: curl y remo
   renegado; polea: peso muerto rumano y patada lateral; máquinas: torsión de tronco y remo con apoyo de pecho; banda: flexiones
   y rotación diagonal; TRX: elevación en Y y remo a una mano; escalón: subidas rápidas; cuerda: salto cruzado): 208 en total.
   PROVISORIOS: el contenido real lo define el kinesiólogo. Videos en _trabajo/videos_v14.md.
   V14 (v18): 3 implementos nuevos con 14 ejercicios (balón medicinal 5, pelota suiza 5, rueda abdominal 4): 222 en total; la
   página (implLocal de app.js) los reconoce al nombrarlos y reconoce «landmine» como barra olímpica. PROVISORIOS.
   V14 (v19): +7 por implemento y grupo (pelota suiza: flexiones, elevación de cadera y press con mancuernas; balón medicinal:
   sentadilla y zancada con giro; barra olímpica: curl; barra de dominadas: limpiaparabrisas): 229 en total. PROVISORIOS.
   V14 (v20): las 3 ruedas contraindicadas se llaman «Avance … con rueda abdominal»: con «Rueda abdominal …» como primeras
   palabras, decir «tengo una rueda abdominal» daba la negativa de app.js en vez de reconocer el implemento.
   V15 (v21): 5 implementos nuevos, uno por máquina de cardio (bicicleta estática, trotadora, elíptica, máquina de remo,
   escaladora), con 10 ejercicios de ritmo continuo o intervalos: 239 en total. La página (implLocal de app.js) los reconoce al
   nombrarlos; «máquina de remo» ya no marca las máquinas guiadas. Trote y carrera llevan impacto; el remo, espalda baja. PROVISORIOS:
   el contenido real lo define el kinesiólogo. Videos en _trabajo/videos_v15.md.
   V15 (v22): 3 implementos corrientes más con 14 ejercicios: cuerdas de batalla (4), rodillo de espuma (4, de vuelta a la calma)
   y disco de peso (6): 253 en total. «Cuerdas de batalla» ya no marca la cuerda de saltar ni «discos de peso» la barra Z.
   El azote con cuerdas lleva empuje sobre la cabeza; la rotación sentado y el remo con disco, espalda baja. PROVISORIOS.
   V17-A (v23): reglas que el kinesiólogo validó el 22-12-2026 (ver VALIDACION más abajo). 7 etiquetas nuevas puestas SOLO en 14 ejercicios
   y tabla de regresiones: PROPUESTAS, no validadas. Mismos 253 ejercicios.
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
    { id: 'escalon', nombre: 'Escalón o cajón' },
    // V14: implementos nuevos (PROVISORIOS)
    { id: 'balon_medicinal', nombre: 'Balón medicinal' },
    { id: 'pelota_suiza', nombre: 'Pelota suiza (fitball)' },
    { id: 'rueda_abdominal', nombre: 'Rueda abdominal' },
    // V15: máquinas de cardio, una por implemento (PROVISORIOS)
    { id: 'bicicleta_estatica', nombre: 'Bicicleta estática' },
    { id: 'trotadora', nombre: 'Trotadora (cinta de correr)' },
    { id: 'eliptica', nombre: 'Elíptica' },
    { id: 'maquina_remo', nombre: 'Máquina de remo' },
    { id: 'escaladora', nombre: 'Escaladora (máquina de escalones)' },
    // V15 (v22): otros implementos corrientes (PROVISORIOS)
    { id: 'cuerdas_batalla', nombre: 'Cuerdas de batalla' },
    { id: 'rodillo', nombre: 'Rodillo de espuma' },
    { id: 'disco', nombre: 'Disco de peso' }
  ];

  /* Etiquetas de contraindicación (qué carga o posición implica el ejercicio). */
  const ETIQUETAS = {
    empuje_sobre_cabeza: 'Empuje con carga por sobre la cabeza',
    carga_hombro_flexion: 'Apoyo del peso del cuerpo con los brazos sobre la cabeza',
    colgado: 'Colgarse de una barra',
    fondos: 'Fondos (hombro en extensión con carga)',
    impacto: 'Saltos o impacto',
    flexion_lumbar_cargada: 'Carga sobre la espalda baja en bisagra',
    // V17-A: PROPUESTAS, no validadas por el kinesiólogo. Nombres y definiciones de respuestas de la ronda 01 del kinesiólogo, sección 6.
    // Puestas SOLO en los 14 ejercicios del encargo V17-A; el resto del pool no se reetiquetó.
    hombro_palanca_larga: 'Elevar carga con el brazo casi extendido',
    rodilla_flexion_profunda: 'Rodilla con carga más allá de unos 90°',
    carga_unipodal: 'Una pierna sostiene la mayor parte del peso',
    rodilla_cadena_abierta: 'Extensión o flexión de rodilla contra resistencia con el pie libre',
    excentrico_maximo: 'Bajada frenada cerca del límite de la persona',
    antiextension_exigente: 'Resistir el arqueo lumbar con palanca larga',
    carga_axial: 'Carga en hombros o espalda que comprime la columna'
  };
  const ETIQUETAS_PROPUESTAS = ['hombro_palanca_larga', 'rodilla_flexion_profunda', 'carga_unipodal', 'rodilla_cadena_abierta', 'excentrico_maximo', 'antiextension_exigente', 'carga_axial'];

  /* Restricciones clínicas: cada una bloquea etiquetas. V17-A: solo se bloquea (validado); no existe «permitido con condiciones».
     Las etiquetas de ETIQUETAS_PROPUESTAS que suma cada una son propuesta, no validadas. */
  const RESTRICCIONES = {
    hombro_sin_overhead: {
      nombre: 'Hombro: nada de empujes sobre la cabeza ni colgarse',
      bloquea: ['empuje_sobre_cabeza', 'carga_hombro_flexion', 'colgado', 'fondos', 'hombro_palanca_larga']
    },
    rodilla_sin_impacto: { nombre: 'Rodilla: sin saltos ni impacto', bloquea: ['impacto', 'rodilla_flexion_profunda', 'carga_unipodal', 'rodilla_cadena_abierta', 'excentrico_maximo'] },
    lumbar_sin_carga: { nombre: 'Espalda baja: sin carga en bisagra', bloquea: ['flexion_lumbar_cargada', 'antiextension_exigente', 'carga_axial'] }
  };

  /* V17-A: regresiones por restricción: ejercicio bloqueado → opciones en orden de preferencia. El MECANISMO (primero regresión) está
     validado; esta TABLA es una propuesta, no validada por el kinesiólogo. El motor la ofrece solo si pasa el mismo filtro de candidatos. */
  const REGRESIONES = {
    hombro_sin_overhead: { latraise: ['extrot', 'pullapart'], cablelat: ['extrot', 'pullapart'], frontraise: ['extrot', 'pullapart'], platefront: ['extrot', 'pullapart'] },
    rodilla_sin_impacto: { bulgarian: ['chairsquat'], chairpistol: ['chairsquat'], legext: ['wallsit'], plznordic: ['bridge'] },
    lumbar_sin_carga: { backsquat: ['goblet'], ezsquat: ['goblet'], wheelknee: ['deadbug'], wheelstand: ['deadbug'], wheeldiag: ['deadbug'], bbrollout: ['deadbug'] }
  };
  const REGRESION_NOTA = { wallsit: 'en rango alto' };   // cómo se hace cuando se usa como regresión (propuesta)

  /* V17-A: qué hace «detener» (dolor 7 o más): 'ejercicio' saca solo ese ejercicio de hoy; 'sesion' saca todo lo de hoy.
     PENDIENTE de confirmar por el kinesiólogo. Es el único lugar que hay que cambiar. */
  const DETENER = 'ejercicio';

  /* V17-A: qué está validado y qué no (documento de validación del kinesiólogo). */
  const VALIDACION = {
    fecha: '2026-12-22', por: 'el kinesiólogo',
    validado: [
      'Nivel 1, 2 o 3 asignado por separado para cada patrón de movimiento.',
      'Dolor durante el ejercicio (0 a 10): 0 a 2 seguir, 3 a 5 reducir, 6 cambiar de ejercicio, 7 o más detener. Las molestias no se derivan.',
      'Solo se bloquea; ante un ejercicio bloqueado, primero una regresión (el mecanismo, no la tabla).',
      'Señales de alarma que sí se derivan: dolor de pecho, desmayo o mareo, hormigueo o pérdida de fuerza, hinchazón o bloqueo articular, lesión aguda sin alta.'
    ],
    propuesto: ['Etiquetas de ETIQUETAS_PROPUESTAS y en qué ejercicios van.', 'Tabla REGRESIONES.'],
    pendiente: ['Regla de las 24 horas.', 'Seguimiento: quién, cuándo y qué se registra.', 'Si «detener» es el ejercicio o toda la sesión (constante DETENER).']
  };

  /* Perfil de ejemplo: FICTICIO, no corresponde a ninguna persona. */
  const PERFIL_EJEMPLO = {
    id: 'demo',
    etiqueta: 'Perfil de ejemplo (ficticio)',
    nivel: 2,                                  // respaldo: vale para los patrones que no están en «niveles»
    niveles: { sentadilla: 1, cardio: 3 },     // V17-A: nivel por patrón de movimiento
    restricciones: ['hombro_sin_overhead'],
    nota: 'Evaluación inventada para la demo: molestia de hombro izquierdo al elevar el brazo con carga.'
  };

  /* Nombre legible de cada patrón de movimiento. */
  const PATRONES = {
    movilidad: 'movilidad', bisagra: 'bisagra de cadera', empuje_horizontal: 'empuje horizontal', empuje_vertical: 'empuje vertical', tiron_horizontal: 'tirón horizontal',
    tiron_vertical: 'tirón vertical', sentadilla: 'sentadilla', zancada: 'zancada', core: 'core', aislamiento: 'aislamiento', elongacion: 'elongación', cardio: 'cardio'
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
    E('latraise', 'Elevaciones laterales con mancuernas', ['mancuernas'], 'aislamiento', ['hombros'], 1, ['hombro_palanca_larga'], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'OCoQIC9ojAA'),
    E('frontraise', 'Elevaciones frontales con mancuernas', ['mancuernas'], 'aislamiento', ['hombros'], 1, ['hombro_palanca_larga'], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'ZLG2Ed8C87A'),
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
    E('bulgarian', 'Sentadilla búlgara con pie en la silla', ['silla'], 'zancada', ['piernas', 'gluteos'], 2, ['carga_unipodal'], [3, 3, 4], { r: [8, 12] }, 75, 'pri', 'K57pFJvBoTc', true),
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
    E('legext', 'Extensión de cuádriceps en máquina', ['maquinas'], 'aislamiento', ['piernas'], 1, ['rodilla_cadena_abierta'], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'DI34ngDC8FU'),
    E('legcurl', 'Curl femoral en máquina', ['maquinas'], 'aislamiento', ['piernas'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'JZtH3nYax5s'),
    E('chestpress', 'Press de pecho en máquina', ['maquinas'], 'empuje_horizontal', ['pecho', 'triceps', 'hombros'], 1, [], [3, 3, 4], { r: [10, 12] }, 75, 'pri', 'N7DjfGB8-xY'),
    E('machshoulder', 'Press de hombros en máquina', ['maquinas'], 'empuje_vertical', ['hombros', 'triceps'], 1, ['empuje_sobre_cabeza'], [3, 3, 4], { r: [10, 12] }, 75, 'pri', 'A20O8ZMn190'),
    // Polea
    E('latpull', 'Jalón al pecho en polea', ['polea'], 'tiron_vertical', ['espalda', 'brazos'], 1, ['carga_hombro_flexion'], [3, 3, 4], { r: [10, 12] }, 75, 'pri', 'aPe_w7K7tWg'),
    E('cablerow', 'Remo sentado en polea', ['polea'], 'tiron_horizontal', ['espalda', 'brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 75, 'pri', 'JtTusrYzAos'),
    E('cablepush', 'Extensión de tríceps en polea', ['polea'], 'aislamiento', ['triceps', 'brazos'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'HAS8uy73HqM'),
    E('cableface', 'Face pull en polea', ['polea'], 'tiron_horizontal', ['hombros', 'espalda'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'UaZPhyztYNU'),
    E('cablecurl', 'Curl de bíceps en polea', ['polea'], 'aislamiento', ['brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'OGI2K-Qc2z0'),
    // Barra olímpica con rack
    E('backsquat', 'Sentadilla trasera con barra', ['barra_olimpica'], 'sentadilla', ['piernas', 'gluteos', 'core'], 2, ['carga_hombro_flexion', 'carga_axial'], [3, 4, 5], { r: [6, 10] }, 120, 'pri', 'dsCuiccYNGs'),
    E('benchpress', 'Press de banca con barra', ['barra_olimpica', 'banco'], 'empuje_horizontal', ['pecho', 'triceps', 'hombros'], 2, [], [3, 4, 5], { r: [6, 10] }, 120, 'pri', 'xxVztNVtoSE'),
    E('deadlift', 'Peso muerto convencional con barra', ['barra_olimpica'], 'bisagra', ['gluteos', 'piernas', 'espalda'], 2, ['flexion_lumbar_cargada'], [3, 4, 5], { r: [5, 8] }, 120, 'pri', '1-UFXJeP564'),
    E('bbhipthrust', 'Hip thrust con barra', ['barra_olimpica', 'banco'], 'bisagra', ['gluteos', 'piernas'], 2, [], [3, 4, 5], { r: [8, 12] }, 90, 'pri', 'efe-QObKAZU'),
    // Barras de plaza o paralelas
    E('barpush', 'Flexiones inclinadas con manos en la barra', ['barras_plaza'], 'empuje_horizontal', ['pecho', 'triceps'], 1, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', '5_qX6X_E-fM'),
    E('invrow', 'Remo invertido en barra baja', ['barras_plaza'], 'tiron_horizontal', ['espalda', 'brazos'], 2, ['colgado'], [3, 3, 4], { r: [8, 12] }, 75, 'pri', 'GUJ8lC8aA7w'),
    E('pardip', 'Fondos en paralelas', ['barras_plaza'], 'empuje_vertical', ['triceps', 'pecho', 'hombros'], 3, ['fondos'], [3, 3, 4], { r: [6, 10] }, 90, 'pri', 'vtEvQ-jHgfU'),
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
    E('calfstretch', 'Estiramiento de pantorrilla en escalón', ['escalon'], 'elongacion', ['piernas'], 1, [], [1, 1, 2], { s: 40 }, 10, 'calma', 'gTv3p0hostM', true),

    /* V11 (2026-12-19): 39 ejercicios de gimnasio (máquinas, polea, barra olímpica; pecho sin banco y core con implemento de gimnasio).
       PROVISORIOS: los eligió un chat de trabajo; el contenido real lo define el kinesiólogo. Videos comprobados en _trabajo/videos_v11.md. */
    // Máquinas guiadas
    E('hipabd', 'Abducción de cadera en máquina', ['maquinas'], 'aislamiento', ['gluteos', 'cadera'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', '-g5AF8wA740'),
    E('hipadd', 'Aducción de cadera en máquina', ['maquinas'], 'aislamiento', ['piernas', 'cadera'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', '9EuO_mMQ3i8'),
    E('pecdeck', 'Contractora de pecho en máquina', ['maquinas'], 'aislamiento', ['pecho'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'WKfTStqIXrw'),
    E('machrow', 'Remo sentado en máquina', ['maquinas'], 'tiron_horizontal', ['espalda', 'brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 75, 'pri', 'FOusO8JMU3Q'),
    E('machcalf', 'Elevación de talones en máquina', ['maquinas'], 'aislamiento', ['piernas'], 1, [], [3, 3, 4], { r: [12, 20] }, 45, 'pri', 'dMxCXx7CQFo'),
    E('machcrunch', 'Abdominal en máquina', ['maquinas'], 'core', ['core'], 1, ['flexion_lumbar_cargada'], [2, 3, 4], { r: [10, 15] }, 60, 'pri', 'b5pAOJlPsEI'),
    E('smithsquat', 'Sentadilla guiada en máquina Smith', ['maquinas'], 'sentadilla', ['piernas', 'gluteos'], 2, ['carga_hombro_flexion'], [3, 4, 5], { r: [8, 12] }, 90, 'pri', 'IkultBvIbIw'),
    E('hacksquat', 'Sentadilla hack en máquina', ['maquinas'], 'sentadilla', ['piernas', 'gluteos'], 2, [], [3, 4, 5], { r: [8, 12] }, 90, 'pri', 'P5GKCErO54g'),
    E('machkick', 'Patada de glúteo en máquina', ['maquinas'], 'aislamiento', ['gluteos'], 1, [], [3, 3, 4], { r: [12, 15] }, 45, 'pri', 'RT5ZuVCy5Ac', true),
    E('backext', 'Extensión de espalda en banco romano', ['maquinas'], 'bisagra', ['espalda', 'gluteos'], 1, ['flexion_lumbar_cargada'], [2, 3, 4], { r: [10, 15] }, 60, 'pri', 'MpBAD9a3uD4'),
    E('machincline', 'Press inclinado en máquina', ['maquinas'], 'empuje_horizontal', ['pecho', 'hombros', 'triceps'], 1, [], [3, 3, 4], { r: [10, 12] }, 75, 'pri', 'O1hoMf5FtDQ'),
    E('machcurl', 'Curl de bíceps en máquina', ['maquinas'], 'aislamiento', ['brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'U1iY5dCxggg'),
    E('machhip', 'Hip thrust en máquina', ['maquinas'], 'bisagra', ['gluteos', 'piernas'], 1, [], [3, 3, 4], { r: [10, 15] }, 75, 'pri', '9XkmT9J83So'),
    E('machdip', 'Fondos asistidos en máquina', ['maquinas'], 'empuje_vertical', ['triceps', 'pecho', 'hombros'], 1, ['fondos'], [3, 3, 4], { r: [8, 12] }, 75, 'pri', 'lh5-K9Ll71s'),
    E('machtri', 'Extensión de tríceps en máquina', ['maquinas'], 'aislamiento', ['triceps'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'RDGZcBxTE74'),
    // Polea
    E('cablecross', 'Cruce de poleas', ['polea'], 'aislamiento', ['pecho'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'XnaMi2Gb_9Q'),
    E('cablepress', 'Press de pecho de pie en polea', ['polea'], 'empuje_horizontal', ['pecho', 'triceps', 'hombros'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'FNgpIuoUf54'),
    E('cablepallof', 'Press Pallof en polea', ['polea'], 'core', ['core'], 1, [], [2, 3, 4], { r: [10, 12] }, 45, 'pri', 'W8Yf1uyUnoM', true),
    E('woodchop', 'Leñador en polea', ['polea'], 'core', ['core', 'hombros'], 2, ['carga_hombro_flexion'], [2, 3, 4], { r: [10, 12] }, 60, 'pri', 'LZiVz6fanjo', true),
    E('cablekick', 'Patada de glúteo en polea', ['polea'], 'aislamiento', ['gluteos'], 1, [], [3, 3, 4], { r: [12, 15] }, 45, 'pri', 'frL1ODvCZWM', true),
    E('pullthrough', 'Pull through en polea', ['polea'], 'bisagra', ['gluteos', 'piernas'], 1, ['flexion_lumbar_cargada'], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'i04NloqHYBE'),
    E('ohtricep', 'Tríceps tras nuca en polea', ['polea'], 'aislamiento', ['triceps'], 1, ['empuje_sobre_cabeza'], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'Z8Qmv4ByV14'),
    E('cablehammer', 'Curl martillo con cuerda en polea', ['polea'], 'aislamiento', ['brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'gL428OTY9Bo'),
    E('cablelat', 'Elevación lateral en polea', ['polea'], 'aislamiento', ['hombros'], 1, ['hombro_palanca_larga'], [3, 3, 4], { r: [12, 15] }, 45, 'pri', 'OXLuvI4GF7E', true),
    E('cablerow1', 'Remo a una mano en polea', ['polea'], 'tiron_horizontal', ['espalda', 'brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'C7rxEp-078I', true),
    E('cablecrunch', 'Abdominal arrodillado en polea', ['polea'], 'core', ['core'], 1, ['flexion_lumbar_cargada'], [2, 3, 4], { r: [12, 15] }, 60, 'pri', '2Y7Fntfv3_4'),
    E('straightpull', 'Jalón con brazos rectos en polea', ['polea'], 'tiron_vertical', ['espalda'], 1, ['carga_hombro_flexion'], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'SRZLyyN4nPY'),
    // Barra olímpica con rack
    E('frontsquat', 'Sentadilla frontal con barra', ['barra_olimpica'], 'sentadilla', ['piernas', 'gluteos', 'core'], 3, ['carga_hombro_flexion'], [3, 4, 5], { r: [5, 8] }, 120, 'pri', 'v_nvYjpX-iY'),
    E('goodmorning', 'Inclinación de tronco con barra en la espalda', ['barra_olimpica'], 'bisagra', ['piernas', 'gluteos', 'espalda'], 2, ['carga_hombro_flexion', 'flexion_lumbar_cargada'], [3, 3, 4], { r: [8, 10] }, 90, 'pri', 'sPeRBdZ2bEo'),
    E('militarbar', 'Press militar con barra olímpica', ['barra_olimpica'], 'empuje_vertical', ['hombros', 'triceps', 'core'], 2, ['empuje_sobre_cabeza'], [3, 4, 5], { r: [5, 8] }, 120, 'pri', 'xM2FGQuhZAY'),
    E('pendlay', 'Remo Pendlay con barra', ['barra_olimpica'], 'tiron_horizontal', ['espalda', 'brazos'], 2, ['flexion_lumbar_cargada'], [3, 4, 5], { r: [6, 10] }, 90, 'pri', '7KZ-39A379Q'),
    E('bblunge', 'Zancada estática con barra en la espalda', ['barra_olimpica'], 'zancada', ['piernas', 'gluteos'], 2, ['carga_hombro_flexion'], [3, 3, 4], { r: [8, 10] }, 90, 'pri', 'auxnc7-yOqs', true),
    E('bbincline', 'Press inclinado con barra', ['barra_olimpica', 'banco'], 'empuje_horizontal', ['pecho', 'hombros', 'triceps'], 2, [], [3, 4, 5], { r: [6, 10] }, 120, 'pri', '_1Q_5QSSP74'),
    E('landminerot', 'Rotación de tronco con barra en landmine', ['barra_olimpica'], 'core', ['core', 'hombros'], 2, ['carga_hombro_flexion'], [2, 3, 4], { r: [8, 10] }, 60, 'pri', 'CQWAZ1wi8g8'),
    E('sumodl', 'Peso muerto sumo con barra', ['barra_olimpica'], 'bisagra', ['gluteos', 'piernas', 'espalda'], 2, ['flexion_lumbar_cargada'], [3, 4, 5], { r: [5, 8] }, 120, 'pri', '4RXrQhRYVUQ'),
    E('bbrollout', 'Rollout abdominal con barra', ['barra_olimpica'], 'core', ['core'], 3, ['carga_hombro_flexion', 'antiextension_exigente'], [2, 3, 4], { r: [6, 10] }, 75, 'pri', 'Oni45uq7iw4'),
    E('shrug', 'Encogimiento de hombros con barra', ['barra_olimpica'], 'aislamiento', ['hombros', 'espalda'], 1, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', 'grQ3s_zU9n4'),
    E('tbarrow', 'Remo en T con barra', ['barra_olimpica'], 'tiron_horizontal', ['espalda', 'brazos'], 2, ['flexion_lumbar_cargada'], [3, 4, 5], { r: [8, 10] }, 90, 'pri', 'xuXQacmoUzg'),
    // TRX o anillas
    E('trxknee', 'Recogida de rodillas con TRX', ['trx'], 'core', ['core'], 2, ['carga_hombro_flexion'], [2, 3, 4], { r: [8, 12] }, 60, 'pri', 'bEM7qW6a9zs'),

    /* V12 (2026-12-20): implementos que estaban delgados (plaza, TRX, escalón, cuerda, silla, barra Z, barra de dominadas, kettlebell,
       banda) y peso corporal (pecho y cardio). PROVISORIOS: los eligió un chat de trabajo; el contenido real lo define el kinesiólogo.
       Videos revisados en Chrome con 12 fotogramas repartidos cada uno; ver _trabajo/videos_v12.md. */
    E('plzdip', 'Fondos rectos en barra', ['barras_plaza'], 'empuje_vertical', ['triceps', 'pecho', 'hombros'], 2, ['fondos'], [3, 3, 4], { r: [6, 10] }, 90, 'pri', 'fdrhUMQnDCk'),
    E('plznordic', 'Curl nórdico con talones bajo la barra', ['barras_plaza'], 'bisagra', ['piernas', 'gluteos'], 3, ['excentrico_maximo'], [2, 3, 4], { r: [3, 6] }, 120, 'pri', '4L-ZowcvADQ'),
    E('trxlunge', 'Sentadilla búlgara con pie en el TRX', ['trx'], 'zancada', ['piernas', 'gluteos'], 2, [], [3, 3, 4], { r: [8, 10] }, 75, 'pri', 'wbRT_YiIQA0', true),
    E('trxhamcurl', 'Curl femoral con TRX', ['trx'], 'bisagra', ['piernas', 'gluteos'], 2, [], [3, 3, 4], { r: [8, 12] }, 60, 'pri', '6cS_fW0SAdM'),
    E('trxface', 'Face pull con anillas o TRX', ['trx'], 'tiron_horizontal', ['hombros', 'espalda'], 1, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', 'XLlNf7Z1HmY'),
    E('trxtri', 'Extensión de codos con TRX', ['trx'], 'aislamiento', ['triceps'], 2, ['carga_hombro_flexion'], [3, 3, 4], { r: [8, 12] }, 60, 'pri', 'lvTBhHOBunk'),
    E('trxpike', 'Pica con pies en el TRX', ['trx'], 'core', ['core', 'hombros'], 3, ['carga_hombro_flexion'], [2, 3, 4], { r: [6, 10] }, 75, 'pri', 'To2LJgb-_FI'),
    E('boxjump', 'Salto al cajón', ['escalon'], 'cardio', ['piernas', 'gluteos', 'cardio'], 2, ['impacto'], [3, 3, 4], { r: [5, 8] }, 75, 'pri', 'c-Yonc6lzUs'),
    E('stepbasic', 'Step básico en el escalón', ['escalon'], 'cardio', ['cardio', 'piernas'], 1, [], [2, 3, 4], { s: 60 }, 30, 'pri', 'xNHa-gqlY8Y'),
    E('deficitlunge', 'Zancada atrás desde el escalón', ['escalon'], 'zancada', ['piernas', 'gluteos'], 2, [], [3, 3, 4], { r: [8, 10] }, 75, 'pri', 'x7AfN6qX0XU', true),
    E('steplat', 'Paso lateral al cajón con rodilla arriba', ['escalon'], 'zancada', ['piernas', 'gluteos'], 1, [], [3, 3, 4], { r: [8, 12] }, 60, 'pri', 'OZ5ZTTOowTs', true),
    E('ropeone', 'Salto de cuerda a un pie', ['cuerda'], 'cardio', ['cardio', 'piernas'], 2, ['impacto'], [3, 3, 4], { s: 30 }, 45, 'pri', 'Q5lQ8S2N2jY', true),
    E('ropedouble', 'Salto de cuerda doble', ['cuerda'], 'cardio', ['cardio', 'piernas'], 3, ['impacto'], [3, 3, 4], { s: 20 }, 60, 'pri', 'xI1JjouMJ2Q'),
    E('chaircrunch', 'Abdominal sentado en la silla', ['silla'], 'core', ['core'], 1, [], [2, 3, 4], { r: [10, 15] }, 45, 'pri', 'R00UJ_FJZFQ'),
    E('chairpistol', 'Levantarse de la silla a una pierna', ['silla'], 'sentadilla', ['piernas', 'gluteos'], 2, ['rodilla_flexion_profunda'], [3, 3, 4], { r: [6, 10] }, 75, 'pri', 'eEUbbkTGDmM', true),
    E('chairhip', 'Elevación de cadera con pies en la silla', ['silla'], 'bisagra', ['gluteos', 'piernas'], 1, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', 'npcWnxYHycw'),
    E('chairclimb', 'Escalador inclinado con manos en la silla', ['silla'], 'cardio', ['cardio', 'core'], 1, [], [2, 3, 4], { s: 30 }, 30, 'pri', '97RNY1XjOCE'),
    E('ezskull', 'Press francés con barra Z', ['barra_z', 'banco'], 'aislamiento', ['triceps'], 2, [], [3, 3, 4], { r: [8, 12] }, 75, 'pri', 'p542qaoroJY'),
    E('ezrevcurl', 'Curl invertido con barra Z', ['barra_z'], 'aislamiento', ['brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'L8nn8FSBih0'),
    E('ezclose', 'Press cerrado con barra Z', ['barra_z', 'banco'], 'empuje_horizontal', ['triceps', 'pecho'], 2, [], [3, 3, 4], { r: [8, 10] }, 90, 'pri', 'Ph1IOujmWuA'),
    E('ezpullover', 'Pullover con barra Z', ['barra_z', 'banco'], 'aislamiento', ['pecho', 'espalda'], 2, ['carga_hombro_flexion'], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'kSq91QFo0qw'),
    E('bbbridge', 'Elevación de cadera con barra en el suelo', ['barra_olimpica'], 'bisagra', ['gluteos', 'piernas'], 1, [], [3, 3, 4], { r: [10, 12] }, 75, 'pri', 'mv4cRW8vF3c'),
    E('hangleg', 'Levantamiento de piernas colgado en barra', ['barra_dominadas'], 'core', ['core'], 3, ['colgado'], [2, 3, 4], { r: [6, 10] }, 75, 'pri', 'Es85JYfy_i4'),
    E('bandpullup', 'Dominada asistida con banda', ['barra_dominadas', 'banda'], 'tiron_vertical', ['espalda', 'brazos'], 2, ['colgado'], [3, 3, 4], { r: [5, 8] }, 90, 'pri', 'tnzDe_4WWX8'),
    E('kbsldl', 'Peso muerto a una pierna con kettlebell', ['kettlebell'], 'bisagra', ['gluteos', 'piernas', 'core'], 2, ['flexion_lumbar_cargada'], [3, 3, 4], { r: [8, 10] }, 75, 'pri', '_tserY9Wxkc', true),
    E('kbtgu', 'Levantada turca con kettlebell', ['kettlebell'], 'core', ['core', 'hombros', 'gluteos'], 3, ['empuje_sobre_cabeza', 'carga_hombro_flexion'], [2, 3, 3], { r: [2, 4] }, 90, 'pri', 'FHXKZRoYCGA', true),
    E('kbcarry', 'Paseo del granjero con kettlebell', ['kettlebell'], 'core', ['core', 'espalda', 'brazos'], 1, [], [3, 3, 4], { s: 40 }, 60, 'pri', '69hTPgHwA08'),
    E('kbclean', 'Cargada con kettlebell', ['kettlebell'], 'bisagra', ['gluteos', 'piernas', 'hombros'], 2, ['flexion_lumbar_cargada'], [3, 3, 4], { r: [6, 10] }, 75, 'pri', 'SAm6lqwHJFo', true),
    E('kbtwist', 'Giro ruso con kettlebell', ['kettlebell'], 'core', ['core'], 1, ['flexion_lumbar_cargada'], [2, 3, 4], { r: [12, 20] }, 45, 'pri', 'wuc66c3DOQo'),
    E('kblatlunge', 'Zancada lateral con kettlebell', ['kettlebell'], 'zancada', ['piernas', 'gluteos'], 2, [], [3, 3, 4], { r: [8, 10] }, 75, 'pri', 'EaCEXGsrdAE', true),
    E('bandsquat', 'Sentadilla con banda en las rodillas', ['banda'], 'sentadilla', ['piernas', 'gluteos'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'QkJSDmcvgUY'),
    E('bandkick', 'Patada de glúteo con banda', ['banda'], 'aislamiento', ['gluteos'], 1, [], [3, 3, 4], { r: [12, 15] }, 45, 'pri', '-PG4RVKukC4', true),
    E('clamshell', 'Almeja con banda', ['banda'], 'aislamiento', ['gluteos', 'cadera'], 1, [], [2, 3, 4], { r: [12, 15] }, 45, 'pri', 'oiRDE-Vu4to', true),
    E('bandbridge', 'Elevación de cadera con banda', ['banda'], 'bisagra', ['gluteos', 'piernas'], 1, [], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'WFQUtQPKAvo'),
    E('bandrdl', 'Peso muerto rumano con banda', ['banda'], 'bisagra', ['piernas', 'gluteos', 'espalda'], 1, ['flexion_lumbar_cargada'], [3, 3, 4], { r: [12, 15] }, 60, 'pri', 'lqaProW-104'),
    E('kneepush', 'Flexiones con rodillas apoyadas', [], 'empuje_horizontal', ['pecho', 'triceps', 'hombros'], 1, [], [3, 3, 4], { r: [8, 15] }, 60, 'pri', 'QjN9gIpaOAQ'),
    E('wallpush', 'Flexiones en la pared', [], 'empuje_horizontal', ['pecho', 'triceps'], 1, [], [3, 3, 4], { r: [12, 20] }, 45, 'pri', 'JkBOBJjb28w'),
    E('archerpush', 'Flexiones arquero', [], 'empuje_horizontal', ['pecho', 'triceps', 'hombros'], 3, [], [3, 3, 4], { r: [4, 8] }, 90, 'pri', '2Tmk_CVDeeE', true),
    E('highknees', 'Rodillas arriba en el lugar', [], 'cardio', ['cardio', 'piernas'], 1, ['impacto'], [2, 3, 4], { s: 30 }, 30, 'pri', '3vRPtmqKuWg'),
    E('skater', 'Patinador con salto lateral', [], 'cardio', ['cardio', 'piernas', 'gluteos'], 2, ['impacto'], [2, 3, 4], { s: 30 }, 30, 'pri', 'ahWRtEgpjAk'),
    E('shadowbox', 'Golpes de boxeo al aire', [], 'cardio', ['cardio'], 1, [], [2, 3, 4], { s: 45 }, 30, 'pri', 'MVUnw0GcZ1o'),
    E('buttkick', 'Talones a los glúteos', [], 'cardio', ['cardio', 'piernas'], 1, ['impacto'], [2, 3, 4], { s: 30 }, 30, 'pri', 'rAYKPMhcnL0'),

    /* V13 (2026-12-20): huecos de implemento × grupo muscular (mancuernas, peso corporal, banda, banco, máquinas).
       PROVISORIOS: los eligió un chat de trabajo; el contenido real lo define el kinesiólogo.
       Videos revisados con 6 fotogramas del storyboard de YouTube cada uno; ver _trabajo/videos_v13.md. */
    E('dbfloor', 'Press en el suelo con mancuernas', ['mancuernas'], 'empuje_horizontal', ['pecho', 'triceps', 'hombros'], 1, [], [3, 3, 4], { r: [8, 12] }, 75, 'pri', 'y9XAsTx3XxQ'),
    E('dbcalf', 'Elevación de talones con mancuernas', ['mancuernas'], 'aislamiento', ['piernas'], 1, [], [3, 3, 4], { r: [12, 20] }, 45, 'pri', 'OF1lY_2uYc4'),
    E('dbhip', 'Elevación de cadera con mancuerna', ['mancuernas'], 'bisagra', ['gluteos', 'piernas'], 1, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', '7X5zdMn2tW0'),
    E('dbsidebend', 'Flexión lateral de tronco con mancuerna', ['mancuernas'], 'core', ['core'], 1, ['flexion_lumbar_cargada'], [2, 3, 4], { r: [10, 15] }, 45, 'pri', 'GuLLC9SWlV8', true),
    E('dbbentrow', 'Remo inclinado con mancuernas', ['mancuernas'], 'tiron_horizontal', ['espalda', 'brazos'], 2, ['flexion_lumbar_cargada'], [3, 3, 4], { r: [8, 12] }, 75, 'pri', '5b6KA3QIU1E'),
    E('dbkick', 'Patada de tríceps con mancuerna', ['mancuernas'], 'aislamiento', ['triceps'], 1, [], [3, 3, 4], { r: [10, 15] }, 45, 'pri', 'QALZRJ5Hr7U', true),
    E('dbthruster', 'Sentadilla con empuje de mancuernas', ['mancuernas'], 'sentadilla', ['piernas', 'hombros', 'cardio'], 2, ['empuje_sobre_cabeza'], [3, 3, 4], { r: [8, 12] }, 75, 'pri', 'NepZAvDeOwc'),
    E('superman', 'Superman boca abajo', [], 'bisagra', ['espalda', 'gluteos'], 1, ['flexion_lumbar_cargada'], [2, 3, 4], { r: [10, 15] }, 45, 'pri', 'FWaMfMSJy3I'),
    E('swimmer', 'Nadador boca abajo', [], 'core', ['espalda', 'core'], 1, ['flexion_lumbar_cargada'], [2, 3, 4], { r: [8, 12] }, 45, 'pri', '0-zdwjb-5t0'),
    E('bandfly', 'Cierre de pecho de pie con banda', ['banda'], 'aislamiento', ['pecho'], 1, [], [3, 3, 4], { r: [12, 15] }, 45, 'pri', '9tqWVytO8fU'),
    E('bandtwist', 'Torsión de tronco con banda', ['banda'], 'core', ['core'], 1, [], [2, 3, 4], { r: [10, 12] }, 45, 'pri', 'Z7SBXcE_Vx4', true),
    E('benchleg', 'Elevación de piernas tendido en el banco', ['banco'], 'core', ['core'], 1, [], [2, 3, 4], { r: [10, 15] }, 45, 'pri', 'XEm9V9nuUoM'),
    E('machpullup', 'Dominadas asistidas en máquina', ['maquinas'], 'tiron_vertical', ['espalda', 'brazos'], 1, ['colgado', 'carga_hombro_flexion'], [3, 3, 4], { r: [8, 12] }, 75, 'pri', '6VjzAVvSmTo'),

    /* V14 (2026-12-20): huecos de implemento × grupo muscular y, al final, implementos nuevos.
       PROVISORIOS: los eligió un chat de trabajo; el contenido real lo define el kinesiólogo.
       Videos revisados con 6 fotogramas del storyboard de YouTube cada uno; ver _trabajo/videos_v14.md. */
    E('ezsquat', 'Sentadilla con barra Z', ['barra_z'], 'sentadilla', ['piernas', 'gluteos', 'core'], 2, ['carga_hombro_flexion', 'carga_axial'], [3, 3, 4], { r: [8, 12] }, 90, 'pri', 'XO1q4Agy4q8'),
    E('ezlunge', 'Zancada con barra Z en la espalda', ['barra_z'], 'zancada', ['piernas', 'gluteos'], 2, ['carga_hombro_flexion'], [3, 3, 4], { r: [8, 10] }, 75, 'pri', 'XDn3gyrwgRg', true),
    E('kbcurl', 'Curl de bíceps con kettlebell', ['kettlebell'], 'aislamiento', ['brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 60, 'pri', '6cDCMfONKWg'),
    E('kbrenegade', 'Remo renegado con kettlebell', ['kettlebell'], 'tiron_horizontal', ['espalda', 'core', 'brazos'], 2, [], [3, 3, 4], { r: [6, 10] }, 75, 'pri', '9EdLU8TYwDI', true),
    E('cablerdl', 'Peso muerto rumano en polea', ['polea'], 'bisagra', ['piernas', 'gluteos', 'espalda'], 2, ['flexion_lumbar_cargada'], [3, 3, 4], { r: [10, 12] }, 75, 'pri', 'YEp5P_nI4pA'),
    E('cablelatkick', 'Patada lateral en polea', ['polea'], 'aislamiento', ['gluteos', 'cadera'], 1, [], [3, 3, 4], { r: [12, 15] }, 45, 'pri', 'xEgP9MRtNlg', true),
    E('machtwist', 'Máquina de torsión de tronco', ['maquinas'], 'core', ['core'], 1, ['flexion_lumbar_cargada'], [2, 3, 4], { r: [10, 12] }, 45, 'pri', 'fE0U2z3Rn68', true),
    E('machchestrow', 'Remo con apoyo de pecho en máquina', ['maquinas'], 'tiron_horizontal', ['espalda', 'brazos'], 1, [], [3, 3, 4], { r: [10, 12] }, 75, 'pri', 'hWtudZSwLaI'),
    E('bandpush', 'Flexiones con banda', ['banda'], 'empuje_horizontal', ['pecho', 'triceps'], 2, [], [3, 3, 4], { r: [8, 12] }, 60, 'pri', 'l5wOV4sa2QM'),
    E('bandrot', 'Rotación diagonal con banda', ['banda'], 'core', ['core', 'hombros'], 1, ['carga_hombro_flexion'], [2, 3, 4], { r: [10, 12] }, 45, 'pri', 'U01K72X-oQE', true),
    E('trxy', 'Elevación en Y con TRX', ['trx'], 'aislamiento', ['hombros', 'espalda'], 1, ['carga_hombro_flexion'], [3, 3, 4], { r: [10, 12] }, 45, 'pri', 'd0WlUXVAP1o'),
    E('trxrow1', 'Remo a una mano con TRX', ['trx'], 'tiron_horizontal', ['espalda', 'brazos', 'core'], 2, [], [3, 3, 4], { r: [8, 10] }, 60, 'pri', '5XajrlJYWTg', true),
    E('stepfast', 'Subidas rápidas al escalón', ['escalon'], 'cardio', ['cardio', 'piernas'], 1, [], [2, 3, 4], { s: 40 }, 30, 'pri', '25XkRVg1Tnw'),
    E('ropecross', 'Salto de cuerda cruzado', ['cuerda'], 'cardio', ['cardio', 'piernas'], 3, ['impacto'], [3, 3, 4], { s: 20 }, 60, 'pri', 'W32CI7ekbRs'),
    E('mbslam', 'Golpe de balón medicinal contra el suelo', ['balon_medicinal'], 'cardio', ['cardio', 'core', 'hombros'], 2, ['empuje_sobre_cabeza'], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'dqsUiqXtI0A'),
    E('mbwall', 'Sentadilla con lanzamiento de balón a la pared', ['balon_medicinal'], 'sentadilla', ['piernas', 'hombros', 'cardio'], 2, ['empuje_sobre_cabeza'], [3, 3, 4], { r: [10, 15] }, 60, 'pri', 'CKtBasC1aDo'),
    E('mbchest', 'Pase de pecho con balón medicinal', ['balon_medicinal'], 'empuje_horizontal', ['pecho', 'triceps', 'cardio'], 1, [], [3, 3, 4], { r: [10, 12] }, 45, 'pri', 'zjw_OdpJTPY'),
    E('mblateral', 'Lanzamiento lateral de balón medicinal', ['balon_medicinal'], 'core', ['core', 'hombros'], 2, [], [2, 3, 4], { r: [8, 10] }, 45, 'pri', '50yKc_suONg', true),
    E('mbrot', 'Rotación sentado con balón medicinal', ['balon_medicinal'], 'core', ['core'], 1, ['flexion_lumbar_cargada'], [2, 3, 4], { r: [10, 16] }, 45, 'pri', '3heSOjgPFP0'),
    E('swballcurl', 'Curl femoral con pelota suiza', ['pelota_suiza'], 'bisagra', ['piernas', 'gluteos'], 2, [], [3, 3, 4], { r: [8, 12] }, 60, 'pri', 'iPczNzxzkSA'),
    E('swballcrunch', 'Abdominal sobre pelota suiza', ['pelota_suiza'], 'core', ['core'], 1, [], [2, 3, 4], { r: [12, 15] }, 45, 'pri', 'm3LDFZxKdgI'),
    E('swballtuck', 'Llevar las rodillas al pecho en la pelota suiza', ['pelota_suiza'], 'core', ['core', 'hombros'], 2, [], [2, 3, 4], { r: [8, 12] }, 45, 'pri', 'IjyfOAqTlbs'),
    E('swballsquat', 'Sentadilla con pelota suiza en la pared', ['pelota_suiza'], 'sentadilla', ['piernas', 'gluteos'], 1, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', 'x6Wbg2IeEIg'),
    E('swballext', 'Hiperextensión sobre pelota suiza', ['pelota_suiza'], 'bisagra', ['espalda', 'gluteos'], 1, ['flexion_lumbar_cargada'], [2, 3, 4], { r: [10, 15] }, 45, 'pri', '9sONNNNFv24'),
    E('wheelknee', 'Avance con rueda abdominal de rodillas', ['rueda_abdominal'], 'core', ['core'], 2, ['carga_hombro_flexion', 'antiextension_exigente'], [2, 3, 4], { r: [6, 10] }, 60, 'pri', 'W4Ac2FvqSxY'),
    E('wheelstand', 'Avance con rueda abdominal de pie', ['rueda_abdominal'], 'core', ['core'], 3, ['carga_hombro_flexion', 'antiextension_exigente'], [2, 3, 4], { r: [4, 8] }, 75, 'pri', 'iaEeVHea3Fc'),
    E('wheeldiag', 'Avance en diagonal con rueda abdominal', ['rueda_abdominal'], 'core', ['core'], 3, ['carga_hombro_flexion', 'antiextension_exigente'], [2, 3, 4], { r: [6, 8] }, 60, 'pri', 'kir_H0_TIlc'),
    E('wheeltuck', 'Llevar las rodillas al pecho con pies en la rueda', ['rueda_abdominal'], 'core', ['core', 'hombros'], 2, [], [2, 3, 4], { r: [8, 12] }, 45, 'pri', 'cdKg8XwxE8Q'),
    E('swballpush', 'Flexiones con pies en la pelota suiza', ['pelota_suiza'], 'empuje_horizontal', ['pecho', 'triceps', 'core'], 2, ['carga_hombro_flexion'], [3, 3, 4], { r: [8, 12] }, 60, 'pri', 'M9dXapr3ids'),
    E('swballhip', 'Elevación de cadera con pies en la pelota suiza', ['pelota_suiza'], 'bisagra', ['gluteos', 'piernas'], 1, [], [3, 3, 4], { r: [10, 15] }, 45, 'pri', 'EVIF3lzBo3E'),
    E('swballpress', 'Press de pecho con mancuernas en pelota suiza', ['pelota_suiza', 'mancuernas'], 'empuje_horizontal', ['pecho', 'triceps', 'hombros'], 2, [], [3, 3, 4], { r: [8, 12] }, 75, 'pri', 'X0qgpQ-401k'),
    E('bbcurl', 'Curl de bíceps con barra olímpica', ['barra_olimpica'], 'aislamiento', ['brazos'], 1, [], [3, 3, 4], { r: [8, 12] }, 60, 'pri', 'a5mnZek1zR4'),
    E('mbsquat', 'Sentadilla con balón medicinal al pecho', ['balon_medicinal'], 'sentadilla', ['piernas', 'gluteos'], 1, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', '8xtgPHEJpIg'),
    E('mblunge', 'Zancada con giro y balón medicinal', ['balon_medicinal'], 'zancada', ['piernas', 'gluteos', 'core'], 1, [], [3, 3, 4], { r: [8, 10] }, 60, 'pri', 'lwaYJP-HHT4', true),
    E('wiper', 'Limpiaparabrisas colgado en la barra', ['barra_dominadas'], 'core', ['core'], 3, ['colgado'], [2, 3, 4], { r: [6, 10] }, 75, 'pri', 'P0j68CkWQQs'),

    /* V15 (2026-12-20): implementos nuevos (máquinas de cardio, cuerdas de batalla, rodillo de espuma, disco de peso).
       PROVISORIOS: los eligió un chat de trabajo; el contenido real lo define el kinesiólogo.
       Videos revisados con 6 fotogramas del storyboard de YouTube cada uno; ver _trabajo/videos_v15.md. */
    E('bikecont', 'Pedaleo continuo en bicicleta estática', ['bicicleta_estatica'], 'cardio', ['cardio'], 1, [], [2, 3, 4], { s: 180 }, 30, 'pri', 'deKw7ml6vsY'),
    E('bikeint', 'Intervalos en bicicleta estática', ['bicicleta_estatica'], 'cardio', ['cardio'], 2, [], [6, 8, 10], { s: 30 }, 60, 'pri', 'YIy3PY_fdYQ'),
    E('treadwalk', 'Cuesta arriba caminando en trotadora', ['trotadora'], 'cardio', ['cardio'], 1, [], [2, 3, 4], { s: 180 }, 30, 'pri', 'CJkPhLyYyT8'),
    E('treadjog', 'Trote en trotadora', ['trotadora'], 'cardio', ['cardio'], 1, ['impacto'], [2, 3, 4], { s: 180 }, 30, 'pri', '3YZLRiQbetE'),
    E('treadint', 'Intervalos de carrera en trotadora', ['trotadora'], 'cardio', ['cardio'], 2, ['impacto'], [6, 8, 10], { s: 30 }, 60, 'pri', 'Nb6-4VlgHcM'),
    E('ellcont', 'Ritmo continuo en elíptica', ['eliptica'], 'cardio', ['cardio'], 1, [], [2, 3, 4], { s: 180 }, 30, 'pri', '-vPOM0ULsg0'),
    E('ellint', 'Intervalos en elíptica', ['eliptica'], 'cardio', ['cardio'], 2, [], [6, 8, 10], { s: 30 }, 60, 'pri', 'JgS5RLAHoBw'),
    E('rowcont', 'Remada continua en máquina de remo', ['maquina_remo'], 'cardio', ['cardio'], 1, ['flexion_lumbar_cargada'], [2, 3, 4], { s: 180 }, 30, 'pri', 'kPA-X9IfBgU'),
    E('rowint', 'Intervalos de remada en máquina de remo', ['maquina_remo'], 'cardio', ['cardio'], 2, ['flexion_lumbar_cargada'], [6, 8, 10], { s: 30 }, 60, 'pri', '-6Jw9q_R7YA'),
    E('stepmill', 'Ritmo continuo en escaladora', ['escaladora'], 'cardio', ['cardio'], 1, [], [2, 3, 4], { s: 180 }, 30, 'pri', 'kUyaXV0RKko'),
    E('battlewave', 'Ondas alternas con cuerdas de batalla', ['cuerdas_batalla'], 'cardio', ['cardio', 'hombros', 'brazos'], 1, [], [3, 4, 5], { s: 30 }, 45, 'pri', 'mlaJuKvmG9I'),
    E('battledouble', 'Ondas dobles con cuerdas de batalla', ['cuerdas_batalla'], 'cardio', ['cardio', 'hombros', 'core'], 2, [], [3, 4, 5], { s: 30 }, 45, 'pri', 'oE1ryYPy-xI'),
    E('battleslam', 'Azote al suelo con cuerdas de batalla', ['cuerdas_batalla'], 'cardio', ['cardio', 'hombros', 'core'], 2, ['empuje_sobre_cabeza'], [3, 3, 4], { s: 20 }, 60, 'pri', '-TQi1OA0tUE'),
    E('battlecircle', 'Círculos con cuerdas de batalla', ['cuerdas_batalla'], 'cardio', ['cardio', 'hombros'], 1, [], [3, 3, 4], { s: 30 }, 45, 'pri', 'SUk5pcsXuhg'),
    E('foamquad', 'Liberación de cuádriceps con rodillo', ['rodillo'], 'movilidad', ['piernas'], 1, [], [1, 1, 2], { s: 45 }, 10, 'calma', 'VPB0iLeyMy0', true),
    E('foamback', 'Liberación de espalda alta con rodillo', ['rodillo'], 'movilidad', ['espalda'], 1, [], [1, 1, 2], { s: 60 }, 10, 'calma', 'MjZKybHiJEg'),
    E('foamglute', 'Liberación de glúteos con rodillo', ['rodillo'], 'movilidad', ['gluteos', 'cadera'], 1, [], [1, 1, 2], { s: 45 }, 10, 'calma', 'AgwLL-11rak', true),
    E('foamcalf', 'Liberación de pantorrillas con rodillo', ['rodillo'], 'movilidad', ['piernas'], 1, [], [1, 1, 2], { s: 45 }, 10, 'calma', 'Frnf9lnk0HA', true),
    E('platesquat', 'Sentadilla con disco al pecho', ['disco'], 'sentadilla', ['piernas', 'gluteos'], 1, [], [3, 3, 4], { r: [10, 15] }, 60, 'pri', 'Lse-nAqT8YI'),
    E('platetwist', 'Rotación sentado con disco', ['disco'], 'core', ['core'], 1, ['flexion_lumbar_cargada'], [2, 3, 4], { r: [10, 16] }, 45, 'pri', 'tNT7QMs5_u4'),
    E('platefront', 'Elevación frontal con disco', ['disco'], 'aislamiento', ['hombros'], 1, ['hombro_palanca_larga'], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 's-IHAo3OE7A'),
    E('platelunge', 'Zancada con disco al pecho', ['disco'], 'zancada', ['piernas', 'gluteos'], 1, [], [3, 3, 4], { r: [8, 10] }, 60, 'pri', 'rsCP5zV7Kh8', true),
    E('platepush', 'Empuje de disco en el suelo', ['disco'], 'cardio', ['piernas', 'cardio'], 2, [], [3, 3, 4], { s: 20 }, 60, 'pri', 'isFXOw6lqZs'),
    E('plateraise', 'Remo inclinado con disco', ['disco'], 'tiron_horizontal', ['espalda', 'brazos'], 1, ['flexion_lumbar_cargada'], [3, 3, 4], { r: [10, 12] }, 60, 'pri', 'W9OOctLVkmI')
  ];

  const FOCOS = ['pecho', 'hombros', 'espalda', 'piernas', 'gluteos', 'core', 'brazos', 'cardio', 'cuerpo_completo'];

  const POOL = { version: 'provisorio-v23', provisorio: true, IMPLEMENTOS, ETIQUETAS, ETIQUETAS_PROPUESTAS, RESTRICCIONES, REGRESIONES, REGRESION_NOTA, DETENER, VALIDACION, PATRONES, PERFIL_EJEMPLO, EJERCICIOS, FOCOS };
  if (typeof module !== 'undefined' && module.exports) module.exports = POOL;
  else root.IARNOLD_POOL = POOL;
})(typeof window !== 'undefined' ? window : globalThis);
