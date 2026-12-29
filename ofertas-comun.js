// ofertas-comun.js — lógica de ofertas que usan varias páginas (ofertas, oficina y, más
// adelante, planificación y facturación). Sin acceso a Firestore ni a la pantalla: recibe
// los datos ya leídos y devuelve resultados, así sirve igual en cualquier página.
//
// Datos de una oferta que se usan aquí (los guarda ofertas.html):
//   nOferta 'AAMMDD/INI/N/Rev.R' · instalacionId/instalacionNombre (principal) ·
//   instalaciones[{id,nombre,codigo}] (oferta conjunta) · partidas[{concepto, costeUnitario,
//   unidades, instalacionId?}] · totalSinIVA, totalTrasDescuento, totalConIVA ·
//   inspeccionesCreadas[{alcance, inspeccionId, instalacionId}].
var Ofertas = (function() {

  // Normas que se pueden marcar en una oferta de inspección. alcanceApp: a qué alcance de la
  // app corresponde (null = servicio que ARP factura pero sin módulo de inspección todavía).
  // El alcance de una oferta se calcula SOLO a partir de qué normas se marcan.
  var NORMAS = [
    { ref:'UNE-EN 1176',          partes:'(Partes aplicables)', titulo:'Equipamiento de áreas de juego',                            fecha:'2017', alcanceApp:null },
    { ref:'UNE-EN 15567',         partes:'(Partes aplicables)', titulo:'Parques de aventura. Recorridos Acrobáticos en Altura.',    fecha:'2021', alcanceApp:'PAA' },
    { ref:'UNE-EN 16869',         partes:'',                    titulo:'Diseño y construcción de vías ferrata',                    fecha:'2018', alcanceApp:'FER' },
    { ref:'UNE-EN 12572',         partes:'(Partes aplicables)', titulo:'Estructuras artificiales de escalada',                     fecha:'2017', alcanceApp:'SAE' },
    { ref:'UNE-EN 14960',         partes:'',                    titulo:'Equipos de juego hinchables',                              fecha:'2019', alcanceApp:null },
    { ref:'UNE-EN Deportivo',     partes:'(según aplicación)',  titulo:'Equipos deportivos',                                       fecha:'Según Norma', alcanceApp:null },
    { ref:'UNE-EN ISO 23659:2023',partes:'',                    titulo:'Trampoline Park',                                          fecha:'2023', alcanceApp:null },
    { ref:'Otras',                partes:'',                    titulo:'Otras normativas aplicables',                              fecha:'', alcanceApp:null }
  ];

  function normaDeAlcance(alcance) { return NORMAS.filter(function(n) { return n.alcanceApp === alcance; })[0] || null; }

  // Nº de juegos (tipo 'R', sin auxiliares) de una inspección. circuitos/juegos pueden venir
  // como array o como mapa (formato antiguo).
  function juegosInspeccion(insp) {
    var circuitos = insp && insp.circuitos;
    if (!circuitos) return 0;
    if (!Array.isArray(circuitos)) circuitos = Object.values(circuitos);
    return circuitos.reduce(function(s, c) {
      var juegos = c && c.juegos;
      if (!juegos) return s;
      if (!Array.isArray(juegos)) juegos = Object.values(juegos);
      return s + juegos.filter(function(j) { return j && j.tipo === 'R'; }).length;
    }, 0);
  }


  // Instalaciones de la oferta: la lista de una oferta conjunta o, si no, la única.
  function instalaciones(o) {
    if (o.instalaciones && o.instalaciones.length) return o.instalaciones;
    return o.instalacionId ? [{ id: o.instalacionId, nombre: o.instalacionNombre || '' }] : [];
  }

  // Referencia comparable: sin espacios, en mayúsculas y sin la revisión. Las referencias
  // escritas a mano en oficina traen variantes («/ Rev.0», «Rev.o»); una nueva revisión de
  // la oferta es el mismo documento con otro «Rev.N», así que se compara la base.
  function refBase(ref) {
    return String(ref || '').toUpperCase().replace(/\s+/g, '').replace(/\/?REV\.?[0-9O]*$/, '').replace(/\/+$/, '');
  }

  // Índice para buscar rápido la oferta de muchas inspecciones.
  function indice(ofertas) {
    var porInsp = {}, porRef = {};
    (ofertas || []).forEach(function(o) {
      (o.inspeccionesCreadas || []).forEach(function(c) {
        if (c.inspeccionId) porInsp[c.inspeccionId] = { oferta: o, instalacionId: c.instalacionId || o.instalacionId || '' };
      });
      var b = refBase(o.nOferta);
      if (b && !porRef[b]) porRef[b] = o;
    });
    return { porInsp: porInsp, porRef: porRef };
  }

  // Oferta de una inspección. Primero el vínculo real (la inspección se creó desde la
  // oferta); si no, la referencia escrita a mano. Devuelve null si no hay ninguna (p. ej.
  // ofertas hechas fuera de la app).
  //   → { oferta, via: 'vinculo'|'ref', instalacionId }
  function deInspeccion(idx, insp, refEscrita) {
    var v = idx.porInsp[insp.id];
    if (v) return { oferta: v.oferta, via: 'vinculo', instalacionId: v.instalacionId };
    var b = refBase(refEscrita);
    var o = b && idx.porRef[b];
    return o ? { oferta: o, via: 'ref', instalacionId: insp.instalacionId || '' } : null;
  }

  // Importe con IVA que corresponde a una instalación de la oferta.
  //  · Oferta de una sola instalación → el total de la oferta.
  //  · Oferta conjunta → sus partidas (las que llevan su instalacionId), con el descuento
  //    repartido en proporción y el mismo IVA que la oferta. Los conceptos comunes
  //    (desplazamiento, dietas…) no son de ninguna instalación: se indican aparte.
  //   → { total, parcial, comunes }  (importes con IVA, redondeados a céntimos)
  function importeInstalacion(o, instalacionId) {
    var r2 = function(n) { return Math.round(n * 100) / 100; };
    var conIva = o.totalConIVA || 0;
    if (instalaciones(o).length <= 1) return { total: r2(conIva), parcial: false, comunes: 0 };
    var sinIva = o.totalSinIVA || 0;
    var factor = sinIva ? conIva / sinIva : 0; // descuento e IVA de la oferta, en proporción
    var suyo = 0, comunes = 0;
    (o.partidas || []).forEach(function(p) {
      var sub = (p.costeUnitario || 0) * (p.unidades || 0);
      if (p.instalacionId === instalacionId) suyo += sub;
      else if (!p.instalacionId) comunes += sub;
    });
    return { total: r2(suyo * factor), parcial: true, comunes: r2(comunes * factor) };
  }

  // ── LÍNEAS DE UNA OFERTA ACEPTADA (fase oferta → inspección) ──
  // Una línea por instalación × alcance. No se guardan aparte: su estado sale de la inspección
  // enlazada (inspeccionesCreadas). Lo único que se guarda de cada línea es el mes previsto,
  // en o.previsto['instalacionId|ALCANCE'] = 'AAAA-MM'.
  var ESTADO_LINEA = { borrador: 'asignada', en_curso: 'en_curso', completada: 'completada' };
  var ETIQUETA_LINEA = { pendiente: 'Pendiente', asignada: 'Asignada', en_curso: 'En curso', completada: 'Completada',
    enviada_fact: 'Enviada a facturación', facturada: 'Facturada', borrada: 'Inspección borrada', entregado: 'Entregado' };
  // Estados en los que la inspección ya está hecha (no cuenta como atrasada).
  var HECHAS = { completada: true, enviada_fact: true, facturada: true };

  // Tras completarse: enviada a facturación (seguimientoAdmin.facturacion, la pone dirección)
  // y facturada (oficina puso nº de factura, o va incluida en la factura de otro expediente).
  function estadoFacturacion(sa) {
    sa = sa || {};
    if (sa.nFactura || sa.facturaEn) return 'facturada';
    if (sa.facturacion && sa.facturacion.enviada) return 'enviada_fact';
    return '';
  }

  function claveLinea(instalacionId, alcance) { return instalacionId + '|' + alcance; }

  // Momento (ms) de una inspección para compararlo con la oferta: cuando se creó o, en las
  // importadas sin esa marca, su fecha de inspección.
  function msInspeccion(i) {
    if (i.fechaCreacion && i.fechaCreacion.seconds) return i.fechaCreacion.seconds * 1000;
    return i.fechaInspeccion ? new Date(i.fechaInspeccion + 'T12:00:00').getTime() : 0;
  }

  // Ids de inspección ya enlazados a alguna oferta (para no proponerlos dos veces).
  function inspeccionesEnlazadas(ofertas) {
    var s = {};
    (ofertas || []).forEach(function(o) { (o.inspeccionesCreadas || []).forEach(function(c) { if (c.inspeccionId) s[c.inspeccionId] = true; }); });
    return s;
  }

  // ctx = { inspecciones: [{id, instalacionId, tipoAlcance, estado, ...}],
  //         alcancesDe(instalacionId) → alcances de su ficha ([] si no se sabe),
  //         enlazadas: inspeccionesEnlazadas(todas las ofertas) }
  // → [{ clave, instalacionId, nombre, alcance, previsto, estado, etiqueta, inspeccion, candidata }]
  //   · inspeccion: la enlazada (o null). · candidata: inspección de esa instalación y alcance,
  //     sin enlazar a ninguna oferta y creada desde la fecha de la oferta: se propone enlazarla.
  function lineas(o, ctx) {
    var porId = {};
    (ctx.inspecciones || []).forEach(function(i) { porId[i.id] = i; });
    var creadas = o.inspeccionesCreadas || [];
    // Sin fecha de la oferta no se sabe qué inspecciones son posteriores: no se propone ninguna.
    var desde = o.fechaCreacion && o.fechaCreacion.seconds ? o.fechaCreacion.seconds * 1000 : Infinity;
    var out = [];
    instalaciones(o).forEach(function(it) {
      // Alcances de cada instalación: los de la oferta que tiene esa instalación (si no se sabe, todos).
      var suyos = ctx.alcancesDe ? ctx.alcancesDe(it.id) || [] : [];
      var alcs = (o.alcances || []).filter(function(a) { return suyos.indexOf(a) >= 0; });
      if (!alcs.length) alcs = o.alcances || [];
      alcs.forEach(function(a) {
        // inspeccionesCreadas sin instalacionId (anteriores a las ofertas conjuntas) son de la principal.
        var ya = creadas.filter(function(c) { return c.alcance === a && (c.instalacionId || o.instalacionId) === it.id; });
        var ult = ya.length ? ya[ya.length - 1] : null;
        var insp = ult ? porId[ult.inspeccionId] || null : null;
        var estado = !ult ? 'pendiente' : !insp ? (ctx.inspecciones ? 'borrada' : 'asignada') : (ESTADO_LINEA[insp.estado] || 'asignada');
        if (estado === 'completada') estado = estadoFacturacion(insp.seguimientoAdmin) || estado;
        var candidata = null;
        if (!ult) {
          candidata = (ctx.inspecciones || []).filter(function(i) {
            return i.instalacionId === it.id && i.tipoAlcance === a && !(ctx.enlazadas || {})[i.id] && msInspeccion(i) >= desde;
          }).sort(function(x, y) { return msInspeccion(y) - msInspeccion(x); })[0] || null;
        }
        out.push({
          clave: claveLinea(it.id, a), instalacionId: it.id, nombre: it.nombre, alcance: a,
          previsto: (o.previsto || {})[claveLinea(it.id, a)] || '',
          estado: estado, etiqueta: ETIQUETA_LINEA[estado], inspeccionId: ult ? ult.inspeccionId : '',
          inspeccion: insp, candidata: candidata
        });
      });
    });
    return out;
  }

  // «2027-03» → «marzo 2027»
  var MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  function mesTexto(aaaamm) {
    var m = /^(\d{4})-(\d{2})$/.exec(aaaamm || '');
    return m ? MESES[+m[2] - 1] + ' ' + m[1] : '';
  }
  // Mes previsto ya pasado y la línea sin completar.
  function lineaAtrasada(l, hoyAAAAMM) {
    return !!l.previsto && !HECHAS[l.estado] && l.previsto < hoyAAAAMM;
  }
  function lineaHecha(l) { return !!HECHAS[l.estado]; }

  // «Facturado X de Y» de una oferta: líneas facturadas / total.
  function resumenFacturado(ls) {
    return { facturadas: ls.filter(function(l) { return l.estado === 'facturada'; }).length, total: ls.length };
  }

  // ── LÍNEAS DE UNA OFERTA DE PROYECTO ACEPTADA ──
  // Una por proyecto de la oferta. Un proyecto no tiene inspección: su seguimiento (entrega,
  // envío a facturación, factura y cobros, con la misma forma que seguimientoAdmin de una
  // inspección) se guarda en la oferta, en o.seguimientoProyectos['p' + índice].
  //   Pendiente → Entregado (fecha) → Enviada a facturación → Facturada
  function lineasProyecto(o) {
    var sp = o.seguimientoProyectos || {};
    return (o.proyectos || []).map(function(p, i) {
      var clave = 'p' + i, sa = sp[clave] || {};
      var estado = estadoFacturacion(sa) || (sa.entregado ? 'entregado' : 'pendiente');
      return { clave: clave, nombre: p.nombre || ('Proyecto ' + (i + 1)), estado: estado, etiqueta: ETIQUETA_LINEA[estado],
               entregado: sa.entregado || '', sa: sa };
    });
  }
  // Importe con IVA de un proyecto: con uno solo, el total de la oferta; con varios no se sabe
  // (las partidas no van por proyecto) y se escribe a mano.
  function importeProyecto(o) {
    return (o.proyectos || []).length === 1 ? Math.round((o.totalConIVA || 0) * 100) / 100 : null;
  }

  // ── CIERRE: lo que se ofertó frente a lo inspeccionado ──
  // Juegos ofertados: los que se usaron al calcular la tarifa de esa instalación y norma
  // (o.tarifaCalculo; null si la oferta no se calculó con tarifa o el servicio no va por
  // unidades). Si no coinciden y hay tarifas (tarifas.js), el ajuste que saldría con la
  // tarifa ACTUAL (sin IVA): orienta, no cambia nada.
  //   → { ofertados, inspeccionados, importe (con IVA), parcial, ajuste:{sinIva, detalle}|null, variosAlcances }
  function datosCierre(o, instalacionId, alcance, inspeccionados, tarifas) {
    var norma = normaDeAlcance(alcance);
    var tc = norma ? (o.tarifaCalculo || []).filter(function(r) { return r.instalacionId === instalacionId && r.norma === norma.ref; })[0] : null;
    var ofertados = tc && tc.unidades != null ? tc.unidades : null;
    var imp = importeInstalacion(o, instalacionId);
    var ajuste = null;
    if (ofertados !== null && inspeccionados !== ofertados && tarifas && typeof Tarifas !== 'undefined') {
      var sv = Tarifas.servicioDeNorma(tarifas, norma.ref);
      var a = sv && Tarifas.calcular(tarifas, sv, { unidades: ofertados, opcion: tc.opcion });
      var b = sv && Tarifas.calcular(tarifas, sv, { unidades: inspeccionados, opcion: tc.opcion });
      if (a && b) ajuste = { sinIva: Math.round((b.total - a.total) * 100) / 100, detalle: b.detalle };
    }
    return { ofertados: ofertados, inspeccionados: inspeccionados, importe: imp.total, parcial: imp.parcial,
             ajuste: ajuste, variosAlcances: (o.alcances || []).length > 1 };
  }

  return {
    NORMAS: NORMAS,
    normaDeAlcance: normaDeAlcance,
    juegosInspeccion: juegosInspeccion,
    instalaciones: instalaciones,
    refBase: refBase,
    indice: indice,
    deInspeccion: deInspeccion,
    importeInstalacion: importeInstalacion,
    claveLinea: claveLinea,
    inspeccionesEnlazadas: inspeccionesEnlazadas,
    lineas: lineas,
    mesTexto: mesTexto,
    lineaAtrasada: lineaAtrasada,
    lineaHecha: lineaHecha,
    estadoFacturacion: estadoFacturacion,
    resumenFacturado: resumenFacturado,
    datosCierre: datosCierre,
    lineasProyecto: lineasProyecto,
    importeProyecto: importeProyecto
  };
})();
