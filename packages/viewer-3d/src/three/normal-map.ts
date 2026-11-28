/**
 * Texturas procedurales del punto (ADR 0010, sección 6; R3): mapa de normales y campo (cavidad y altura) calculados en
 * memoria desde el campo de alturas del pb por el derecho (`stitch-field.ts`), sin archivos de imagen ni fotos de lanas
 * (regla de oro 9). Se repiten una vez por punto con las uv de la malla (0 a 1 por punto).
 *
 * Generar los datos a 256 px cuesta unos 20 ms de CPU (medido en Node; README, "Relieve"). Se guardan en memoria por
 * tamaño y deriva: un segundo visor (o el mismo después de un contexto perdido) no los rehace. Las `DataTexture` son de
 * cada visor (las libera su `dispose`); los arreglos de datos son de solo lectura y se comparten.
 */
import * as THREE from "three";
import { STITCH_NORMAL_MAP_SIZE } from "./constants.ts";
import { fieldBytes, normalsFromHeights, stitchCavity, stitchHeightField } from "./stitch-field.ts";

export { fieldBytes, normalsFromHeights, spiralLean, stitchCavity, stitchHeightAt, stitchHeightField, STITCH_FIELD_MAX_H, type Handedness, type StitchFieldOptions } from "./stitch-field.ts";

export interface StitchFieldData {
  size: number;
  lean: number;
  /** RGBA8: normal en espacio tangente. */
  normals: Uint8Array;
  /** RG8: cavidad (R) y altura normalizada (G). */
  field: Uint8Array;
  /** Lo que costó generarlos en esta llamada (ms de CPU); 0 si ya estaban en memoria. */
  ms: number;
}

const cache = new Map<string, StitchFieldData>();

/**
 * Datos del relieve para `size` y `lean` (deriva ya con su signo), generados una vez por proceso. Los arreglos se
 * comparten entre todos los visores del proceso: son **de solo lectura** por contrato (escribirlos cambiaría el
 * relieve de todos). `DataTexture` los lee sin modificarlos.
 */
export function stitchFieldData(size: number = STITCH_NORMAL_MAP_SIZE, lean = 0): StitchFieldData {
  const n = Math.max(1, Math.floor(size));
  const l = Number.isFinite(lean) ? lean : 0;
  const key = `${n}|${l}`;
  const hit = cache.get(key);
  if (hit) return { ...hit, ms: 0 };
  const t0 = performance.now();
  const h = stitchHeightField(n, { lean: l });
  const data: StitchFieldData = { size: n, lean: l, normals: normalsFromHeights(h, n), field: fieldBytes(h, stitchCavity(h, n), n), ms: 0 };
  data.ms = performance.now() - t0;
  cache.set(key, data);
  return data;
}

function configure<T extends THREE.DataTexture>(tex: T, name: string): T {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = false; // la fila 0 es v = 0: la V del pb se abre hacia arriba (referencia §1.2)
  tex.name = name;
  tex.needsUpdate = true;
  return tex;
}

/** Mapa de normales del punto (RGBA8). */
export function createStitchNormalMap(size: number = STITCH_NORMAL_MAP_SIZE, lean = 0): THREE.DataTexture {
  const d = stitchFieldData(size, lean);
  return configure(new THREE.DataTexture(d.normals, d.size, d.size, THREE.RGBAFormat), "loopita-stitch-normal");
}

/**
 * Campo del punto (RG8): R = cavidad, que el material usa como `aoMap` (oscurece la luz del entorno: la difusa y, con `computeSpecularOcclusion` de `three`, también su reflejo; no la directa), y G =
 * altura para el parallax de `"relief"`.
 */
export function createStitchFieldMap(size: number = STITCH_NORMAL_MAP_SIZE, lean = 0): THREE.DataTexture {
  const d = stitchFieldData(size, lean);
  return configure(new THREE.DataTexture(d.field, d.size, d.size, THREE.RGFormat), "loopita-stitch-field");
}
