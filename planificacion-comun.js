// planificacion-comun.js — renovaciones de certificados y eventos del calendario.
// Igual que ofertas-comun.js: sin Firestore ni pantalla; recibe los datos ya leídos.
//
// Una renovación es una pareja instalación × alcance a la que le toca la inspección anual
// (caduca su certificado o, si la última salió desfavorable, la fecha en que tocaría). NO se usa
// instalaciones.certificadoHasta: es un solo campo por instalación y, con dos alcances (PAA y
// SAE en la misma), la última inspección pisa la fecha de la otra. Se calcula desde las
// inspecciones, con la misma regla que el certificado (resultado.html): vigencia desde la
// fecha de emisión (o, en las antiguas, la de inspección) más `vigenciaMeses`.
//
// Lo único que se guarda a mano va en la inspección que dio el certificado vigente:
//   seguimientoAdmin.renovacion = { responsable (email), nota, descartada:{motivo,por,porNombre,en}|null,
//                                   actualizado (ISO), por (email) }
// (oficina ya puede escribir seguimientoAdmin). Al completarse la inspección nueva, esa pasa a
// ser la base y la renovación anterior desaparece sola.
var Planificacion = (function() {

  // Configuración por defecto; config/planificacion puede cambiar cualquiera de estos valores.
  var DEF = {
    avisoMeses: 4,          // aparece en «Por renovar» cuando faltan estos meses (o menos)
    vigenciaMeses: 12,      // vigencia del certificado
    rolResponsable: 'oficina', // responsable por defecto: el primer usuario activo con este rol…
    responsable: ''         // …salvo que aquí se indique un email concreto
  };
  function config(cfg) { return Object.assign({}, DEF, cfg || {}); }

  function sumaMeses(iso, meses) {
    var d = new Date(iso + 'T12:00:00');
    d.setMonth(d.getMonth() + meses);
    return d.toISOString().slice(0, 10);
  }

  // Fecha de la que cuenta la vigencia (emisión; si no, visita).
  function fechaBase(insp) { return (insp && (insp.fechaEmision || insp.fechaInspeccion)) || ''; }

  // Próxima inspección periódica (AAAA-MM-DD): la «Fecha próxima inspección» del certificado,
  // mismo día `vigenciaMeses` después. Toca aunque la última saliera desfavorable.
  function proximaInspeccion(insp, cfg) {
    var f = fechaBase(insp);
    return f ? sumaMeses(f, config(cfg).vigenciaMeses) : null;
  }
  // Fin de la vigencia del certificado: solo si la inspección fue FAVORABLE (si no, no hay certificado).
  function venceCertificado(insp, cfg) {
    return insp && insp.resultado === 'FAVORABLE' ? proximaInspeccion(insp, cfg) : null;
  }

  // Ya emitida: completada, o con una revisión nueva abierta sobre una anterior cerrada.
  function emitida(i) { return i.estado === 'completada' || (i.estado === 'en_curso' && (i.historialRevisiones || []).length > 0); }

  function msOferta(o) { return o.fechaCreacion && o.fechaCreacion.seconds ? o.fechaCreacion.seconds * 1000 : 0; }
  function msDia(iso) { return iso ? new Date(iso + 'T00:00:00').getTime() : 0; }

  function responsablePorDefecto(usuarios, cfg) {
    cfg = config(cfg);
    if (cfg.responsable) return cfg.responsable;
    var u = (usuarios || []).filter(function(x) { return x.activo !== false && x.rol === cfg.rolResponsable; })[0];
    return u ? u.email : '';
  }

  var ETIQUETA = {
    pendiente: 'Sin oferta', oferta_borrador: 'Oferta en preparación', oferta_enviada: 'Oferta enviada',
    aceptada: 'Aceptada, sin asignar', programada: 'Inspección asignada', rechazada: 'Oferta rechazada',
    descartada: 'No renueva'
  };

  // ctx = { inspecciones: todas las que se tengan (cualquier estado),
  //         ofertas: [{id, ...}], instalaciones: {id → ficha} (para nombre, código y activo),
  //         usuarios: [{email, nombre, rol, activo}], hoy: 'AAAA-MM-DD', cfg, todas: bool }
  // → [{ clave, instalacionId, nombre, codigo, alcance, vence, caducada, mesesRestantes,
  //      base (inspección del certificado vigente), renov (lo guardado a mano), responsable,
  //      estado, etiqueta, oferta, programada (inspección nueva sin completar) }]
  //   Sin `todas`: solo las que entran en el aviso o ya tienen algo en marcha (oferta,
  //   inspección asignada, nota). Las descartadas salen siempre (la página decide si las muestra).
  function renovaciones(ctx) {
    var cfg = config(ctx.cfg);
    var hoy = ctx.hoy || new Date().toISOString().slice(0, 10);
    var limite = sumaMeses(hoy, cfg.avisoMeses);
    var fichas = ctx.instalaciones || {};
    var porDefecto = responsablePorDefecto(ctx.usuarios, cfg);

    // Última inspección emitida y las no emitidas, por instalación × alcance.
    var grupos = {};
    (ctx.inspecciones || []).forEach(function(i) {
      if (!i.instalacionId) return;
      var k = i.instalacionId + '|' + (i.tipoAlcance || 'PAA');
      var g = grupos[k] || (grupos[k] = { ult: null, abiertas: [] });
      if (emitida(i)) { if (!g.ult || fechaBase(i) > fechaBase(g.ult)) g.ult = i; }
      else g.abiertas.push(i);
    });

    var out = [];
    Object.keys(grupos).forEach(function(k) {
      var g = grupos[k], base = g.ult;
      // La inspección anual toca también si la última salió desfavorable (sin certificado):
      // se marca para que se vea.
      var vence = base ? proximaInspeccion(base, cfg) : null;
      if (!vence) return;
      var instId = base.instalacionId, alc = base.tipoAlcance || 'PAA';
      var ficha = fichas[instId];
      if (ficha && ficha.activo === false) return;
      var desde = msDia(fechaBase(base));

      var prog = g.abiertas.filter(function(i) { return (i.fechaInspeccion || '') >= fechaBase(base); })
        .sort(function(a, b) { return (a.fechaInspeccion || '') < (b.fechaInspeccion || '') ? -1 : 1; })[0] || null;
      // Oferta posterior al certificado vigente que incluye esta instalación y este alcance (la más reciente).
      var of = (ctx.ofertas || []).filter(function(o) {
        return o.tipo !== 'proyecto' && msOferta(o) >= desde && (o.alcances || []).indexOf(alc) >= 0 &&
          Ofertas.instalaciones(o).some(function(x) { return x.id === instId; });
      }).sort(function(a, b) { return msOferta(b) - msOferta(a); })[0] || null;

      var renov = (base.seguimientoAdmin || {}).renovacion || {};
      var estado = renov.descartada ? 'descartada'
        : prog ? 'programada'
        : !of ? 'pendiente'
        : of.estado === 'aceptada' ? 'aceptada'
        : of.estado === 'enviada' ? 'oferta_enviada'
        : of.estado === 'rechazada' ? 'rechazada'
        : 'oferta_borrador';

      var enAviso = vence <= limite;
      if (!ctx.todas && !enAviso && estado === 'pendiente' && !renov.nota) return;

      var meses = (msDia(vence) - msDia(hoy)) / (1000 * 60 * 60 * 24 * 30.4375);
      out.push({
        clave: k, instalacionId: instId,
        nombre: (ficha && ficha.nombre) || base.nombreInstalacion || '',
        codigo: (ficha && ficha.codigo) || base.codigoInstalacion || '',
        alcance: alc, vence: vence, caducada: vence < hoy, enAviso: enAviso,
        desfavorable: base.resultado !== 'FAVORABLE',
        mesesRestantes: Math.round(meses * 10) / 10,
        base: base, renov: renov, responsable: renov.responsable || porDefecto,
        estado: estado, etiqueta: ETIQUETA[estado], oferta: of, programada: prog
      });
    });
    out.sort(function(a, b) { return a.vence < b.vence ? -1 : a.vence > b.vence ? 1 : (a.codigo < b.codigo ? -1 : 1); });
    return out;
  }

  // «caducó hace 2 meses» / «en 3 meses» / «en 12 días»
  function textoPlazo(r, hoy) {
    hoy = hoy || new Date().toISOString().slice(0, 10);
    var dias = Math.round((msDia(r.vence) - msDia(hoy)) / 86400000);
    var abs = Math.abs(dias), txt;
    if (abs < 45) txt = abs + (abs === 1 ? ' día' : ' días');
    else { var m = Math.round(abs / 30.4375); txt = m + (m === 1 ? ' mes' : ' meses'); }
    return dias < 0 ? 'caducó hace ' + txt : dias === 0 ? 'caduca hoy' : 'en ' + txt;
  }

  // Enlace para preparar la oferta de renovación (ofertas.html la deja rellena).
  function urlPrepararOferta(r) {
    return 'ofertas.html?nueva=inspeccion&inst=' + encodeURIComponent(r.instalacionId) + '&alc=' + encodeURIComponent(r.alcance);
  }

  // ── CALENDARIO ──
  // Capas: inspeccion (con fecha), previsto (línea de oferta aceptada con mes previsto y sin
  // inspección asignada: va en el mes, sin día), renovacion (toca la inspección anual),
  // calibracion (próxima calibración de un equipo), formacion (límite PFO.01).
  var CAPAS = [
    { id: 'inspeccion',  nombre: 'Inspecciones' },
    { id: 'previsto',    nombre: 'Previstas sin fecha' },
    { id: 'renovacion',  nombre: 'Renovaciones' },
    { id: 'calibracion', nombre: 'Calibraciones' },
    { id: 'formacion',   nombre: 'Formación' }
  ];
  var ESTADO_INSP = { borrador: 'Asignada', en_curso: 'En curso', completada: 'Hecha' };

  // 'DD/MM/AAAA' (equipos) → 'AAAA-MM-DD'
  function isoDeDMY(s) {
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s || '').trim());
    return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : '';
  }

  // f = { inspecciones, ofertas, instalaciones {id→ficha}, renovaciones (renovaciones()),
  //       equipos [{id, ...}], formacion (Formacion.vencimientos()), hoy }
  // Cada fuente es opcional: la página pasa solo lo que el usuario puede ver.
  // → [{ capa, fecha 'AAAA-MM-DD' | mes 'AAAA-MM' (sin día), titulo, detalle, personas[emails],
  //      estado, enlace, alcance }]
  function eventos(f) {
    var out = [], fichas = f.instalaciones || {};
    (f.inspecciones || []).forEach(function(i) {
      if (!i.fechaInspeccion) return;
      var ficha = fichas[i.instalacionId] || {};
      out.push({
        capa: 'inspeccion', fecha: i.fechaInspeccion, alcance: i.tipoAlcance || '',
        titulo: (i.codigoInstalacion || ficha.codigo || (i.nRegistro || '').split('/')[0] || '') + ' ' + (i.tipoAlcance || ''),
        detalle: [i.nombreInstalacion || ficha.nombre, ficha.municipio || i.localidad].filter(function(x) { return x && x !== '__PENDIENTE__'; }).join(' · '),
        personas: [i.inspectorEmail, i.inspector2Email].filter(Boolean),
        estado: ESTADO_INSP[i.estado] || i.estado || '',
        hecha: i.estado === 'completada',
        enlace: (i.estado === 'completada' ? 'resultado.html?id=' : 'inspeccion.html?id=') + encodeURIComponent(i.id)
      });
    });
    if (f.ofertas) {
      var enlazadas = Ofertas.inspeccionesEnlazadas(f.ofertas);
      f.ofertas.forEach(function(o) {
        if (o.estado !== 'aceptada' || o.tipo === 'proyecto') return;
        Ofertas.lineas(o, { inspecciones: f.inspecciones, enlazadas: enlazadas,
          alcancesDe: function(id) { return (fichas[id] || {}).alcances || []; } }).forEach(function(l) {
          if (l.estado !== 'pendiente' || !l.previsto) return;
          var ficha = fichas[l.instalacionId] || {};
          out.push({
            capa: 'previsto', mes: l.previsto, alcance: l.alcance,
            titulo: (ficha.codigo || '') + ' ' + l.alcance, detalle: (l.nombre || ficha.nombre || '') + ' · oferta ' + (o.nOferta || ''),
            personas: [], estado: 'Sin asignar', enlace: 'ofertas.html?id=' + encodeURIComponent(o.id)
          });
        });
      });
    }
    (f.renovaciones || []).forEach(function(r) {
      if (r.estado === 'descartada' || r.estado === 'programada') return;
      out.push({
        capa: 'renovacion', fecha: r.vence, alcance: r.alcance,
        titulo: r.codigo + ' ' + r.alcance, detalle: r.nombre + ' · ' + (r.desfavorable ? 'toca la inspección anual' : 'caduca el certificado'),
        personas: [], estado: r.etiqueta, enlace: 'oficina.html?vista=renovar'
      });
    });
    (f.equipos || []).forEach(function(e) {
      if (e.activo === false || !e.calibracion) return;
      var fecha = isoDeDMY(e.calibracion.fechaProxima);
      if (!fecha) return;
      out.push({
        capa: 'calibracion', fecha: fecha, titulo: e.id, detalle: 'Calibración · ' + [e.tipo, e.marca, e.modelo].filter(Boolean).join(' '),
        personas: e.asignadoA ? [e.asignadoA] : [], estado: fecha < (f.hoy || '') ? 'Caducada' : 'Vence', enlace: 'admin-equipos.html'
      });
    });
    (f.formacion || []).forEach(function(v) {
      out.push({
        capa: 'formacion', fecha: v.fecha, alcance: v.proc,
        titulo: (v.tipo === 'evaluacion' ? 'Evaluación ' : 'Inspección ') + v.proc,
        detalle: v.nombre + ' · ' + (v.tipo === 'evaluacion' ? 'vence la evaluación anual (PFO.01 C)' : 'límite de 24 meses sin inspeccionar (PFO.01 D)'),
        personas: [v.email], estado: v.fecha < (f.hoy || '') ? 'Vencido' : 'Límite', enlace: 'inspectores.html'
      });
    });
    return out;
  }

  return {
    DEF: DEF,
    config: config,
    sumaMeses: sumaMeses,
    venceCertificado: venceCertificado,
    proximaInspeccion: proximaInspeccion,
    responsablePorDefecto: responsablePorDefecto,
    ETIQUETA: ETIQUETA,
    renovaciones: renovaciones,
    textoPlazo: textoPlazo,
    urlPrepararOferta: urlPrepararOferta,
    CAPAS: CAPAS,
    isoDeDMY: isoDeDMY,
    eventos: eventos
  };
})();
