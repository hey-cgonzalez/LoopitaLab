/**
 * Constantes con nombre del backend `three` (ADR 0010, secciones 6, 6b y 6c; enmiendas V-1 y V-4).
 *
 * Los valores de rendimiento son la primera calibración de T3b, **confirmada por T12 en el M1** (2026-11-15,
 * `apps/web/e2e/medir-visor-3d.ts`, cifras en `docs/qa-fase-4.md`); la medición en el equipo de referencia decide
 * (como enmiendas del ADR). Los del aspecto por fibra son valores iniciales razonables:
 * **T11c los calibra** con capturas 2D y 3D de las mismas lanas, revisadas por `catalogo-lanas` y
 * `experto-tejido`. Ninguno cambia el documento ni lo que se puede guardar.
 */
import { LIMITS, RECOMMENDED_WRITTEN_LIMITS } from "@loopitalab/pattern-core";

// ---------------------------------------------------------------- Rendimiento (sección 6 y 6c)

/**
 * Por encima de esta cantidad de puntos visibles, el nivel de detalle pasa a `"smooth"` (enmienda V-4).
 * Regla: ≥ 30 fps en `"relief"` con razón de píxeles 2 en el equipo de referencia; si no, 10.000. T12, en el M1
 * (GPU real, CPU ×4): 19.800 puntos en `"relief"` con el aspecto por fibra giran a 60 fps (el tope de la pantalla).
 */
export const LOD_STITCH_BUDGET = 20_000;

/**
 * Límite recomendado de puntos de la escena (sección 6c). Es el de `pattern-core`: el visor no lo
 * redefine. Por encima: `"smooth"` forzado, razón de píxeles 1 y "Actualizando 3D…".
 */
export const RECOMMENDED_SCENE_STITCHES: number = RECOMMENDED_WRITTEN_LIMITS.sceneStitches;

/**
 * Tope del visor (enmienda V-1): por encima no se arma la malla y se muestran las siluetas. Regla: la escena más
 * grande que se arma completa (escena, subir y primer frame) en ≤ 1 s con CPU ×4. T12, en el M1: unos 700.000
 * puntos con 50 partes distintas (el peor caso; con copias, mucho más), pero **queda en 200.000**: el tope también
 * acota la parte más grande que se rearma en el hilo principal con cada edición (R4-20; una parte de 120.000 puntos
 * tarda unos 150 ms con CPU ×4). Subirlo necesita armar la malla en un *worker* (ADR 0010, sección 6c).
 */
export const SCENE_HARD_STITCH_CAP = 200_000;

/** Razón de píxeles máxima fuera de los límites recomendados (sección 6c). */
export const DEGRADED_PIXEL_RATIO = 1;

/** Factor con que crece la capacidad reservada de los atributos cuando una malla no cabe (sección 5). */
export const RESERVE_GROWTH = 1.5;

/** Largo de la tabla por lana: `LIMITS.maxYarns` del núcleo (32). */
export const MAX_YARNS: number = LIMITS.maxYarns;

// ---------------------------------------------------------------- Aspecto por fibra (sección 6b). Calibrar en T11c.

/** Rugosidad del material base (aspecto neutro). */
export const ROUGHNESS_BASE = 0.85;
/** Cuánto baja la rugosidad con `sheen = 1`: `roughness = ROUGHNESS_BASE − FIBER_SHEEN_ROUGHNESS × sheen`. */
export const FIBER_SHEEN_ROUGHNESS = 0.4;
/** Cuánto se aclara la luz especular directa con `sheen = 1` (factor `1 + FIBER_SHEEN_SPECULAR × sheen`). */
export const FIBER_SHEEN_SPECULAR = 0.6;
/** Intensidad del borde difuso (Fresnel) con `halo = 1`: `color += FIBER_HALO_RIM × halo × fresnel × (blanco − color)`. */
export const FIBER_HALO_RIM = 0.35;
/** Cuánto suaviza el relieve el halo: `normalScale × (1 − FIBER_HALO_SOFTEN × halo)`. */
export const FIBER_HALO_SOFTEN = 0.7;
/** Cuánto marca el relieve la definición: `normalScale × (1 + FIBER_DEFINITION_RELIEF × definition)`. */
export const FIBER_DEFINITION_RELIEF = 1.0;
/** Exponente del término de Fresnel del halo. */
export const FIBER_HALO_FRESNEL_POWER = 3;

// ---------------------------------------------------------------- Relieve y resaltado

/** Intensidad base del mapa de normales del punto en `"relief"`. */
export const RELIEF_NORMAL_SCALE = 0.9;
/** Lado de la textura procedural del punto, en texeles (sin archivos de imagen). */
export const STITCH_NORMAL_MAP_SIZE = 64;
/** Oscurecimiento de la línea de borde de una vuelta en hebra delantera o trasera (C-7), solo en `"relief"`. */
export const LOOP_EDGE_SHADE = 0.35;
/** Fracción del alto del punto (desde abajo) que ocupa esa línea de borde. */
export const LOOP_EDGE_WIDTH = 0.14;
/** Luz propia (lineal) de los puntos resaltados (selección, vuelta actual del modo tejiendo). */
export const HIGHLIGHT_EMISSIVE: readonly [number, number, number] = [0.22, 0.16, 0.02];

/** Claves de caché de programa explícitas, una por nivel de detalle (enmienda V-2). */
export const PROGRAM_CACHE_KEYS = Object.freeze({ relief: "loopita-fiber-relief", smooth: "loopita-fiber-smooth" } as const);

// ---------------------------------------------------------------- Escena e iluminación (R1). Valor inicial, calibrar en R4.
//
// Ninguna de estas constantes cambia la malla ni el documento. Todas son **valor inicial, calibrar en R4** contra
// las fotos de muestras de R0 (`docs/referencia-pb-3d.md`, sección 5), con `catalogo-lanas` y `experto-tejido`.

/**
 * Intensidad del entorno (`scene.environmentIntensity`) con `RoomEnvironment` filtrado por `PMREMGenerator`. Es lo que más
 * pesa en el brillo de la pieza: con 0,55 (y la principal en 1,5) el crudo salía casi blanco. Calibrado contra `main` el 2026-11-28 (enmienda R1-14: color medio de la pieza a ΔE2000 ≤ 3 del visor anterior). Valor inicial,
 * calibrar en R4.
 */
export const ENVIRONMENT_INTENSITY = 0.3;
/**
 * Lado de cada cara del cubo con que `PMREMGenerator.fromScene` dibuja el `RoomEnvironment` (three usa 256). Con la
 * rugosidad alta de la lana el entorno se ve muy desenfocado, así que 64 alcanza, y generarlo cuesta 16 veces menos:
 * con WebGL por software (la CI), 256 dejaba unos 2 s de trabajo de GPU que caían sobre una de las primeras
 * ediciones. Valor inicial, calibrar en R4.
 */
export const ENVIRONMENT_SIZE = 64;
/** Desenfoque (sigma, en radianes) con que `PMREMGenerator.fromScene` filtra el `RoomEnvironment`. Valor inicial, calibrar en R4. */
export const ENVIRONMENT_BLUR_SIGMA = 0.04;

/**
 * Luz principal (`DirectionalLight`) **fija en el mundo**, no pegada a la cámara: dirección desde la que llega,
 * en coordenadas del mundo (+y arriba; la cámara de inicio mira desde +z, algo por encima). Arriba, a la derecha y
 * adelante de la vista de inicio. Valor inicial, calibrar en R4.
 */
export const KEY_LIGHT_DIRECTION: readonly [number, number, number] = [0.45, 0.75, 0.55];
/** Intensidad de la luz principal. Calibrado contra `main` el 2026-11-28 (enmienda R1-14: color medio de la pieza a ΔE2000 ≤ 3 del visor anterior). Valor inicial, calibrar en R4. */
export const KEY_LIGHT_INTENSITY = 0.8;
/**
 * Luz de relleno (`DirectionalLight`), también fija: llega del lado opuesto a la principal (atrás, a la izquierda y
 * un poco desde arriba), para que el lado de atrás no quede negro. Valor inicial, calibrar en R4.
 */
export const FILL_LIGHT_DIRECTION: readonly [number, number, number] = [-0.6, 0.3, -0.7];
/** Intensidad de la luz de relleno. Calibrado contra `main` el 2026-11-28 (enmienda R1-14: color medio de la pieza a ΔE2000 ≤ 3 del visor anterior). Valor inicial, calibrar en R4. */
export const FILL_LIGHT_INTENSITY = 0.3;

/** Lado, en texeles, de la textura de la sombra de contacto (como máximo 256, plan R1). Valor inicial, calibrar en R4. */
export const CONTACT_SHADOW_RESOLUTION = 256;
/**
 * Cuánto tiempo sin ediciones de forma (ms) espera el horneado de la sombra antes de rehacerse (enmienda R1-15): una
 * ráfaga de ediciones se junta en un horneado al final, y la GPU no lo hace mientras la usuaria escribe (en la CI,
 * con WebGL por software, el horneado de 60.900 puntos por tecla demoraba la respuesta del editor). Valor inicial,
 * calibrar en R4.
 */
export const CONTACT_SHADOW_SETTLE_MS = 600;
/**
 * Tope de espera (ms) del horneado diferido de la sombra después de una edición (`requestIdleCallback`, enmienda
 * R1-15): si el hilo no queda libre antes, se hornea igual. Valor inicial, calibrar en R4.
 */
export const CONTACT_SHADOW_IDLE_TIMEOUT_MS = 1000;
/** Opacidad máxima de la sombra de contacto (donde la pieza toca el suelo). Valor inicial, calibrar en R4. */
export const CONTACT_SHADOW_OPACITY = 0.5;
/** Desenfoque de cada una de las dos pasadas (horizontal y vertical), en texeles. Valor inicial, calibrar en R4. */
export const CONTACT_SHADOW_BLUR_TEXELS = 3;
/** Lado del plano de la sombra respecto de la huella de la pieza en el suelo (deja margen al desenfoque). Valor inicial, calibrar en R4. */
export const CONTACT_SHADOW_SPREAD = 1.6;
/** Alcance hacia arriba de la sombra, en radios de la esfera que envuelve la escena: lo que está más alto no oscurece. Valor inicial, calibrar en R4. */
export const CONTACT_SHADOW_REACH = 0.8;
/** Cuánto baja el plano bajo el punto más bajo de la pieza, en radios (evita que el plano parpadee con la base plana). Valor inicial, calibrar en R4. */
export const CONTACT_SHADOW_FLOOR_OFFSET = 0.004;

/**
 * Sombras propias (`shadowMap` de `three`), **apagadas** (ADR 0010: sin sombras en la v1). Con `true`, la luz
 * principal proyecta y las piezas reciben; el mapa se rehace solo cuando cambia la geometría (`autoUpdate = false`),
 * porque la luz es fija. Encenderlas cambia los programas: se mide antes (R4 o R7). Valor inicial, calibrar en R4.
 */
export const SHADOW_MAP_ENABLED = false;
/** Lado del mapa de sombras cuando `SHADOW_MAP_ENABLED`. Valor inicial, calibrar en R4. */
export const SHADOW_MAP_SIZE = 1024;

/**
 * Tone mapping. `"canvas"` = no se toca: el que fija el lienzo (r3f usa `ACESFilmicToneMapping` salvo con `flat`).
 * `"aces"` y `"agx"` fijan `ACESFilmicToneMapping` o `AgXToneMapping` al montar y lo restauran en `dispose`.
 * Nota para R4: comparar ACES (más contraste, satura y corre los rojos hacia el naranjo en las luces altas) con AgX
 * (conserva mejor el tono de lanas saturadas, algo más plano) contra las fotos de R0, con la misma lana roja de la
 * calibración (`#BA222C`). Valor inicial, calibrar en R4.
 */
export const TONE_MAPPING: "canvas" | "aces" | "agx" = "canvas";

/**
 * Nombres de los programas propios de la escena (sombra de contacto): profundidad, desenfoque horizontal y
 * vertical, y el plano. Se compilan al montar junto a los dos del material (`stats().programNames`).
 */
export const SCENERY_PROGRAM_NAMES = Object.freeze(["loopita-contact-depth", "loopita-contact-blur-h", "loopita-contact-blur-v", "loopita-contact-plane"] as const);
