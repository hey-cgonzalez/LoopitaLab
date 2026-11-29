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
import { RIM_YARN_TO_STITCH_RATIO } from "../rim.ts";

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

// ---------------------------------------------------------------- Aspecto por fibra (sección 6b). Calibradas en T11c; revisadas en R4.

/** Rugosidad del material base (aspecto neutro). */
export const ROUGHNESS_BASE = 0.85;
/** Cuánto baja la rugosidad con `sheen = 1`: `roughness = ROUGHNESS_BASE − FIBER_SHEEN_ROUGHNESS × sheen`. R4: 0,4 → 0,3 (`experto-tejido`: brillo de la seda más suave). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const FIBER_SHEEN_ROUGHNESS = 0.3;
/** Cuánto se aclara la luz especular directa con `sheen = 1` (factor `1 + FIBER_SHEEN_SPECULAR × sheen`). R4: 0,6 → 0,4 (`experto-tejido`). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const FIBER_SHEEN_SPECULAR = 0.4;
/** Intensidad del borde difuso (Fresnel) con `halo = 1`: `color += FIBER_HALO_RIM × halo × fresnel × (blanco − color)`. R4: 0,35 → 0,25 (`experto-tejido`: el lavado rosa de la pared interior del borde del mohair era excesivo). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const FIBER_HALO_RIM = 0.25;
/**
 * Halo de frente (R4, `experto-tejido`): la pelusa llena el fondo entre hebras, así que la cavidad (oclusión de la luz
 * indirecta) baja con el halo: `aoMapIntensity` efectivo = `CAVITY_OCCLUSION_INTENSITY` × (1 − `FIBER_HALO_CAVITY_FILL`
 * × halo), aplicado en el fragmento del material extendido (con halo 0 es el del base). Valor inicial; validar con
 * fotos (referencia-pb-3d §5).
 */
export const FIBER_HALO_CAVITY_FILL = 0.7;
/**
 * Halo de frente: aclara y desatura el color base sin depender del ángulo, `color += k × halo × (blanco − color)`, el
 * equivalente del `toWhite` 0,06 × halo del 2D (`stitch-render`, `fillTone`). El 2D aclara en sRGB y el sombreador en
 * lineal: para el rojo de la calibración, 0,06 en sRGB son ≈ 0,017 en lineal (por luminancia). Barrido de la razón de la
 * media del mohair contra el algodón (2D: 1,64): k 0 → 1,54; 0,02 → 1,70; 0,04 → 1,84; 0,12 → 2,25. Se toma 0,015
 * (`docs/calibracion-fibra-3d.md`). Valor inicial; validar con fotos (referencia-pb-3d §5).
 */
export const FIBER_HALO_BASE_LIGHTEN = 0.015;
/** Cuánto suaviza el relieve el halo: `normalScale × (1 − FIBER_HALO_SOFTEN × halo)`. */
export const FIBER_HALO_SOFTEN = 0.7;
/** Cuánto marca el relieve la definición: `normalScale × (1 + FIBER_DEFINITION_RELIEF × definition)`. */
export const FIBER_DEFINITION_RELIEF = 1.0;
/** Exponente del término de Fresnel del halo. */
export const FIBER_HALO_FRESNEL_POWER = 3;

// ---------------------------------------------------------------- Relieve y resaltado

/** Intensidad base del mapa de normales del punto en `"relief"`. */
export const RELIEF_NORMAL_SCALE = 0.9;
/**
 * Lado de las texturas procedurales del punto (mapa de normales y campo de alturas y cavidad), en texeles, sin archivos
 * de imagen (R3; antes 64). Generarlas cuesta del orden de decenas de ms la primera vez y se guardan en memoria por
 * tamaño y deriva (`stitchFieldTextures`): un segundo visor no las rehace (medición en el README, "Relieve").
 */
export const STITCH_NORMAL_MAP_SIZE = 256;
/** Oscurecimiento de la línea de borde de una vuelta en hebra delantera o trasera (C-7), solo en `"relief"`. */
export const LOOP_EDGE_SHADE = 0.35;
/** Fracción del alto del punto (desde abajo) que ocupa esa línea de borde. */
export const LOOP_EDGE_WIDTH = 0.14;
/** Luz propia (lineal) de los puntos resaltados (selección, vuelta actual del modo tejiendo). */
export const HIGHLIGHT_EMISSIVE: readonly [number, number, number] = [0.22, 0.16, 0.02];

// ---------------------------------------------------------------- Relieve del punto bajo por el derecho (R3)
//
// `docs/referencia-pb-3d.md` §1.2 y §1.4. Coordenadas del punto: u de 0 a 1 a lo ancho (0 = borde izquierdo visto de
// frente), v de 0 a 1 a lo alto (0 = base). H es la altura normalizada (0 = fondo; 1 = cresta más alta posible). No hay
// medidas publicadas: **todas las cifras de esta sección son supuestos**, cada una con la pregunta de la sección 5 de la
// referencia que la valida. Ninguna cambia el documento ni la malla: solo las texturas y el sombreador de `"relief"`.

/** Alto de la vuelta / ancho del punto con que se dibuja el relieve (h/w; la referencia propone 0,9 entre 0,83 y 0,95). Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 1). */
export const PB_ASPECT_H_OVER_W = 0.9;
/** E0, fondo entre hebras: H. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const PB_FLOOR_H = 0.1;
/** E1, hebra izquierda de la V: eje de abajo (u, v). E2 es su espejo (1 − u). Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const PB_LEG_BOTTOM: readonly [number, number] = [0.43, 0.1];
/** E1, hebra izquierda de la V: eje de arriba (u, v). Con h/w = 0,9 queda inclinada ≈ 16,5° de la vertical, abierta hacia arriba. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const PB_LEG_TOP: readonly [number, number] = [0.27, 0.7];
/**
 * E1 y E2: ancho de la pata abajo (en el vértice), en anchos de punto. La pata se ensancha linealmente hacia arriba: en
 * un amigurumi apretado la tela se ve densa, las V llenan el punto y se tocan con las vecinas. Supuesto, validar con
 * fotos (referencia-pb-3d §5, preguntas 3 y 4).
 */
export const PB_LEG_WIDTH_BOTTOM = 0.36;
/** E1 y E2: ancho de la pata arriba; casi toca a la del punto vecino (quedan a 0,08). Supuesto, validar con fotos (referencia-pb-3d §5, preguntas 3 y 4). */
export const PB_LEG_WIDTH_TOP = 0.46;
/** E1 y E2: H de la cresta. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const PB_LEG_H = 0.75;
/** E2v, vértice donde se juntan las dos hebras: centro (u, v). Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const PB_VERTEX_CENTER: readonly [number, number] = [0.5, 0.1];
/** E2v: H de la cresta. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const PB_VERTEX_H = 0.7;
/** E2v: radio del domo, en anchos de punto (la referencia no lo da). Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const PB_VERTEX_RADIUS = 0.2;
/** E3, fila de lazadas del tope: centro en v. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const PB_TOP_LOOPS_V = 0.88;
/** E3: semialto en v (de 0,71 a 1,05: monta sobre la base de la vuelta siguiente). Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const PB_TOP_LOOPS_HALF = 0.17;
/**
 * E3: inclinación de cada uno de sus dos lóbulos de media anchura respecto de la horizontal, en grados. El lóbulo
 * izquierdo sube hacia el centro del punto y el derecho baja (el signo tampoco tiene fuente). Supuesto, validar con fotos
 * (referencia-pb-3d §5, pregunta 3).
 */
export const PB_TOP_LOOPS_TILT_DEG = 6;
/** E3: H de la cresta (el más incierto: subir a 0,8 si las fotos muestran la fila muy marcada). Las patas montan sobre E3 (se toma el máximo). Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const PB_TOP_LOOPS_H = 0.6;
/** E4, surco entre las dos hebras: rango en v. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const PB_GROOVE_V: readonly [number, number] = [0.2, 0.62];
/** E4: ancho del surco, en anchos de punto. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const PB_GROOVE_WIDTH = 0.06;
/** E4: H del fondo del surco. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const PB_GROOVE_H = 0.3;
/**
 * Diámetro de la hebra / ancho del punto con que se convierte H en profundidad real (H × d) para las normales y el
 * parallax. Es el del borde de R2 (`RIM_YARN_TO_STITCH_RATIO`, 0,35). Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 4).
 */
export const PB_YARN_TO_STITCH_RATIO: number = RIM_YARN_TO_STITCH_RATIO;
/**
 * Cuánto de la pendiente real (H × d) llega al mapa de normales. Con 1 (la pendiente física) las hebras se leían como
 * crestas de plástico duro en las capturas de `/dev/visor-3d`: la lana es blanda y el borde de la hebra se aplana. Valor
 * inicial; validar con fotos (referencia-pb-3d §5, pregunta 3). R4 no lo movió: sin fotos no hay contra qué medir la
 * pendiente.
 */
export const PB_NORMAL_SLOPE = 0.45;

/** Cabos (plies) de cada hebra: estrías finas a lo largo del eje de la hebra. Cuántos se ven. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 4). */
export const PLY_COUNT = 4;
/** Profundidad de la estría entre cabos, en fracción de la altura de la hebra sobre el fondo. Baja amplitud. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 4). */
export const PLY_DEPTH = 0.1;
/**
 * Ángulo de torsión de los cabos respecto del eje de la hebra, en grados: las estrías cruzan la hebra en diagonal
 * (hélice), s' = s + a lo largo × tan(PLY_LAY_DEG) / r. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 4).
 */
export const PLY_LAY_DEG = 25;

/**
 * Cavidad: cuánto oscurece la oclusión derivada del campo de alturas la luz **indirecta** (el entorno), como
 * `aoMapIntensity` de `three`: la difusa y, por `computeSpecularOcclusion`, también el reflejo del entorno. No toca la luz directa. Igual en el material extendido y en el base, así que no rompe
 * "neutro = base". Valor inicial; validar con fotos (referencia-pb-3d §5).
 */
export const CAVITY_OCCLUSION_INTENSITY = 0.5;
/** Radio, en anchos de punto, del promedio local con que se mide la cavidad (cuánto más bajo está un texel que su entorno). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const CAVITY_RADIUS = 0.1;
/** Ganancia de la cavidad local (diferencia con el promedio, en H). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const CAVITY_GAIN = 2.5;
/** Peso de la profundidad absoluta (lo que está cerca del fondo E0 queda en sombra). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const CAVITY_DEPTH_WEIGHT = 0.4;

/**
 * Variación por punto (atributo `seed`): amplitud del tono (± fracción del color). Supuesto, validar con fotos
 * (referencia-pb-3d §5, pregunta 3).
 */
export const STITCH_SEED_TONE = 0.035;
/** Variación por punto: amplitud de la rugosidad (±). Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const STITCH_SEED_ROUGHNESS = 0.05;
/** Variación por punto: corrimiento del relieve a lo ancho (± fracción del punto), solo en `"relief"`. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 3). */
export const STITCH_SEED_PHASE = 0.03;
/**
 * La variación por punto y el parallax son parte del **aspecto por fibra**: escalan con
 * `smoothstep(0, FIBER_PRESENCE_RAMP, max(halo, brillo, definición))`. Con un aspecto neutro ("Colores planos" o fibra
 * desconocida) valen 0 y el material extendido sigue dando los píxeles del base (CA4-V8). Valor inicial; validar con fotos (referencia-pb-3d §5).
 */
export const FIBER_PRESENCE_RAMP = 0.25;

/**
 * Deriva de la espiral (referencia-pb-3d §2): inclinación de las columnas, en puntos por vuelta. **Sin signo con fuente**:
 * vale 0 (no se dibuja deriva) hasta tener la foto. La infraestructura existe (`spiralLean`: espejo para zurdas y para
 * una pieza tejida del revés; cizalle u' = u + lean × (v − 0,5) del relieve). Supuesto, validar con fotos
 * (referencia-pb-3d §5, pregunta 2).
 */
export const SPIRAL_LEAN_STITCHES_PER_ROUND = 0;

/**
 * Parallax (offset mapping con oclusión, pocos pasos) solo en `"relief"`: el relieve se desplaza con el ángulo de vista
 * según el campo de alturas. `false` lo apaga sin cambiar el resto. Medición en el README ("Relieve").
 */
export const PARALLAX_ENABLED = true;
/** Pasos del parallax (búsqueda lineal más interpolación entre los dos últimos). Valor inicial, calibrar en R7. */
export const PARALLAX_STEPS = 2;
/** Desplazamiento máximo del parallax, en fracción del punto (acota la vista rasante). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const PARALLAX_MAX_OFFSET = 0.12;
/** Profundidad del parallax respecto de la real ((cresta − fondo) × d). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const PARALLAX_DEPTH_SCALE = 0.6;

// ---------------------------------------------------------------- Material y halo (R4)
//
// `docs/plan-realismo-3d.md` §3 R4. Las fotos de la usuaria (referencia-pb-3d §5) todavía no existen: cada cifra de esta
// sección es un **valor inicial; validar con fotos (referencia-pb-3d §5)**, ajustado solo contra el orden entre fibras
// del 2D (`/dev/fibras-2d`) y contra el color de la lana (ΔE2000). La prueba de `three.test.ts` exige la marca.

/**
 * Relieve propio del borde (deuda de R2): las dos hebras del borde (la "V acostada", referencia §1.1 y §4), H de su
 * cresta. Igual que las patas de la V del punto. Valor inicial; validar con fotos (referencia-pb-3d §5, pregunta 5).
 */
export const RIM_STRAND_H = 0.6;
/** Borde: centro de la hebra delantera alrededor del tubo (s, 0 abajo y ½ en el lomo) en el extremo abierto de la V (u = 1); la trasera es su espejo (1 − s). Valor inicial; validar con fotos (referencia-pb-3d §5, pregunta 5). */
export const RIM_STRAND_CENTER_S = 0.27;
/** Borde: cuánto se acercan las dos hebras al lomo hacia u = 0 (el vértice de la V acostada; el lado tampoco tiene fuente). Valor inicial; validar con fotos (referencia-pb-3d §5, pregunta 5). */
export const RIM_STRAND_CONVERGE_S = 0.1;
/** Borde: semiancho de cada hebra alrededor del tubo, en fracción del perímetro (cada una cubre casi la mitad del tubo). Valor inicial; validar con fotos (referencia-pb-3d §5, preguntas 4 y 5). */
export const RIM_STRAND_HALF_S = 0.15;

/**
 * Interruptor de compilación del brillo a lo largo de la hebra y de los destellos (solo `"relief"`). Con GPU real no
 * cuestan nada medible; con WebGL por software suman unos 5 a 10 ms al frame del fixture A aunque la lana no los use
 * (las ramas se ejecutan enmascaradas). Se apaga con las mismas condiciones que el parallax (enmienda R3-9) o en la
 * calidad baja de R7. Medición en el README ("Material y halo").
 */
export const FIBER_HIGHLIGHTS_ENABLED = true;

/**
 * Brillo a lo largo de la hebra: intensidad del especular anisotrópico (Kajiya y Kay) alineado con el eje local de la
 * hebra, por el brillo **sin la parte metalizada** de la fibra (max(0, brillo − metalizado)): el lurex brilla en puntos
 * (destellos), no a lo largo de la hebra (con el brillo entero, la esfera 85/15 se veía como plástico mojado). Se suma a la luz especular directa de la principal y el relleno. Valor inicial;
 * validar con fotos (referencia-pb-3d §5).
 */
export const FIBER_STRAND_SPECULAR = 0.35;
/** Exponente del lóbulo anisotrópico (más alto = franja de brillo más fina). 20 (antes 36) da un brillo suave y largo a lo largo de la hebra en vez de rayas blancas duras (`experto-tejido`). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const FIBER_STRAND_EXPONENT = 20;

/**
 * Destellos de lurex o hilo metalizado: celdas por punto a lo ancho y a lo alto. Cada celda puede tener una chispa,
 * con posición y faceta deterministas (semilla del punto y celda). Valor inicial; validar con fotos (referencia-pb-3d §5).
 */
export const SPARKLE_CELLS_U = 4;
/** Destellos: celdas por punto a lo alto. Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const SPARKLE_CELLS_V = 3;
/** Destellos: fracción de celdas con chispa = min(1, `metallic` × `SPARKLE_DENSITY`); con 15 % de lurex, 22,5 % (unas 2 a 3 por punto de 12 celdas). Revisado por `experto-tejido` (antes 4). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const SPARKLE_DENSITY = 1.5;
/** Destellos: radio de la chispa en fracción de la celda. Revisado por `experto-tejido` (antes 0,16). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const SPARKLE_RADIUS = 0.1;
/** Destellos: inclinación máxima de la faceta de cada chispa respecto de la normal (por eso brillan a distintos ángulos). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const SPARKLE_TILT = 0.55;
/**
 * Destellos: exponente del brillo de la faceta (más alto = chispa más breve al girar). Con 220 (el primer valor) casi
 * ninguna chispa se veía: con 85/15 y un acercamiento al cilindro, 16 en unos 100 puntos; con 30, 33; con 12, 62; con 6,
 * 87 (de cerca, sobre la hebra), y la esfera sigue casi tan mate como el algodón. Valor inicial; validar con fotos
 * (referencia-pb-3d §5).
 */
export const SPARKLE_SHARPNESS = 6;
/** Destellos: intensidad de la chispa (con la luz principal). Revisado por `experto-tejido` (antes 2,5). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const SPARKLE_INTENSITY = 1.2;
/**
 * Destellos: se apagan con la distancia. La chispa se escala por 1 − smoothstep(NEAR, FAR, celdas por píxel) (`fwidth`
 * de la celda): de cerca se ve entera; cuando una celda mide menos de unos 2 px desaparece, en vez de promediarse como un
 * brillo general (la esfera entera del lurex se veía como plástico mojado). Valor inicial; validar con fotos
 * (referencia-pb-3d §5).
 */
export const SPARKLE_FADE_NEAR = 0.2;
/** Destellos: celdas por píxel a las que la chispa ya no se ve (ver `SPARKLE_FADE_NEAR`). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const SPARKLE_FADE_FAR = 0.5;

/**
 * Calidad de render por omisión. `"high"` agrega el pelaje por capas (halo ≥ `FUR_MIN_HALO`); hasta R7 (selector de
 * calidad) nadie la pide en la aplicación. Medición en el README ("Material y halo").
 */
export const RENDER_QUALITY: "standard" | "high" = "standard";
/** Pelaje por capas: halo mínimo de la lana (mohair puro, 1; alpaca, 0,5; la mezcla 70/30 con mohair, 0,3, no). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const FUR_MIN_HALO = 0.5;
/** Pelaje: capas con halo = `FUR_MIN_HALO`. Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const FUR_SHELLS_MIN = 3;
/** Pelaje: capas con halo 1 (el tope: cada capa es un dibujo más de la pieza). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const FUR_SHELLS_MAX = 6;
/** Pelaje: largo del pelo en anchos de punto (la capa de afuera). Revisado por `experto-tejido` (antes 0,26): pelos más largos. Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const FUR_LENGTH_STITCHES = 0.35;
/** Pelaje: celdas de pelo por punto a lo ancho (a lo alto, las mismas por h/w). Revisado por `experto-tejido` (antes 10). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const FUR_STRANDS_PER_STITCH = 16;
/** Pelaje: radio del pelo en la capa de adentro, en fracción de la celda (se afina hacia afuera). Revisado por `experto-tejido` (antes 0,26): pelos más finos. Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const FUR_STRAND_RADIUS = 0.18;
/** Pelaje: cuánto se aclaran las puntas (el halo del mohair se ve más claro que la hebra). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const FUR_TIP_LIGHTEN = 0.3;

/**
 * A/B del material físico (`MeshPhysicalMaterial` con `sheen`, variante `"sheen"` de `setMaterialVariant`): intensidad
 * del `sheen` con halo 1 (reemplaza el borde de Fresnel en esa variante). Valor inicial; validar con fotos
 * (referencia-pb-3d §5).
 */
export const PHYSICAL_SHEEN_HALO = 1;
/** A/B del material físico: `sheenRoughness`. Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const PHYSICAL_SHEEN_ROUGHNESS = 0.5;

/** Claves de caché de programa explícitas, una por nivel de detalle (enmienda V-2). */
export const PROGRAM_CACHE_KEYS = Object.freeze({ relief: "loopita-fiber-relief", smooth: "loopita-fiber-smooth" } as const);

// ---------------------------------------------------------------- Escena e iluminación (R1). Revisadas en R4.
//
// Ninguna de estas constantes cambia la malla ni el documento. R1 las dejó como "valor inicial, calibrar en R4" contra
// las fotos de R0; las fotos todavía no existen, así que R4 midió lo que se podía medir sin ellas (color percibido contra
// el hex de la lana, orden entre fibras contra el 2D) y las que no cambiaron quedan como **valor inicial; validar con
// fotos (referencia-pb-3d §5)** (enmienda RR4-12).

/**
 * Intensidad del entorno (`scene.environmentIntensity`) con `RoomEnvironment` filtrado por `PMREMGenerator`. Es lo que más
 * pesa en el brillo de la pieza: con 0,55 (y la principal en 1,5) el crudo salía casi blanco. R1-14 la calibró contra el
 * visor anterior (0,3). **R4 la recalibró contra el color de la lana** (enmienda RR4-9): las tres intensidades × 1,35
 * (0,3 / 0,8 / 0,3 → 0,4 / 1,08 / 0,4) bajan el ΔE2000 medio del color de cada parte contra su hex de 7,55 a unos 4,6
 * con ACES (AgX daba 9,9 a 10,4 con cualquier exposición). Valor inicial; validar con fotos (referencia-pb-3d §5).
 */
export const ENVIRONMENT_INTENSITY = 0.4;
/**
 * Lado de cada cara del cubo con que `PMREMGenerator.fromScene` dibuja el `RoomEnvironment` (three usa 256). Con la
 * rugosidad alta de la lana el entorno se ve muy desenfocado, así que 64 alcanza, y generarlo cuesta 16 veces menos:
 * con WebGL por software (la CI), 256 dejaba unos 2 s de trabajo de GPU que caían sobre una de las primeras
 * ediciones. Valor inicial; validar con fotos (referencia-pb-3d §5).
 */
export const ENVIRONMENT_SIZE = 64;
/** Desenfoque (sigma, en radianes) con que `PMREMGenerator.fromScene` filtra el `RoomEnvironment`. Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const ENVIRONMENT_BLUR_SIGMA = 0.04;

/**
 * Luz principal (`DirectionalLight`) **fija en el mundo**, no pegada a la cámara: dirección desde la que llega,
 * en coordenadas del mundo (+y arriba; la cámara de inicio mira desde +z, algo por encima). Arriba, a la derecha y
 * adelante de la vista de inicio. Valor inicial; validar con fotos (referencia-pb-3d §5).
 */
export const KEY_LIGHT_DIRECTION: readonly [number, number, number] = [0.45, 0.75, 0.55];
/** Intensidad de la luz principal. R1-14: 0,8 contra el visor anterior; R4 (RR4-9): × 1,35 contra el hex de la lana. Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const KEY_LIGHT_INTENSITY = 1.08;
/**
 * Luz de relleno (`DirectionalLight`), también fija: llega del lado opuesto a la principal (atrás, a la izquierda y
 * un poco desde arriba), para que el lado de atrás no quede negro. Valor inicial; validar con fotos (referencia-pb-3d §5).
 */
export const FILL_LIGHT_DIRECTION: readonly [number, number, number] = [-0.6, 0.3, -0.7];
/** Intensidad de la luz de relleno. R1-14: 0,3 contra el visor anterior; R4 (RR4-9): × 1,35 contra el hex de la lana. Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const FILL_LIGHT_INTENSITY = 0.4;

/** Lado, en texeles, de la textura de la sombra de contacto (como máximo 256, plan R1). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const CONTACT_SHADOW_RESOLUTION = 256;
/**
 * Cuánto tiempo sin ediciones de forma (ms) espera el horneado de la sombra antes de rehacerse (enmienda R1-15): una
 * ráfaga de ediciones se junta en un horneado al final, y la GPU no lo hace mientras la usuaria escribe (en la CI,
 * con WebGL por software, el horneado de 60.900 puntos por tecla demoraba la respuesta del editor). Valor inicial; validar con fotos
 * (referencia-pb-3d §5).
 */
export const CONTACT_SHADOW_SETTLE_MS = 600;
/**
 * Tope de espera (ms) del horneado diferido de la sombra después de una edición (`requestIdleCallback`, enmienda
 * R1-15): si el hilo no queda libre antes, se hornea igual. Valor inicial; validar con fotos (referencia-pb-3d §5).
 */
export const CONTACT_SHADOW_IDLE_TIMEOUT_MS = 1000;
/** Opacidad máxima de la sombra de contacto (donde la pieza toca el suelo). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const CONTACT_SHADOW_OPACITY = 0.5;
/** Desenfoque de cada una de las dos pasadas (horizontal y vertical), en texeles. Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const CONTACT_SHADOW_BLUR_TEXELS = 3;
/** Lado del plano de la sombra respecto de la huella de la pieza en el suelo (deja margen al desenfoque). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const CONTACT_SHADOW_SPREAD = 1.6;
/** Alcance hacia arriba de la sombra, en radios de la esfera que envuelve la escena: lo que está más alto no oscurece. Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const CONTACT_SHADOW_REACH = 0.8;
/** Cuánto baja el plano bajo el punto más bajo de la pieza, en radios (evita que el plano parpadee con la base plana). Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const CONTACT_SHADOW_FLOOR_OFFSET = 0.004;

/**
 * Sombras propias (`shadowMap` de `three`), **apagadas** (ADR 0010: sin sombras en la v1). Con `true`, la luz
 * principal proyecta y las piezas reciben; el mapa se rehace solo cuando cambia la geometría (`autoUpdate = false`),
 * porque la luz es fija. Encenderlas cambia los programas: se mide antes (R4 o R7). Valor inicial; validar con fotos (referencia-pb-3d §5).
 */
export const SHADOW_MAP_ENABLED = false;
/** Lado del mapa de sombras cuando `SHADOW_MAP_ENABLED`. Valor inicial; validar con fotos (referencia-pb-3d §5). */
export const SHADOW_MAP_SIZE = 1024;

/**
 * Tone mapping. `"canvas"` = no se toca: el que fija el lienzo (r3f usa `ACESFilmicToneMapping` salvo con `flat`).
 * `"aces"` y `"agx"` fijan `ACESFilmicToneMapping` o `AgXToneMapping` al montar y lo restauran en `dispose`.
 * Nota para R4: comparar ACES (más contraste, satura y corre los rojos hacia el naranjo en las luces altas) con AgX
 * (conserva mejor el tono de lanas saturadas, algo más plano) contra las fotos de R0, con la misma lana roja de la
 * calibración (`#BA222C`). Valor inicial; validar con fotos (referencia-pb-3d §5).
 */
export const TONE_MAPPING: "canvas" | "aces" | "agx" = "canvas";

/**
 * Nombres de los programas propios de la escena (sombra de contacto): profundidad, desenfoque horizontal y
 * vertical, y el plano. Se compilan al montar junto a los dos del material (`stats().programNames`).
 */
export const SCENERY_PROGRAM_NAMES = Object.freeze(["loopita-contact-depth", "loopita-contact-blur-h", "loopita-contact-blur-v", "loopita-contact-plane"] as const);
