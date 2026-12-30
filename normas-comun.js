// normas-comun.js — catálogo único de normas y de alcances.
// Igual que los demás *-comun.js: sin Firestore ni pantalla; recibe los datos ya leídos.
//
// Una norma se escribe UNA vez (colección normas/) y en el resto de la app se elige de una
// lista. Así no conviven «Une en 15567», «UNE 15567» y «15567» como si fueran normas
// distintas, y el cotejo (¿sigue vigente esta edición?) se hace una vez para todos los usos:
// tipos de equipo, ofertas, informes. Es también la lista de documentos externos que pide
// ISO/IEC 17020 8.3.
//
// normas/{id}: { codigo: 'UNE-EN 12572-1', edicion: '2017', titulo, alcances: ['SAE'],
//                estado: 'vigente' | 'anulada', sustituidaPor: id | null,
//                archivo, notas, cotejo: { fecha: 'YYYY-MM-DD', por, porNombre } | null, version }
//   id = Normas.idDe(codigo, edicion). Una edición nueva es una norma nueva; la antigua se
//   marca anulada con sustituidaPor, y todo lo que la cite avisa.
// alcances/{CODIGO}: { codigo: 'SAE', nombre, sinonimos: ['rocódromo', ...], modulo: true|false, orden }
var Normas = (function() {
  var ESTADOS = { vigente: 'Vigente', anulada: 'Anulada' };
  var DEF = { avisoCotejoMeses: 12 };

  // Sin tildes, en minúsculas y con espacios simples: para comparar lo que teclea cada uno.
  function plano(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  }

  // Clave de identidad de una norma, independiente de cómo se escriba el prefijo:
  // «UNE-EN 15567-1», «Une en 15567-1», «EN 15567-1» y «15567-1» → «15567-1».
  // «UNE-EN ISO 23659» → «23659». «UNE 172001» → «172001».
  function clave(codigo) {
    return plano(codigo).replace(/^[^0-9]+/, '')          // prefijo: UNE, UNE-EN, EN ISO/IEC…
      .replace(/\s+(in|informe|norma)$/, '')               // coletillas de portada
      .replace(/\s*-\s*/g, '-').replace(/[\s_]+/g, '-');
  }

  function idDe(codigo, edicion) {
    var c = plano(codigo).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
    var e = plano(edicion).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
    return c + (e ? '_' + e : '');
  }

  // Referencia para escribir en documentos: «UNE-EN 12572-1:2017».
  function ref(n) {
    if (!n) return '';
    return (n.codigo || '') + (n.edicion ? ':' + n.edicion : '');
  }

  function porId(lista) {
    var m = {}; (lista || []).forEach(function(n) { m[n.id] = n; }); return m;
  }

  // Otra norma con la misma clave y la misma edición (= la misma norma escrita de otra forma).
  function duplicada(lista, codigo, edicion, excepto) {
    var k = clave(codigo), e = plano(edicion);
    return (lista || []).filter(function(n) {
      return n.id !== excepto && clave(n.codigo) === k && plano(n.edicion) === e;
    })[0] || null;
  }

  // Ediciones de la misma norma (misma clave), la más reciente primero.
  function ediciones(lista, codigo) {
    var k = clave(codigo);
    return (lista || []).filter(function(n) { return clave(n.codigo) === k; })
      .sort(function(a, b) { return String(b.edicion || '') < String(a.edicion || '') ? -1 : 1; });
  }

  // Búsqueda por código (en cualquier forma) o por palabras del título.
  function buscar(lista, texto) {
    var t = plano(texto); if (!t) return (lista || []).slice();
    var k = clave(texto);
    return (lista || []).filter(function(n) {
      if (k && clave(n.codigo).indexOf(k) === 0) return true;
      var h = plano((n.codigo || '') + ' ' + (n.titulo || '') + ' ' + (n.alcances || []).join(' '));
      return t.split(' ').every(function(w) { return h.indexOf(w) !== -1; });
    });
  }

  // Alcance a partir de lo que se escriba: código, nombre o sinónimo («rocódromo» → SAE).
  function alcanceDe(alcances, texto) {
    var t = plano(texto); if (!t) return null;
    return (alcances || []).filter(function(a) {
      return plano(a.codigo) === t || plano(a.nombre) === t ||
        (a.sinonimos || []).some(function(s) { return plano(s) === t; });
    })[0] || null;
  }

  function mesesEntre(isoA, isoB) {
    var a = new Date(isoA + 'T00:00:00'), b = new Date(isoB + 'T00:00:00');
    return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()) - (b.getDate() < a.getDate() ? 1 : 0);
  }

  // ¿Hay que volver a cotejarla? Nunca cotejada, cotejo viejo, o anulada (hay que pasar a la nueva).
  function cotejoPendiente(n, hoyISO, cfg) {
    if (!n) return true;
    if (n.estado === 'anulada') return true;
    var meses = Object.assign({}, DEF, cfg || {}).avisoCotejoMeses;
    return !(n.cotejo && n.cotejo.fecha) || mesesEntre(n.cotejo.fecha, hoyISO) >= meses;
  }

  // Avisos de una norma para listas y formularios.
  function avisos(n, hoyISO, cfg, mapa) {
    var a = [];
    if (!n) return ['Norma no encontrada en el catálogo'];
    if (n.estado === 'anulada') {
      var s = n.sustituidaPor && mapa && mapa[n.sustituidaPor];
      a.push('Anulada' + (s ? ', sustituida por ' + ref(s) : n.sustituidaPor ? ', sustituida por ' + n.sustituidaPor : ''));
    } else if (!(n.cotejo && n.cotejo.fecha)) a.push('Nunca cotejada');
    else if (cotejoPendiente(n, hoyISO, cfg)) a.push('Cotejo de hace más de ' + Object.assign({}, DEF, cfg || {}).avisoCotejoMeses + ' meses');
    return a;
  }

  // Opciones de un <select>: vigentes primero, agrupadas por alcance. sel = id seleccionado.
  // Una anulada solo aparece si es la que ya estaba elegida (para no perder el dato).
  function opcionesHtml(lista, sel, esc) {
    esc = esc || function(s) { return String(s); };
    var vis = (lista || []).filter(function(n) { return n.estado !== 'anulada' || n.id === sel; })
      .slice().sort(function(a, b) {
        var ka = ((a.alcances || [])[0] || 'zzz') + ' ' + a.codigo, kb = ((b.alcances || [])[0] || 'zzz') + ' ' + b.codigo;
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
    var grupos = {}, orden = [];
    vis.forEach(function(n) { var g = (n.alcances || [])[0] || 'General'; if (!grupos[g]) { grupos[g] = []; orden.push(g); } grupos[g].push(n); });
    return '<option value="">— Elige norma —</option>' + orden.map(function(g) {
      return '<optgroup label="' + esc(g) + '">' + grupos[g].map(function(n) {
        return '<option value="' + esc(n.id) + '"' + (n.id === sel ? ' selected' : '') + '>' + esc(ref(n)) +
          (n.estado === 'anulada' ? ' (ANULADA)' : '') + ' — ' + esc((n.titulo || '').slice(0, 60)) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
  }

  // Campos que cuentan como cambio (para el historial).
  var CAMPOS = ['codigo', 'edicion', 'titulo', 'alcances', 'estado', 'sustituidaPor', 'archivo', 'notas'];
  function vacio(v) { return v == null || v === '' || (Array.isArray(v) && !v.length); }
  function cambios(antes, despues) {
    antes = antes || {};
    return CAMPOS.filter(function(k) {
      var a = antes[k], b = despues[k];
      if (vacio(a) && vacio(b)) return false;
      return JSON.stringify(a) !== JSON.stringify(b);
    });
  }

  return {
    ESTADOS: ESTADOS, DEF: DEF, CAMPOS: CAMPOS,
    plano: plano, clave: clave, idDe: idDe, ref: ref, porId: porId, duplicada: duplicada, ediciones: ediciones,
    buscar: buscar, alcanceDe: alcanceDe, mesesEntre: mesesEntre, cotejoPendiente: cotejoPendiente,
    avisos: avisos, opcionesHtml: opcionesHtml, cambios: cambios
  };
})();
