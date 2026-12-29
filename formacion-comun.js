// formacion-comun.js — formación continua de inspectores (PFO.01). La usan inspectores.html
// (panel) y calendario.html (vencimientos). Sin Firestore ni pantalla: recibe los datos leídos.
//
// PFO.01 Rev.3, tabla 5.1, por procedimiento:
//   D: 1 inspección cada 2 años. Sin ninguna en 24 meses → repetir la formación inicial (5.3).
//   C: 1 evaluación al año (FFO.06 evaluación de control o FFO.05 formación conjunta), 12 meses
//      desde la anterior.
// Las inspecciones salen de las revisiones de cada expediente (revisionesInspeccion, utils.js);
// lo anterior a la app y las evaluaciones van en la colección `formaciones`.
var Formacion = (function() {

  var PROCS = [
    { id: 'PAA', pai: 'PAI.10', nombre: 'Parques de aventura' },
    { id: 'SAE', pai: 'PAI.11', nombre: 'Estructuras artificiales de escalada' },
    { id: 'FER', pai: 'PAI.24', nombre: 'Vías ferratas' }
  ];
  // Meses: aviso y límite para la inspección (D) y la evaluación (C).
  var LIMITES = { dAviso: 18, dLimite: 24, cAviso: 10, cLimite: 12 };

  function hoyISO() { return new Date().toISOString().slice(0, 10); }
  function mesesEntre(desde, hasta) {
    if (!desde) return null;
    return (new Date((hasta || hoyISO()) + 'T12:00:00') - new Date(desde + 'T12:00:00')) / (1000 * 60 * 60 * 24 * 30.4375);
  }
  function sumaMeses(iso, meses) {
    var d = new Date(iso + 'T12:00:00');
    d.setMonth(d.getMonth() + meses);
    return d.toISOString().slice(0, 10);
  }

  // Cada persona cuenta una vez por expediente (con la fecha de su última revisión que cuenta).
  // → [{email, alc, fecha, id, nReg}]
  function participaciones(inspecciones) {
    var map = {};
    (inspecciones || []).forEach(function(i) {
      revisionesInspeccion(i).forEach(function(r) {
        if (!r.cuenta) return;
        [r.inspectorEmail, r.inspector2Email].forEach(function(e) {
          if (!e) return;
          var k = e + '|' + i.tipoAlcance + '|' + i.id;
          if (!map[k] || r.fecha > map[k].fecha) map[k] = { email: e, alc: i.tipoAlcance, fecha: r.fecha, id: i.id, nReg: i.nRegistro };
        });
      });
    });
    return Object.keys(map).map(function(k) { return map[k]; });
  }

  function activas(formaciones) { return (formaciones || []).filter(function(f) { return !f.anulado; }); }

  // Procedimientos que se le siguen a una persona: los que puede firmar, o en los que ya tiene
  // inspecciones o registros de formación.
  function procsDePersona(email, usuario, parts, forms) {
    return PROCS.filter(function(p) {
      return ((usuario || {}).puedeFirmar || []).indexOf(p.id) >= 0 ||
        parts.some(function(x) { return x.email === email && x.alc === p.id; }) ||
        forms.some(function(f) { return f.evaluadoEmail === email && f.procedimiento === p.id; });
    });
  }

  // Situación de una persona en un procedimiento.
  // → { insps (fechas ordenadas), en24, ultInsp, ultEval, mI, mE (meses desde cada una),
  //     avisoInsp, venceInsp, avisoEval, venceEval (AAAA-MM-DD o null) }
  function situacion(email, procId, parts, forms, hoy) {
    var insps = parts.filter(function(x) { return x.email === email && x.alc === procId; }).map(function(x) { return x.fecha; });
    forms.forEach(function(f) { if (f.evaluadoEmail === email && f.procedimiento === procId && f.tipo === 'INSP') insps.push(f.fecha); });
    insps = insps.filter(Boolean).sort();
    var ultInsp = insps.length ? insps[insps.length - 1] : '';
    var en24 = insps.filter(function(f) { var m = mesesEntre(f, hoy); return m !== null && m < LIMITES.dLimite; }).length;
    var evals = forms.filter(function(f) {
      return f.evaluadoEmail === email && f.procedimiento === procId && (f.tipo === 'B' || f.tipo === 'C') && f.resultado === 'favorable';
    }).map(function(f) { return f.fecha; }).filter(Boolean).sort();
    var ultEval = evals.length ? evals[evals.length - 1] : '';
    return {
      insps: insps, en24: en24, ultInsp: ultInsp, ultEval: ultEval,
      mI: mesesEntre(ultInsp, hoy), mE: mesesEntre(ultEval, hoy),
      avisoInsp: ultInsp ? sumaMeses(ultInsp, LIMITES.dAviso) : null,
      venceInsp: ultInsp ? sumaMeses(ultInsp, LIMITES.dLimite) : null,
      avisoEval: ultEval ? sumaMeses(ultEval, LIMITES.cAviso) : null,
      venceEval: ultEval ? sumaMeses(ultEval, LIMITES.cLimite) : null
    };
  }

  // Fechas límite de todas las personas indicadas (para el calendario).
  // ctx = { usuarios: {email → datos}, emails: [...], inspecciones, formaciones, hoy }
  // → [{ email, nombre, proc, tipo: 'inspeccion'|'evaluacion', fecha (límite), aviso (fecha de aviso) }]
  function vencimientos(ctx) {
    var parts = participaciones(ctx.inspecciones), forms = activas(ctx.formaciones), out = [];
    (ctx.emails || []).forEach(function(email) {
      var u = (ctx.usuarios || {})[email] || {};
      procsDePersona(email, u, parts, forms).forEach(function(p) {
        var s = situacion(email, p.id, parts, forms, ctx.hoy);
        var nombre = u.nombre || email;
        if (s.venceInsp) out.push({ email: email, nombre: nombre, proc: p.id, tipo: 'inspeccion', fecha: s.venceInsp, aviso: s.avisoInsp });
        if (s.venceEval) out.push({ email: email, nombre: nombre, proc: p.id, tipo: 'evaluacion', fecha: s.venceEval, aviso: s.avisoEval });
      });
    });
    return out;
  }

  return {
    PROCS: PROCS, LIMITES: LIMITES,
    mesesEntre: mesesEntre,
    participaciones: participaciones,
    activas: activas,
    procsDePersona: procsDePersona,
    situacion: situacion,
    vencimientos: vencimientos
  };
})();
