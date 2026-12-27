/* Corrige lo que entrega el transcriptor con las palabras de la app. Conservador: ante la duda no toca. Devuelve { texto, cambios: [{ de, a }] }.
   Corre en la página (window.corregirVoz) y en node. */
(function (root) {
  const V = root.VOCABULARIO;
  const sin = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // Clave por sonido: b=v, c/k/qu, s=z=c suave, sin h, sin letras dobles.
  const son = s => sin(s).replace(/[^a-z0-9]/g, '').replace(/qu(?=[ei])/g, 'k').replace(/c(?=[ei])/g, 's').replace(/ch/g, '1').replace(/[cq]/g, 'k').replace(/z/g, 's').replace(/[vw]/g, 'b').replace(/h/g, '').replace(/(.)\1+/g, '$1');
  function dist(a, b) {
    let p = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
    return p[b.length];
  }
  const COMUNES = new Set('que te ve el le de en un una la lo me se si no con ke ves vez es al ver a y nivel bel'.split(' '));
  const ANTES = new Set('una un la el mi con de sin y o dos tres las los tengo hay kilos'.split(' '));
  // Escrituras conocidas de términos cortos o con letras sueltas, donde el parecido por sonido no basta.
  const REGLAS = [
    [/\b(?:barra|vara)[ -]?(?:[zs]eta|ceta|receta|zeda|set|ez|z|c)(?![\p{L}\d])/giu, 'barra Z'],
    [/\bbar+[ao][ -]?[zsc]eta(?!\p{L})/giu, 'barra Z'],
    [/\b(?:t\.[ ]?r\.[ ]?x\.(?=\s+\p{Ll})|t[ .-]?r[ .-]?x(?!\p{L})|t[- ]?rex(?!\p{L})|te[ -]?(?:erre|ere|r)[ -]?(?:equis|x)(?!\p{L})|tr equis(?!\p{L})|trx(?!\p{L}))/giu, 'TRX'],
    [/\bpr[eé][zs](?= (?:militar|franc|de (?:pecho|banca|hombro)|inclinado|cerrado|con|en))/giu, 'press'],
    [/\bpre[ -]?militar(?!\p{L})/giu, 'press militar'],
    [/\b(?:suin|suing|swin|suwin)(?= con)/giu, 'swing'],
    [/\bpeso (?:un )?muerto (?:r[ou]mano|al humano|r humano)(?!\p{L})/giu, 'peso muerto rumano'],
    [/\b(?:hip|jip|gip)[ -]?(?:trust|trast|thrust|tras)(?!\p{L})/giu, 'hip thrust'],
    [/\b(?:feis|face|fais|fay)[ -]?(?:pul|pool|pull)(?!\p{L})/giu, 'face pull'],
    [/\b[bv][eui]r[pb](?:is|iz|ies|ee|i)(?!\p{L})/giu, 'burpees'],
    [/\bk[eé]pler bell?(?!\p{L})/giu, 'kettlebell'],
    [/\bpes[ao]s? rusas?(?!\p{L})/giu, 'kettlebell']
  ];
  const UNA = V.terminos.filter(t => !/ /.test(t) && son(t).length >= 6).map(t => ({ t, k: son(t) }));
  const CONOCIDAS = new Set(V.terminos.concat(V.implementos, V.ejercicios).join(' ').split(/[^\p{L}\d]+/u).map(sin));
  CONOCIDAS.add('kettlebells');
  const KB = son('kettlebell');

  function corregir(texto) {
    const cambios = [], anotar = (de, a) => { if (de !== a) cambios.push({ de, a }); return a; };
    let t = String(texto || '');
    REGLAS.forEach(([re, a]) => { t = t.replace(re, m => { const fin = /\s$/.test(m) ? ' ' : ''; return (sin(m.trim()) === sin(a.trim()) && !/^(?:[Bb]arra z|trx|Trx)$/.test(m.trim()) ? m.trim() + fin : anotar(m.trim(), a.trim()) + fin); }); });
    // Palabras con su lugar en el texto
    const ps = [...t.matchAll(/[\p{L}\d]+/gu)].map(m => ({ w: m[0], i: m.index, f: m.index + m[0].length })), sal = []; let i = 0;
    while (i < ps.length) {
      let hecho = null;
      // «kettlebell» partida en 1 a 4 palabras: «que level», «ket level», «que te ve el»
      for (let n = Math.min(4, ps.length - i); n >= 1 && !hecho; n--) {
        const g = ps.slice(i, i + n), cruda = t.slice(g[0].i, g[n - 1].f); if (/[.,;:!?¿¡]/.test(cruda)) continue;
        const ws = g.map(x => sin(x.w)); if (/^kettlebells?$/.test(ws[0])) break;
        const k = son(ws.join('')); if (!/^k[aei]/.test(k) || !/b[aei]+l?$/.test(k) || dist(k, KB) > 1) continue;
        if (ws.every(w => COMUNES.has(w)) && !(i && ANTES.has(sin(ps[i - 1].w)))) continue;
        hecho = { n, a: 'kettlebell', de: cruda };
      }
      // Una palabra parecida a un único término técnico
      if (!hecho && ps[i].w.length >= 6 && !CONOCIDAS.has(sin(ps[i].w))) {
        const k = son(ps[i].w), c = UNA.filter(x => Math.abs(x.k.length - k.length) < 3).map(x => ({ x, d: dist(k, x.k) })).filter(y => y.d <= (y.x.k.length >= 9 ? 2 : 1)).sort((a, b) => a.d - b.d);
        if (c.length && (c.length === 1 || c[0].d < c[1].d)) hecho = { n: 1, a: c[0].x.t, de: ps[i].w };
      }
      if (hecho) { sal.push({ i: ps[i].i, f: ps[i + hecho.n - 1].f, a: anotar(hecho.de, hecho.a) }); i += hecho.n; } else i++;
    }
    for (const s of sal.reverse()) t = t.slice(0, s.i) + s.a + t.slice(s.f);
    return { texto: t, cambios };
  }
  root.corregirVoz = corregir;
  if (typeof module !== 'undefined' && module.exports) module.exports = corregir;
})(typeof window !== 'undefined' ? window : globalThis);
