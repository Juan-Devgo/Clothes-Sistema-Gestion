/*
 * CloudFront Function (cloudfront-js-2.0), evento viewer-request, en todos los
 * comportamientos de la distribución:
 *
 * 1. Solo deja pasar las IP de ALLOWED: una IP exacta (`203.0.113.7`,
 *    `2001:db8::1`) o un rango CIDR (`203.0.113.0/24`, `2001:db8:abcd::/48`),
 *    IPv4 o IPv6. Lo demás recibe 403 sin llegar al origen.
 * 2. Fuera de la API (`/api/*`, `/health`) reescribe las rutas sin extensión a
 *    `/index.html`: el router del navegador resuelve `/control-panel/...`.
 *    Los archivos (`/chunk-abc.js`, `/favicon.ico`) pasan sin cambios.
 *
 * Terraform reemplaza la lista vacía de ALLOWED por la configurada
 * (`allowed_ips`); los tests hacen lo mismo. Solo funciones del runtime de
 * CloudFront: nada de require ni de módulos.
 */
const ALLOWED = [];

const IPV4_BYTES = 4;
const IPV6_GROUPS = 8;
const IPV6_BYTES = 16;
const BYTE_BITS = 8;
const MAX_BYTE = 255;
/** Los 12 primeros bytes de una IPv4 mapeada en IPv6 (`::ffff:0:0/96`) */
const MAPPED_PREFIX = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255];

/** `a.b.c.d` → 4 bytes, o null si no es una IPv4 válida */
function parseIpv4(text) {
  const parts = text.split('.');
  if (parts.length !== IPV4_BYTES) return null;
  const bytes = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number.parseInt(part, 10) : -1));
  return bytes.every((value) => value >= 0 && value <= MAX_BYTE) ? bytes : null;
}

/** Grupos hexadecimales de un tramo de IPv6 (sin `::`); null si alguno no vale */
function parseGroups(text) {
  if (text === '') return [];
  const parts = text.split(':');
  if (!parts.every((part) => /^[\da-f]{1,4}$/i.test(part))) return null;
  return parts.map((part) => Number.parseInt(part, 16));
}

/** IPv6 (con `::` y la IPv4 incrustada del final) → 16 bytes, o null */
function parseIpv6(text) {
  let head = text;
  let embedded = null;
  const lastColon = text.lastIndexOf(':');
  if (text.indexOf('.', lastColon) !== -1) {
    embedded = parseIpv4(text.slice(lastColon + 1));
    if (embedded === null) return null;
    // La IPv4 ocupa los dos últimos grupos
    head = text.slice(0, lastColon + 1) + '0:0';
  }
  const halves = head.split('::');
  if (halves.length > 2) return null;
  const left = parseGroups(halves[0]);
  const right = halves.length === 2 ? parseGroups(halves[1]) : [];
  if (left === null || right === null) return null;
  const missing = IPV6_GROUPS - left.length - right.length;
  const compressed = halves.length === 2;
  if (compressed ? missing < 1 : missing !== 0) return null;
  const groups = left.concat(new Array(missing).fill(0), right);
  const bytes = [];
  groups.forEach((group) => {
    bytes.push(group >> BYTE_BITS, group & MAX_BYTE);
  });
  if (embedded === null) return bytes;
  return bytes.slice(0, bytes.length - IPV4_BYTES).concat(embedded);
}

/** `::ffff:a.b.c.d` es una IPv4: se compara como tal */
function unmapIpv4(bytes) {
  if (bytes.length !== IPV6_BYTES) return bytes;
  const prefix = bytes.slice(0, MAPPED_PREFIX.length);
  const mapped = prefix.every((value, i) => value === MAPPED_PREFIX[i]);
  return mapped ? bytes.slice(MAPPED_PREFIX.length) : bytes;
}

/** Una dirección (IPv4 o IPv6) en bytes, o null */
function parseIp(text) {
  const bytes = text.indexOf(':') === -1 ? parseIpv4(text) : parseIpv6(text);
  return bytes === null ? null : unmapIpv4(bytes);
}

/** `ip` o `ip/prefijo` → { bytes, bits }; null si no es válido */
function parseRange(entry) {
  const slash = entry.indexOf('/');
  const bytes = parseIp(slash === -1 ? entry : entry.slice(0, slash));
  if (bytes === null) return null;
  const width = bytes.length * BYTE_BITS;
  if (slash === -1) return { bytes, bits: width };
  const prefix = entry.slice(slash + 1);
  if (!/^\d{1,3}$/.test(prefix)) return null;
  // Un rango IPv4 escrito como `::ffff:a.b.c.d/120` queda en IPv4: sobran los 96 bits del prefijo mapeado
  const unmapped = entry.indexOf(':') !== -1 && bytes.length === IPV4_BYTES;
  const bits = Number.parseInt(prefix, 10) - (unmapped ? MAPPED_PREFIX.length * BYTE_BITS : 0);
  return bits >= 0 && bits <= width ? { bytes, bits } : null;
}

/** Los primeros `bits` bits de `ip` coinciden con los del rango */
function inRange(ip, range) {
  if (ip.length !== range.bytes.length) return false;
  const whole = Math.floor(range.bits / BYTE_BITS);
  for (let i = 0; i < whole; i++) if (ip[i] !== range.bytes[i]) return false;
  const rest = range.bits % BYTE_BITS;
  if (rest === 0) return true;
  const mask = (MAX_BYTE << (BYTE_BITS - rest)) & MAX_BYTE;
  return (ip[whole] & mask) === (range.bytes[whole] & mask);
}

/** La IP del visitante está en alguna entrada de la lista (las entradas inválidas no cuentan) */
function isAllowed(viewerIp, allowed) {
  const ip = parseIp(String(viewerIp || ''));
  if (ip === null) return false;
  return allowed.some((entry) => {
    const range = parseRange(String(entry).trim());
    return range !== null && inRange(ip, range);
  });
}

function isApiPath(uri) {
  return uri === '/health' || uri.startsWith('/api/');
}

/** Último tramo de la ruta sin punto: una ruta de la SPA, no un archivo */
function isSpaRoute(uri) {
  const lastSegment = uri.slice(uri.lastIndexOf('/') + 1);
  return lastSegment.indexOf('.') === -1;
}

function forbidden(uri) {
  const api = isApiPath(uri);
  return {
    statusCode: 403,
    statusDescription: 'Forbidden',
    headers: {
      'content-type': { value: api ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8' },
      'cache-control': { value: 'no-store' },
    },
    body: api ? '{"error":{"code":"FORBIDDEN","message":"Acceso no permitido."}}' : 'Acceso no permitido.',
  };
}

function handler(event) {
  const request = event.request;
  if (!isAllowed(event.viewer && event.viewer.ip, ALLOWED)) return forbidden(request.uri);
  if (!isApiPath(request.uri) && isSpaRoute(request.uri)) request.uri = '/index.html';
  return request;
}
