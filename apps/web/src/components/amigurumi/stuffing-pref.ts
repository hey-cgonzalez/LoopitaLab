import type { StuffingState } from "@loopitalab/viewer-3d";

/*
 * Preferencia de vista del relleno estimado (R5, ADR 0015, sección "Preferencia de vista"). NO es del patrón (regla de
 * oro 1): no va en el documento ni en Supabase.
 *
 * - global: `localStorage` `loopita:vista:relleno` = "auto" | "off", por omisión "auto" (el inflado solo actúa sobre
 *   piezas que el modelo prueba cerradas, y la etiqueta "Relleno estimado" con su interruptor cumple la regla de oro 6);
 * - por parte ("Ver esta pieza sin relleno"): solo en la sesión, en memoria; no se persiste.
 */

export const STUFFING_STORAGE_KEY = "loopita:vista:relleno";

export type StuffingMode = "auto" | "off";

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem">;

/** Cualquier valor que no sea exactamente "off" (ausente, vacío, basura) es "auto". */
export const parseStuffingMode = (raw: unknown): StuffingMode => (raw === "off" ? "off" : "auto");

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null; // acceso bloqueado (modo privado, políticas del navegador)
  }
}

/** Lee la preferencia. Seguro en SSR (sin `localStorage`) y con el almacenamiento bloqueado: "auto". */
export function readStuffingMode(storage: ReadableStorage | null = defaultStorage()): StuffingMode {
  try {
    return parseStuffingMode(storage?.getItem(STUFFING_STORAGE_KEY));
  } catch {
    return "auto";
  }
}

/** Guarda la preferencia; sin almacenamiento, vale solo en esta visita. */
export function writeStuffingMode(mode: StuffingMode, storage: WritableStorage | null = defaultStorage()): void {
  try {
    storage?.setItem(STUFFING_STORAGE_KEY, mode);
  } catch {
    // Sin almacenamiento: la preferencia vale solo en esta visita.
  }
}

type StuffingStates = ReadonlyArray<{ partId: string; state: StuffingState }>;

/** La etiqueta "Relleno estimado" se muestra si y solo si alguna parte está en "inflated". */
export const hasInflatedPart = (states: StuffingStates): boolean => states.some((s) => s.state === "inflated");

/** Ids de las partes inflada (para el aviso y la descripción accesible). */
export const inflatedPartIds = (states: StuffingStates): ReadonlySet<string> => new Set(states.filter((s) => s.state === "inflated").map((s) => s.partId));

/**
 * ¿Se ofrece "Ver esta pieza sin relleno"? Con la preferencia global en "off" no (ya se ve todo sin relleno); si no,
 * a las partes inflada y a las que la usuaria ya puso en `offParts` (para poder volver a verlas con relleno).
 */
export function offerPartToggle(mode: StuffingMode, state: StuffingState | undefined, partId: string, offParts: readonly string[]): boolean {
  if (mode === "off") return false;
  return state === "inflated" || offParts.includes(partId);
}

/** Alterna una parte en la lista de la sesión (devuelve otra lista, sin repetidos y ordenada). */
export function toggleOffPart(offParts: readonly string[], partId: string): string[] {
  return offParts.includes(partId) ? offParts.filter((id) => id !== partId) : [...offParts, partId].sort();
}

/** Quita de la lista las partes que ya no existen. */
export const pruneOffParts = (offParts: readonly string[], existing: readonly string[]): string[] => offParts.filter((id) => existing.includes(id));
