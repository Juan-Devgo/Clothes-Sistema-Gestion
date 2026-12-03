/** Solo nombres simples con extensión de imagen: nada de rutas ni `..` */
const SAFE_KEY = /^[\w-]+\.(?:jpg|png|gif|webp)$/;

/** Un tramo de un prefijo (`fotos`, `prod-2026`); `.` y `..` se rechazan aparte */
const PREFIX_SEGMENT = /^[\w.-]+$/;

/**
 * La clave si es un nombre de foto seguro. Común a todos los almacenes: una
 * clave con `/` o `..` escaparía de la carpeta (o del prefijo en S3).
 */
export function checkedPhotoKey(key: string): string {
  if (!SAFE_KEY.test(key)) throw new Error(`Nombre de foto inválido: ${key}`);
  return key;
}

function prefixSegments(prefix: string): string[] {
  return prefix.split('/').filter((segment) => segment !== '');
}

/** Tramos separados por `/` con letras, números, `-`, `_` o `.`; las `/` de los extremos sobran */
export function isValidKeyPrefix(prefix: string): boolean {
  const segments = prefixSegments(prefix);
  return (
    segments.length > 0 &&
    segments.every((segment) => PREFIX_SEGMENT.test(segment) && segment !== '.' && segment !== '..')
  );
}

/** `fotos`, `/fotos/` → `fotos/`; vacío → sin prefijo */
export function normalizeKeyPrefix(prefix = ''): string {
  if (prefix === '') return '';
  if (!isValidKeyPrefix(prefix)) throw new Error(`Prefijo de fotos inválido: ${prefix}`);
  return `${prefixSegments(prefix).join('/')}/`;
}
