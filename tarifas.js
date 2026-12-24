/**
 * tarifas.js — Módulo de tarifas de inspección.
 *
 * Genérico: no lleva ningún precio, norma ni alcance de ARP. Todo sale de `config/tarifas`
 * en Firestore, que se edita en admin-tarifas.html y que lee también la web pública (por eso
 * el documento guarda, además de las reglas, la vista ya preparada para la web en `grupos`).
 *
 * config/tarifas = {
 *   minimo: 400,                // € por servicio, sin desplazamiento, dietas ni noches
 *   notasGenerales: ['…'],
 *   servicios: [{               // reglas de cálculo (fuente única)
 *     id, label, normas: ['UNE-EN 15567'], web: true, enac: false, notas: '',
 *     modo: 'tramos' | 'precio' | 'manual' | 'gastos',
 *     // tramos: precio por unidad según cuántas haya; el mínimo cubre las `incluidos` primeras
 *     unidad: 'juego', incluidos: 15, tramos: [{ hasta: 24, precio: 27 }, { hasta: null, precio: 22 }],
 *     // precio: uno fijo o por tamaño (lo elige la persona); porUnidad → × nº de unidades
 *     opciones: [{ nombre: 'Pequeño', precio: 400 }], porUnidad: false,
 *     // manual: sin precio fijo («Según instalación», «A consultar»); conMinimo → se publica y
 *     // se oferta el mínimo general y el resto queda a consultar
 *     texto: '', conMinimo: false,
 *     // gastos: de referencia para las partidas de viaje (se aplican a mano)
 *     gastos: [{ concepto: 'Dietas', precio: 30, unidad: 'día', partida: 'Dietas y Alojamiento' }]
 *   }],
 *   grupos: [{ label, items: [{ servicio, precio, unidad, notas, enac, rc }] }]  // vista web (generada)
 * }
 *
 * Uso: Tarifas.cargar(db).then(function (t) { … Tarifas.calcular(t, servicio, {unidades, opcion}) … })
 */
var Tarifas = (function () {
  var MODOS = { tramos: 'Por unidades, en tramos', precio: 'Precio fijo o por tamaño', manual: 'A estudiar (sin precio)', gastos: 'Gastos de viaje' };
  var cache = null;

  function cargar(db, forzar) {
    if (!cache || forzar) {
      cache = db.collection('config').doc('tarifas').get()
        .then(function (s) { return s.exists ? s.data() : null; })
        .catch(function (e) { console.warn('No se pudieron cargar las tarifas:', e.message); cache = null; return null; });
    }
    return cache;
  }

  function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }

  // «1.200 €», «0,33 €» (a mano: toLocaleString('es-ES') no separa los miles con 4 cifras)
  function fmt(n) {
    var x = Math.round(num(n) * 100) / 100, partes = Math.abs(x).toFixed(2).split('.');
    var ent = partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (x < 0 ? '-' : '') + ent + (partes[1] !== '00' ? ',' + partes[1] : '') + ' €';
  }

  function plural(u, n) {
    if (!u) return '';
    if (n === 1) return u;
    return /[aeiouáéíóú]$/i.test(u) ? u + 's' : u + 'es';
  }

  // Servicio que tarifica una norma (la referencia tal cual se marca en la oferta).
  function servicioDeNorma(t, ref) {
    return ((t && t.servicios) || []).filter(function (s) { return (s.normas || []).indexOf(ref) >= 0; })[0] || null;
  }

  function tramosOrdenados(s) {
    return (s.tramos || []).slice().sort(function (a, b) {
      return (a.hasta == null ? Infinity : a.hasta) - (b.hasta == null ? Infinity : b.hasta);
    });
  }
  function tramoDe(s, n) {
    var ts = tramosOrdenados(s);
    for (var i = 0; i < ts.length; i++) if (ts[i].hasta == null || n <= ts[i].hasta) return ts[i];
    return ts[ts.length - 1] || null;
  }

  /**
   * Importe de un servicio para una instalación.
   *   opts.unidades: nº de juegos/equipos (tramos, o precio por unidad)
   *   opts.opcion:   índice de la opción (tamaño) en modo precio
   * Devuelve { base, exceso: {unidades, precio}, total, bajoMinimo, detalle } o null si el
   * servicio no tiene precio calculable (manual, gastos). `base` va en «Inspección técnica…»
   * (el mínimo o el precio del tamaño) y `exceso` en «Ensayos técnicos…».
   */
  function calcular(t, s, opts) {
    opts = opts || {};
    var minimo = num(t && t.minimo), n = num(opts.unidades), u = s.unidad || 'unidad';
    if (s.modo === 'tramos') {
      var tr = tramoDe(s, n), p = tr ? num(tr.precio) : 0, incl = num(s.incluidos);
      var exc = Math.max(0, n - incl);
      return {
        base: minimo, exceso: { unidades: exc, precio: p }, total: minimo + exc * p, bajoMinimo: false,
        detalle: n + ' ' + plural(u, n) + ': mínimo ' + fmt(minimo) + (incl ? ' (incluye ' + incl + ')' : '') +
          (exc ? ' + ' + exc + ' × ' + fmt(p) : '') + ' = ' + fmt(minimo + exc * p)
      };
    }
    if (s.modo === 'manual' && s.conMinimo) {
      return { base: minimo, exceso: { unidades: 0, precio: 0 }, total: minimo, bajoMinimo: false,
               detalle: 'Mínimo ' + fmt(minimo) + '; el resto, ' + (s.texto || 'a consultar').toLowerCase() };
    }
    if (s.modo === 'precio') {
      var ops = s.opciones || [], op = ops[num(opts.opcion)] || ops[0];
      if (!op) return null;
      var bruto = s.porUnidad ? num(op.precio) * n : num(op.precio);
      var base = Math.max(minimo, bruto);
      var txt = (ops.length > 1 ? op.nombre + ': ' : '') +
        (s.porUnidad ? n + ' ' + plural(u, n) + ' × ' + fmt(op.precio) + ' = ' + fmt(bruto) : fmt(bruto));
      return {
        base: base, exceso: { unidades: 0, precio: 0 }, total: base, bajoMinimo: bruto < minimo,
        detalle: txt + (bruto < minimo ? ' → mínimo ' + fmt(minimo) : '')
      };
    }
    return null;
  }

  // Filas de la tabla de la web para un servicio.
  function itemsWeb(t, s) {
    var minimo = num(t && t.minimo), u = s.unidad || 'unidad', it = [];
    var enac = !!s.enac;
    function item(servicio, precio, unidad) { return { servicio: servicio, precio: precio, unidad: unidad || '', notas: '', enac: enac, rc: false }; }
    if (s.modo === 'tramos') {
      it.push(item('Precio mínimo' + (s.incluidos ? ' (incluye hasta ' + s.incluidos + ' ' + plural(u, num(s.incluidos)) + ')' : ''), fmt(minimo), 'sin desplazamiento ni dietas'));
      var ts = tramosOrdenados(s), desde = 1;
      ts.forEach(function (tr) {
        var rango = tr.hasta == null ? 'Más de ' + (desde - 1) : (desde <= 1 ? 'Hasta ' + tr.hasta : 'De ' + desde + ' a ' + tr.hasta);
        // «Cada juego adicional (de 25 a 50 juegos)»: el precio depende del total
        it.push(item('Cada ' + u + ' adicional (' + rango.toLowerCase() + ' ' + plural(u, 2) + ')', fmt(tr.precio), 'por ' + u));
        if (tr.hasta != null) desde = tr.hasta + 1;
      });
    } else if (s.modo === 'precio') {
      (s.opciones || []).forEach(function (op) {
        it.push(item((s.opciones.length > 1 ? op.nombre : s.label), fmt(op.precio), s.porUnidad ? 'por ' + u : ''));
      });
      var algunoBajo = (s.opciones || []).some(function (op) { return s.porUnidad || num(op.precio) < minimo; });
      if (minimo && algunoBajo) it.push(item('Precio mínimo', fmt(minimo), 'sin desplazamiento ni dietas'));
    } else if (s.modo === 'manual') {
      if (s.conMinimo) {
        it.push(item('Precio mínimo', fmt(minimo), 'sin desplazamiento ni dietas'));
        it.push(item('Resto', s.texto || 'A consultar', ''));
      } else it.push(item(s.label, s.texto || 'A consultar', ''));
    } else if (s.modo === 'gastos') {
      (s.gastos || []).forEach(function (g) { it.push(item(g.concepto, fmt(g.precio), g.unidad ? 'por ' + g.unidad : '')); });
    }
    if (it.length && s.notas) it[0].notas = s.notas;
    return it;
  }

  // Vista de la web: solo los servicios marcados para la web.
  function vistaWeb(t) {
    return ((t && t.servicios) || []).filter(function (s) { return s.web !== false; }).map(function (s) {
      return { label: s.label + ((s.normas || []).length ? ' (' + s.normas.join(', ') + ')' : ''), items: itemsWeb(t, s) };
    });
  }

  // Gastos de viaje de referencia: [{concepto, precio, unidad, partida}]
  function gastos(t) {
    var out = [];
    ((t && t.servicios) || []).forEach(function (s) { if (s.modo === 'gastos') out = out.concat(s.gastos || []); });
    return out;
  }

  return { MODOS: MODOS, cargar: cargar, fmt: fmt, plural: plural, servicioDeNorma: servicioDeNorma, tramoDe: tramoDe,
           calcular: calcular, itemsWeb: itemsWeb, vistaWeb: vistaWeb, gastos: gastos };
})();
