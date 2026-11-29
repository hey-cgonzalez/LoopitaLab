# @loopitalab/viewer-3d

Vista 3D del amigurumi, **parte pura**: malla por punto, escena con copias y anclas, y silueta SVG. Especificación: [ADR 0010](../../docs/adr/0010-geometria-3d-amigurumi.md), secciones 3, 4, 6c y 9, y [ADR 0011](../../docs/adr/0011-posicion-de-partes-y-editor-escrito.md), sección 2 (`layout`, `copies`, `SurfaceAt`). El backend `three` está en la subruta `@loopitalab/viewer-3d/three` (T11, más abajo); el componente r3f vive en `apps/web/src/components/amigurumi/`.

- La parte pura depende solo de `@loopitalab/pattern-core`, sin dependencias de terceros (ADR 0002). La subruta `./three` usa `three` como dependencia par (`>=0.186.1 <0.187.0`; de desarrollo, 0.186.1 y `@types/three` 0.186.0, para probarla en Node sin GPU). TypeScript sin compilar; `exports` apunta a `src/index.ts`.
- **No cuenta nada propio** (regla de oro 2): la forma sale de `partProfile`, los puntos de `concreteRounds` y `expandRound`, y cuánto ocupa cada punto abajo y arriba, de `STITCHES`.
- No importa `stitch-render` ni `yarn-catalog`. `SurfaceLook` tiene la forma de `YarnLook`; lo vigila `apps/web/test/viewer-3d-surface-look.test.ts`.
- Funciones puras que nunca lanzan con documentos `savable` (G10). Sin red, sin reloj, sin almacenamiento.
- **Es una aproximación visual** (regla de oro 8): superficie de revolución sin relleno ni tensión. La interfaz lo dice junto al visor.

## API

```ts
import { buildPartMesh, buildScene, colorizePartMesh, profileToSvg, shapeSignature, surfaceFrame } from "@loopitalab/viewer-3d";
import { partProfile, shapeMetrics } from "@loopitalab/pattern-core";

const metrics = shapeMetrics(pattern.gauge, { assumed: false, gaugeStitch: "sc" });
const mesh = buildPartMesh(part, pattern.yarns.map((y) => y.id), partProfile(part, metrics));

let scene = buildScene({ pattern, metrics: () => metrics });
scene = buildScene({ pattern: editado, metrics: () => metrics, previous: scene.cache }); // solo lo que cambió
```

| Exporta | Qué hace |
|---|---|
| `buildPartMesh(part, yarnIds, profile, opts?)` | `PartMesh`: `positions`, `normals` (analíticas), `uvs` (0 a 1 por punto), `yarn` (índice de lana por vértice), `loop` (hebra por vértice), `seed` (semilla del punto, 0 a 255; R3), `indices`, `faceStitch` (punto de cada triángulo), `roundStart`, `ringPhase`, `vertexCount`, `indexCount`, `bounds`. En cm, inicio en el origen, crece hacia +z |
| `opts.limit: { roundsDone, stitchesDone }` | 3D parcial del modo tejiendo (fase 6): corta en `roundStart[roundsDone] + stitchesDone`, en puntos **producidos**. La geometría de los puntos es un prefijo exacto de la malla completa (G7, enmienda R2: sin el borde, y sin los topes que el remate invisible baja en la completa). Un `limit` que llega al último punto da la pieza completa, con remate |
| `opts.reuse: { mesh, fromRound }` | Copia el prefijo de una malla anterior de la misma parte. `fromRound` es el índice 0-based de la vuelta concreta editada y funciona como cota: la función verifica qué vueltas siguen iguales (contenido, lanas y perfil) y copia solo esas. Siempre da lo mismo que armar desde cero (G12) |
| `opts.lod` | Se acepta por contrato; la malla pura no cambia con el nivel de detalle |
| `colorizePartMesh(mesh, part, yarnIds)` | Reescribe `yarn` en el lugar para una parte con la misma `shapeSignature`. Devuelve `{ from, to }`, los vértices que cambiaron (vacío si ninguno) |
| `shapeSignature(part)` | Construcción, inicio, y puntos, hebras y rangos de cada vuelta, sin lanas. Conservadora ("pb, pb" y "2 pb" dan firmas distintas) |
| `surfaceFrame(profile, round, stitch, { mesh }?)` | `Frame`: posición (centro del borde superior del punto, "entre la V10 y la V11"), `normal`, `tangent`, `meridian` (`tangent × meridian = normal`), la vuelta y el punto usados y `clamped`. Acota fuera de rango sin lanzar (G9). Con `mesh`, usa su `ringPhase` y cae sobre el punto de la malla |
| `buildScene({ pattern, metrics, previous? })` | `{ instances, cache, notes, stitchCount, updates }`. Una malla por parte compartida entre sus copias, una matriz 4 × 4 (cm, columna mayor) por copia. `stitchCount` = Σ `roundStart.at(-1)` por instancia = `sceneStitches` de `recommendedLimitUsage` (G13) |
| `profileToSvg(profile, { widthPx?, fill?, title? })` | Silueta como SVG con relleno de color plano (la lana inicial de la parte, que pasa la aplicación). Para sin WebGL2, contexto perdido y sobre `SCENE_HARD_STITCH_CAP` |
| `AUTO_PLACEMENT_GAP_CM` | 2 cm entre piezas ubicadas de forma automática |
| `LOOP_BOTH`, `LOOP_FRONT`, `LOOP_BACK` | Valores de `PartMesh.loop` (0, 1, 2) |
| `stitchSeed(salt, round, stitch)`, `seedSalt(id)` | Semilla de un punto (R3): entero de 0 a 255, determinista desde la `id` de la parte, la vuelta concreta (0-based) y el punto dentro de la vuelta. Sin azar ni reloj |
| `RIM_*`, `INVISIBLE_FINISH_*` | Constantes del borde con volumen y del remate (R2, más abajo). **Supuestos, validar con fotos** (`docs/referencia-pb-3d.md` §5) |

Tipos: `PartMesh`, `PartMeshOptions`, `Lod`, `Frame`, `Vec3`, `SurfaceLook`, `SceneInput`, `SceneInstance`, `SceneCache` (opaca), `SceneNote`, `SceneNoteCode`, `SceneResult`, `SceneUpdate`.

## Malla: topología por punto

Se recorre `expandRound` de cada vuelta concreta con un cursor sobre lo consumido (anillo de abajo) y otro sobre lo producido (anillo de arriba). Cada punto producido tiene sus vértices (color nítido por punto):

| Punto | Abajo → arriba | Geometría |
|---|---|---|
| `sc`, `hdc`, `dc`, `tr`, `slst` | 1 → 1 | Cuadrilátero (4 vértices, 2 triángulos) |
| `inc` (de punto bajo, C-12) | 1 → 2 | Abanico: dos cuadriláteros que comparten el medio de la base (8 vértices) |
| `inc3` | 1 → 3 | Tres cuadriláteros (12 vértices) |
| `dec` | 2 → 1 | Pentágono con vértice en la posición intermedia de abajo, sin grieta (5 vértices, 3 triángulos) |
| `ch` dentro de la vuelta | 0 → 1 | Triángulo con base de ancho 0 |
| `sk` | 1 → 0 | Sin geometría: deja un hueco (F4-28) |

- **Desajuste de consumo** (borradores): las posiciones de abajo se reparten en proporción a lo consumido. La malla siempre cierra; el validador informa el error.
- **Espiral**: el anillo es una hélice continua que sube `Δz × k / n` dentro de la vuelta. Desde la V2 también el radio, el giro y la normal van del anillo anterior al suyo (`ringPoint`, T21), así que el final de cada vuelta se toca con el inicio de la siguiente. Antes solo subía la altura: en la línea de inicio de vuelta quedaba una ranura de ancho |Δr| por vuelta (1 cm en el fixture B), que en el cierre de la esfera se veía como una "lengüeta" plana. **Vueltas unidas**: anillos planos. Mismos conteos y mismo perfil en las dos (F4-10).
- **Giro por anillo** (`ringPhase`): cada anillo gira lo necesario para que, en promedio, la base y el tope de los puntos de la vuelta queden alineados. Sin eso, una vuelta con los aumentos juntos ("aum x5, 8 pb", fixture B) se tuerce: el 1,6 % del área del fixture B quedaba invertida, y con el giro queda en 5·10⁻⁶. Como en la tela, el inicio de vuelta se corre. El abanico de cada punto parte del vértice de arriba a la izquierda, o del de la derecha si la base quedó corrida hacia adelante (T21): con eso no queda área invertida en los fixtures A y B.
- **Hebra trasera o delantera**: no cambia la forma (C-7). `loop` la marca por vértice para que el backend dibuje la línea de borde en el relieve.
- **Semilla por punto** (R3, `seed`): todos los vértices de un punto, también los de su borde con volumen, llevan `stitchSeed(seedSalt(part.id), vuelta, punto)`. No depende de la lana ni de cuántas vueltas siguen: es la misma con `limit` (G7) y con `reuse` (G12; la sal va en la clave de reutilización, así que con otra `id` no se copia el prefijo), y `colorizePartMesh` no la toca.
- **Orden de los búferes** (R2): primero los vértices e índices de **todos los puntos**, vuelta por vuelta (`roundStart`); después, el borde con volumen. El borde pertenece a la última vuelta incluida, así que el rango de vértices de esa vuelta (resaltado por `gl_VertexID`) sigue siendo contiguo.
- **Borde con volumen** (R2, `rim.ts`; `docs/referencia-pb-3d.md` §4): en la vuelta abierta, un tubo de sección elíptica de alto ≈ d y grosor radial ≈ 2d (hebra delantera y trasera), centrado en el borde de arriba de los puntos, con una pinza de ≈ 0,2 d en cada límite de punto (la "V acostada"). d = `RIM_YARN_TO_STITCH_RATIO` (0,35, supuesto) × el ancho del punto de la muestra (se deduce del perfil). Sección de `RIM_SECTION_SEGMENTS` (6) lados, `RIM_SAMPLES_PER_STITCH` (3) secciones por punto, inglete en cada límite (sin grietas) y tapas en los extremos de un tramo abierto. Lee los topes de cada punto ya escritos en la malla, así que sigue la hélice, el remate y las hileras. Cada punto tiene sus vértices del tubo, con `faceStitch`, `yarn` y `loop` de su punto; `colorizePartMesh` lo recolorea. uv: u de 0 a 1 por punto a lo largo del tubo; v por largo de arco en la escala del alto de la vuelta, desde donde el tubo entra en la tela, así el relieve no se estira.
  - **Dónde**: la última vuelta de una pieza en revolución (vueltas unidas: tubo cerrado; espiral: con tapas) y la fila de arriba de un panel. Con `limit` a media vuelta, también lo que sigue abierto de la vuelta anterior (desde donde llegó la base de la vuelta a medias hasta el final), con sus propios `faceStitch`.
  - **Dónde no**: los costados y la base del panel, y la base de una pieza que empieza con cadeneta en aro (decisión R2: esos bordes son de puntos de todas las filas o de la primera vuelta; un borde al final de la malla rompería el rango contiguo del resaltado por vuelta). Tampoco en anillos muy chicos (apotema menor que 1,5 × el semigrosor del tubo, `RIM_MIN_APOTHEM_RATIO`: 3 o 4 puntos, cierres casi en punta) ni en vueltas muy fruncidas (cuerda de un punto menor que el semigrosor, `RIM_MIN_CHORD_RATIO`), donde el tubo se cruzaría consigo mismo. Las mismas condiciones se miden además sobre los **topes reales** (con el remate; enmienda R2-13 del ADR 0010): cada trozo tiene que caber junto a los ingletes de sus límites (`rimPieceFits`: largo ≥ 2 × `RIM_MITER_CLEARANCE` × semigrosor × sin(α/2) / max(½, cos(α/2))), y ningún quiebre pasa de 135° (`RIM_MAX_BEND_COS`). Un trozo parcial del tramo abierto de la vuelta anterior que no cabe se descarta (`RIM_MIN_PIECE_SPAN` queda como piso), y un punto entero que no cabe deja sin borde ese tramo. El marco del tubo es continuo a lo largo del tramo (R2-12): si la normal de los topes cambia de signo, la sección gira 180° y no se cruza.
  - **Costo**: 21 vértices y 24 triángulos por punto del borde, más 7 vértices y 6 triángulos por tapa. Fixture A y B (cierre de 6): +140 vértices (+1,9 % y +2,5 %). Un tubo abierto de 18 puntos: +392 vértices.
- **Remate** (R2, `referencia-pb-3d.md` §3): la última vuelta queda abierta (F4-35: el cierre va en `finish`, que la malla no dibuja). En espiral:
  - **Pieza completa** (sin `limit`, o con uno que llega al último punto): **remate invisible**. Los últimos `min(INVISIBLE_FINISH_STITCHES, ⌊n/3⌋)` puntos (3, supuesto; 2 en un cierre de 6) bajan de forma continua (smoothstep) hacia el anillo de abajo hasta dejar en la costura `INVISIBLE_FINISH_SEAM_RATIO` (0,1, supuesto) del alto de la vuelta, que el borde tapa: sin escalón. Bajan radio, altura, normal y, si el giro entre anillos es chico, también el giro. No cambia conteos, triángulos ni el perfil. `surfaceFrame` con `{ mesh }` sigue el remate. No hay remate si bajaría con más pendiente que `INVISIBLE_FINISH_MIN_RUN` (vueltas muy fruncidas de un borrador).
  - **Con `limit` antes del final**: se conserva el escalón del alto de la vuelta y el borde sigue la hélice hasta el punto vivo, con tapa.
  - **Vueltas unidas y hileras**: no hay escalón, no hay remate.
  - Sin relleno ni óvalo (C-13).
- **Hileras**: panel en el plano x–z que mira hacia −y. Las filas impares (índice 0-based) van de derecha a izquierda, para que el color quede donde se tejió. La base de la fila 1 es la propia fila 1.

## Escena

- **Caché**: si la parte es la misma referencia con la misma muestra y las mismas lanas, `kept`. Si cambió pero tiene la misma `shapeSignature` y muestra, `recolored` (en el lugar, con el rango). Si no, `built`, con `reuse` sobre la malla anterior (`reusedRounds`). La muestra se compara por valor (`stitchWidthCm` y `roundHeightCm`). La caché anterior se consume: las mallas recoloreadas se modifican en el lugar.
- **Posiciones**:
  - `FreeAt`: traslación por Euler XYZ (`Rx · Ry · Rz`, como `THREE.Euler` "XYZ").
  - `SurfaceAt`: `anfitrión · T(posición + normal × offsetCm) · [tangente, meridiano, normal] · giro · unión`. El giro `rotationDeg` es `[sobre la normal, sobre la tangente, sobre el meridiano]`, aplicado en ese orden. Con `attach: "start"`, el inicio de la parte va en el ancla y la pieza crece por la normal. Con `"end"`, el borde abierto (centro de la última vuelta) va en el ancla y la pieza sale hacia afuera.
  - Sin posición: en fila sobre +x, en el orden de `parts` y de las copias, separadas por `AUTO_PLACEMENT_GAP_CM`, a la derecha de las piezas libres.
  - Anclas que no se resuelven (anfitrión inexistente, ciclo o cadena de más de `LIMITS.maxLayoutDepth`; solo en documentos que no son `savable`): ubicación automática y aviso.
- **Avisos** (`notes`, nunca errores): `ANCHOR_CLAMPED`, `ANCHOR_UNRESOLVED`, `GAUGE_ASSUMED`, `SHAPE_RUFFLES`, `SHAPE_GATHERS` (anillos con `strain` distinto de 1) y `PART_TOO_LARGE`. En los de forma, la zona agrupa las vueltas en tramos contiguos (`roundsZone`: "entre la vuelta 3 y la 5", "en las vueltas 3 y 5") y el texto cierra con "Si es lo que buscas (volante, pétalo, remate), ignora este aviso." (T21, C4). Mensajes provisionales; la redacción final es de `documentador`.
- **Topes de expansión** (T20-A1): una parte que pasa los topes del validador (`exceedsExpansionLimits`, o el trabajo acumulado del documento sobre `LIMITS.maxExpansionWork`) se arma **vacía** con el aviso `PART_TOO_LARGE`. Solo pasa con documentos que no son `savable` (dañados, hostiles o sin validar): la vista no se cuelga. Cuesta lo que el texto de la parte. Al corregirla se vuelve a armar (nunca se recolorea ni se conserva la malla vacía).
- **Expansión** (T20-M1): `buildPartMesh` y `colorizePartMesh` expanden cada vuelta escrita a lo más una vez por lana inicial (dos en un rango); las vueltas de un rango comparten la lista de puntos.
- `copies` se lee como en `recommendedLimitUsage` (omitido o inválido = 1), acotado a `LIMITS.maxCopies`.

## Backend `three` (`@loopitalab/viewer-3d/three`)

ADR 0010, secciones 5, 6, 6b y 6c, con las enmiendas V-1 a V-5. Sin React: recibe el `WebGLRenderer`, la escena y la cámara del lienzo (en la aplicación, los de r3f) y dibuja bajo demanda.

```ts
import { createThreeRenderer } from "@loopitalab/viewer-3d/three";

const r = createThreeRenderer({ gl, scene, camera, invalidate, setPixelRatio: (max) => setDpr(max ?? 2) });
const policy = r.setScene(buildScene({ pattern, metrics, previous }), looks); // SceneResult cumple RendererScene
r.setLooks(looks);                                   // solo la tabla por lana (uniformes)
r.setPreviewOverride({ yarn: 0, look });             // vista previa al pasar el cursor
r.setLod("smooth");                                  // pedido; la política puede forzar "smooth"
r.pick(ndcX, ndcY);                                  // { partId, copy, stitch, roundIndex, stitchInRound, point }
r.setHighlight({ partId, copy, roundIndex });        // resaltado por gl_VertexID, sin otro programa
await r.snapshot({ width: 640, height: 480, footer: "Vista aproximada…" });
r.dispose();
```

| Exporta | Qué hace |
|---|---|
| `createThreeRenderer(opts)` | `AmigurumiRenderer`: `setScene`, `setLooks`, `setPreviewOverride`, `setLod`, `policy`, `pick`, `setHighlight`, `bounds`, `snapshot`, `setMaterialVariant` (A/B), `stats`/`resetStats` (contadores del modo de medición), `renderNow`, `dispose` |
| `PartBuffers` | Atributos reservados de una parte (capacidad × `RESERVE_GROWTH`), copia en el lugar con `addUpdateRange`, `setDrawRange`; `writeYarnRange` sube solo el rango de `yarn` |
| `createFiberMaterial`, `createYarnTable`, `writeLooks` | Material extendido (`onBeforeCompile`) con la tabla por lana en uniformes leída en el sombreador de vértices, *varyings* `flat`, `customProgramCacheKey` explícito (`loopita-fiber-relief` y `-smooth`) |
| `createBaseMaterial` | `MeshStandardMaterial` sin extender, solo para el A/B (R4-19) y la prueba "neutro = base" |
| `createSheenMaterial`, `createFurMaterial`, `furLengthCm` | R4: variante física con `sheen` (solo A/B, `setMaterialVariant("sheen")`) y material del pelaje por capas (calidad alta) |
| `buildStitchAtlas`, `stitchAtlasLayout`, `atlasNormalFrames`, `stitchSampleAt`, `stitchStrandField`, `rimSampleAt` | R4, puros: atlas de texturas (punto, guardas y borde), compensación del marco tangente, dirección de la hebra y campo del borde |
| `sparkleCell`, `sparkleHash`, `sparkleDensity`, `SPARKLE_GLSL` | R4, puros: destellos deterministas (el mismo hash en TypeScript y en GLSL) |
| `furShellCount`, `meshStitchWidthCm` | R4, puros: capas de pelaje por halo y calidad, y ancho del punto de la malla |
| `stitchHeightField`, `stitchHeightAt`, `stitchCavity`, `normalsFromHeights`, `fieldBytes`, `spiralLean` | Relieve del pb por el derecho (R3), puro: campo de alturas, cavidad, normales y deriva de la espiral con su signo |
| `createStitchNormalMap`, `createStitchFieldMap`, `stitchFieldData` | Texturas del relieve (sin archivos de imagen): normales (RGBA8) y campo (RGBA8 desde R4: cavidad, altura y dirección de la hebra), en un atlas con el borde. Los datos se generan una vez por proceso |
| `ContactShadow` | Sombra de contacto horneada (R1): plano bajo la pieza, `bake(gl, meshes, layout)`, `hide`, `dispose` |
| `viewerMode`, `viewerPolicy`, `grownCapacity`, `stitchLocation`, `vertexRangeOfStitches`, `contactShadowLayout` | Decisiones puras (sin GPU) |
| Constantes | `LOD_STITCH_BUDGET = 20_000`, `SCENE_HARD_STITCH_CAP = 200_000`, `RECOMMENDED_SCENE_STITCHES` (de `pattern-core`), `DEGRADED_PIXEL_RATIO = 1`, `RESERVE_GROWTH = 1.5`; aspecto: `ROUGHNESS_BASE`, `FIBER_SHEEN_ROUGHNESS`, `FIBER_SHEEN_SPECULAR`, `FIBER_HALO_RIM`, `FIBER_HALO_SOFTEN`, `FIBER_DEFINITION_RELIEF`, `FIBER_HALO_FRESNEL_POWER`; relieve: `RELIEF_NORMAL_SCALE`, `LOOP_EDGE_SHADE`, `LOOP_EDGE_WIDTH`, `HIGHLIGHT_EMISSIVE`; escena (R1): ver "Escena e iluminación". **Valores iniciales**: T12 calibra los de rendimiento, T11c los del aspecto y R4 los de la escena |

- **Dos programas del material** compilados al montar (con `quality: "high"`, tres: más el del pelaje, R4) (`gl.compile` con una malla de sonda, las luces reales y el entorno ya puesto), más los **cuatro de la sombra de contacto** (`SCENERY_PROGRAM_NAMES`: profundidad, desenfoque horizontal y vertical, y el plano), compilados con un horneado de sonda. En total, 6 al montar. El resaltado usa materiales con la misma clave y los mismos parámetros: comparten el programa. El A/B con `"base"` o `"sheen"` agrega sus programas al elegirlo (solo en la página de medición).
- **Neutro = base**: con halo, brillo y definición en 0, sin hebra suelta y sin resaltado, cada término suma 0 o multiplica por 1. El entorno, las luces y la sombra de contacto son los mismos objetos en las dos variantes (el A/B no hornea). El E2E compara los píxeles con `MeshStandardMaterial` (0 píxeles distintos en SwiftShader).
- **Política** (sección 6c): `full` (≤ 40.000 puntos; `"relief"` si se pide y hay ≤ `LOD_STITCH_BUDGET`), `degraded` (`"smooth"` y razón de píxeles 1) y `silhouettes` (sobre `SCENE_HARD_STITCH_CAP`: no sube nada). La reconstrucción única en curso y "Actualizando 3D…" son del controlador de la aplicación.
- `setScene` usa `updates` de `buildScene`: `kept` no sube nada; `recolored` sube solo el rango de `yarn`; `built` copia la malla en los búferes reservados.

### Escena e iluminación (R1)

Plan de realismo 3D, fase R1. No cambia la malla ni el documento. R4 revisó las constantes (eran "valor inicial, calibrar en R4"): subió las tres intensidades × 1,35 contra el hex de la lana (RR4-9) y el resto queda como **valor inicial; validar con fotos (referencia-pb-3d §5)**.

| Pieza | Qué hace | Constantes (valor inicial) |
|---|---|---|
| Entorno | `RoomEnvironment` (de `three/addons`) filtrado por `PMREMGenerator` al montar (caras de 64 px), en `scene.environment`. En el primer `setScene` con piezas (en la carga) se espera a que la GPU lo termine (lectura de un píxel): con WebGL por software cuesta del orden de 1 s y, si no, caía sobre una de las primeras ediciones. En `silhouettes` no se espera. Se restaura el entorno previo (y su intensidad) en `dispose`. Con el contexto restaurado se rehace una vez | `ENVIRONMENT_INTENSITY = 0.4` (R4; R1: 0,3), `ENVIRONMENT_BLUR_SIGMA = 0.04`, `ENVIRONMENT_SIZE = 64` |
| Luz principal | `DirectionalLight` **fija en el mundo** (arriba, a la derecha y adelante de la vista de inicio). Ya no va pegada a la cámara | `KEY_LIGHT_DIRECTION = [0.45, 0.75, 0.55]`, `KEY_LIGHT_INTENSITY = 1.08` (R4; R1: 0,8) |
| Relleno | `DirectionalLight` fija del lado opuesto (atrás, a la izquierda, algo desde arriba). Reemplaza a la `HemisphereLight` | `FILL_LIGHT_DIRECTION = [-0.6, 0.3, -0.7]`, `FILL_LIGHT_INTENSITY = 0.4` (R4; R1: 0,3) |
| Sombra de contacto | Plano horizontal bajo la pieza (`contactShadowLayout`). Cámara ortográfica desde el suelo hacia arriba que dibuja las piezas con un material de profundidad (alfa = cercanía al suelo) a un `WebGLRenderTarget` de 256², más desenfoque horizontal y vertical (`HorizontalBlurShader` y `VerticalBlurShader` de los addons) | `CONTACT_SHADOW_RESOLUTION = 256`, `CONTACT_SHADOW_OPACITY = 0.5`, `CONTACT_SHADOW_BLUR_TEXELS = 3`, `CONTACT_SHADOW_SPREAD = 1.6`, `CONTACT_SHADOW_REACH = 0.8`, `CONTACT_SHADOW_FLOOR_OFFSET = 0.004` |
| Sombras propias | `shadowMap` **apagado**. Con la opción `shadowMap: true` (o la constante), la luz principal proyecta (PCF suave), las piezas proyectan y reciben, y el mapa se rehace solo cuando cambia la geometría (`autoUpdate = false`). Sin medir: no se enciende antes de R4 o R7 | `SHADOW_MAP_ENABLED = false`, `SHADOW_MAP_SIZE = 1024` |
| Tone mapping | `"canvas"` deja el del lienzo (r3f: `ACESFilmicToneMapping`). La opción `toneMapping: "aces" \| "agx"` lo fija antes de compilar y `dispose` lo restaura. **R4 comparó ACES y AgX contra el hex de la lana**: AgX queda peor con cualquier exposición (ΔE2000 medio 9,9 a 10,4 contra 4,5 a 7,6), así que sigue ACES | `TONE_MAPPING = "canvas"` |

- **Exposición** (enmiendas R1-14 y RR4-9): el color de la pieza tiene que parecerse al de la lana. R1 la calibró contra el visor anterior (0,3 / 0,8 / 0,3), que ya dejaba el crudo unos 10 ΔE2000 más oscuro que su hex. R4 la calibró contra el hex: × 1,35 (0,4 / 1,08 / 0,4) baja el ΔE2000 medio contra el hex de 7,55 a 4,62. La E2E "la exposición conserva el color de la lana" fija la referencia de R4 (ΔE2000 ≤ 4 por parte y ≤ 3 de promedio) y exige ΔE2000 contra el hex ≤ 9 por parte, ≤ 7 de promedio y ≤ 4 en el rojo de la calibración en algodón. Tabla completa en `docs/calibracion-fibra-3d.md`.
- **Por qué la luz principal queda fija y no sigue a la cámara**: la sombra de contacto (y las sombras propias, si se encienden) quedan coherentes con la luz sin trabajo por frame; la pieza se ve como un objeto sobre la mesa, y al girarla el sombreado se mueve y ayuda a leer el volumen; y el sombreado ya no depende del zoom (la luz anterior iba pegada a la cámara pero apuntaba al origen del mundo). El costo: de espaldas el relieve se lee con menos contraste. Para que no quede negro, el relleno llega del lado opuesto y el entorno aporta luz de todos lados (E2E "de espaldas": brillo medio ≥ 0,5 del de frente).
- **Cuándo se hornea la sombra**: solo cuando cambió la geometría (partes nuevas, quitadas o rearmadas, copias o matrices distintas), que es lo único que cambia los `bounds`. Una escena nueva (partes agregadas o quitadas, la primera, la vuelta desde siluetas, el contexto restaurado) se hornea al momento. Una edición de piezas que ya estaban se **difiere** (enmienda R1-15): se hornea cuando la geometría lleva `CONTACT_SHADOW_SETTLE_MS` (600 ms) sin cambiar y el hilo queda libre (`requestIdleCallback`, tope `CONTACT_SHADOW_IDLE_TIMEOUT_MS`), así una ráfaga de ediciones se junta en un horneado y la GPU no lo hace mientras la usuaria escribe. `snapshot` hornea lo pendiente; `stats().contactShadowPending` lo informa; la opción `scheduleIdle` lo reemplaza en las pruebas. Nunca con `setLooks`, `setPreviewOverride`, `setHighlight`, `setMaterialVariant`, `setLod`, `recolored` ni `kept` (contador `contactShadowBakes` de `stats`). En modo `silhouettes` y sin partes, el plano se oculta sin dibujar nada. El horneado usa mallas sustitutas que comparten la geometría, en una escena propia: no sube atributos, no corre el `onAfterRender` de la escena de la aplicación y no toca capas ni materiales de las piezas.
- **Fuera de `pick` y `bounds`**: `pick` solo intersecta las mallas de las partes (y el plano además no se puede intersectar) y `bounds` solo mide las partes. `snapshot` dibuja el lienzo: incluye entorno, luces y sombra.
- **`dispose`** quita las luces y el plano, libera el entorno (el `WebGLRenderTarget` del PMREM entero, no solo su textura), los dos destinos de la sombra y sus materiales, y restaura `scene.environment`, `scene.environmentIntensity`, el fondo, el tone mapping y, si se encendieron, los ajustes de `shadowMap`.
- `stats()` agrega `contactShadowBakes` (acumulado), `environment` y `contactShadow` (si la sombra está visible).

### Relieve del punto bajo (R3)

Plan de realismo 3D, fase R3; dominio en `docs/referencia-pb-3d.md` §1.2, §1.4 y §2. **Las fotos de la usuaria (referencia §5) todavía no existen**: cada cifra de forma es una constante con nombre marcada "supuesto, validar con fotos (referencia-pb-3d §5, pregunta N)" (regla de oro 6), y las de render, revisadas en R4, son "valor inicial; validar con fotos (referencia-pb-3d §5)". No cambia el documento ni la forma de la malla.

| Pieza | Qué hace | Constantes |
|---|---|---|
| Campo de alturas | Reemplaza la "V de jersey" (referencia §0: error de dominio). E0 fondo (H 0,10; menos del 25 % del punto, 19 % medido); E1 y E2, las hebras de la V, cápsulas redondas de (0,43; 0,10) a (0,27; 0,70) y su espejo, que **se ensanchan hacia arriba** (de 0,36 a 0,46 del punto: arriba quedan a 0,08 de las del punto vecino y abajo se funden), H 0,75 (el máximo del campo), inclinadas ≈ 16,5° y **abiertas hacia arriba**; E2v, el vértice (0,5; 0,10), radio 0,20, H 0,7; E3, la fila de lazadas del tope (v 0,71 a 1,05, dos lóbulos inclinados ±6°, H 0,6), sobre la que montan las patas; E4, el surco al centro (v 0,20 a 0,62, ancho 0,06, H 0,3). Revisado por `experto-tejido` sobre las capturas: la primera versión daba "V finas sobre papel" (fondo cerca del 55 %). Distancias en anchos de punto con v escalada por h/w = 0,9 (§1.4). **Periódico en u y en v**: sin costura entre puntos, y E3 empalma con la base de la vuelta siguiente | `PB_*` (supuestos, preguntas 1, 3 y 4) |
| Cabos | Estrías finas **en hélice** que cruzan cada hebra en diagonal (también en E3), de baja amplitud. Las dos patas tienen la misma torsión: el campo es simétrico entre E1 y E2 solo sin cabos | `PLY_COUNT = 4`, `PLY_DEPTH = 0.1`, `PLY_LAY_DEG = 25` (supuestos, pregunta 4) |
| Normales | Pendiente real (H × d, d = 0,35 del ancho) por `PB_NORMAL_SLOPE` (0,45: con la pendiente física las hebras se leían como plástico duro) | `PB_YARN_TO_STITCH_RATIO`, `PB_NORMAL_SLOPE` |
| Cavidad | Del mismo campo: lo que está más bajo que su entorno y lo que está cerca del fondo. Va en el canal R de la textura del campo y entra como `aoMap` de `three`: **solo oscurece la luz indirecta** (el entorno): la difusa y, por `computeSpecularOcclusion` de `three`, el reflejo del entorno; nunca la luz directa. La usan el material extendido **y el base** | `CAVITY_OCCLUSION_INTENSITY = 0.5`, `CAVITY_RADIUS = 0.1`, `CAVITY_GAIN`, `CAVITY_DEPTH_WEIGHT = 0.4` |
| Variación por punto | El atributo `seed` varía levemente el tono (± 3,5 %), la rugosidad (± 0,05) y, en `"relief"`, corre el relieve a lo ancho (± 0,03 del punto) | `STITCH_SEED_TONE`, `STITCH_SEED_ROUGHNESS`, `STITCH_SEED_PHASE` (supuestos, pregunta 3) |
| Parallax | Solo en `"relief"`: offset mapping con oclusión de `PARALLAX_STEPS` pasos (búsqueda lineal e interpolación) sobre la altura del canal G del campo, con el marco de derivadas de `three` (`tbn`); acotado a `PARALLAX_MAX_OFFSET` del punto. `"smooth"` y `silhouettes` no cambian | `PARALLAX_ENABLED = true`, `PARALLAX_STEPS = 2`, `PARALLAX_MAX_OFFSET = 0.12`, `PARALLAX_DEPTH_SCALE = 0.6` |
| Deriva de la espiral | Infraestructura sin signo: `spiralLean(lean, { handedness, insideOut })` invierte el signo para la zurda y para una pieza tejida del revés; el campo se cizalla u' = u + lean × (v − 0,5). Con **`SPIRAL_LEAN_STITCHES_PER_ROUND = 0`** hoy no se dibuja deriva (el signo no tiene fuente, pregunta 2). El renderer acepta `handedness?: "right" \| "left"` | `SPIRAL_LEAN_STITCHES_PER_ROUND = 0` |

- **Orientación**: las `DataTexture` tienen `flipY = false`, así que la fila 0 es v = 0 (la base del punto); v crece hacia +z en la malla y la V se abre hacia arriba (si saliera al revés se vería la π del revés, referencia §1.2). Lo fija una prueba.
- **Presencia de fibra**: la variación por punto y el parallax son parte del aspecto por fibra y escalan con `smoothstep(0, FIBER_PRESENCE_RAMP, max(halo, brillo, definición))`. Con el aspecto neutro ("Colores planos" o una fibra desconocida) valen 0 exacto: **"neutro = base" se mantiene sin redefinir** (la cavidad y las normales nuevas las tienen los dos materiales). Con "Colores planos" no hay variación de tono por punto, como corresponde a "solo su color".
- **Recolorear** no toca `seed` (no depende de la lana): sigue subiendo solo el rango de `yarn` (CA4-P1, P8 y P10). `PartBuffers` sube `seed` con la malla (7 atributos en vez de 6): 1 byte más por vértice (de 34 a 35, +2,9 %), sin cambiar la capacidad reservada.
- **Dos programas** como antes (`loopita-fiber-relief` y `-smooth`): los términos nuevos son `#define` fijos y uniformes; la cavidad (`USE_AOMAP`) es parte del programa de `"relief"` desde el montaje.
- **Texturas** de 256² (antes 64²), RGBA8 las normales y RG8 el campo, con mipmaps: unos 520 KB de GPU entre las dos (antes unos 22 KB). **Desde R4**, un atlas de 256 × 448 RGBA8 las dos (ver "Material y halo"). Generar los datos cuesta unos 20 ms de CPU en Node (13 a 15 ms el campo de alturas y 5 a 6 ms la cavidad, las normales y el empaquetado, en un M1); se guardan en memoria por tamaño y deriva, así que un segundo visor (o el contexto restaurado) no los rehace. `stats().stitchFieldMs` informa lo que costó en el montaje (0 si venían de la memoria).

### Material y halo (R4)

Plan de realismo 3D, fase R4. **Sin fotos de la usuaria**: cada cifra nueva es **valor inicial; validar con fotos (referencia-pb-3d §5)** (lo exige `test/r4-material.test.ts`), calibrada solo contra el orden entre fibras del 2D y contra el hex de la lana (`docs/calibracion-fibra-3d.md`). Enmiendas RR4-1 a RR4-20 en `docs/enmiendas/adr-0010-r4.md` (RR4-15 a RR4-20: revisión de `experto-tejido` sobre las capturas).

| Pieza | Qué hace | Constantes |
|---|---|---|
| Relieve propio del borde | El tubo del borde (R2) ya no repite la V del punto: tiene su campo, la fila de lazadas acostada (las dos hebras de la "V acostada", la delantera y la trasera, que se juntan sobre el lomo hacia un lado del punto), con cabos. Va en un **atlas** de texturas: filas `[0, 256)` el punto, 64 de guarda (copia del punto, lo que lee el parallax al pasarse del tope), 64 el borde y 64 de guarda (el final del punto), con `repeat.y = 256 / 448`. La uv del borde vive en v > 1 + `RIM_UV_GUARD` (la marca que ya lo distinguía: sus vértices eran los únicos con v > 1), por fracción del perímetro. Los dos materiales leen el mismo atlas: **"neutro = base" no cambia** y "Colores planos" también ve el borde nuevo | `RIM_STRAND_*`, `RIM_UV_GUARD = 0.125`, `RIM_UV_SPAN = 0.25`, `RIM_UV_EDGE` |
| Marco tangente | `three` arma el marco del mapa de normales con las derivadas de las uv (T ∝ ∇u, B ∝ ∇v, divididos por el mayor). Con el atlas, B se acorta (en el borde, a ≈ 0,1: el tubo se veía liso). Las normales se hornean con y / (razón que aplica `three`) y z por el cambio de escala (`atlasNormalFrames`): el punto se ve como en R3 y el borde con su pendiente física | — |
| Brillo a lo largo de la hebra | Lóbulo de Kajiya y Kay con la luz principal, alineado con el eje local de la hebra (las patas de la V, E3 y las hebras del borde), por el brillo **sin la parte metalizada** (max(0, brillo − metalizado): el lurex brilla en puntos, RR4-15) y la presencia de fibra. La dirección sale del campo (canales B y A del atlas, en ángulo doble por su peso: se filtra sin anularse) y se lleva a la superficie con el marco de las derivadas: **sin atributos nuevos** | `FIBER_STRAND_SPECULAR = 0.35`, `FIBER_STRAND_EXPONENT = 20`, `FIBER_HIGHLIGHTS_ENABLED` |
| Destellos | Chispas discretas del lurex: `SPARKLE_CELLS_U × SPARKLE_CELLS_V` celdas por punto, cada una con chispa según un hash entero de la semilla del punto (`seed`, R3) y la celda; centro y faceta propios, así que brillan solo cuando reflejan la luz principal; solo sobre la hebra (peso del campo) y se apagan con la distancia (`fwidth` de la celda): a escala de pieza el 85/15 queda casi tan mate como el algodón. Por el metalizado de `yarnLook` (nivel `destello` de `yarn-catalog`, hoy solo el lurex). El hash es el mismo en TypeScript (`sparkleCell`, la referencia de las pruebas) y en GLSL (`SPARKLE_GLSL`). Apagados con el aspecto neutro | `SPARKLE_*` |
| Pelaje por capas | Solo con **`quality: "high"`** (opción del renderer; por omisión `RENDER_QUALITY = "standard"`, la aplicación no la pide hasta R7) y halo ≥ `FUR_MIN_HALO`. Una `InstancedMesh` por copia con la geometría de la parte y una instancia por capa (`gl_InstanceID`), desplazada por la normal hasta `FUR_LENGTH_STITCHES` × el ancho del punto (`meshStitchWidthCm`); pelos por celda deterministas que se afinan hacia afuera (lo demás se descarta). Capas: `furShellCount` (de 3 con halo 0,5 a 6 con halo 1); el sombreador descarta las que la lana de cada vértice no tiene. Su programa (`loopita-fur`) se compila al montar. Solo con el material del visor, en `"relief"` y en el modo completo. **Fuera de `pick`, `bounds` y la sombra de contacto** (grupo aparte); se libera en `dispose`. Cambiar la lana cambia la cantidad de capas: no sube atributos ni compila | `FUR_*` |
| Halo de frente | La pelusa actúa también de frente y en calidad estándar: la cavidad baja con el halo (`aoMapIntensity` × (1 − `FIBER_HALO_CAVITY_FILL` × halo), en el fragmento) y el color se aclara sin depender del ángulo (`FIBER_HALO_BASE_LIGHTEN`, 0,015 en lineal, el equivalente del `toWhite` 0,06 del 2D). Con halo 0 no cambian nada ("neutro = base") | `FIBER_HALO_CAVITY_FILL = 0.7`, `FIBER_HALO_BASE_LIGHTEN = 0.015`, `FIBER_HALO_RIM = 0.25` |
| A/B físico | `setMaterialVariant("sheen")`: el material extendido sobre `MeshPhysicalMaterial` con `sheen` (color por el halo) **en lugar** del borde de Fresnel. Sus programas se compilan al elegirlo. **No se adopta** (RR4-1): mismo costo, pero aclara y desatura toda la pieza en vez del borde | `PHYSICAL_SHEEN_*` |

- **Programas al montar**: 2 del material (`"standard"`) más los 4 de la escena, como en R1 y R3; con `"high"`, 3 del material.
- **Recolorear** sigue subiendo solo el rango de `yarn`, también con pelaje (las capas usan la geometría de la parte).
- **Memoria de GPU**: el atlas (256 × 448, RGBA8 las normales y el campo, con mipmaps) suma unos 1,22 MB por visor (R3: unos 520 KB). Generar los datos cuesta unos 30 ms de CPU la primera vez (antes unos 20).
- **Costo** (M1, `renderCost` p50 del fixture A, `main` contra R4 alternando servidores): con GPU real, sin diferencia medible (2,4 a 4,0 ms contra 2,8 a 3,2 ms; 60 fps al girar, también con 20.000 puntos y con el pelaje). Con SwiftShader (DPR 1), `"relief"` con fibra de 40 a 42 ms a 47 a 54 ms según la lana después de la revisión de `experto-tejido` (antes, de 44 a 46 ms a 53 a 63 ms, +18 % a +39 %; las ramas del brillo y los destellos se ejecutan enmascaradas aunque la lana no los use); la base y `"smooth"` no cambian. El pelaje en SwiftShader multiplica el frame (fixture B con mohair, de unos 40 ms en calidad estándar a 100 a 116 ms en calidad alta, después de la revisión de `experto-tejido`; RR4-10): es de calidad alta, para GPU real.

## Pruebas

```sh
node --test "test/**/*.test.ts"
SEED=7 node --test "test/**/*.test.ts"
SEED=99999 node --test "test/**/*.test.ts"
```

- `mesh.test.ts`: topología, F4-10, F4-28, C-7, hileras, borradores, `colorizePartMesh` y `shapeSignature`.
- `property.test.ts`: G4 a G13 con los documentos v2 al azar del generador de `pattern-core` y muestras al azar. G12 exige que la copia del prefijo se aplique en al menos un cuarto de los casos.
- `scene.test.ts`: F4-58, anclas, ubicación automática, caché (CA4-P6) y avisos (con C3 y C4 de T21: "ganchillo", zonas por tramos contiguos y "ignora este aviso").
- `r3-relieve.test.ts`: R3. Campo de alturas (rango, periódico en u y en v, simétrico, E3 sobre E0, V abierta hacia arriba con `flipY = false`, surco bajo las hebras, cabos), cavidad, texturas en memoria, marca de supuesto en cada constante, deriva (con 0 no hay cizalle; zurda y del revés invierten el signo; cizalle y espejo con valores no nulos), semilla (determinista, la misma en los vértices de un punto y su borde, G7 con `limit`, G12 con `reuse` y con otra `id`, recolorear no la toca ni la sube) y material (atributo `seed`, parallax solo en `"relief"`, cavidad igual en el extendido y el base, renderer con `handedness`).
- `r4-material.test.ts`: R4. Dirección de la hebra (eje de las patas y de E3, peso, periodicidad, ángulo doble), campo del borde (periódico, hebras a los lados del lomo, V acostada), atlas (guardas, s = 0 igual a s = 1, la guarda alcanza para el parallax), uv del borde fuera de [0, 1] en documentos al azar con y sin `limit`, destellos (deterministas, densidad por metalizado, el mismo hash que el GLSL), capas de pelaje por halo y calidad, ancho del punto, el renderer con calidad estándar y alta (pelaje compilado al montar, solo con halo ≥ 0,5, fuera de `pick`, `bounds` y la sombra, recolorear solo `yarn`, `dispose`), la variante física y la marca de cada constante.
- `qa-r3.test.ts`: QA de R3. Semilla con `limit` en documentos al azar (también el tramo abierto de la vuelta anterior), caché del campo compartida entre renderers (texturas propias, datos sin escribir, liberar uno no toca al otro), recolorear en el renderer sin subir `seed` ni programar el horneado de la sombra, corrimiento de uv declarado antes de usarse y sin lecturas sin corregir, presencia de fibra 0 con el aspecto neutro. Incluye una falla de R2 anterior a R3 (trozo muy corto del tramo abierto junto a un inglete, semilla 400858), que era `todo` y cerró la enmienda R2-13.
- `r2-borde.test.ts`: R2. El borde existe solo en la vuelta abierta (y lo que sigue abierto de la anterior con `limit`), cubre cada punto de la última vuelta, sin triángulos degenerados, área invertida, NaN ni secciones que se cruzan, y con los tramos cerrados empalmados vértice a vértice (`test/support/rim.ts`); semillas de la deuda R2-D1 y R2-D2 y un barrido fijo (`R2_RIM_SWEEP`, `R2_RIM_RUNS`); remate sin escalón en la pieza completa y escalón con `limit`; lana y `faceStitch` del borde con `colorizePartMesh`; `reuse` sin arrastrar el borde ni el remate; `surfaceFrame` sobre los puntos rematados; resaltado por vuelta sin tocar otras vueltas. Con piezas al azar y documentos v2 al azar.
- `t21-espiral.test.ts`: hélice continua (sin ranura en la línea de inicio de vuelta), sin área invertida en los fixtures y borde de la última vuelta sin triángulos degenerados ni cruces, también con piezas redondas al azar.
- `svg.test.ts`: siluetas.
- `three.test.ts`: backend `three` sin GPU (política, capacidad, atributos en el lugar, tabla por lana, parche del material, relieve procedural, límites entre paquetes) y la escena de R1 con un `WebGLRenderer` falso (`test/support/fake-gl.ts`): entorno antes de `gl.compile`, luces fijas, horneado solo con cambios de geometría, nada en `silhouettes`, sombra fuera de `pick` y `bounds`, `dispose`, contexto restaurado, sombras propias y tone mapping detrás de su opción.
- `t20-hostiles.test.ts`: `buildScene` con los documentos hostiles de la revisión T20 (`pattern-core/test/support/hostile.ts`) en menos de 50 ms (100 en CI; `T20_TIME_FACTOR`), `PART_TOO_LARGE` por parte y por documento, y "un rango da la misma malla que sus vueltas escritas una por una".
- `perf.test.ts`: guardia CA4-P6. Falla si el **mínimo** de hasta 200 muestras de `partProfile`, `buildPartMesh` (fixture A) o `buildScene` (escenario de referencia, completa y con una parte editada) supera 3 veces la referencia (6 en CI; `VIEWER_3D_PERF_FACTOR` la cambia). Usa el mínimo y no la mediana porque el ruido de la máquina solo suma tiempo (G-E6); informa mínimo y mediana. Con `node --expose-gc` fuerza GC entre lotes (opcional).

### Rendimiento: método de la guardia

El mínimo de las muestras es robusto ante procesos vecinos y runners compartidos. Con 20 procesos ocupados sobre 8 núcleos, la mediana de un lote hacía fallar 13 de 60 ejecuciones; con el mínimo, 0 de 360. Sensibilidad: falla cuando el costo sostenido sube unas 6 a 8 veces (factor 3); un aumento de ×2 no cruza los topes, que son el doble de lo medido por el factor.

### Referencia de rendimiento (R4-19)

Medida el 2026-11-14 en un Apple M1 (8 núcleos, 8 GB) con Node 24.16. Son medianas de 15 corridas, en 3 ejecuciones.

| Paso | Medido | Registrado (× 2) | Presupuesto del ADR |
|---|---|---|---|
| `partProfile`, fixture A | 0,045 ms | 0,1 ms | 3 ms (con `concreteRounds`) |
| `buildPartMesh`, fixture A (1.800 puntos, 7.254 vértices, 3.654 triángulos) | 0,72 a 0,90 ms | 1,8 ms | 10 ms |


Con R2 (borde y remate), medido el 2026-11-28 en otro equipo de desarrollo, alternando procesos con `main` (5 corridas del método de `perf.test.ts`) y en régimen (1.000 llamadas calentadas):

| Paso | `main` | R2 | En régimen, `main` → R2 | Presupuesto del ADR |
|---|---|---|---|---|
| `buildPartMesh`, fixture A (R2: 7.394 vértices, 3.810 triángulos) | 0,87 a 0,90 ms | 0,90 a 1,04 ms | — | 10 ms |
| `buildScene` completa | 2,01 a 2,41 ms | 2,65 a 3,02 ms | 1,53 → 1,70 ms (+11 %) | — (R2-11) |
| `buildScene` con una parte editada | 0,37 a 0,69 ms | 0,69 a 0,71 ms | 0,27 → 0,30 ms (+11 %) | 3 ms |

| `buildScene` completa (14 instancias, 4.036 puntos) | 1,6 a 1,75 ms | 3,5 ms | — |
| `buildScene` con una parte editada (1 malla reconstruida, prefijo reutilizado) | 0,41 a 0,50 ms | 1 ms | 3 ms |

## Limitaciones conocidas

- Superficie de revolución: un hocico o una barriga con aumentos de un solo lado se ven simétricos. No hay relleno ni aplanado, y una oreja "sin rellenar" se ve como un tubo abierto.
- Vueltas con puntos de distinto alto no deforman el anillo (sección 1 del ADR).
- `surfaceFrame` sin `{ mesh }` no conoce `ringPhase`: queda sobre la superficie, pero no necesariamente sobre el punto pedido. `buildScene` siempre pasa la malla del anfitrión.
- Con un desajuste grande de consumo, o con aumentos o disminuciones extremos (la tela ondula o frunce y el perfil se acota), la superficie de revolución se pliega y parte del área queda invertida. En los fixtures A y B no queda nada invertido.
- **Borde y remate (R2) son supuestos sin fotos**: d / ancho del punto (0,35), alto ≈ d, grosor ≈ 2d, pinza 0,2 d, 3 puntos de remate y costura de 0,1 del alto (`referencia-pb-3d.md` §5, preguntas 4, 5 y 6). El modelo no sabe cómo se remató la pieza (`finish` es texto): una pieza que se cierra con dism y se cose igual lleva borde sobre el agujero, y el remate con pd (bulto de ≈ d) no se dibuja.
- El borde no cubre los costados ni la base del panel, ni la base de una cadeneta en aro; no se dibuja en anillos de 3 o 4 puntos ni en vueltas muy fruncidas.
- Con `limit` a media vuelta, el resaltado de la vuelta anterior no incluye el tramo de borde que sigue abierto sobre ella (va al final de la malla); el de la vuelta a medias sí incluye su borde.
- Un perfil plano que crece y decrece de golpe (por ejemplo "aum x6" y luego "dism x6") pliega la hélice en espiral: algunos triángulos de la última vuelta quedan de área 0. Es anterior a R2.
- La última vuelta abierta de un cierre de 6 puntos sube casi recta (el perfil de `pattern-core` mantiene el alto de la vuelta con poco cambio de radio): se ve como un cuello corto sobre el remate.
- **Escena (R1)**: el suelo es implícito (solo la sombra de contacto, sin plano visible ni reflejos). La sombra es la misma desde cualquier ángulo y no depende de la luz principal; una pieza que flota (ubicada sobre otra) hace sombra en el suelo de la escena, no sobre la pieza de abajo. Con varias piezas en fila, el plano cubre la huella de toda la escena con 256² texeles: con escenas muy anchas la sombra se ve más borrosa. Después de una edición de forma, la sombra se ve desactualizada unos 600 ms (R1-15); el horneado cuesta 0,1 a 0,3 ms de CPU con el fixture A. Con WebGL por software, el entorno deja una tarea larga de cerca de 1 s en la carga (la espera del primer `setScene` con piezas) y el frame cuesta más (de unos 25 a unos 35–45 ms con el fixture A); con GPU real, sin medir todavía (R7). Un panel plano de pie casi no hace sombra (desde el suelo se ve de canto). Todos los valores son iniciales: R4 subió las intensidades contra el hex y el resto queda para las fotos.
- **Relieve del pb (R3) sin fotos**: todas las cifras del campo (posición, ancho y altura de cada elemento, h/w = 0,9, cabos) y de la variación por punto son supuestos (`docs/referencia-pb-3d.md` §5, preguntas 1, 3 y 4). La tabla §1.2 ya se ajustó una vez (fondo de 55 % a 19 %) contra capturas, no contra fotos. Es solo relieve por textura: la silueta sigue lisa y el borde de la pieza no muestra las hebras.
- **Deriva de la espiral**: no se dibuja (`SPIRAL_LEAN_STITCHES_PER_ROUND = 0`, sin signo con fuente). La infraestructura solo cizalla la textura; el corrimiento del anillo no está hecho, y con un valor distinto de 0 la textura saltaría en el límite entre vueltas. La aplicación no pasa `handedness` (no hay una preferencia "tejo con la izquierda": "Tejer en espejo" es otra cosa) y el modelo no sabe si una pieza se tejió del revés.
- **Variación por punto y parallax** son parte del aspecto por fibra: con "Colores planos" o una fibra desconocida no se ven. Las copias de una parte comparten la malla, así que tienen la misma variación (las dos orejas iguales). La hebra delantera o trasera sigue siendo solo una línea.
- **Material y halo (R4) sin fotos**: el relieve del borde (dónde se juntan las dos hebras de la V acostada; de qué lado, sin fuente), el brillo de la hebra, los destellos y el pelaje son valores iniciales por validar con fotos. El brillo de la hebra y los destellos solo usan la luz principal (el relleno llega de atrás). El pelaje es por capas con descarte (sin transparencia): de cerca se ve granulado, y no se ve con `"smooth"` ni fuera de los límites recomendados. Con WebGL por software, el brillo de la hebra y los destellos cuestan aunque la lana no los use (se apagan con `FIBER_HIGHLIGHTS_ENABLED`); el pelaje cuesta unas 2,5 veces el frame. La variación por punto, el brillo de la hebra, los destellos y el pelaje no están con "Colores planos"; el relieve del borde sí.
- **Cavidad** solo en la luz indirecta (`aoMap`): con la luz principal de frente casi no se nota. La pieza quedaba hasta 2 L\* más oscura que antes de R3; R4 subió la exposición contra el hex de la lana (RR4-9).
- **Costo del parallax en WebGL por software** (la CI): el frame del fixture A en `"relief"` pasa de unos 25 a unos 40 ms y el giro de 35 a 25 fps (con GPU real no cambia: unos 3 ms y 60 fps en un M1). Con `PARALLAX_ENABLED = false` vuelve a unos 28 ms.
- **Backend `three`**: `pick` devuelve la vuelta concreta (0-based), no el número visible; la aplicación lo traduce con `concreteRounds`. La captura (`snapshot`) dibuja el lienzo actual escalado (no un render a otra resolución). El resaltado cubre el rango de vértices de la vuelta. El costo con GPU real lo confirma T12 en el equipo de referencia.
- `limit` es por parte. Armar una escena parcial (piezas terminadas, la actual a medias y las siguientes ocultas) queda para la fase 6.
