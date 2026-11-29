/**
 * Texturas procedurales del punto (ADR 0010, sección 6; R3): mapa de normales y campo (cavidad y altura) calculados en
 * memoria desde el campo de alturas del pb por el derecho (`stitch-field.ts`), sin archivos de imagen ni fotos de lanas
 * (regla de oro 9). Se repiten una vez por punto con las uv de la malla (0 a 1 por punto).
 *
 * R4: la textura es un **atlas** (`stitchAtlasLayout`): el punto, dos guardas y el campo propio del borde, con
 * `repeat.y = size / rows`. Generar los datos a 256 px cuesta unos 30 ms de CPU (medido en Node; README, "Relieve"). Se guardan en memoria por
 * tamaño y deriva: un segundo visor (o el mismo después de un contexto perdido) no los rehace. Las `DataTexture` son de
 * cada visor (las libera su `dispose`); los arreglos de datos son de solo lectura y se comparten.
 */
import * as THREE from "three";
import { STITCH_NORMAL_MAP_SIZE } from "./constants.ts";
import { buildStitchAtlas, type StitchAtlasLayout } from "./stitch-field.ts";

export {
  atlasNormalFrames,
  buildStitchAtlas,
  fieldBytes,
  normalsFromHeights,
  RIM_PERIMETER_WIDTHS,
  rimSampleAt,
  spiralLean,
  stitchAtlasLayout,
  stitchCavity,
  stitchHeightAt,
  stitchHeightField,
  stitchSampleAt,
  stitchStrandField,
  STITCH_FIELD_MAX_H,
  type Handedness,
  type StitchAtlas,
  type StitchAtlasLayout,
  type StitchFieldOptions,
  type StrandSample,
} from "./stitch-field.ts";

export interface StitchFieldData {
  size: number;
  /** Filas del atlas (R4): el punto, dos guardas y el borde (`stitchAtlasLayout`). */
  rows: number;
  layout: StitchAtlasLayout;
  lean: number;
  /** RGBA8 `size × rows`: normal en espacio tangente. */
  normals: Uint8Array;
  /** RGBA8 `size × rows`: cavidad (R), altura normalizada (G) y dirección de la hebra en ángulo doble (B y A; R4). */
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
  const atlas = buildStitchAtlas(n, { lean: l });
  const data: StitchFieldData = { size: n, rows: atlas.layout.rows, layout: atlas.layout, lean: l, normals: atlas.normals, field: atlas.field, ms: 0 };
  data.ms = performance.now() - t0;
  cache.set(key, data);
  return data;
}

function configure<T extends THREE.DataTexture>(tex: T, name: string, d: StitchFieldData): T {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  // Atlas (R4): la v de la malla por `size` es la fila; el punto ocupa [0, 1] y el borde vive más arriba (`rim.ts`).
  tex.repeat.set(1, d.size / d.rows);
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
  return configure(new THREE.DataTexture(d.normals, d.size, d.rows, THREE.RGBAFormat), "loopita-stitch-normal", d);
}

/**
 * Campo del punto y del borde (RGBA8): R = cavidad, que el material usa como `aoMap` (oscurece la luz del entorno: la
 * difusa y, con `computeSpecularOcclusion` de `three`, también su reflejo; no la directa), G = altura para el parallax
 * de `"relief"`, y B y A = dirección de la hebra (R4: brillo a lo largo de la hebra). El material base lee solo R.
 */
export function createStitchFieldMap(size: number = STITCH_NORMAL_MAP_SIZE, lean = 0): THREE.DataTexture {
  const d = stitchFieldData(size, lean);
  return configure(new THREE.DataTexture(d.field, d.size, d.rows, THREE.RGBAFormat), "loopita-stitch-field", d);
}
