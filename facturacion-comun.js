// facturacion-comun.js — cierre de una inspección y envío a facturación. Lo usan ofertas.html
// (en la línea de la oferta) y oficina.html (en el expediente), con el mismo aspecto y los
// mismos datos. Necesita utils.js (escHtml, fmtFecha) y, para el ajuste por juegos,
// ofertas-comun.js (Ofertas.datosCierre).
//
// Se guarda en la inspección, en seguimientoAdmin.facturacion (el bloque que oficina ya usa):
//   { enviada: ISO, por: email, porNombre, importe (IVA incl.), nota,
//     juegosOfertados, juegosInspeccionados, ofertaId, ofertaRef }
// Lo escribe dirección (admin/director: reglas → isAdminLike). Oficina lo lee; cuando pone el
// nº de factura, la inspección pasa a «Facturada».
var Facturacion = (function() {

  // Estilos propios: así se ve igual en cualquier página que lo use.
  function estilos() {
    if (document.getElementById('estilosFacturacion')) return;
    var st = document.createElement('style');
    st.id = 'estilosFacturacion';
    st.textContent =
      '.fc-box{margin:8px 0;padding:10px 12px;border:1.5px solid var(--gold,#C8993A);border-radius:10px;background:#FFFCF5;font-size:12px;line-height:1.5}' +
      '.fc-tit{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--muted,#8A8278);margin-bottom:4px}' +
      '.fc-aviso{margin:6px 0;padding:6px 8px;border-radius:8px;background:#FFF3E0;color:#8A4B00}' +
      '.fc-ok{color:var(--green,#27AE60)}' +
      '.fc-nota-campo{color:var(--muted,#8A8278);font-size:11px}' +
      '.fc-fila{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin-top:8px}' +
      '.fc-fila label{display:flex;flex-direction:column;gap:3px;font-size:11px;color:var(--muted,#8A8278);font-weight:700}' +
      '.fc-box input,.fc-box textarea{padding:7px 9px;border:1.5px solid var(--border,#E2DDD5);border-radius:8px;font-family:inherit;font-size:13px;background:#fff}' +
      '.fc-box input{width:130px}' +
      '.fc-box textarea{width:100%;min-height:56px;box-sizing:border-box;margin-top:6px}' +
      '.fc-btn{padding:8px 14px;border:none;border-radius:8px;background:var(--gold,#C8993A);color:#fff;font-family:inherit;font-size:12px;font-weight:700;cursor:pointer}' +
      '.fc-btn-sec{padding:5px 10px;border:1px solid var(--border,#E2DDD5);border-radius:8px;background:#fff;color:var(--muted,#8A8278);font-family:inherit;font-size:11px;cursor:pointer}' +
      '.fc-nota{margin-top:6px;padding:7px 9px;border-left:3px solid var(--gold,#C8993A);background:#fff;white-space:pre-wrap;color:var(--text,#2C2C2C)}';
    document.head.appendChild(st);
  }

  // 1234.5 → «1.234,50»
  function eur(n) {
    if (n === null || n === undefined || n === '' || isNaN(n)) return '—';
    var p = (Math.round(Number(n) * 100) / 100).toFixed(2).split('.');
    return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + p[1];
  }

  // Bloque de juegos ofertados / inspeccionados, con el aviso si no coinciden.
  function htmlJuegos(d) {
    if (d.inspeccionados === null || d.inspeccionados === undefined) return '';
    if (d.ofertados === null || d.ofertados === undefined)
      return '<div>Juegos inspeccionados: <b>' + d.inspeccionados + '</b>' +
        (d.conOferta ? ' <span class="fc-nota-campo">(la oferta no guarda cuántos se ofertaron)</span>' : '') + '</div>';
    if (d.ofertados === d.inspeccionados)
      return '<div class="fc-ok">Juegos: <b>' + d.inspeccionados + '</b> inspeccionados, los mismos que se ofertaron.</div>';
    var dif = d.inspeccionados - d.ofertados;
    return '<div class="fc-aviso">Se ofertaron <b>' + d.ofertados + '</b> juegos y se inspeccionaron <b>' + d.inspeccionados + '</b> (' +
      (dif > 0 ? '+' : '') + dif + ').' +
      (d.ajuste ? ' Con la tarifa actual: <b>' + (d.ajuste.sinIva >= 0 ? '+' : '') + eur(d.ajuste.sinIva) + ' €</b> + IVA (' + escHtml(d.ajuste.detalle) + ').' : '') +
      ' Revisa el importe.</div>';
  }

  /**
   * Formulario de cierre (solo dirección).
   *  pref: prefijo único para los campos (p. ej. el id de la inspección).
   *  d: { ofertados, inspeccionados, importe, parcial, ajuste, variosAlcances, conOferta } (Ofertas.datosCierre
   *     con conOferta:true, o lo que se sepa sin oferta).
   *  alEnviar: código JS del botón (lo pone la página).
   */
  function htmlFormulario(pref, d, alEnviar) {
    estilos();
    return '<div class="fc-box">' +
      '<div class="fc-tit">Cierre · enviar a facturación</div>' +
      htmlJuegos(d) +
      (d.parcial ? '<div class="fc-nota-campo">Oferta conjunta: el importe es el de la línea de esta instalación.</div>' : '') +
      (d.variosAlcances ? '<div class="fc-nota-campo">La oferta incluye varios alcances: si se facturan juntos, ajusta el importe de cada uno.</div>' : '') +
      (d.aviso ? '<div class="fc-nota-campo">' + escHtml(d.aviso) + '</div>' : '') +
      '<div class="fc-fila">' +
        '<label>Importe a facturar (IVA incl.)<input type="number" step="0.01" min="0" id="' + pref + '_fcImporte" value="' + (d.importe != null ? d.importe : '') + '"></label>' +
      '</div>' +
      '<textarea id="' + pref + '_fcNota" placeholder="Nota para facturación (la verá oficina): a quién facturar, si va junto con otra, cambios respecto a la oferta…"></textarea>' +
      '<div class="fc-fila"><button type="button" class="fc-btn" onclick="' + alEnviar + '">Enviar a facturación</button></div>' +
    '</div>';
  }

  // Lee el formulario. → {importe, nota} o {error}
  function leer(pref) {
    var imp = document.getElementById(pref + '_fcImporte'), nota = document.getElementById(pref + '_fcNota');
    var v = imp ? parseFloat(imp.value) : NaN;
    if (isNaN(v) || v < 0) return { error: 'Pon el importe a facturar' };
    return { importe: Math.round(v * 100) / 100, nota: nota ? nota.value.trim() : '' };
  }

  /**
   * Resumen de lo enviado (lo ve todo el mundo; la nota es para oficina).
   *  alDeshacer: código JS del botón «Deshacer envío» (solo si la página lo permite y aún no
   *  hay factura); '' para no mostrarlo.
   */
  function htmlResumen(sa, alDeshacer) {
    estilos();
    sa = sa || {};
    var f = sa.facturacion;
    if (!f) return '';
    var fecha = f.enviada ? fmtFecha(String(f.enviada).slice(0, 10)) : '';
    var juegos = f.juegosInspeccionados != null
      ? ' · Juegos: ' + (f.juegosOfertados != null ? f.juegosOfertados + ' ofertados / ' : '') + f.juegosInspeccionados + ' inspeccionados' : '';
    var fact = sa.nFactura ? '<div class="fc-ok">Facturada: nº <b>' + escHtml(sa.nFactura) + '</b></div>'
      : sa.facturaEn ? '<div class="fc-ok">Incluida en la factura de otro expediente</div>' : '';
    return '<div class="fc-box">' +
      '<div class="fc-tit">Enviada a facturación</div>' +
      '<div>' + escHtml(fecha) + (f.porNombre || f.por ? ' · ' + escHtml(f.porNombre || f.por) : '') +
        ' · Importe: <b>' + eur(f.importe) + ' €</b> IVA incl.' + juegos + '</div>' +
      (f.nota ? '<div class="fc-nota">' + escHtml(f.nota) + '</div>' : '') +
      fact +
      (alDeshacer && !sa.nFactura && !sa.facturaEn ? '<div class="fc-fila"><button type="button" class="fc-btn-sec" onclick="' + alDeshacer + '">Deshacer envío</button></div>' : '') +
    '</div>';
  }

  // Dónde se guarda: un id de inspección (→ inspecciones/{id}.seguimientoAdmin) o, para lo
  // que no es una inspección (proyectos de una oferta), {ref: DocumentReference, base:
  // 'seguimientoProyectos.p0'}: el mismo bloque, en otro sitio.
  function destinoDe(db, destino) {
    return typeof destino === 'string'
      ? { ref: db.collection('inspecciones').doc(destino), base: 'seguimientoAdmin' }
      : destino;
  }

  /**
   * Guarda el envío en la inspección (o en el destino indicado, ver destinoDe). Si el expediente aún no tiene «Oferta Ref» o «Total»,
   * los rellena con los de la oferta (oficina los usa para el cobro).
   *  datos: {importe, nota} (leer) · d: datos del cierre · oferta: {id, nOferta, importe}|null
   *  usuario: {email, nombre} · sa: seguimientoAdmin actual
   * → Promise<{seguimientoAdmin nuevo}>
   */
  function enviar(db, inspId, datos, d, oferta, usuario, sa) {
    sa = sa || {};
    var dst = destinoDe(db, inspId), B = dst.base + '.';
    var f = {
      enviada: new Date().toISOString(), por: usuario.email || '', porNombre: usuario.nombre || '',
      importe: datos.importe, nota: datos.nota || '',
      juegosOfertados: d && d.ofertados != null ? d.ofertados : null,
      juegosInspeccionados: d && d.inspeccionados != null ? d.inspeccionados : null,
      ofertaId: oferta ? oferta.id : '', ofertaRef: oferta ? oferta.nOferta || '' : ''
    };
    var upd = {};
    upd[B + 'facturacion'] = f;
    var nuevo = Object.assign({}, sa, { facturacion: f });
    if (oferta && !sa.ofertaRef && oferta.nOferta) { upd[B + 'ofertaRef'] = oferta.nOferta; nuevo.ofertaRef = oferta.nOferta; }
    if (oferta && (sa.ofertaTotal == null || sa.ofertaTotal === '') && oferta.importe != null) {
      upd[B + 'ofertaTotal'] = oferta.importe; nuevo.ofertaTotal = oferta.importe;
    }
    return dst.ref.update(upd).then(function() { return nuevo; });
  }

  // Quita el envío (error al enviar). Solo mientras no haya factura.
  function deshacer(db, inspId, sa) {
    var nuevo = Object.assign({}, sa || {});
    delete nuevo.facturacion;
    var dst = destinoDe(db, inspId), upd = {};
    upd[dst.base + '.facturacion'] = firebase.firestore.FieldValue.delete();
    return dst.ref.update(upd).then(function() { return nuevo; });
  }

  return { eur: eur, htmlFormulario: htmlFormulario, leer: leer, htmlResumen: htmlResumen, enviar: enviar, deshacer: deshacer };
})();
