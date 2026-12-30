// fsg-pdf.js — PDF del registro de confirmación metrológica de un equipo (FSG.07-2 en ARP).
// Reproduce la estructura del formato vigente (Rev. 0, 31/01/2025): (1) fecha de registro,
// (2) identificación, (3) confirmación metrológica, (4) instrucciones de operación y
// conservación, (5) estado de operación, (6) realizó / aprobó.
// Los textos del formato (código, título, revisión, vigencia) y la empresa llegan en `opts`
// (config/equipos.formatoConfirmacion y config/empresa), así otra entidad usa los suyos.
// Cambiar la ESTRUCTURA de este PDF es cambiar el formato: sería una revisión nueva.
var FsgPDF = (function() {

  var DEF_FORMATO = { codigo: 'FSG.07-2', titulo: 'Formato para asegurar la integridad de los equipos',
                      revision: '0', vigencia: '31/01/2025' };
  var ESTADOS_OP = [['en_operacion', 'En operación'], ['fuera_especificacion', 'Fuera de especificación'],
                    ['en_observacion', 'En observación'], ['danado_retirado', 'Dañado/Retirado']];

  function dmy(iso) { return iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('/') : (iso || ''); }

  // r = registro (equipos/{id}/calibraciones/{calId}, formato nuevo); opts = { formato, empresa, logoB64 }
  function generar(jsPDF, r, opts) {
    opts = opts || {};
    var F = Object.assign({}, DEF_FORMATO, opts.formato || {});
    var empresa = (opts.empresa || '').toUpperCase();
    var doc = new jsPDF({ unit: 'mm', format: 'a4' });
    var X0 = 14, W = 182, y = 12;
    doc.setLineWidth(0.25); doc.setDrawColor(0);

    // Helvetica estándar de jsPDF no tiene ≤ ≥ − …: sin esto salen caracteres basura.
    function limpia(s) { return String(s == null ? '' : s).replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/−/g, '-').replace(/…/g, '...'); }
    function txt(s, x, yy, o) { doc.text(limpia(s), x, yy, o || {}); }
    function lineas(s, w) { return doc.splitTextToSize(limpia(s), w); }
    function fuente(t, sz) { doc.setFont('helvetica', t || 'normal'); doc.setFontSize(sz || 8); }
    function salto(h) { if (y + h > 280) { doc.addPage(); y = 14; } }

    // ── Cabecera del documento controlado ──
    var hC = 24;
    doc.rect(X0 + 15, y, 38, hC); doc.rect(X0 + 53, y, 92, hC); doc.rect(X0 + 145, y, 37, hC);
    if (opts.logoB64) { try { doc.addImage('data:image/jpeg;base64,' + opts.logoB64, 'JPEG', X0 + 22, y + 4, 24, 24 * 30 / 43); } catch (e) {} }
    fuente('bold', 10);
    var tit = lineas(F.codigo + ' ' + F.titulo, 86);
    tit.forEach(function(l, i) { txt(l, X0 + 99, y + 7 + i * 4.5, { align: 'center' }); });
    fuente('bold', 8); doc.setTextColor(176, 140, 60);
    txt(empresa, X0 + 99, y + 9 + tit.length * 4.5, { align: 'center' }); doc.setTextColor(0);
    fuente('bold', 8);
    txt('Identificación:', X0 + 147, y + 4); fuente('normal', 8); txt(F.codigo, X0 + 147, y + 7.5);
    doc.line(X0 + 145, y + 9, X0 + 182, y + 9);
    fuente('bold', 8); txt('Revisión: ' + F.revision, X0 + 147, y + 13.5);
    doc.line(X0 + 145, y + 16, X0 + 182, y + 16);
    txt('Inicio de vigencia:', X0 + 147, y + 19.5); txt(F.vigencia, X0 + 147, y + 23);
    y += hC + 8;

    var yTabla = y;
    // Barra de título
    doc.setFillColor(198, 224, 180); doc.rect(X0, y, W, 7, 'FD');
    fuente('bold', 10); txt(F.codigo + ' ' + F.titulo, X0 + W / 2, y + 5, { align: 'center' }); y += 7;
    // (1) Fecha de registro
    doc.rect(X0, y, W, 10); doc.line(X0 + 118, y, X0 + 118, y + 10); doc.line(X0 + 155, y, X0 + 155, y + 10);
    fuente('bold', 8); txt('(1) Fecha de registro:', X0 + 120, y + 5); fuente('bold', 9); txt(dmy(r.fechaRegistro), X0 + 157, y + 5); y += 10;

    function barra(t) {
      salto(6); doc.rect(X0, y, W, 6); fuente('bold', 8.5); txt(t, X0 + W / 2, y + 4.2, { align: 'center' }); y += 6;
    }
    // (2) Identificación
    barra('(2) IDENTIFICACIÓN DEL EQUIPO (INCLUYE SOFTWARE)');
    var id = r.identificacion || {};
    var izq = [['Descripción', id.descripcion], ['Marca', id.marca], ['Modelo', id.modelo]];
    var der = [['No. Serie', id.nSerie], ['Identificación interna', id.codigo], ['Ubicación del equipo', id.ubicacion]];
    doc.rect(X0, y, W, 17); doc.line(X0 + 92, y, X0 + 92, y + 17);
    for (var i = 0; i < 3; i++) {
      fuente('bold', 7.5); txt(izq[i][0] + ': ' + (izq[i][1] || ''), X0 + 2, y + 4.5 + i * 5.2);
      txt(der[i][0] + ': ' + (der[i][1] || ''), X0 + 94, y + 4.5 + i * 5.2);
    }
    y += 17;

    // (3) Confirmación metrológica
    barra('(3) CONFIRMACIÓN METROLÓGICA');
    var C = [X0, X0 + 50, X0 + 82, X0 + 116, X0 + 152, X0 + W]; // columnas
    function fila(celdas, opt) {
      opt = opt || {};
      fuente(opt.bold ? 'bold' : 'normal', opt.sz || 7.5);
      var ls = celdas.map(function(c, k) { return lineas(c, C[k + 1] - C[k] - 3); });
      var h = Math.max(opt.min || 7, Math.max.apply(null, ls.map(function(l) { return l.length; })) * 3.3 + 3);
      salto(h);
      ls.forEach(function(l, k) {
        doc.rect(C[k], y, C[k + 1] - C[k], h);
        var centrado = k > 0;
        fuente(opt.bold || (k > 0 && !opt.normal) ? 'bold' : 'normal', opt.sz || 7.5);
        l.forEach(function(t, j) { txt(t, centrado ? (C[k] + C[k + 1]) / 2 : C[k] + 1.5, y + 4 + j * 3.3, centrado ? { align: 'center' } : {}); });
      });
      y += h;
    }
    var verif = r.camino === 'verificacion_interna' || r.camino === 'calibre_patron_fijo';
    var vc = verif ? 'VERIFICADA' : 'CALIBRADA';
    var dict = r.dictamen === 'FAVORABLE' ? 'FAVORABLE' : r.dictamen === 'NO_FAVORABLE' ? 'NO FAVORABLE' : 'PENDIENTE';
    fila(['Especificaciones de operación', 'Equipo', 'Verificada/calibrada', 'Dictamen u observación', 'Validez'], { bold: true });
    fila(['Intervalo de medida del equipo:', r.intervaloMedida || '', vc, dict, dict]);
    fila(['Especificaciones de medición', 'Requisito', 'Verificada/calibrada', 'Dictamen u observación', 'Validez'], { bold: true });
    // En una verificación interna la trazabilidad la da el patrón: se identifica aquí.
    var pat = r.patron && r.patron.codigo ? '\ncon patrón ' + r.patron.codigo + (r.patron.certificado ? ' (cert. ' + r.patron.certificado + ')' : '') +
      (r.patron.fechaProxima ? ', calibrado hasta ' + r.patron.fechaProxima : '') : '';
    fila([verif ? 'Intervalo verificado' : 'Intervalo de calibración', r.intervaloCalibrado || '', vc + pat, dict, dict]);
    // Una fila por comprobación del criterio: requisito, valores medidos y resultado.
    (r.resultados || []).forEach(function(x) {
      var req = (r.reglaDecision === 'limites_separados' ? '|C| y U ' : '|C| + U ') + (x.estricto ? '< ' : '≤ ') +
                Equipos.fmt(x.limite) + ' ' + (x.unidad || '') + (x.objetivo != null ? ' (ensayo a ' + Equipos.fmt(x.objetivo) + ' ' + x.unidad + ')' : '');
      var med = 'C = ' + Equipos.fmt(x.c) + ' ' + (x.unidad || '') + '\nU = ' + Equipos.fmt(x.u) + ' ' + (x.unidad || '');
      var obs = r.reglaDecision === 'limites_separados' ? '' : '|C| + U = ' + Equipos.fmt(Math.abs(x.c) + x.u) + ' ' + (x.unidad || '');
      fila(['Corrección e incertidumbre máximas — ' + x.texto, req, med, obs, x.pasa === true ? 'FAVORABLE' : x.pasa === false ? 'NO FAVORABLE' : '—']);
    });
    // Conclusión
    var concl = 'Conclusión de la confirmación del equipo:   ' + dict;
    var detalle = r.conclusion || '';
    fuente('bold', 8); var lc = lineas(detalle, W - 4);
    var hc = 7 + lc.length * 3.4; salto(hc);
    doc.rect(X0, y, W, hc); txt(concl, X0 + 2, y + 4.5);
    fuente('normal', 7.5); lc.forEach(function(t, j) { txt(t, X0 + 2, y + 8.5 + j * 3.4); });
    y += hc;

    // (4) Instrucciones de operación y conservación
    barra('(4) INSTRUCCIONES DE OPERACIÓN Y CONSERVACIÓN');
    var ins = r.instrucciones || {};
    var filas4 = [['Operación', null], ['Condiciones de almacenaje requeridas', ins.almacenaje], ['Mantenimiento requerido (si aplica)', ins.mantenimiento],
                  ['Histórico de fallas y reparaciones', ins.historico], ['   Ajustes', ins.ajustes], ['   Fallas', ins.fallas],
                  ['   Reparaciones', ins.reparaciones], ['…Otros', ins.otros]];
    var h4 = filas4.length * 5 + 2; salto(h4);
    doc.rect(X0, y, W, h4); fuente('normal', 7.5);
    filas4.forEach(function(f, j) { txt(f[0] + (f[1] == null ? '' : ': ' + (f[1] || 'NA')), X0 + 2, y + 4.5 + j * 5); });
    y += h4;

    // (5) Estado de operación
    salto(9);
    var E = [X0, X0 + 40, X0 + 64, X0 + 92, X0 + 116, X0 + 140, X0 + W];
    fuente('bold', 7.5); doc.rect(E[0], y, E[1] - E[0], 9); txt('(5) Estado de operación:', E[0] + 2, y + 5.5);
    ESTADOS_OP.forEach(function(e, k) {
      if (r.estadoOperacion === e[0]) { doc.setFillColor(160, 160, 160); doc.rect(E[k + 1], y, E[k + 2] - E[k + 1], 9, 'FD'); }
      else doc.rect(E[k + 1], y, E[k + 2] - E[k + 1], 9);
      fuente('normal', 7); lineas(e[1], E[k + 2] - E[k + 1] - 3).forEach(function(t, j) { txt(t, E[k + 1] + 1.5, y + 4 + j * 3.2); });
    });
    doc.rect(E[5], y, E[6] - E[5], 9); fuente('normal', 7); txt('Otro: ' + (r.otro || ''), E[5] + 1.5, y + 5.5);
    y += 9;

    // (6) Realizó / Aprobó / Fecha
    salto(24);
    doc.rect(X0, y, 72, 24); doc.rect(X0 + 72, y, 72, 24); doc.rect(X0 + 144, y, 38, 24);
    fuente('bolditalic', 8); txt('(6) Realizó:', X0 + 2, y + 4); txt('Aprobó:', X0 + 74, y + 4);
    fuente('normal', 7); txt('Nombre y firma', X0 + 2, y + 8); txt('Nombre y firma', X0 + 74, y + 8);
    fuente('bold', 8); txt(r.realizo || '', X0 + 2, y + 13); txt(r.aprobo || '', X0 + 74, y + 13);
    txt('Fecha:  ' + dmy(r.fechaRegistro), X0 + 146, y + 4);
    y += 24;
    doc.setLineWidth(0.6); doc.rect(X0, yTabla, W, y - yTabla); doc.setLineWidth(0.25);

    // Pie en todas las páginas
    var n = doc.getNumberOfPages();
    for (var p = 1; p <= n; p++) {
      doc.setPage(p); fuente('normal', 7.5);
      txt('Documento controlado, prohibida su reproducción parcial o total sin autorización.', X0, 290);
      txt('Página ' + p + ' de ' + n, X0 + W, 290, { align: 'right' });
    }
    return doc;
  }

  return { generar: generar, DEF_FORMATO: DEF_FORMATO, ESTADOS_OP: ESTADOS_OP };
})();
