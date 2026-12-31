// ── ARP Inspecciones — utilidades compartidas ──
// Cargar después de los scripts de Firebase y antes del script inline de cada página.

/**
 * Escapa caracteres HTML especiales. Versión canónica con String() cast.
 */
function escHtml(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/**
 * Iniciales de un nombre (hasta 2 letras, mayúsculas) para avatares/badges.
 * fallback: qué devolver si no hay nombre — por defecto '?'.
 */
function computeIniciales(nombre, fallback) {
  fallback = fallback || '?';
  if (!nombre) return fallback;
  var p = String(nombre).trim().split(/\s+/).filter(Boolean);
  if (!p.length) return fallback;
  var ini = ((p[0][0]||'') + (p[1]&&p[1][0]||'')).toUpperCase();
  return ini || nombre.slice(0,2).toUpperCase() || fallback;
}

/**
 * Muestra un toast de notificación breve (2,5 s).
 * Requiere <div id="toast"> en el DOM con clase CSS .show para visibilidad.
 */
function showToast(msg, ms) {
  var t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(function() { t.classList.remove('show'); }, ms || 2500);
}

/**
 * Copia un texto al portapapeles y avisa con un toast. Si el navegador no deja (página sin
 * https o permiso denegado), enseña el texto para copiarlo a mano.
 */
function copiarTexto(texto, aviso) {
  var ok = function() { showToast(aviso || 'Copiado'); };
  var aMano = function() { window.prompt('Cópialo desde aquí:', texto); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(ok, aMano);
  else aMano();
}

/**
 * Convierte fecha ISO YYYY-MM-DD a DD/MM/YYYY.
 * Devuelve la cadena original si no coincide el patrón.
 */
function fmtFecha(str) {
  if (!str) return '';
  var m = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return m[3] + '/' + m[2] + '/' + m[1];
  return str;
}

/**
 * Importe en formato español, fuente única de la app: 19200 → «19.200,00», 1200 → «1.200,00».
 * Separa los miles también con 4 cifras (toLocaleString('es-ES') no lo hace y daba «1200,00»
 * en unos sitios y «19.200,00» en otros). Vacío o no numérico → «0,00».
 * fmtEur añade « €».
 */
function fmtImporte(n) {
  var x = Math.round((parseFloat(n) || 0) * 100) / 100;
  var p = Math.abs(x).toFixed(2).split('.');
  return (x < 0 ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + p[1];
}
function fmtEur(n) { return fmtImporte(n) + ' €'; }

/**
 * Convierte una cadena a slug: minúsculas, sin acentos, espacios → guión bajo.
 */
function slugify(s) {
  return String(s || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Inicializa autenticación Firebase en páginas secundarias (todas excepto index.html).
 * Verifica activo + rol en Firestore, gestiona fallback offline, y llama onReady.
 *
 * @param {object} opts
 *   roles        {string[]|null}          Roles permitidos. null = cualquier usuario activo.
 *   onReady      {function(user, ud)}     user = Firebase Auth obj, ud = datos Firestore.
 *   onDenied     {'redirect'|'message'|function}  Qué hacer si acceso denegado. Default: 'redirect'.
 *   offline      {boolean}                Habilitar fallback localStorage. Default: false.
 *   offlineTimeout {number}              ms antes de usar el fallback. Default: 3000.
 */
function initAuth(opts) {
  var roles          = opts.roles || null;
  var onReady        = opts.onReady;
  var onDenied       = opts.onDenied || 'redirect';
  var offline        = opts.offline === true;
  var timeout        = opts.offlineTimeout || 3000;
  var done           = false;

  function deny() {
    if (typeof onDenied === 'function') {
      onDenied();
    } else if (onDenied === 'message') {
      var el = document.getElementById('content');
      if (el) el.innerHTML = '<p style="text-align:center;color:var(--muted);padding:40px 20px">Acceso restringido.</p>';
    } else {
      location.href = 'index.html';
    }
  }

  function proceed(user, ud) {
    if (done) return;
    done = true;
    if (!ud || !ud.activo) { deny(); return; }
    if (roles && roles.indexOf(ud.rol) === -1) { deny(); return; }
    try { localStorage.setItem('arpUser_' + user.email, JSON.stringify(ud)); } catch(e) {}
    onReady(user, ud);
  }

  if (offline) {
    setTimeout(function() {
      if (done) return;
      var keys = Object.keys(localStorage).filter(function(k) { return k.startsWith('arpUser_'); });
      if (keys.length) {
        var email = keys[0].replace('arpUser_', '');
        try {
          var ud = JSON.parse(localStorage.getItem(keys[0]) || '{}');
          proceed({ email: email, photoURL: '', displayName: ud.nombre || email }, ud);
        } catch(e) { location.href = 'index.html'; }
      } else {
        location.href = 'index.html';
      }
    }, timeout);
  }

  auth.onAuthStateChanged(function(user) {
    if (!user) { location.href = 'index.html'; return; }
    db.collection('usuarios').doc(user.email).get().then(function(snap) {
      if (!snap.exists) { deny(); return; }
      proceed(user, snap.data());
    }).catch(function(e) {
      if (offline) {
        var saved = localStorage.getItem('arpUser_' + user.email);
        if (saved) {
          try { proceed(user, JSON.parse(saved)); return; } catch(e2) {}
        }
      }
      location.href = 'index.html';
    });
  });
}

/**
 * Carga usuarios activos con capacidad de inspección (excluye roles 'oficina'/'contabilidad').
 * Requiere que `db` (Firestore) esté disponible como global.
 * @param {function(Array)} onSuccess - Recibe [{email, nombre, rol, ...}]
 * @param {function(Error)} [onError]  - Callback opcional de error
 */
function cargarInspectores(onSuccess, onError) {
  db.collection('usuarios').get().then(function(snap) {
    var lista = [];
    snap.forEach(function(d) {
      var u = d.data();
      if (u.activo && u.rol !== 'oficina' && u.rol !== 'contabilidad') lista.push(Object.assign({ email: d.id }, u));
    });
    onSuccess(lista);
  }).catch(function(e) {
    if (onError) onError(e);
  });
}

/**
 * sesiones de una inspección como array ordenado [{fecha, horaInicio, horaFin}].
 * Admite el formato antiguo (array) y el nuevo (mapa {fecha:{horaInicio,horaFin}}).
 * Misma lógica que la copia local de inspeccion.html (que la sobrescribe con idéntico efecto).
 */
function sesionesArrayFrom(sesiones) {
  if (!sesiones) return [];
  if (Array.isArray(sesiones)) return sesiones;
  return Object.keys(sesiones).map(function(f) { return Object.assign({ fecha: f }, sesiones[f]); })
    .sort(function(a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0; });
}

/** Fecha de hoy en hora local, AAAA-MM-DD (toISOString da la de UTC: de 00:00 a 01:00/02:00
 *  en España devolvía el día anterior). */
function hoyLocalISO(d) {
  d = d || new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

/* ── FECHAS: fuente única para vigencias, calibraciones, formación y renovaciones ──────────
 * Trabajan con días 'AAAA-MM-DD' sin horas, así que no les afecta la zona horaria.
 * Antes cada módulo tenía su copia: unas sumaban meses pasándose de mes a final de mes
 * (31/08 + 6 meses daba 02/03), otras contaban meses de 30,4 días, y la vigencia del
 * certificado se guardaba con un día menos que la que imprime el PDF. */

/** 'AAAA-MM-DD' + n meses. Si ese día no existe en el mes de llegada, el último del mes:
 *  31/08 + 6 → 28/02 (29 en bisiesto); 29/02/2028 + 12 → 28/02/2029. Vacío si la fecha no vale. */
function isoMasMeses(iso, meses) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return '';
  var total = (+m[1]) * 12 + (+m[2] - 1) + (parseInt(meses, 10) || 0);
  var y = Math.floor(total / 12), mes = total - y * 12;            // mes 0..11
  var dia = Math.min(+m[3], new Date(y, mes + 1, 0).getDate());     // último día de ese mes
  return y + '-' + String(mes + 1).padStart(2, '0') + '-' + String(dia).padStart(2, '0');
}

/** 'AAAA-MM-DD' + n años: la vigencia anual (emitido el 15/03/2027 → vale hasta el 15/03/2028). */
function isoMasAnios(iso, anios) { return isoMasMeses(iso, 12 * (parseInt(anios, 10) || 0)); }

/** Meses completos de isoA a isoB, con la misma regla que isoMasMeses (del 31/01 al 28/02 = 1).
 *  null si falta alguna fecha. */
function mesesEntre(isoA, isoB) {
  var a = /^(\d{4})-(\d{2})-\d{2}$/.exec(isoA || ''), b = /^(\d{4})-(\d{2})-\d{2}$/.exec(isoB || '');
  if (!a || !b) return null;
  var n = (+b[1] - +a[1]) * 12 + (+b[2] - +a[2]);
  return isoMasMeses(isoA, n) > isoB ? n - 1 : n;
}

/** 'DD/MM/AAAA' (o 'D/M/AAAA') → 'AAAA-MM-DD'; vacío si no lo es. Al revés: fmtFecha. */
function isoDeDMY(s) {
  var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s || '').trim());
  return m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : '';
}

/**
 * Herencia de circuitos para la inspección del año siguiente: misma instalación y MISMO
 * alcance. Antes se copiaban los de la última inspección completada de la instalación fuera
 * del alcance que fuera (una PAA de TopJump Sagunto habría recibido las vías de su SAE) y
 * sin el tipo de elemento (Vía/Muro/Tramo).
 *
 * plantillaCircuitos(circuitos): solo la estructura (circuitos con nombre y tipo de elemento;
 *   juegos con nombre, tipo y rama), sin respuestas, fotos ni ids. Se guarda al completar en
 *   instalaciones/{id}.plantillaCircuitos.{ALCANCE}: las instalaciones las lee cualquier
 *   usuario, la inspección anterior no (un inspector solo lee las suyas).
 * circuitosDesdePlantilla(plantilla, nuevoId): circuitos nuevos (mapa {id: circuito}, juegos
 *   como mapa {id: juego}, el formato que escribe inspeccion.html) con todo en blanco.
 * buscarPlantillaCircuitos(db, instalacionId, alcance): Promise → plantilla o null. Primero la
 *   de la instalación; si no la tiene aún (inspecciones completadas antes de este cambio), la
 *   saca de la última inspección completada de esa instalación y alcance, si se puede leer.
 */
function _ordenados(v) {
  var arr = Array.isArray(v) ? v : Object.keys(v || {}).map(function(k) { var x = v[k]; if (x && !x.id) x.id = k; return x; });
  return arr.slice().sort(function(a, b) { return (a.orden || 0) - (b.orden || 0); });
}
function plantillaCircuitos(circuitos) {
  return _ordenados(circuitos).map(function(c) {
    var p = { nombre: c.nombre || '', juegos: _ordenados(c.juegos).map(function(j) {
      return { nombre: j.nombre || '', tipo: j.tipo || 'R', rama: j.rama || '' };
    }) };
    if (c.tipoElemento) p.tipoElemento = c.tipoElemento;
    return p;
  });
}
function circuitosDesdePlantilla(plantilla, nuevoId) {
  var map = {};
  (plantilla || []).forEach(function(c, ci) {
    var cId = nuevoId(), juegos = {};
    (c.juegos || []).forEach(function(j, ji) {
      var jId = nuevoId();
      juegos[jId] = { id: jId, orden: ji, nombre: j.nombre || '', tipo: j.tipo || 'R', rama: j.rama || '', obs: '', fotos: [] };
    });
    map[cId] = { id: cId, nombre: c.nombre || '', orden: ci, juegos: juegos };
    if (c.tipoElemento) map[cId].tipoElemento = c.tipoElemento;
  });
  return map;
}
function buscarPlantillaCircuitos(db, instalacionId, alcance) {
  if (!instalacionId || !alcance) return Promise.resolve(null);
  return db.collection('instalaciones').doc(instalacionId).get().then(function(snap) {
    var pl = snap.exists && snap.data().plantillaCircuitos && snap.data().plantillaCircuitos[alcance];
    if (pl && pl.length) return pl;
    return db.collection('inspecciones').where('instalacionId', '==', instalacionId).get().then(function(q) {
      var mejor = null;
      q.forEach(function(d) {
        var x = d.data();
        if (x.estado !== 'completada' || (x.tipoAlcance || 'PAA') !== alcance) return;
        var k = (x.fechaInspeccion || '') + '|' + (x.fechaCompletadaLocal || '');
        if (!mejor || k > mejor.k) mejor = { k: k, x: x };
      });
      var p = mejor ? plantillaCircuitos(mejor.x.circuitos) : [];
      return p.length ? p : null;
    });
  }).catch(function(e) { console.warn('Herencia de circuitos:', e.message); return null; });
}

/**
 * Buscador con desplegable sobre una lista en memoria (instalaciones, clientes…). Una sola
 * implementación para los buscadores que la usan (ofertas.html: instalación, propietario y
 * solicitante). Necesita en la página el CSS .ac-wrap/.ac-dropdown/.ac-item.
 *   opts.input, opts.dropdown   elementos (el dropdown dentro de un .ac-wrap)
 *   opts.items()                array donde buscar
 *   opts.texto(item)            texto en el que se busca (sin acentos ni mayúsculas)
 *   opts.render(item)           HTML interior del .ac-item (ya escapado)
 *   opts.onElegir(item)
 *   opts.crear(q)               opcional → {html, onCrear(q)}: última opción «+ Crear …»
 *   opts.max (8), opts.min (2)
 * Devuelve {buscar, cerrar}; buscar() se llama desde el oninput del input.
 */
function normBusqueda(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
/**
 * Normalización laxa para los buscadores de listados: sin acentos, mayúsculas ni espacios,
 * y sin letras repetidas («Avilés» = «aviles», «clim bat» = «Climbat», «Jumpland» = «jumplannd»).
 */
function normBusq(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '').replace(/(.)\1+/g, '$1');
}
/** ¿Aparece lo buscado (q) en alguno de los campos? Con q vacío, sí. */
function coincideBusqueda(q, campos) {
  q = normBusq(q);
  return !q || campos.some(function(v) { return normBusq(v).indexOf(q) !== -1; });
}
function acBuscador(opts) {
  var max = opts.max || 8, min = opts.min || 2, res = [];
  function cerrar() { opts.dropdown.style.display = 'none'; }
  function buscar() {
    var v = opts.input.value.trim();
    if (v.length < min) { cerrar(); return; }
    var q = normBusqueda(v);
    res = opts.items().filter(function(it) { return normBusqueda(opts.texto(it)).indexOf(q) >= 0; }).slice(0, max);
    var crear = opts.crear ? opts.crear(v) : null;
    if (!res.length && !crear) { cerrar(); return; }
    opts.dropdown.innerHTML = res.map(function(it, i) {
      return '<div class="ac-item" data-i="' + i + '">' + opts.render(it) + '</div>';
    }).join('') + (crear ? '<div class="ac-item ac-crear" data-i="crear">' + crear.html + '</div>' : '');
    opts.dropdown.style.display = 'block';
    opts.dropdown.onclick = function(e) {
      var el = e.target.closest('.ac-item');
      if (!el) return;
      cerrar();
      if (el.getAttribute('data-i') === 'crear') crear.onCrear(v);
      else opts.onElegir(res[+el.getAttribute('data-i')]);
    };
  }
  return { buscar: buscar, cerrar: cerrar };
}
/**
 * Cliente que corresponde a un nombre y/o CIF escritos a mano: mismo CIF o, si no, mismo
 * nombre sin acentos, mayúsculas, espacios ni puntuación («Agropark Aventura, S.L» =
 * «AGROPARK AVENTURA SL.»). null si no hay ninguno.
 */
function claveCliente(s) { return normBusqueda(s).replace(/[^a-z0-9]/g, ''); }
function clienteQueCoincide(lista, nombre, cif) {
  var c = claveCliente(cif), n = claveCliente(nombre);
  var porCif = c ? lista.filter(function(x) { return claveCliente(x.cif) === c; })[0] : null;
  return porCif || (n ? lista.filter(function(x) { return claveCliente(x.nombre) === n; })[0] : null) || null;
}
/**
 * Contactos de un cliente con sus datos: cliente.contactos guarda solo {contactoId, rol} y los
 * datos (nombre, email, teléfono) están en la colección contactos. `contactosPorId` =
 * {id → datos del contacto}. Sin los dados de baja (activo === false).
 *   → [{id, nombre, rol, email, telefono}]
 */
function contactosDeCliente(cliente, contactosPorId) {
  return ((cliente && cliente.contactos) || []).map(function(v) {
    var c = contactosPorId[v.contactoId];
    if (!c || c.activo === false) return null;
    return { id: v.contactoId, nombre: c.nombre || '', rol: v.rol || '', email: c.email || '', telefono: c.telefono || '' };
  }).filter(Boolean);
}
/**
 * Enlaza un propietario/cliente escrito a mano: devuelve el cliente que ya existe o, si no
 * hay y `crear` es true (rol con permiso sobre clientes), lo da de alta y lo añade a `lista`.
 * Si el parecido no es exacto (mismo CIF con otro nombre, o el nombre escrito de otra forma)
 * PREGUNTA si es el mismo antes de enlazar, para no unir por error dos empresas distintas:
 *   · «Sí» → se enlaza a esa ficha.
 *   · «No» → coincidía por CIF: se queda sin enlazar (no se crea otra ficha con el mismo CIF);
 *            coincidía solo por nombre: se trata como cliente nuevo.
 * Promise<{id, nombre, cif} | null>. Lo usan ofertas.html y nueva-inspeccion.html.
 */
function resolverCliente(db, lista, nombre, cif, crear, ficha) {
  nombre = String(nombre || '').trim(); cif = String(cif || '').trim().toUpperCase();
  if (!nombre || nombre === '__PENDIENTE__') return Promise.resolve(null);
  var ya = clienteQueCoincide(lista, nombre, cif);
  if (ya) {
    var porCif = !!cif && claveCliente(ya.cif) === claveCliente(cif);
    var exacto = ya.nombre === nombre && (!cif || porCif);
    if (exacto || confirm('Ya existe el cliente «' + ya.nombre + '»' + (ya.cif ? ' (CIF ' + ya.cif + ')' : '') +
        (porCif ? ', con el mismo CIF' : ', con un nombre igual') + '.\n\nHas escrito: «' + nombre + '»' + (cif ? ' (CIF ' + cif + ')' : '') +
        '.\n\n¿Es la misma empresa?\n\nAceptar = sí, enlazar con esa ficha.\nCancelar = no, es otra.'))
      return Promise.resolve({ id: ya.id, nombre: ya.nombre, cif: ya.cif || '' });
    if (porCif) return Promise.resolve(null);
  }
  if (!crear) return Promise.resolve(null);
  return crearClienteConFicha(db, Object.assign({}, ficha || {}, { nombre: nombre, cif: cif })).then(function(nuevo) {
    lista.push(nuevo);
    return nuevo;
  });
}

/**
 * Ficha de cliente: datos fiscales (los que pide la aceptación de una oferta) y, al crear,
 * un primer contacto. Fuente única de qué campos tiene un cliente: la usan el alta desde
 * ofertas.html y «Nuevo cliente / Editar datos» de admin-clientes.html.
 */
var CAMPOS_FICHA_CLIENTE = [
  { k: 'nombre', label: 'Razón social *', ph: 'Empresa, S.L.' },
  { k: 'cif', label: 'CIF', ph: 'B12345678', mayus: true },
  { k: 'direccion', label: 'Dirección fiscal', ph: 'Calle, número, piso…' },
  { k: 'cp', label: 'CP', ph: '00000', corto: true },
  { k: 'localidad', label: 'Localidad', corto: true },
  { k: 'provincia', label: 'Provincia', corto: true }
];
var CAMPOS_CONTACTO_NUEVO = [
  { k: 'nombre', label: 'Nombre' }, { k: 'telefono', label: 'Teléfono', tipo: 'tel' },
  { k: 'email', label: 'Email', tipo: 'email' }, { k: 'rol', label: 'Rol', lista: true }
];
var ROLES_CONTACTO = ['Propietario', 'Director técnico', 'Responsable de instalaciones', 'Contacto administrativo', 'Contacto general'];

/**
 * Modal con la ficha del cliente. opts: {titulo, datos, conContacto, activo (bool: muestra el
 * interruptor «Cliente activo»)}. Promise<datos | null si cancela>; con conContacto, datos.contacto
 * = {nombre, telefono, email, rol} o null si se deja vacío.
 */
function modalFichaCliente(opts) {
  opts = opts || {};
  var d = opts.datos || {};
  var est = 'width:100%;padding:10px 12px;border:1.5px solid var(--border);border-radius:10px;font-family:inherit;font-size:13px;box-sizing:border-box';
  var lab = 'display:block;font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;margin:0 0 5px';
  function campo(pre, f, val) {
    return '<div style="margin-bottom:12px;' + (f.corto ? 'flex:1;min-width:110px' : '') + '"><label style="' + lab + '">' + f.label + '</label>' +
      '<input id="mfc-' + pre + f.k + '" type="' + (f.tipo || 'text') + '" value="' + escHtml(val || '') + '" placeholder="' + escHtml(f.ph || '') + '"' +
      (f.lista ? ' list="mfc-roles"' : '') + ' autocomplete="off" style="' + est + (f.mayus ? ';text-transform:uppercase' : '') + '"></div>';
  }
  var cortos = CAMPOS_FICHA_CLIENTE.filter(function(f) { return f.corto; });
  var html = '<div class="modal-sheet" style="max-width:480px">' +
    '<div class="modal-header"><div class="modal-title">' + escHtml(opts.titulo || 'Cliente') + '</div></div>' +
    CAMPOS_FICHA_CLIENTE.filter(function(f) { return !f.corto; }).map(function(f) { return campo('', f, d[f.k]); }).join('') +
    '<div style="display:flex;gap:8px;flex-wrap:wrap">' + cortos.map(function(f) { return campo('', f, d[f.k]); }).join('') + '</div>' +
    (opts.conContacto ? '<div style="font-size:12px;font-weight:700;color:var(--dark);margin:8px 0 10px;padding-top:10px;border-top:1px solid var(--border)">Contacto (opcional)</div>' +
      CAMPOS_CONTACTO_NUEVO.map(function(f) { return campo('ct-', f, (d.contacto || {})[f.k] || (f.k === 'rol' ? 'Contacto general' : '')); }).join('') +
      '<datalist id="mfc-roles">' + ROLES_CONTACTO.map(function(r) { return '<option value="' + escHtml(r) + '">'; }).join('') + '</datalist>' : '') +
    (typeof opts.activo === 'boolean' ? '<label style="display:flex;align-items:center;gap:8px;font-size:13px;margin:4px 0"><input type="checkbox" id="mfc-activo"' + (opts.activo ? ' checked' : '') + '> Cliente activo</label>' : '') +
    '<div class="modal-err" id="mfc-err">La razón social es obligatoria</div>' +
    '<div style="display:flex;gap:8px;margin-top:16px">' +
      '<button type="button" id="mfc-cancel" style="flex:1;padding:12px;border:1.5px solid var(--border);border-radius:10px;background:white;font-family:inherit;font-size:14px;font-weight:600;cursor:pointer">Cancelar</button>' +
      '<button type="button" id="mfc-ok" class="btn-modal-ok" style="flex:2;margin-top:0">Guardar</button></div></div>';
  var ov = document.createElement('div');
  ov.className = 'modal-overlay open';
  ov.style.alignItems = 'center';
  ov.innerHTML = html;
  document.body.appendChild(ov);
  setTimeout(function() { var el = document.getElementById('mfc-nombre'); if (el) el.focus(); }, 50);
  return new Promise(function(resolve) {
    function val(id) { var el = document.getElementById('mfc-' + id); return el ? el.value.trim() : ''; }
    function cerrar(r) { ov.remove(); resolve(r); }
    document.getElementById('mfc-cancel').onclick = function() { cerrar(null); };
    document.getElementById('mfc-ok').onclick = function() {
      var r = {};
      CAMPOS_FICHA_CLIENTE.forEach(function(f) { r[f.k] = f.mayus ? val(f.k).toUpperCase() : val(f.k); });
      if (!r.nombre) { document.getElementById('mfc-err').classList.add('vis'); return; }
      if (opts.conContacto) {
        var ct = {};
        CAMPOS_CONTACTO_NUEVO.forEach(function(f) { ct[f.k] = val('ct-' + f.k); });
        ct.email = ct.email.toLowerCase();
        r.contacto = (ct.nombre || ct.telefono || ct.email) ? ct : null;
        if (r.contacto && !ct.nombre) ct.nombre = ct.email || ct.telefono;
      }
      if (typeof opts.activo === 'boolean') r.activo = document.getElementById('mfc-activo').checked;
      cerrar(r);
    };
  });
}

/** Da de alta un cliente con su ficha (y su contacto, si lo trae) en un solo batch. Promise<{id, nombre, cif, activo}>. */
function crearClienteConFicha(db, ficha) {
  var ts = firebase.firestore.FieldValue.serverTimestamp(), batch = db.batch();
  var refCl = db.collection('clientes').doc(), contactos = [];
  var ct = ficha.contacto;
  if (ct && ct.nombre) {
    var refCt = db.collection('contactos').doc();
    batch.set(refCt, { nombre: ct.nombre, telefono: ct.telefono || '', email: ct.email || '', activo: true, creadoEn: ts });
    contactos.push({ contactoId: refCt.id, rol: ct.rol || '' });
  }
  var doc = { activo: true, contactos: contactos, creadoEn: ts };
  CAMPOS_FICHA_CLIENTE.forEach(function(f) { doc[f.k] = String(ficha[f.k] || '').trim(); });
  doc.cif = doc.cif.toUpperCase();
  batch.set(refCl, doc);
  return batch.commit().then(function() { return { id: refCl.id, nombre: doc.nombre, cif: doc.cif, activo: true }; });
}
// Roles que pueden crear clientes (firestore.rules: clientes → canReadAll()).
var ROLES_CLIENTES = ['admin', 'director', 'proyecto', 'oficina', 'contabilidad'];

// Un clic fuera de un buscador cierra su desplegable.
if (typeof document !== 'undefined') {
  document.addEventListener('click', function(e) {
    var dds = document.querySelectorAll('.ac-dropdown');
    for (var i = 0; i < dds.length; i++) {
      var w = dds[i].closest('.ac-wrap');
      if (!w || !w.contains(e.target)) dds[i].style.display = 'none';
    }
  });
}

/**
 * Lista de revisiones de una inspección, de la Rev.0 a la actual, con quién hizo cada una.
 * Las revisiones cerradas salen de historialRevisiones (copia guardada al reabrir); la última
 * es el propio documento. Copias anteriores a 2026-10 no guardaban el inspector → sinDato.
 *   fecha:  Rev.0 = fechaInspeccion; Rev.N = primera sesión real (con hora) de esa revisión.
 *   motivo: '' en Rev.0; 'revisita' | 'correccion' en Rev.N ('' = sin dato).
 *   cuenta: si vale como inspección para la formación continua (PFO.01): Rev.0 completada,
 *           o Rev.N completada con motivo 'revisita'. Nunca si falta el inspector.
 */
function revisionesInspeccion(insp) {
  function fechaRev(rev, sesiones) {
    if (!rev) return insp.fechaInspeccion || '';
    var ses = sesionesArrayFrom(sesiones);
    var real = ses.filter(function(s) { return s.horaInicio || s.horaFin; });
    return (real[0] || ses[0] || {}).fecha || '';
  }
  function item(src, cerrada) {
    var rev = src.revision || 0;
    var r = {
      revision: rev,
      inspectorEmail: src.inspectorEmail || '', inspectorNombre: src.inspectorNombre || '',
      inspector2Email: src.inspector2Email || '', inspector2Nombre: src.inspector2Nombre || '',
      motivo: rev ? (src.motivoRevision || '') : '',
      resultado: src.resultado || '',
      fecha: fechaRev(rev, src.sesiones),
      cerrada: cerrada,
      sinDato: !src.inspectorEmail
    };
    r.cuenta = r.cerrada && !r.sinDato && (rev === 0 || r.motivo === 'revisita');
    return r;
  }
  var out = (insp.historialRevisiones || []).map(function(h) { return item(h, true); });
  out.push(item(insp, insp.estado === 'completada'));
  return out;
}
