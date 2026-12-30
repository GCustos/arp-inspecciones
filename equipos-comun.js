// equipos-comun.js — criterio de aceptación de cada tipo de equipo, derivado de su uso en inspección.
// Igual que los demás *-comun.js: sin Firestore ni pantalla; recibe los datos ya leídos.
//
// El criterio NO se elige a mano: sale de lo que el equipo tiene que medir en cada inspección
// (ISO/IEC 17020 6.2.3 «adecuación para su uso previsto»; ILAC P15 6.2.6 n3 «required accuracy
// and measurement range»). Cada tipo de equipo (tiposEquipo/{id}) guarda:
//   usos[] = { alcance, descripcion, norma, apartado, cita, clase, valor, tolerancia, unidad }
//     clase 'tolerancia' → la norma da un margen (p. ej. 60 ± 10 s): el equipo vale si
//                          |corrección| + U ≤ tolerancia / ratioTolerancia.
//     clase 'minimo'     → la norma da solo un valor (p. ej. 6,6 kN): se ensaya un margenMinimoPct
//                          por encima (redondeado) y el equipo vale si |C| + U < ese margen.
//     clase 'referencia' → el equipo se usa pero la norma no fija valor medible (solo se documenta).
//   criterioManual = { limite, unidad, justificacion } → cuando no se deriva de una norma (se dice por qué).
//   puntos[], repeticiones, patrones[], metodo, periodicidadMeses → cómo se verifica / calibra.
//   normasCotejo = { '<norma>': { fecha:'AAAA-MM-DD', por, porNombre } } → última comprobación de
//                  que la norma sigue vigente y sin cambios.
// Los números de la regla (1/3, 5 %, redondeo) están en config/equipos para que cada entidad fije
// los suyos; aquí solo los valores por defecto.
var Equipos = (function() {

  var DEF = {
    ratioTolerancia: 3,      // |C| + U ≤ tolerancia / 3
    margenMinimoPct: 5,      // ensayo un 5 % por encima del valor de la norma…
    redondeoMinimo: 0.1,     // …redondeado a esta resolución (en la unidad del uso)
    avisoCotejoMeses: 12     // norma sin cotejar desde hace más de esto → «revisar norma»
  };
  function config(cfg) { return Object.assign({}, DEF, cfg || {}); }

  var CAMINOS = {
    verificacion_interna:       'Verificación interna',
    calibracion_externa:        'Calibración de laboratorio',
    clase_declarada_fabricante: 'Clase declarada por el fabricante',
    calibre_patron_fijo:        'Calibre patrón fijo'
  };
  var CLASES_USO = {
    tolerancia: 'La norma da un margen (±)',
    minimo:     'La norma da solo un valor mínimo',
    referencia: 'Sin valor medible (solo se documenta)'
  };
  var ESTADOS = { borrador: 'Borrador', propuesto: 'Propuesto, pendiente de aprobar', vigente: 'Vigente' };

  // Redondeo sin arrastrar decimales de coma flotante (6.6*1.05 = 6.930000000000001).
  function redondea(x, paso) {
    var dec = Math.max(0, -Math.floor(Math.log10(paso)) + 2);
    return parseFloat((Math.round(x / paso) * paso).toFixed(dec));
  }
  function num(v) { var n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isNaN(n) ? null : n; }
  function fmt(n) { return n == null ? '' : String(parseFloat(Number(n).toFixed(3))).replace('.', ','); }

  // Límite que impone un uso concreto. Devuelve null si el uso no fija ninguno.
  //   { limite, unidad, objetivo?, texto }
  function limiteUso(uso, cfg) {
    var c = config(cfg), u = uso || {}, ud = u.unidad || '';
    var valor = num(u.valor), tol = num(u.tolerancia);
    if (u.clase === 'tolerancia' && tol != null && tol > 0) {
      var lim = parseFloat((tol / c.ratioTolerancia).toFixed(6));
      return { limite: lim, unidad: ud,
        texto: 'Tolerancia de la norma ± ' + fmt(tol) + ' ' + ud + ' → |C| + U ≤ ' + fmt(tol) + ' / ' +
               c.ratioTolerancia + ' = ' + fmt(lim) + ' ' + ud };
    }
    if (u.clase === 'minimo' && valor != null && valor > 0) {
      var obj = redondea(valor * (1 + c.margenMinimoPct / 100), c.redondeoMinimo);
      if (obj <= valor) obj = redondea(valor + c.redondeoMinimo, c.redondeoMinimo);
      var margen = parseFloat((obj - valor).toFixed(6));
      return { limite: margen, unidad: ud, objetivo: obj,
        texto: 'Valor de la norma ' + fmt(valor) + ' ' + ud + ' → se ensaya hasta una lectura de ' + fmt(obj) + ' ' + ud +
               ' (+' + c.margenMinimoPct + ' %, redondeado) → |C| + U < ' + fmt(margen) + ' ' + ud };
    }
    return null;
  }

  // Criterio del tipo: el límite de cada uso. No se reduce a un único número: un límite de clase
  // 'minimo' vale en SU punto de ensayo (el dinamómetro tiene que cumplir < 0,3 kN a 6,6 kN y
  // < 0,1 kN a 2,4 kN), y uno de clase 'tolerancia' en todo el rango de esa medida.
  //   { manual, usos:[{uso, lim}], definido }
  function criterio(tipo, cfg) {
    var t = tipo || {};
    var usos = (t.usos || []).map(function(u) { return { uso: u, lim: limiteUso(u, cfg) }; });
    var manual = t.criterioManual && num(t.criterioManual.limite) != null ? t.criterioManual : null;
    return { manual: manual, usos: usos,
             definido: !!manual || usos.some(function(x) { return !!x.lim; }) };
  }

  // Normas citadas en los usos (sin repetir, en orden de aparición). Con catálogo, la
  // referencia sale de la norma elegida (u.normaId); si no, del texto guardado en el uso.
  function normas(tipo, catalogo) {
    var vistas = {}, out = [];
    ((tipo && tipo.usos) || []).forEach(function(u) {
      var c = catalogo && u.normaId && catalogo[u.normaId];
      var n = c ? refNorma(c) : (u.norma || '').trim();
      if (n && !vistas[n]) { vistas[n] = 1; out.push(n); }
    });
    return out;
  }

  function mesesEntre(isoA, isoB) {
    var a = new Date(isoA + 'T12:00:00'), b = new Date(isoB + 'T12:00:00');
    return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()) - (b.getDate() < a.getDate() ? 1 : 0);
  }

  // Normas que hay que volver a cotejar. Con catálogo (mapa id → norma de normas/, ver
  // normas-comun.js) el cotejo es el de la norma, común a toda la app: pendiente si nunca se
  // cotejó, si el cotejo es de hace más de avisoCotejoMeses, si está anulada o si el uso cita
  // una norma que no está en el catálogo. Sin catálogo: cotejo antiguo guardado en el tipo.
  function cotejoPendiente(tipo, hoy, cfg, catalogo) {
    var c = config(cfg);
    var viejo = function(f) { return !f || mesesEntre(f, hoy) >= c.avisoCotejoMeses; };
    if (catalogo) {
      var vistas = {}, out = [];
      ((tipo && tipo.usos) || []).forEach(function(u) {
        var n = u.normaId && catalogo[u.normaId], r = n ? refNorma(n) : (u.norma || '').trim();
        if (!r || vistas[r]) return;
        vistas[r] = 1;
        if (!n || n.estado === 'anulada' || viejo(n.cotejo && n.cotejo.fecha)) out.push(r);
      });
      return out;
    }
    var cot = (tipo && tipo.normasCotejo) || {};
    return normas(tipo).filter(function(n) { return viejo(cot[n] && cot[n].fecha); });
  }
  function refNorma(n) { return (n.codigo || '') + (n.edicion ? ':' + n.edicion : ''); }

  // Avisos del tipo para el listado (qué le falta para estar completo).
  function avisos(tipo, hoy, cfg, catalogo) {
    var t = tipo || {}, out = [];
    if (t.tipoConfirmacion !== 'clase_declarada_fabricante' && !criterio(t, cfg).definido) out.push('Sin criterio de aceptación');
    if (!(t.usos || []).length && !t.criterioManual) out.push('Sin usos en inspección');
    if (t.tipoConfirmacion === 'verificacion_interna' && !(t.puntos || []).length) out.push('Sin medidas de verificación');
    if (catalogo) {
      var fuera = (t.usos || []).filter(function(u) { return (u.norma || '').trim() && !(u.normaId && catalogo[u.normaId]); }).length;
      var anul = (t.usos || []).filter(function(u) { return u.normaId && catalogo[u.normaId] && catalogo[u.normaId].estado === 'anulada'; }).length;
      if (fuera) out.push('Norma fuera del catálogo (' + fuera + ')');
      if (anul) out.push('Norma anulada (' + anul + ')');
    }
    var pend = cotejoPendiente(t, hoy, cfg, catalogo);
    if (pend.length) out.push('Norma sin cotejar (' + pend.length + ')');
    if (t.estado === 'propuesto') out.push('Pendiente de aprobar');
    return out;
  }

  // Campos que forman el procedimiento: lo que se compara para el historial de cambios.
  var CAMPOS = ['label', 'magnitud', 'unidad', 'tipoConfirmacion', 'periodicidadMeses', 'reglaDecision',
                'repeticiones', 'puntos', 'patrones', 'metodo', 'usos', 'criterioManual', 'activo'];

  // Diferencias entre dos versiones del tipo: [{campo, antes, despues}] (valores en JSON legible).
  // Vacío ('' / [] / null / undefined) cuenta como lo mismo: abrir y guardar sin tocar nada no es un cambio.
  function vacio(v) { return v == null || v === '' || (Array.isArray(v) && !v.length) ? null : v; }
  function cambios(antes, despues) {
    var a = antes || {}, d = despues || {};
    return CAMPOS.filter(function(k) {
      if (k === 'activo') return (a.activo !== false) !== (d.activo !== false);
      return JSON.stringify(vacio(a[k])) !== JSON.stringify(vacio(d[k]));
    }).map(function(k) { return { campo: k, antes: vacio(a[k]), despues: vacio(d[k]) }; });
  }

  // ── Confirmación de un equipo (FSG.07-2) ─────────────────────────────
  // Comprobaciones que hay que pasar: una por cada uso que fija límite, o la del criterio sin norma.
  //   [{ id, texto, limite, unidad, objetivo?, estricto }]  (estricto: '<' en vez de '≤', clase 'minimo')
  function comprobaciones(tipo, cfg) {
    var cr = criterio(tipo, cfg), out = [];
    cr.usos.forEach(function(x, i) {
      if (!x.lim) return;
      var u = x.uso;
      out.push({ id: 'u' + i, limite: x.lim.limite, unidad: x.lim.unidad, objetivo: x.lim.objetivo,
        estricto: u.clase === 'minimo',
        texto: [u.alcance, u.descripcion].filter(Boolean).join(' · ') + (u.norma ? ' (' + u.norma + (u.apartado ? ', ' + u.apartado : '') + ')' : ''),
        explicacion: x.lim.texto });
    });
    if (cr.manual) out.push({ id: 'manual', limite: num(cr.manual.limite), unidad: cr.manual.unidad || '', estricto: false,
      texto: 'Criterio sin norma', explicacion: cr.manual.justificacion || '' });
    return out;
  }

  // Resultado de una comprobación con su corrección (c) e incertidumbre (u) en ese punto.
  // regla 'limites_separados': |c| y u, cada uno por separado, dentro del límite; si no, |c| + u.
  function pasa(comp, c, u, regla) {
    c = num(c); u = num(u);
    if (c == null || u == null || comp.limite == null) return null;
    var dentro = function(x) { return comp.estricto ? x < comp.limite : x <= comp.limite + 1e-9; };
    return regla === 'limites_separados' ? (dentro(Math.abs(c)) && dentro(u)) : dentro(Math.abs(c) + u);
  }

  // Verificación interna: media de las lecturas de cada medida y su corrección (media − nominal).
  function puntosMedidos(puntos) {
    return (puntos || []).map(function(p) {
      var ls = (p.lecturas || []).map(num).filter(function(x) { return x != null; });
      var media = ls.length ? ls.reduce(function(a, b) { return a + b; }, 0) / ls.length : null;
      var nom = num(p.nominal);
      return Object.assign({}, p, { media: media == null ? null : parseFloat(media.toFixed(6)),
        correccion: media == null || nom == null ? null : parseFloat((media - nom).toFixed(6)) });
    });
  }
  // Mayor |corrección| de las medidas (de la unidad indicada, si se indica).
  function correccionMaxima(puntosM, unidad) {
    var m = null;
    (puntosM || []).forEach(function(p) {
      if (p.correccion == null) return;
      if (unidad && p.unidad && p.unidad !== unidad) return;
      var a = Math.abs(p.correccion);
      if (m == null || a > m) m = a;
    });
    return m;
  }

  // Dictamen global: FAVORABLE si todas las comprobaciones pasan; null si falta algún dato.
  function dictamen(resultados) {
    if (!resultados || !resultados.length) return null;
    if (resultados.some(function(r) { return r.pasa === false; })) return 'NO_FAVORABLE';
    if (resultados.some(function(r) { return r.pasa == null; })) return null;
    return 'FAVORABLE';
  }

  // Próxima confirmación: AAAA-MM-DD + meses.
  function sumaMeses(iso, meses) {
    if (!iso || !meses) return '';
    var d = new Date(iso + 'T12:00:00'); d.setMonth(d.getMonth() + meses);
    return d.toISOString().slice(0, 10);
  }

  return {
    DEF: DEF, config: config, CAMINOS: CAMINOS, CLASES_USO: CLASES_USO, ESTADOS: ESTADOS, CAMPOS: CAMPOS,
    num: num, fmt: fmt, redondea: redondea, limiteUso: limiteUso, criterio: criterio,
    normas: normas, cotejoPendiente: cotejoPendiente, avisos: avisos, cambios: cambios, mesesEntre: mesesEntre,
    comprobaciones: comprobaciones, pasa: pasa, puntosMedidos: puntosMedidos, correccionMaxima: correccionMaxima,
    dictamen: dictamen, sumaMeses: sumaMeses
  };
})();
