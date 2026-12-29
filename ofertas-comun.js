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

  return {
    instalaciones: instalaciones,
    refBase: refBase,
    indice: indice,
    deInspeccion: deInspeccion,
    importeInstalacion: importeInstalacion
  };
})();
