// Lector de XML mínimo y seguro para los comprobantes (UBL 2.1). El XML no es de confianza: no se evalúa nada, no hay
// entidades externas (un DOCTYPE se rechaza) y solo se traducen las 5 entidades de XML y las numéricas.
// Devuelve un árbol de { nombre, atributos, hijos, texto }; `nombre` sin prefijo de espacio de nombres (cbc:ID → ID).

const ENTIDADES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decodificarEntidades(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    }
    return ENTIDADES[e] ?? m;
  });
}

const sinPrefijo = (n) => n.slice(n.indexOf(':') + 1);

function parsear(texto) {
  const raiz = { nombre: '#documento', atributos: {}, hijos: [], texto: '' };
  const pila = [raiz];
  let i = 0;
  const n = texto.length;
  while (i < n) {
    const lt = texto.indexOf('<', i);
    const actual = pila[pila.length - 1];
    if (lt < 0) { actual.texto += decodificarEntidades(texto.slice(i)); break; }
    if (lt > i) actual.texto += decodificarEntidades(texto.slice(i, lt));
    if (texto.startsWith('<!--', lt)) {
      const f = texto.indexOf('-->', lt + 4);
      if (f < 0) throw new Error('XML inválido: comentario sin cerrar');
      i = f + 3;
    } else if (texto.startsWith('<![CDATA[', lt)) {
      const f = texto.indexOf(']]>', lt + 9);
      if (f < 0) throw new Error('XML inválido: CDATA sin cerrar');
      actual.texto += texto.slice(lt + 9, f);
      i = f + 3;
    } else if (texto.startsWith('<?', lt)) {
      const f = texto.indexOf('?>', lt + 2);
      if (f < 0) throw new Error('XML inválido: instrucción sin cerrar');
      i = f + 2;
    } else if (texto.startsWith('<!', lt)) {
      throw new Error('XML con DOCTYPE o entidades: no se procesa');
    } else if (texto[lt + 1] === '/') {
      const f = texto.indexOf('>', lt);
      if (f < 0) throw new Error('XML inválido: etiqueta sin cerrar');
      const nombre = sinPrefijo(texto.slice(lt + 2, f).trim());
      if (pila.length < 2 || actual.nombre !== nombre) throw new Error(`XML inválido: cierre inesperado de ${nombre}`);
      pila.pop();
      i = f + 1;
    } else {
      // Etiqueta de apertura: hasta el > que no esté dentro de comillas.
      let j = lt + 1, comilla = null;
      while (j < n) {
        const c = texto[j];
        if (comilla) { if (c === comilla) comilla = null; } else if (c === '"' || c === "'") comilla = c; else if (c === '>') break;
        j++;
      }
      if (j >= n) throw new Error('XML inválido: etiqueta sin cerrar');
      const dentro = texto.slice(lt + 1, j);
      const vacia = dentro.endsWith('/');
      const m = /^[^\s/>]+/.exec(dentro);
      if (!m) throw new Error('XML inválido: etiqueta sin nombre');
      const atributos = {};
      const re = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      const resto = dentro.slice(m[0].length);
      let a;
      while ((a = re.exec(resto))) atributos[sinPrefijo(a[1])] = decodificarEntidades(a[2] ?? a[3]);
      const nodo = { nombre: sinPrefijo(m[0]), atributos, hijos: [], texto: '' };
      actual.hijos.push(nodo);
      if (pila.length > 200) throw new Error('XML inválido: demasiado anidado');
      if (!vacia) pila.push(nodo);
      i = j + 1;
    }
  }
  if (pila.length !== 1) throw new Error('XML inválido: etiquetas sin cerrar');
  const doc = raiz.hijos[0];
  if (!doc || raiz.hijos.length !== 1) throw new Error('XML inválido: sin elemento raíz');
  return doc;
}

/** Primer hijo por ruta de nombres: hijo(nodo, 'LegalMonetaryTotal', 'PayableAmount'). */
function hijo(nodo, ...ruta) {
  let x = nodo;
  for (const r of ruta) { x = x && x.hijos.find((h) => h.nombre === r); }
  return x || null;
}
const hijos = (nodo, nombre) => (nodo ? nodo.hijos.filter((h) => h.nombre === nombre) : []);
const textoDe = (nodo, ...ruta) => { const x = hijo(nodo, ...ruta); return x ? x.texto.trim() : ''; };

/** Busca en profundidad el primer nodo con ese nombre (p. ej. DigestValue dentro de la firma). */
function buscar(nodo, nombre) {
  for (const h of nodo.hijos) {
    if (h.nombre === nombre) return h;
    const r = buscar(h, nombre);
    if (r) return r;
  }
  return null;
}

module.exports = { parsear, hijo, hijos, textoDe, buscar, decodificarEntidades };
