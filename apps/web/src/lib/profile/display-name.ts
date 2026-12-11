/**
 * Nombre visible (T20-I4 / T10b). Sin caracteres de control (\p{Cc}) ni marcas bidireccionales: con ellos un nombre
 * puede verse distinto de lo que es (U+202E invierte el texto) o romper la presentación en un patrón público.
 * El mismo conjunto lo rechaza el CHECK `profiles_display_name_sin_controles` y lo quita `strip_display_controls`
 * en el registro (migración 20261211120000).
 */
export const DISPLAY_NAME_MAX = 80;

/** Controles C0, DEL y C1 (\p{Cc}), ALM, LRM y RLM, incrustaciones y anulaciones, y aislamientos. */
const FORBIDDEN = /[\p{Cc}؜‎‏‪-‮⁦-⁩]/u;

export const DISPLAY_NAME_INVALID = "Tu nombre tiene caracteres invisibles o de control (por ejemplo, de cambio de dirección del texto). Escríbelo de nuevo sin copiarlo de otro lado.";

export type DisplayNameResult = { ok: true; value: string | null } | { ok: false; error: string };

/** Valida el nombre del formulario: recorta espacios y largo, y rechaza (no limpia en silencio) lo prohibido. */
export function parseDisplayName(raw: unknown): DisplayNameResult {
  const value = String(raw ?? "").trim().slice(0, DISPLAY_NAME_MAX);
  if (FORBIDDEN.test(value)) return { ok: false, error: DISPLAY_NAME_INVALID };
  return { ok: true, value: value || null };
}
