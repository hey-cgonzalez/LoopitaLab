/**
 * Nombre visible (T20-I4 / T10b). Sin caracteres de control ni de formato invisibles: con ellos un nombre puede verse
 * distinto de lo que es (U+202E invierte el texto), verse vacío (U+200B) o romper la presentación en un patrón público.
 *
 * Conjunto prohibido: controles (\p{Cc}), formato (\p{Cf}) y separadores de línea y de párrafo (\p{Zl}, \p{Zp}), salvo
 * ZWNJ (U+200C) y ZWJ (U+200D), que arman emoji compuestos y ligaduras. Las etiquetas U+E0020–E007F quedan fuera:
 * con ellas se pierden las banderas de subdivisión (Escocia, Gales), un costo aceptado frente a texto invisible.
 *
 * `FORBIDDEN_RANGES` es la única definición: de ella salen el regex de aquí y la clase SQL de la migración
 * 20261211120000 (CHECK `profiles_display_name_sin_controles` y `strip_display_controls`). Una prueba exige que la
 * migración traiga exactamente `sqlForbiddenClass()` y otra que el conjunto siga igual a las categorías Unicode del
 * motor (si una versión nueva de Unicode agrega caracteres de formato, falla y hay que migrar).
 */
export const DISPLAY_NAME_MAX = 80;

/** Rangos inclusivos de puntos de código prohibidos. NUL no figura: Postgres no lo admite en `text`. */
export const FORBIDDEN_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0001, 0x001f], [0x007f, 0x009f], [0x00ad, 0x00ad], [0x0600, 0x0605], [0x061c, 0x061c], [0x06dd, 0x06dd],
  [0x070f, 0x070f], [0x0890, 0x0891], [0x08e2, 0x08e2], [0x180e, 0x180e], [0x200b, 0x200b], [0x200e, 0x200f],
  [0x2028, 0x202e], [0x2060, 0x2064], [0x2066, 0x206f], [0xfeff, 0xfeff], [0xfff9, 0xfffb], [0x110bd, 0x110bd],
  [0x110cd, 0x110cd], [0x13430, 0x1343f], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a], [0xe0001, 0xe0001], [0xe0020, 0xe007f],
];

const hex = (c: number) => c.toString(16).toUpperCase();
const jsEscape = (c: number) => `\\u{${hex(c)}}`;
/** Escape de las ARE de Postgres: \uXXXX hasta U+FFFF y \UXXXXXXXX por encima. */
const sqlEscape = (c: number) => (c <= 0xffff ? `\\u${hex(c).padStart(4, "0")}` : `\\U${hex(c).padStart(8, "0")}`);

function charClass(escape: (c: number) => string): string {
  return `[${FORBIDDEN_RANGES.map(([a, b]) => (a === b ? escape(a) : `${escape(a)}-${escape(b)}`)).join("")}]`;
}

/** Clase de caracteres para Postgres, tal como va en la migración (solo ASCII: nada invisible en el archivo). */
export function sqlForbiddenClass(): string {
  return charClass(sqlEscape);
}

/** Además de los rangos, NUL (\p{Cc}) también se rechaza aquí. */
const FORBIDDEN = new RegExp(`${charClass(jsEscape)}|\\u{0}`, "u");

export const DISPLAY_NAME_INVALID = "Tu nombre tiene caracteres invisibles o de control (por ejemplo, de cambio de dirección del texto). Escríbelo de nuevo sin copiarlo de otro lado.";

export type DisplayNameResult = { ok: true; value: string | null } | { ok: false; error: string };

/** Valida el nombre del formulario: recorta espacios y largo, y rechaza (no limpia en silencio) lo prohibido. */
export function parseDisplayName(raw: unknown): DisplayNameResult {
  const value = [...String(raw ?? "").trim()].slice(0, DISPLAY_NAME_MAX).join("");
  if (FORBIDDEN.test(value)) return { ok: false, error: DISPLAY_NAME_INVALID };
  return { ok: true, value: value || null };
}
