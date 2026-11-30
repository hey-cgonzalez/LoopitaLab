# ADR 0010: Geometría 3D del amigurumi derivada de las vueltas y paquete `viewer-3d`

- Estado: **aceptado** (2026-11-13, T0 de la fase 4), con las enmiendas de las [decisiones de la fase 4](../roadmap.md#decisiones-de-la-fase-4-aprobadas-el-2026-11-13) (ver [Enmiendas por las decisiones de la usuaria](#enmiendas-por-las-decisiones-de-la-usuaria-2026-11-13)): límites recomendados solo como advertencia (decisión 5) y aspecto por fibra en el 3D desde la fase 4 (decisión 10). **Enmendado el 2026-11-13** con la revisión de dominio T1 ([casos de dominio de la fase 4](../casos-dominio-fase-4.md), correcciones C-1 a C-12) y el prototipo T3b (enmiendas V-1 a V-5); ver [Enmiendas por T1 y T3b](#enmiendas-por-t1-y-t3b-2026-11-13). Lo que T1 dejó "validar con tejedora" se confirma en T1b. **Enmendado el 2026-11-13** con la implementación de T5 (commit `ca96b46`, enmiendas T5-1 a T5-6); ver [Enmiendas por la implementación de T5](#enmiendas-por-la-implementación-de-t5-2026-11-13). **Enmendado el 2026-11-14** con la implementación de T10 (commit `f803e9c`, enmiendas T10-1 a T10-9) y T11 (commit `d7595ac`, enmiendas T11-1 a T11-9); ver [Enmiendas por la implementación de T10 y T11](#enmiendas-por-la-implementación-de-t10-y-t11-2026-11-14). **Enmendado el 2026-11-16** con T12 (commit `be03aa7`, enmiendas T12-1 a T12-8, propuestas por `visor-3d`): instrumentación, reconstrucción diferida después de pintar, constantes confirmadas en el M1, R4-20 medido y presupuesto de la CI; ver [Enmiendas por la implementación de T12](#enmiendas-por-la-implementación-de-t12-2026-11-16). **Enmendado el 2026-11-16** con el grupo E (enmiendas G-E1 a G-E5): espiral continua y abanico por punto ajustado (`c4ab055`, revisión T21), avisos de forma por tramos, `PART_TOO_LARGE` (`cd6c02a`, T20) y una cifra nueva de `buildPartMesh`. La sección 3 queda corregida en lo del escalón de la espiral. Ver [Enmiendas por la implementación del grupo E](#enmiendas-por-la-implementación-del-grupo-e-2026-11-16). **Enmendado el 2026-11-28** con las fases R1 y R2 del [plan de realismo del visor 3D](../plan-realismo-3d.md), implementadas y en revisión: R1, escena e iluminación (enmiendas R1-1 a R1-13, [sección 6d](#6d-enmiendas-por-r1-escena-e-iluminación-2026-11-28)), y R2, borde con volumen y remate, con G7 y G11 redefinidas y el presupuesto de `buildScene` precisado (enmiendas R2-1 a R2-11, [Enmiendas por R2](#enmiendas-por-r2-borde-con-volumen-y-remate-2026-11-28)). **Enmendado el 2026-11-28** con R3, punto bajo convincente (enmiendas R3-1 a R3-14 y el cierre de R2-D1 y R2-D2 con R2-12 y R2-13; ver [Enmiendas por R3](#enmiendas-por-r3-punto-bajo-convincente-2026-11-28)). **Enmendado el 2026-11-29** con R4, material y halo: **implementado, con supuestos pendientes de fotos**. Incluye las enmiendas RR4-1 a RR4-20 (prefijo RR4- para no chocar con los riesgos R4-19 y R4-20) y los hallazgos de QA RR4-Q1 a RR4-Q3. `sheen` queda como variante de A/B. Se agregan el brillo de la hebra, los destellos de lurex con el nivel `destello`, el pelaje solo con `quality: "high"` y el relieve propio del borde. ACES se mantiene, con las luces × 1,35. Ver [Enmiendas por R4](#enmiendas-por-r4-material-y-halo-2026-11-29).
- Fecha: 2026-11-13
- Paquetes: `packages/viewer-3d` (nuevo), `packages/pattern-core` (perfil por vuelta, límites recomendados), `packages/stitch-render` (`yarnLook`, sin cambios de contrato), `apps/web`
- Relacionado: [ADR 0001](0001-modelo-canonico.md) (modelo escrito), [ADR 0002](0002-nucleo-sin-dependencias.md) (núcleo sin dependencias), [ADR 0004](0004-render-de-puntos-2d.md) (capas puras y backend reemplazable, cómo se mide la regla de oro 7), [ADR 0005](0005-geometria-circulo-y-disminuciones.md) (geometría en el render, reglas en el validador), [ADR 0007](0007-follow-secuencia-de-colorwork.md) (puntero; fase 6), [ADR 0011](0011-posicion-de-partes-y-editor-escrito.md) (posición de las partes, `schemaVersion: 2`)

## Contexto

La fase 4 agrega el estudio amigurumi: un patrón escrito por partes (`kind: "written"`, crochet) con un modelo 3D que se actualiza en vivo. Lo que ya existe:

- **Modelo** (ADR 0001): cada parte tiene `construction` (`spiral`, `joined` o `flat`), `start` (`magic_ring` o `chain` con su cantidad), `startYarn` y `rounds[]`. Cada vuelta tiene `items` (puntos, grupos y cambios de lana) y un `expected` opcional.
- **Motor** (`written.ts`): `countRound` cuenta sin expandir, `expandRound` da la lista de puntos con su lana y su hebra, y `concreteRounds` despliega los rangos ("V5–8"). Los conteos salen solo de la tabla consume/produce de `stitches.ts`.
- **Validador**: revisa que cada vuelta consuma lo que dejó la anterior y que el conteo coincida con el declarado.
- **No existe** ninguna vista 3D, ni un editor de patrones escritos en `apps/web`, ni dependencias de terceros para gráficos.

La regla de oro 7 exige que editar una vuelta se vea en menos de 100 ms. La fase 4 lo mide con una pieza de 40 vueltas. La regla de oro 8 exige recordar que el 3D es una aproximación. La regla de oro 2 prohíbe que nadie fuera del motor calcule conteos: la geometría **lee** los conteos del motor y no los recalcula.

Hay que decidir:

1. cómo se obtiene la forma de cada parte a partir de los conteos y la muestra;
2. cómo se arma la malla, con aumentos, disminuciones y color por punto;
3. qué vive en `pattern-core` y qué en `viewer-3d`, y qué se prueba con `node:test`;
4. cómo se cumple el presupuesto de 100 ms y qué nivel de detalle se usa;
5. qué dependencias se agregan (`three`, `@react-three/fiber` y, quizás, `drei`).

## Opciones

### Forma de la pieza

- **A. Superficie de revolución con largo de meridiano fijo.** Cada vuelta es un anillo con radio igual a su circunferencia (conteo × ancho del punto) dividida por 2π. La distancia entre dos anillos medida sobre la tela es el alto de la vuelta. La altura entre anillos sale de esas dos medidas.
- **B. Simulación física** (resortes, presión del relleno). Es más realista, pero es iterativa, no determinista entre plataformas y cara de recalcular en cada edición.
- **C. Formas predefinidas** (esfera, cilindro, cono) ajustadas al conteo. Es barata, pero no sigue el patrón real: dos patrones distintos se verían iguales.

### Dónde vive el perfil

- **A. En `pattern-core`**, como derivado puro (`partProfile`). Lo usan el validador (avisos de crecimiento), las medidas en centímetros y `viewer-3d`.
- **B. En `viewer-3d`**. El validador y las medidas tendrían que duplicar el cálculo o depender del visor.

### Biblioteca 3D

- **A. `three` con `@react-three/fiber`** (el stack de `CLAUDE.md`).
- **B. `three` sin r3f**, imperativo dentro de un `useEffect`.
- **C. WebGL2 propio**, sin dependencias.
- **D. Babylon.js u otro motor completo.**

## Decisión

Forma **A** (superficie de revolución), perfil **A** (en `pattern-core`) y biblioteca **A** (`three` y `@react-three/fiber`, **sin `drei`** en la v1). La geometría se separa en capas, como en el ADR 0004: el perfil y la malla son funciones puras que se prueban en Node; el backend `three` es reemplazable y no conoce el patrón.

### 1. Métricas del punto

```ts
// pattern-core
/** Punto con que se midió la muestra. Solo puntos con cuerpo (enmienda C-3). */
export type GaugeStitch = "sc" | "hdc" | "dc" | "tr";

export interface ShapeMetrics {
  /** Ancho de un punto bajo en cm: 10 / gauge.stitchesPer10cm. */
  stitchWidthCm: number;
  /**
   * Alto de una vuelta de punto bajo en cm, convertido desde el punto de la muestra:
   * (10 / gauge.rowsPer10cm) / STITCH_HEIGHT_FACTOR[gaugeStitch] (enmienda C-3).
   */
  roundHeightCm: number;
  /** Punto con que se midió la muestra (se informa junto a las medidas). */
  gaugeStitch: GaugeStitch;
  /** true si la muestra es supuesta (no está en el documento). */
  assumed: boolean;
}
export function shapeMetrics(gauge: Gauge, opts: { assumed: boolean; gaugeStitch: GaugeStitch }): ShapeMetrics;
```

- **La muestra viene del documento** (`pattern.gauge`). Si falta, la capa de aplicación usa `suggestedGauge(grosor, "crochet")` de `yarn-catalog` con la lana inicial de la parte y marca `assumed: true` (regla de oro 6). La interfaz rotula las medidas como "supuesto" y nunca escribe esa muestra en el documento (como CA-F4 y CA3-L7).
- **Punto de la muestra** (enmienda C-3, F4-43): `suggestedGauge` entrega vueltas de punto alto en la categoría 0 (`assumption: "crochet-pa"`) y de punto bajo en las demás. Si `shapeMetrics` tomara siempre las vueltas como de punto bajo, la categoría 0 saldría el doble de alta. Por eso `gaugeStitch` es **obligatorio** (sin valor por omisión que esconda el error):
  - con la muestra supuesta, la aplicación traduce `assumption`: `"crochet-pb"` → `"sc"`, `"crochet-pa"` → `"dc"`. `pattern-core` no depende de `yarn-catalog` (ADR 0002);
  - con la muestra del documento, `Gauge` no dice con qué punto se midió. En un patrón escrito de crochet se lee como **punto bajo** (`"sc"`), y el campo de la muestra en el estudio amigurumi lo dice ("muestra en punto bajo"). Agregar `Gauge.stitch` al documento queda fuera de la v2 (riesgo abierto, ver las enmiendas).
- **Lo que define la forma es la proporción** entre alto y ancho del punto; la muestra solo fija la escala en centímetros. Hoy `yarn-catalog` supone 1,2 vueltas por punto en punto bajo (`ROWS_PER_STITCH_BY_ASSUMPTION["crochet-pb"]`), **pendiente de validar con tejedora** (glosario pendiente, "Filas en crochet"). T1b mide el ancho del punto y el alto de la vuelta en espiral en 5 piezas reales: el valor de amigurumi podría estar más cerca de 1,05 (enmienda C-8, F4-41).
- **Alto por tipo de punto** (enmienda C-5): `STITCH_HEIGHT_FACTOR` en `profile.ts` (enmienda T5-2; antes decía `stitches.ts`), relativo al punto bajo. Todos los valores son **convención, validar con tejedora** (F4-17 a F4-26):

  | Código | Factor | Nota |
  |---|---|---|
  | `sc` | 1 | Referencia |
  | `inc`, `inc3`, `dec` | 1 | En la v2 se entienden en punto bajo (enmienda C-12) |
  | `hdc` | 1,5 | Coherente con la regla del círculo (8 o 9 aumentos) |
  | `dc` | 2 | Coherente con 12 aumentos y con la relación 1,2 / 0,6 de `yarn-catalog` |
  | `tr` | 2,5 | Las fuentes dan de 2,5 a 3 |
  | `slst`, `ch` | sin valor | No hay cifra con fuente: **quedan fuera del promedio** de la vuelta |
  | `sk` | no aplica | No produce |

  El tipo es `Partial<Record<StitchCode, number>>` (o un `Record` con `null` en `slst`, `ch` y `sk`; lo elige `motor-patrones`): que falte el valor es parte del contrato, no un descuido.
- **Alto de una vuelta**: el promedio de `STITCH_HEIGHT_FACTOR` de sus puntos producidos **con valor** (`sc`, `hdc`, `dc`, `tr`, `inc`, `inc3`, `dec`), por `roundHeightCm`. Si la vuelta solo produce `slst` o `ch`, el factor es 1. En la v2 no se modela que puntos de distinto alto en la misma vuelta deformen el anillo.

### 2. Perfil de una parte (`pattern-core`, puro)

```ts
export interface ProfileRing {
  /** Número de vuelta visible; 0 es el inicio (anillo mágico o cadeneta). */
  round: number;
  /** Conteo producido por la vuelta, de `concreteRounds` (el motor; nunca se recalcula). */
  stitches: number;
  /** Radio efectivo en cm, ya acotado por el alto de la vuelta. */
  radiusCm: number;
  /** Altura del anillo sobre el inicio, en cm. */
  zCm: number;
  /** Alto de la vuelta en cm (sección 1). */
  heightCm: number;
  /**
   * Circunferencia pedida (conteo × ancho) / circunferencia efectiva (2π × radio efectivo).
   * 1 = la tela queda lisa; > 1, ondula (crece más rápido de lo que la tela permite); < 1, frunce.
   */
  strain: number;
}

export interface RevolutionProfile {
  kind: "revolution"; // construction "spiral" o "joined"
  spiral: boolean;
  rings: ProfileRing[];
  heightCm: number;
  maxDiameterCm: number;
}

export interface PanelRow {
  row: number;
  stitches: number;
  widthCm: number;
  yCm: number;
  heightCm: number;
}

export interface PanelProfile {
  kind: "panel"; // construction "flat" (hileras de ida y vuelta)
  rows: PanelRow[];
  heightCm: number;
  maxWidthCm: number;
}

export type PartProfile = RevolutionProfile | PanelProfile;

export function partProfile(part: Part, metrics: ShapeMetrics): PartProfile;
/** Alto y diámetro o ancho máximo, para "mide ≈ 12 cm de alto" (siempre como estimación). */
export function partDimensions(profile: PartProfile): { heightCm: number; widthCm: number };
```

**Algoritmo** (en espiral y en vueltas unidas):

1. **Inicio.**
   - Con anillo mágico, el anillo 0 tiene radio 0 y altura 0: el centro queda cerrado.
   - Con cadeneta, la cadeneta se une en un aro de `count` puntos, con radio `count × ancho / 2π`. Es la misma lectura que hace hoy `startAvailable`: la primera vuelta consume `count` puntos (un punto en cada cadeneta, F4-4). Si la tejedora trabaja dentro del aro, la cantidad de la V1 es libre: por eso ese desajuste en la V1 es advertencia (enmienda C-9).
   - El inicio en óvalo (trabajar alrededor de la cadeneta por los dos lados) **queda fuera de la v2** (decisión 6 resuelta por T1, enmienda C-13 del ADR 0011): la regla de consumo de la V1 no es única (F4-55) y una superficie de revolución no puede dibujarlo (F4-56). Queda para una v3 con su ADR.
2. **Radio pedido** de la vuelta `i`: `r*ᵢ = nᵢ × ancho / 2π`, con `nᵢ = count.produced` de `concreteRounds`.
3. **Paso radial** `Δr = r*ᵢ − rᵢ₋₁`, con el alto de la vuelta `s = heightCmᵢ` (enmienda C-4):
   - Si `|Δr| ≤ s`, el anillo queda en `rᵢ = r*ᵢ` y sube `Δz = √(s² − Δr²)`: la distancia sobre el meridiano es `s` y `strain = 1`.
   - Si `s < |Δr| ≤ s × PROFILE_RADIAL_TOLERANCE`, el anillo queda en `rᵢ = r*ᵢ` con `Δz = 0`: la distancia sobre el meridiano es `|Δr|` (no `s`) y `strain = 1`. Es la holgura que deja plano un disco que en la práctica queda plano.
   - Si `|Δr| > s × PROFILE_RADIAL_TOLERANCE`, el radio se acota a `rᵢ₋₁ ± s × PROFILE_RADIAL_TOLERANCE`, `Δz = 0`, y `strain = r*ᵢ / rᵢ` informa la ondulación (> 1) o el fruncido (< 1).
4. **La pieza siempre crece hacia +z.** Un disco que crece al ritmo de la tela queda plano (`Δz = 0`); con el conteo constante sube vertical (`Δz = s`); al disminuir, se cierra. Así salen discos, cilindros, tambores, esferas y gotas sin formas predefinidas (enmienda C-2):
   - **6 aumentos por vuelta en punto bajo dan un disco plano, no una cúpula** (F4-36). Un cuerpo de 6 → 60, 20 vueltas de 60 y 60 → 6 es un **tambor de tapas planas** (fixture A, F4-46), no una esfera.
   - Una **esfera** crece más despacio que el límite plano: conteos de `60 · sen(π(i − 0,5)/36)` en 36 vueltas (fixture B, F4-49 y F4-50). Que el perfil distinga A de B con el mismo máximo es la prueba de que la forma sigue al patrón (opción A frente a C).

**Calibración** (`PROFILE_RADIAL_TOLERANCE = 1,25`, constante con nombre; enmienda C-5, F4-36 a F4-41):

- Con `ρ = 1,2` vueltas por punto, un disco de punto bajo con 6 aumentos por vuelta da `Δr/s = 1,146`. Sin holgura se marcaría ondulado, y en la práctica queda plano.
- **1,25** deja plano y sin aviso el disco de 6 por vuelta (9 % de margen) y avisa desde 7 por vuelta (`Δr/s = 1,337`; el máximo plano es 6,54 puntos por vuelta). 12 por vuelta (`Δr/s = 2,29`) ondula con el radio acotado. Cualquier valor entre 1,15 y 1,3 cumple los casos; 1,25 es el elegido.
- **Sensibilidad**: con `ρ ≥ 1,31`, el disco de 6 aumentos pasa a avisar (F4-41). Si T1b mide otro `ρ`, se recalibra la tolerancia en la misma enmienda.
- Valor y criterio quedan **"validar con tejedora"** (¿6 aumentos de pb quedan planos con la tensión de amigurumi?, ¿desde cuántos ondula?). La constante nunca produce errores, solo información.

**Hileras (`flat`)**:

- Se dibujan como un **panel plano**: fila `j` de ancho `nⱼ × ancho`, centrada, a la altura acumulada.
- Las filas impares se recorren en sentido inverso al asignar puntos. Así, el color por punto queda donde se tejió.
- No se pliega ni se curva en la v1.

**Avisos derivados** (validador de `pattern-core`, severidad `info`):

- `ROUND_GROWS_FAST` y `ROUND_SHRINKS_FAST` con la vuelta, el cambio de conteo (`+N` o `−N`) y `Δr/s` en `data`.
- **Umbral por crecimiento por vuelta** (enmienda C-6): el aviso sale cuando `Δr / s > PROFILE_RADIAL_TOLERANCE` (crece) o `−Δr / s > PROFILE_RADIAL_TOLERANCE` (disminuye), es decir, en el mismo caso en que el perfil acota el radio. **No se decide por `strain`**: en los anillos pequeños `strain` sube de forma engañosa con pocos puntos de diferencia. `strain` queda como dato de la geometría (malla y `notes` de la escena).
- **La V1 sobre anillo mágico no se evalúa ni se acota**: el anillo se cierra tirando de la hebra y admite cualquier cantidad (F4-1 y F4-2). Con `ρ = 1,2`, una V1 de 8 daría `Δr/s = 1,53` y avisaría sin motivo. El anillo 1 queda en `r*₁` con `Δz = √(max(s² − r*₁², 0))`, y lo único que puede salir es `MAGIC_RING_UNUSUAL` (ADR 0011, enmienda C-20). Sobre cadeneta en aro, la V1 sí se evalúa como las demás. Validar con tejedora.
- El cierre habitual (`dism x6` sobre 12) no avisa; 12 disminuciones sobre 24, sí (F4-40).
- Usan la muestra del documento o `assumedGauge` y `weightCat` de `ValidateOptions`, igual que las hebras flotantes del colorwork, con el `gaugeStitch` de la sección 1 (`ValidateOptions.assumedGaugeStitch`, enmienda T5-1). Sin ninguna muestra, no hay avisos de forma (enmienda T5-5).
- Además del radio acotado, la vuelta tiene que cambiar el conteo en el mismo sentido; un aviso como máximo por vuelta escrita (enmienda T5-3).
- Respetan el invariante de opciones (ADR 0003, E10): solo informan y nunca son errores.
- **Textos** (enmienda C-6, F4-77 y F4-78; redacción final de `documentador`, "validar con tejedora"):
  - `ROUND_GROWS_FAST`: "Esta vuelta aumenta más de lo que la tela puede abrir en plano (+N puntos; una vuelta de pb queda plana con unos 6). Si la tejes así, la pieza tiende a ondularse. Puede ser lo que buscas."
  - `ROUND_SHRINKS_FAST`: "Esta vuelta disminuye más de lo que la pieza puede cerrarse en curva (−N puntos). Si la tejes así, la pieza se frunce o se cierra en copa. Puede ser lo que buscas (por ejemplo, el remate)."
  - "unos 6" es el valor del punto bajo; con otro punto el texto no da cifra, porque no hay aumento de mpa ni de pa en el modelo (enmienda C-12).

**Documentos borrador**:

- `partProfile` funciona con todo documento `savable`, también con vueltas que no consumen lo que dejó la anterior (ADR 0011, sección 4).
- Usa siempre el conteo **producido**. El desajuste lo informa el validador; la geometría no lo corrige.

### 3. Malla de una parte (`viewer-3d`, puro)

```ts
export interface PartMeshOptions {
  /** Hasta dónde se construye, para el 3D parcial del modo tejiendo (fase 6). Omitido = la parte completa. */
  limit?: { roundsDone: number; stitchesDone: number };
  lod?: Lod;
  /** Reutiliza el prefijo de una malla anterior de la misma parte hasta la vuelta concreta `fromRound` (sección 6c, G12). */
  reuse?: { mesh: PartMesh; fromRound: number };
}

export type Lod = "smooth" | "relief";

export interface PartMesh {
  /** xyz por vértice, en cm, con el inicio de la parte en el origen y la pieza creciendo hacia +z. */
  positions: Float32Array;
  normals: Float32Array;
  /** uv por vértice: 0 a 1 dentro de cada punto, para el relieve. */
  uvs: Float32Array;
  /** Índice de la lana (en `pattern.yarns`) de cada vértice. `colorizePartMesh` lo reescribe. */
  yarn: Uint8Array;
  indices: Uint32Array;
  /** Punto global (0 … totalStitches − 1) de cada triángulo, para elegir con el puntero. */
  faceStitch: Uint32Array;
  /** Primer punto global de cada vuelta concreta (largo = vueltas + 1). */
  roundStart: Uint32Array;
  vertexCount: number;
  indexCount: number;
  bounds: { min: [number, number, number]; max: [number, number, number] };
}

export function buildPartMesh(part: Part, yarnIds: readonly string[], profile: PartProfile, opts?: PartMeshOptions): PartMesh;
/** Firma de la forma: conteos y puntos de cada vuelta, sin lanas. Si no cambia, basta con recolorear. */
export function shapeSignature(part: Part): string;
/** Reescribe `mesh.yarn` sin tocar posiciones. Devuelve el rango de vértices tocados. */
export function colorizePartMesh(mesh: PartMesh, part: Part, yarnIds: readonly string[]): { from: number; to: number };
/** Superficie en una vuelta y un punto (posición, normal, tangente), para anclar otras partes (ADR 0011). */
export function surfaceFrame(profile: PartProfile, round: number, stitch: number): Frame;
/** Perfil como SVG (silueta), para cuando no hay WebGL y para la descripción accesible. */
export function profileToSvg(profile: PartProfile, opts?: { widthPx: number }): string;
```

> Contrato implementado en T10: `PartMesh` agrega `loop` y `ringPhase` (enmienda T10-1), `surfaceFrame` recibe `{ mesh }` opcional (T10-2), `reuse.fromRound` es una cota (T10-5), `limit` es solo por parte (T10-6) y `profileToSvg` acepta `{ widthPx?, fill?, title? }` (T10-9).

**Topología por punto** (la clave para aumentos y disminuciones sin heurísticas):

- Se recorre `expandRound` de cada vuelta concreta con dos cursores: uno sobre el anillo anterior (puntos **consumidos**) y otro sobre el anillo actual (puntos **producidos**).
- Cada punto ocupa `consumes` posiciones abajo y `produces` arriba, según `STITCHES`. Es la misma tabla del motor: la malla no decide cuántos puntos hay. `inc`, `inc3` y `dec` son **de punto bajo**: `STITCHES` no tiene aumento ni disminución de mpa o pa, y agregarlos exigiría códigos nuevos con su ADR (enmienda C-12, F4-18 y F4-39). La disminución invisible tiene el mismo conteo que `dec` y se ve igual (F4-21).
  - Un `sc` es un cuadrilátero.
  - Un `inc` es un abanico de una posición abajo a dos arriba; un `inc3`, de una a tres.
  - Un `dec` va de dos posiciones abajo a una arriba.
  - Una `ch` dentro de la vuelta tiene base de ancho 0.
  - Un `sk` tiene tope de ancho 0: es un hueco.
- **Desajuste de consumo** (borradores): si lo consumido por la vuelta no coincide con lo que dejó la anterior, las posiciones de abajo se reparten en proporción. La malla siempre cierra y el validador informa el error.
- **Vértices propios por punto**: cada punto tiene sus vértices (no se comparten), para que el color sea nítido por punto. Las normales salen del perfil de forma analítica, para que la superficie se vea lisa aunque los vértices no se compartan.
- **Espiral**: dentro de la vuelta, el punto `k` sube `Δz × k / nᵢ`. ~~Se ve el escalón al empezar cada vuelta, como en la tela real.~~ **Enmienda G-E1 (2026-11-16)**: desde la V2, la hélice es continua: radio, altura, giro y normal van del anillo anterior al suyo (`ringPoint`). El final de cada vuelta se toca con el inicio de la siguiente, y **solo se ve el escalón del final de la última vuelta**, que queda abierta.
- **Vueltas unidas**: cada anillo es plano y la unión queda en el ángulo 0. El punto deslizado de unión y la cadeneta para subir no son puntos del modelo (ADR 0001) y no se dibujan. Si la usuaria los escribe como ítems (`pd`, `cad 1`), sí cuentan, y el validador lo sugiere al no cuadrar (enmienda C-10, F4-11 y F4-12).
- **Hebra trasera o delantera** (`loop`): no cambia la forma ni el conteo ni el alto, y **el perfil no se quiebra en la v2** (enmienda C-7, F4-42). Con el relieve, se dibuja una línea de borde en el anillo (deseable). Que en la tela real permita doblar 90° queda "validar con tejedora".
- **Color**: cada vértice lleva el índice de la lana del punto (`expandRound` → `yarn`). El color y el aspecto de cada lana los pone el backend desde una tabla por lana (sección 6b): la malla nunca guarda colores.
- **Remate**: la última vuelta queda abierta, como se teje. Cerrar o rellenar son pasos de terminación que el modelo guarda como texto (`finish`, `note`). **El relleno queda fuera de la v2** (decisión 6 resuelta por T1, enmienda C-13 del ADR 0011): no hay regla de forma con fuente para una pieza rellena o aplanada (F4-52 a F4-54). Una oreja "sin rellenar, aplanada" se ve como tubo abierto, y el aviso de prototipo lo cubre (sección 7). **Enmienda R2-2 a R2-4 (2026-11-28)**: la vuelta abierta lleva un borde con volumen y, en una pieza en espiral completa, un remate invisible sin escalón; con `limit` antes del final se conserva el escalón ([Enmiendas por R2](#enmiendas-por-r2-borde-con-volumen-y-remate-2026-11-28)).
- **Parcial** (`limit`, fase 6): la malla se corta en `roundStart[roundsDone] + stitchesDone`. Es el mismo recorrido y no hay una segunda implementación.

### 4. Escena

```ts
export interface SceneInput {
  pattern: WrittenPattern;
  metrics: (part: Part) => ShapeMetrics;        // la aplicación resuelve la muestra real o supuesta
  previous?: SceneCache;                         // para reconstruir solo lo que cambió
}
export interface SceneInstance {
  partId: string;
  copy: number;
  mesh: PartMesh;          // compartida entre las copias de una misma parte
  matrix: Float32Array;    // 4 × 4, en cm, columna mayor
  placed: boolean;         // false = ubicación automática (no tiene posición en el documento)
}
export interface SceneCache { /* privado: perfiles y mallas por parte, con su firma */ }
export function buildScene(input: SceneInput): {
  instances: SceneInstance[];
  cache: SceneCache;
  notes: SceneNote[];
  /** Puntos de la escena: Σ de los puntos de la malla de cada instancia (decide el nivel de detalle y la sección 6c). */
  stitchCount: number;
};
```

- **Las copias de una parte comparten la malla** y solo cambia su matriz.
- Las posiciones salen de `layout` (ADR 0011), resueltas con `surfaceFrame` del anfitrión. Las partes sin posición se ubican de forma automática y determinista: en fila, separadas por su ancho, en el orden de `parts`.
- **Caché**: una parte se reconstruye solo si cambió su referencia (las operaciones de `pattern-core` son inmutables) y su `shapeSignature`. Si solo cambiaron los colores, se usa `colorizePartMesh`. Si cambió la muestra, se reconstruyen todas.
- `notes` informa lo que la escena aproximó: anclas fuera de rango (acotadas), muestra supuesta y ondulación. La interfaz las muestra como avisos y no como errores.
- Implementado en T10: `SceneResult` agrega `updates` por parte (enmienda T10-3); las convenciones de `SurfaceAt`, `FreeAt` y la ubicación automática quedan fijadas en T10-4, y los códigos de `notes` en T10-7.

### 5. Backend `three` (reemplazable) y componente

- **`@loopitalab/viewer-3d/three`** (subruta del mismo paquete):
  - convierte `PartMesh` en `THREE.BufferGeometry` con capacidad reservada, que crece por 1,5 cuando hace falta;
  - actualiza los atributos en el lugar (`needsUpdate`, `addUpdateRange`) y usa `setDrawRange` para no crear objetos por edición;
  - crea **un solo material** para toda la escena: el color y el aspecto por fibra salen de una tabla por lana indexada por el atributo `yarn` (sección 6b), más el relieve con un mapa de normales procedural;
  - libera todo de forma explícita (`dispose`).
  - Interfaz (enmendada por la decisión 10: `yarnHex` pasa a `SurfaceLook[]`):

    ```ts
    /** Aspecto de una lana en el 3D. Misma forma que `YarnLook` de `stitch-render` (sección 6b). */
    export interface SurfaceLook {
      hex: string;        // #RRGGBB
      halo: number;       // 0 a 1
      sheen: number;      // 0 a 1
      definition: number; // 0 a 1
    }

    export interface AmigurumiRenderer {
      setScene(instances: readonly SceneInstance[], looks: readonly SurfaceLook[]): void;
      /** Cambia color o aspecto de las lanas sin tocar geometría ni atributos: solo la tabla por lana. */
      setLooks(looks: readonly SurfaceLook[]): void;
      /** Vista previa de una lana al pasar el cursor (ADR 0008, sección 3), sin tocar el documento. */
      setPreviewOverride(o: { yarn: number; look: SurfaceLook } | null): void;
      setLod(lod: Lod): void;
      pick(ndcX: number, ndcY: number): { partId: string; copy: number; stitch: number } | null;
      setHighlight(target: { partId: string; copy?: number; round?: number } | null): void; // edición y fase 6
      snapshot(opts: { width: number; height: number }): Promise<Blob>;
      dispose(): void;
    }
    ```

    La interfaz implementada en T11 difiere: `setScene` recibe el resultado de `buildScene` y devuelve la política, `pick` y `setHighlight` usan `roundIndex` 0-based, y se agregan `policy`, `bounds`, `setMaterialVariant`, `stats`, `resetStats` y `renderNow` (enmienda T11-1). Las luces las pone el renderer (T11-2).

- **Componente de r3f en `apps/web`** (`components/amigurumi/`), no en el paquete. El paquete no depende de React y el estudio de colorwork no carga `three`.
  - Se carga con `next/dynamic` y `ssr: false`, solo en el estudio amigurumi.
  - `<Canvas frameloop="demand">`: dibuja solo cuando algo cambia (`invalidate()`), no 60 veces por segundo. Ahorra batería en "Tejiendo".
  - El documento vive en el almacén fuera de React (ADR 0004). El componente se suscribe y llama a `setScene` de forma imperativa. Una edición nunca vuelve a renderizar un árbol de React proporcional a la cantidad de puntos.
  - Controles orbitales de `three/addons/controls/OrbitControls.js`, con teclado: las flechas giran, `+` y `−` acercan, `0` restablece.
  - Luz hemisférica más una direccional, sin sombras en la v1. Fondo neutro. Las crea el renderer de `./three`, no el componente (enmienda T11-2). **Reemplazado por R1** (enmiendas R1-1, R1-2, R1-4 y R1-8, [sección 6d](#6d-enmiendas-por-r1-escena-e-iluminación-2026-11-28)): entorno `RoomEnvironment` con PMREM, luz principal y relleno fijos en el mundo, sombra de contacto horneada y sombras propias preparadas pero apagadas.

### 6. Rendimiento y nivel de detalle

**Meta (regla de oro 7)**: editar una vuelta de una pieza de unas 40 vueltas (el cuerpo del escenario de referencia tiene 39) se ve en el 3D en menos de 100 ms (p95), con CPU ×4 en Chromium, igual que el ADR 0004, **con el aspecto por fibra activado** (sección 6b). La meta se exige **dentro de los límites recomendados** (sección 6c); fuera de ellos rige el comportamiento degradado de esa sección.

**Escenario de referencia** (fixture de `qa-tester`, revisado por `experto-tejido` en T1; enmiendas C-1 y C-2):

- **cuerpo**: el **fixture A, "cuerpo de 39 vueltas"** (F4-45): punto bajo con anillo mágico de 6, aumentos de 6 por vuelta hasta 60 (V1 a V10), 20 vueltas de 60 (V11 a V30) y disminuciones hasta 6 (V31 a V39): **39 vueltas y 1.800 puntos**. Es un tambor de tapas planas, no una esfera (sección 2); sirve igual para el rendimiento. Con 22 vueltas de 60 serían 41 vueltas y 1.920 puntos (F4-48). La forma de esfera se prueba con el **fixture B** (36 vueltas, 1.384 puntos; F4-49);
- **otras 9 partes** de entre 10 y 25 vueltas, con 2 copias en orejas, brazos y piernas;
- **3 lanas** y cambios de color en 5 vueltas.

**Presupuesto por edición**:

| Paso | Máximo |
|---|---|
| Leer la línea editada (`parseRound`) y aplicar la operación | 3 ms |
| `concreteRounds` y `partProfile` de la parte | 3 ms |
| `buildPartMesh` de la parte (1.800 puntos, fixture A) | 10 ms |
| `buildScene` (anclas, matrices y caché) | 3 ms con la caché y una parte editada (enmienda R2-11; la escena completa tiene su propia cota) |
| Subir atributos a la GPU | 5 ms |
| Dibujo del frame | 30 ms |
| Validación completa | Fuera del camino: antirrebote de 300 ms (ADR 0004) |

**Medición del prototipo T3b** (enmienda V-3; `apps/web/src/app/dev/visor/`, borrado en T11 y reemplazado por `/dev/visor-3d`, enmienda T11-4; malla sintética de 2.448 puntos, CPU ×4, GPU real; p95):

| Paso medido | p95 | Presupuesto de la tabla |
|---|---|---|
| Actualizar atributos en el lugar | 2,8 ms | 5 ms (subir atributos) |
| Subir y dibujar el frame | 6,4 ms | 5 + 30 ms |
| Recolorear (`yarn`) hasta el frame | 2,2 ms | — |
| `setLooks` (solo uniformes), tiempo de JS | 0,7 ms | — |

- Siguen siendo **2 programas** (`relief` y `smooth`), compilados al montar, y cambiar aspectos no recompila. **Desde R1 son 6 al montar**: los 2 del material más 4 de la sombra de contacto (enmienda R1-3, sección 6d).
- **Con SwiftShader** (CI), subir y dibujar da p50 21 ms y p95 43 ms: la CI tiene **su propio presupuesto** (`E2E_VIEWER_BUDGET_MS`, provisional en 400 ms, T3) y solo informa. El equipo de referencia decide (sección "Medición").
- **Límites de la medición**: la malla es sintética, así que el `buildPartMesh` real (con `expandRound` y la topología por punto) será más lento, y su costo no está en estas cifras (lo mide T10 con la guardia de Node). Tampoco se midió el costo de la extensión del material frente a `MeshStandardMaterial` sin extender (riesgo abierto, lo mide T11 con el A/B de `E2E_FLAT_COLORS`). **Cerrados**: la malla real la midió T10 (enmienda T10-8) y el A/B del material, T11 (enmienda T11-5).

**Por qué alcanza**:

- Una pieza de 39 vueltas con un máximo de 60 puntos son 1.800 puntos y unos 10.000 vértices. Es tres órdenes de magnitud menos que el colorwork de 40.000 puntos.
- El riesgo no es la cantidad de puntos: es reconstruir de más (todas las partes en cada tecla), crear objetos por edición o volver a renderizar React. La caché, los atributos reservados y el almacén fuera de React lo evitan.

**Nivel de detalle**:

- `"relief"` (por defecto): color por lana más un mapa de normales procedural del punto, con las uv de cada punto, y el aspecto por fibra completo (sección 6b). La textura se dibuja una vez en un canvas: no hay archivos de imágenes. **Desde R3** (enmiendas R3-1, R3-2 y R3-8, "Enmiendas por R3"): campo de alturas del pb a 256², calculado en memoria una vez por proceso, con cavidad y parallax de 2 pasos.
- `"smooth"`: sin mapa de normales. El color y los términos baratos del aspecto por fibra (rugosidad y borde, sección 6b) se mantienen. Se usa si la escena supera `LOD_STITCH_BUDGET` puntos visibles, si el contexto WebGL es limitado, siempre por encima de los límites recomendados (sección 6c), o si la usuaria lo elige.
- **`LOD_STITCH_BUDGET = 20_000`** (constante con nombre en `viewer-3d/three`; enmienda V-4). Es la primera calibración de T3b. T12 la confirma con esta regla: en el equipo de referencia, con razón de píxeles 2, una escena de 20.000 puntos en `"relief"` con el aspecto por fibra activado gira a **≥ 30 fps**. Si no lo alcanza, baja a **10.000** (enmienda en T12, sin cambiar el contrato).
- No hay mallas simplificadas por distancia en la v1. Dentro de los límites recomendados no hacen falta; por encima, la sección 6c define la degradación. Si T12 muestra que no alcanza, se agregan con una enmienda.

### 6b. Aspecto por fibra en el 3D (decisión 10)

**Qué se reutiliza**: el mismo `yarnLook(yarn, FIBERS, { fiberEffects })` de `stitch-render` que usa el estudio de colorwork (ADR 0008, sección 4, y sus enmiendas de T8), con los niveles de `yarn-catalog` (`halo`, `brillo`, `definicion` → `FIBER_LEVELS` 0 / 0,5 / 1, mezclas lineales por porcentaje, fibra desconocida neutra). **No hay una segunda fórmula de aspecto**: el 2D y el 3D de una misma lana parten del mismo `YarnLook`.

**Límite entre paquetes**:

- `viewer-3d` (puro y `./three`) **no depende** de `stitch-render` ni de `yarn-catalog`. Define `SurfaceLook` (sección 5), con la misma forma que `YarnLook`.
- La capa de aplicación (`apps/web`) calcula `pattern.yarns.map((y) => yarnLook(y, FIBERS, { fiberEffects: !coloresPlanos }))` y lo pasa a `setScene` o `setLooks`. Usa `lookInputKey` y `lookKey` para no recalcular ni volver a subir aspectos que no cambiaron, igual que `PreviewEngine`.
- Una prueba de tipos en `apps/web` asegura que `YarnLook` se puede asignar a `SurfaceLook` y al revés. Si `stitch-render` agrega un campo, la prueba avisa.
- **Sin texturas de marcas ni fotos de lanas** (regla de oro 9): todo el aspecto sale de tres números por lana y de texturas procedurales dibujadas en un canvas.

**Cómo se aplica a la malla** (backend `three`):

- **Tabla por lana**: dos arreglos de uniformes de largo `LIMITS.maxYarns` (32): `uYarnColor[32]` (color lineal) y `uYarnLook[32]` (`halo`, `sheen`, `definition`). El atributo `yarn` de cada vértice indexa la tabla. **Siempre en uniformes, sin alternativa de textura de datos** (enmienda V-2): son 64 `vec3`, y WebGL2 garantiza al menos 256 vectores de uniformes en el sombreador de vértices (`MAX_VERTEX_UNIFORM_VECTORS`), así que alcanza con holgura junto a los de `three`.
- **Dónde se lee la tabla** (enmienda V-2, como en el prototipo T3b): en el **sombreador de vértices**, con el atributo `yarn` como índice. El color y el aspecto pasan al de fragmentos con *varyings* `flat` (`vYarnColor`, `vYarnLook`): sin interpolar, así el color de un punto no se mezcla con el del vecino. Los *varyings* `flat` y la indexación de arreglos por un valor de vértice exigen GLSL ES 3.00, es decir, WebGL2.
- **Caché de programas**: el material fija `customProgramCacheKey` explícito por nivel de detalle (`loopita-fiber-relief`, `loopita-fiber-smooth`), para que `three` no confunda los programas extendidos con `onBeforeCompile` ni compile uno nuevo por material.
- **Material**: `MeshStandardMaterial` extendido con `onBeforeCompile` (conserva las luces y el espacio de color de `three`). En el fragmento:
  - **brillo** (`sheen`): baja la rugosidad, `roughness = ROUGHNESS_BASE − FIBER_SHEEN_ROUGHNESS × sheen`, y aclara un poco la luz especular;
  - **halo** (`halo`): un borde difuso según el ángulo de vista (término de Fresnel), `color += FIBER_HALO_RIM × halo × fresnel × (blanco − color)`, y suaviza el relieve, `normalScale × (1 − FIBER_HALO_SOFTEN × halo)`: el mohair difumina el punto, como en el 2D;
  - **definición** (`definition`): aumenta el relieve, `normalScale × (1 + FIBER_DEFINITION_RELIEF × definition)`: el algodón marca el punto.
- **Aspecto neutro = material base**: con `halo = sheen = definition = 0`, el resultado es exactamente el material sin fibra (como `fillTone` en el 2D). Esa es la propiedad que fija la forma de las fórmulas. Se mantiene sin redefinir en R1 (R1-7) y en R3 (R3-6: lo que solo tiene el extendido se multiplica por la presencia de fibra).
- **Constantes con nombre** (`ROUGHNESS_BASE`, `FIBER_SHEEN_ROUGHNESS`, `FIBER_HALO_RIM`, `FIBER_HALO_SOFTEN`, `FIBER_DEFINITION_RELIEF`) en `viewer-3d/three`. Las calibra `visor-3d` con capturas que revisan `catalogo-lanas` y `experto-tejido` (T11c). El parecido con lanas reales queda "validar con tejedora" (T1b), como el 2D.
- **Sin pelos ni capas de pelaje** (*shell fur*) en la v1: multiplican el dibujo por la cantidad de capas y romperían el presupuesto. Si las tejedoras lo piden para el mohair, se evalúa con una enmienda y su medición.

**Presupuesto de 100 ms**:

| Cambio | Qué se toca | Qué no se toca |
|---|---|---|
| Color de una lana, su composición o "Colores planos" | `setLooks`: 32 uniformes | Malla, atributos, programa del shader |
| Vista previa al pasar el cursor por un color | `setPreviewOverride`: 1 entrada de la tabla | Documento, malla, atributos |
| Cambiar la lana de un punto o de un cambio de color (`@B` → `@C`) | `colorizePartMesh`: rango del atributo `yarn` | Posiciones, normales, uv |
| Editar una vuelta | Malla de esa parte (sección 4, caché) | Malla de las demás partes, tabla por lana |

- **El cambio de color o de lana nunca reconstruye la malla**, y el cambio de color o de composición ni siquiera sube atributos: es lo más barato del visor.
- **Un solo programa de shader**: el aspecto va en uniformes, no en `defines`. Cambiar el aspecto, activar "Colores planos" o cambiar de lana no recompila. El cambio de nivel de detalle sí puede usar otro programa: se compilan los dos al montar el visor (`renderer.compile`), para que el primer cambio no se note. Desde R1, con el entorno y las luces reales ya puestos (enmienda R1-3, sección 6d).

**"Colores planos"** (como en la fase 3, ADR 0008, sección 4):

- Es **la misma preferencia de vista** del estudio de colorwork, en `localStorage` (`loopita:vista:colores-planos`), nunca en el documento. Activarla en un estudio la activa en el otro.
- Con "Colores planos", la aplicación pasa aspectos neutros (`fiberEffects: false`): el 3D queda con el color y el relieve base, sin halo ni brillo. No hay otro camino de código en el visor.
- El interruptor está junto al visor, con el texto de la fase 3 ("Muestra cada lana solo con su color, sin el halo ni el brillo de la fibra. No cambia el diseño.").
- El aviso de prototipo (sección 7) recuerda que el halo y el brillo son una aproximación.

**Nivel de detalle y sin WebGL**:

- `"relief"`: los tres términos de fibra.
- `"smooth"`: sin mapa de normales, así que `definition` y el suavizado del halo no tienen dónde actuar. Se mantienen el brillo (rugosidad) y el borde del halo: cuestan unas pocas operaciones por fragmento, independientes de la cantidad de puntos.
- **Sin WebGL** (que en este ADR significa **sin WebGL2**: un contexto que solo ofrece WebGL1 cuenta como sin WebGL; enmienda V-2), o con el contexto perdido: las siluetas (`profileToSvg`) se rellenan con el color plano de la lana inicial de cada parte. El aspecto por fibra no se muestra, y la interfaz lo dice ("el halo y el brillo solo se ven en la vista 3D").

**Guardia de rendimiento**:

- Contadores en el modo de medición (`?perf=1`): al cambiar color, composición o "Colores planos", 0 llamadas a `buildPartMesh` y a `colorizePartMesh`, y 0 atributos marcados con `needsUpdate`. Al cambiar la lana de un punto, 0 llamadas a `buildPartMesh`.
- `renderer.info.programs.length` no crece al cambiar aspectos ni "Colores planos" (E2E).
- Latencia A/B como en la fase 3: `E2E_FLAT_COLORS=1` mide con "Colores planos". El criterio se cumple con el aspecto por fibra **activado**; la diferencia se informa en el PR.
- `hover-to-paint-3d` (vista previa al pasar el cursor) con p95 < 100 ms.
- Giro y acercamiento ≥ 30 fps con el aspecto activado en el equipo de referencia.

### 6c. Límites recomendados y comportamiento fuera de ellos (decisión 5)

**Valores** (solo advertencia; la usuaria decide si sigue):

| Límite recomendado | Valor | Se cuenta con |
|---|---|---|
| Partes | 20 | `parts.length` |
| Copias por parte | 10 | `Part.copies` |
| Vueltas por parte | 100 | `concreteRounds(part).length` |
| Puntos por vuelta | 200 | `count.produced` de cada vuelta concreta |
| Puntos en la escena | 40.000 | Σ por parte de (Σ `produced`) × `copies` |

- Viven en `pattern-core` como `RECOMMENDED_WRITTEN_LIMITS`, con las funciones puras `recommendedLimitUsage(pattern)` y `recommendedLimitNotices(pattern)` (contrato en el ADR 0011, sección 3b). **Los conteos salen del motor** (regla de oro 2); ni la interfaz ni el visor los recalculan.
- **No son errores ni avisos del validador**: un patrón de 300 puntos por vuelta no está mal tejido. Son advertencias de la herramienta sobre la fluidez de la vista previa.
- **Los topes duros del núcleo no cambian** (`LIMITS`: 50 partes, 1000 vueltas por parte, 50.000 puntos por vuelta, más los nuevos de la v2 en el ADR 0011). Siguen siendo errores estructurales, la barrera ante la IA y ante JSON manipulados.

**Comportamiento del 3D**:

| Escena | Comportamiento |
|---|---|
| Hasta 40.000 puntos y dentro de los demás límites | Meta completa: p95 < 100 ms, `"relief"` o `"smooth"` según `LOD_STITCH_BUDGET`, aspecto por fibra |
| Fuera de los límites de partes, copias, vueltas o puntos por vuelta, con la escena en 40.000 puntos o menos | Solo la advertencia: el costo del 3D lo fija la cantidad de puntos de la escena, así que el visor sigue igual que en la fila anterior |
| Más de 40.000 puntos en la escena | Advertencia visible ("la vista previa puede ir más lenta"). `"smooth"` forzado, razón de píxeles 1, brillo y borde del halo se mantienen. El editor (texto, bloques, conteo y errores de lectura) **sigue respondiendo en menos de 100 ms**: nunca espera al 3D. El 3D se actualiza con la última edición (como mucho una reconstrucción en curso; la siguiente reemplaza a las pendientes, sin cola) y muestra "Actualizando 3D…" mientras tanto |
| Más de `SCENE_HARD_STITCH_CAP` puntos (constante con nombre; **200.000 al inicio**, 5 veces el recomendado, enmienda V-1; T12 la recalibra) | El visor no arma la malla, para no colgar la pestaña: muestra las siluetas (`profileToSvg`, cuesta lo que las vueltas, no lo que los puntos) y el mensaje correspondiente. Editar y guardar siguen igual |

- **Calibración de `SCENE_HARD_STITCH_CAP`** (enmienda V-1): el valor es **la escena más grande que se arma completa (`buildScene` más subir y dibujar el primer frame) en ≤ 1 s con CPU ×4** en el equipo de referencia. 200.000 es el punto de partida de T3b; T12 lo mide con la malla real y lo ajusta como enmienda. Subirlo o bajarlo no cambia el documento ni lo que se puede guardar.
- **El editor no espera ese segundo**: armar la escena completa (al abrir, al cambiar la muestra) puede tardar hasta 1 s cerca del tope, pero en esa franja una edición reconstruye **una sola parte** (sección 4). Si T12 encuentra que la reconstrucción de una parte grande bloquea el hilo principal lo suficiente para romper CA4-P8 (`edit-to-feedback`), `reuse` pasa a obligatorio y, si no alcanza, se evalúa armar la malla en un *worker* con una enmienda (riesgo abierto). **T12 lo midió** (enmiendas T12-2, T12-5 y T12-6): la reconstrucción diferida corre después de pintar, el tope queda en 200.000 con una segunda condición y el *worker* queda propuesto, condicionado al equipo de referencia.
- **Reconstrucción desde la vuelta editada** (deseable; obligatoria si CA4-P8 falla): editar la vuelta `k` no cambia el perfil ni la malla de las vueltas anteriores a `k`. `buildPartMesh(part, yarnIds, profile, { reuse: { mesh, fromRound: k } })` copia el prefijo y arma el resto. Propiedad G12: el resultado es igual a armar la malla desde cero. Se apoya en G7 (la malla parcial es un prefijo exacto).
- Las copias comparten la malla (sección 4): 10 copias de una oreja no cuestan 10 mallas, solo 10 matrices.

**Medición** (para las secciones 6, 6b y 6c):

- La misma instrumentación del ADR 0004: `performance.mark("edit-start", { startTime: event.timeStamp })` y `edit-painted` después del frame, con la métrica `edit-to-paint-3d`. Se agregan `edit-to-feedback` (hasta que el editor muestra el conteo y los errores de lectura, sin esperar al 3D; sección 6c) y `hover-to-paint-3d` (sección 6b).
- En la CI, Playwright en Chromium con WebGL por software (SwiftShader) y CPU ×4: proyecto Playwright `webgl`, con las opciones de SwANGLE (T3), y presupuesto propio en `E2E_VIEWER_BUDGET_MS` (provisional en 400 ms; T12 lo fija con las corridas reales). **Desde T12**: 150 ms (enmienda T12-7), y la CI corre con CPU ×1, no ×4 (ver "Lo que no coincide" de T12). Ese entorno castiga el dibujo (T3b: p95 de 43 ms solo en subir y dibujar), así que la medición en el equipo de referencia (decisión 4 de la fase 2) es la que decide.
- **Guardia en Node**: `buildPartMesh` y `partProfile` del fixture se miden con `node:test`. La CI falla si superan 3 veces la referencia registrada. T10 agrega `buildScene` y usa un factor de 6 en la CI (enmienda T10-8).

### 6d. Enmiendas por R1: escena e iluminación (2026-11-28)

Registradas por `arquitecto` a partir de la fase R1 del [plan de realismo del visor 3D](../plan-realismo-3d.md) (rama `render-3d/r1-escena`, desde `main` en `fc8a5dd`), con el borrador de `visor-3d` como anexo: [`docs/enmiendas/adr-0010-r1.md`](../enmiendas/adr-0010-r1.md), que trae la tabla completa de mediciones. La revisión de `qa-tester` pasa entera, con **18 de 18 E2E de WebGL** en verde. Alcance: solo la escena del backend `./three` (entorno, luces, sombra de contacto, sombras propias preparadas y tone mapping). **No cambian** la malla pura, el modelo canónico ni los contratos G7, G12, `pick`, `faceStitch`, el resaltado por `gl_VertexID` y `surfaceFrame`. Todas las cifras son del M1 con Chromium y SwiftShader, CPU ×1 y un trabajador; el equipo de referencia sigue sin medir.

| ID | Sección | Enmienda | Respaldo | Estado |
|---|---|---|---|---|
| R1-1 | 5 (luces) | **Reemplaza "luz hemisférica más una direccional, sin sombras en la v1"**: entorno `RoomEnvironment` con `PMREMGenerator` (de `three/addons`, sin red ni archivos) en `scene.environment`, con `ENVIRONMENT_INTENSITY`; luz principal y relleno direccionales; sombra de contacto horneada (R1-4). Sin `HemisphereLight`. Todo lo sigue creando el renderer de `./three`, no el componente (T11-2) | `test/three.test.ts`; E2E de WebGL | Aceptada |
| R1-2 | 5 (luces) | **La luz principal queda fija en el mundo**, no sigue a la cámara. Motivos: la sombra de contacto y las sombras propias quedan coherentes con la luz sin trabajo por frame (solo se rehacen con la geometría), girar la pieza ayuda a leer el volumen y el sombreado deja de depender del zoom. Para que el lado de atrás no quede negro hay un relleno del lado opuesto y el entorno. **Criterio E2E nuevo**: de espaldas, el brillo medio de la pieza es al menos el **50 %** del de frente | Medido por QA: **64 %** (54,9 / 85,1 con la lana roja `#BA222C`); con la exposición calibrada (R1-14), **65 %** (32,2 / 49,7) | Aceptada |
| R1-3 | 5, 6 y 6b (programas) | **Al montar se compilan 6 programas**, no 2: los 2 del material (`relief` y `smooth`, con el entorno y las luces reales ya puestos en `gl.compile`) y 4 de la sombra de contacto, con nombre (`SCENERY_PROGRAM_NAMES`: `loopita-contact-depth`, `-blur-h`, `-blur-v`, `-plane`), compilados con un horneado de sonda. **El invariante se redefine así**: "al montar, los 2 programas del material por nombre más los 4 de la escena; la cantidad no crece al cambiar aspectos, 'Colores planos', la vista previa ni el nivel de detalle". La guardia de `renderer.info.programs.length` (sección 6b) sigue igual | E2E "programas al montar" (6) y la de no crecer | Aceptada |
| R1-4 | 5 (sombra) | **Sombra de contacto horneada**: plano horizontal bajo la pieza, cámara ortográfica desde el suelo que dibuja las piezas con un `MeshDepthMaterial` modificado (alfa = cercanía al suelo) en un `WebGLRenderTarget` de `CONTACT_SHADOW_RESOLUTION`² (256²), y desenfoque en dos pasadas (`HorizontalBlurShader` y `VerticalBlurShader`). **Se hornea solo cuando cambia la geometría** (después de una edición, diferido: R1-15) (partes nuevas, quitadas o rearmadas, copias o matrices distintas); nunca con `setLooks`, `recolored`, `kept`, la vista previa, el resaltado, el A/B ni `setLod`. Usa mallas sustitutas que comparten la geometría, en una escena propia: no sube atributos ni corre el `onAfterRender` de la escena de la aplicación. En `silhouettes` o sin partes, se oculta sin dibujar. Contador `contactShadowBakes` en `stats` | Horneado de 0,1 a 0,3 ms de CPU por edición de forma (fixture A); `stats.contactShadowBakes` en las E2E | Aceptada |
| R1-5 | 5 (`pick`, `bounds`, `snapshot`) | El plano de la sombra y las luces quedan **fuera de `pick` y de `bounds`** (solo cuentan las mallas de las partes, y el plano no se puede intersectar). `snapshot` dibuja el lienzo, así que incluye entorno, luces y sombra | `test/three.test.ts`; E2E de `pick` | Aceptada |
| R1-6 | 5 (`dispose`) | `dispose` quita luces y plano; libera el **`WebGLRenderTarget` completo del PMREM** (no solo su textura, para no dejar vivo su framebuffer), los dos destinos de la sombra, sus materiales y geometrías; y **restaura** `scene.environment`, `scene.environmentIntensity`, el fondo, el tone mapping y, si se encendieron, los ajustes de `shadowMap`. Con `webglcontextrestored`, libera el destino anterior del PMREM y rehace una vez el entorno y la sombra | La fuga del destino del PMREM la encontró QA y quedó corregida en el commit `48e4f0a` | Aceptada |
| R1-7 | 6b ("neutro = base") | La prueba se mantiene **sin redefinir**: entorno, luces y sombra son los mismos objetos en las dos variantes, y el A/B no hornea | **0 píxeles distintos** (`maxDelta` 0; 504.532 píxeles, 74.466 con pieza) | Aceptada |
| R1-8 | 5 y "Alternativas" (sin sombras en la v1) | **Sombras propias preparadas y apagadas**: `SHADOW_MAP_ENABLED = false` (y la opción `shadowMap` del renderer). Encendidas, usan PCF suave, la luz principal proyecta, las piezas proyectan y reciben, con `autoUpdate = false` y `needsUpdate` solo al cambiar la geometría (posible porque la luz es fija). Sus programas de profundidad se compilan en el primer frame, no al montar: encenderlas cambia la cuenta de R1-3. **La decisión "sin sombras en la v1" sigue vigente**: la sombra de contacto es una textura horneada, no un mapa de sombras. Se encienden solo con una enmienda y su medición (R4 o R7) | `test/three.test.ts` con la opción encendida | Aceptada (apagadas) |
| R1-9 | 5 (color) | **Tone mapping sin cambios**: `TONE_MAPPING = "canvas"` deja el del lienzo (en r3f, `ACESFilmicToneMapping`). La opción `toneMapping: "aces" \| "agx"` lo fija antes de compilar y `dispose` lo restaura | `test/three.test.ts` | Aceptada. La comparación ACES frente a AgX contra las fotos de R0 (lana `#BA222C`) queda para R4 |
| R1-10 | 6 y 6b (constantes) | Constantes nuevas en `three/constants.ts`, todas marcadas **"valor inicial, calibrar en R4"** (la prueba de `three.test.ts` exige la marca): `ENVIRONMENT_INTENSITY = 0.3`, `ENVIRONMENT_BLUR_SIGMA = 0.04`, `ENVIRONMENT_SIZE = 64`, `KEY_LIGHT_DIRECTION = [0.45, 0.75, 0.55]`, `KEY_LIGHT_INTENSITY = 0.8`, `FILL_LIGHT_DIRECTION = [-0.6, 0.3, -0.7]`, `FILL_LIGHT_INTENSITY = 0.3` (las tres intensidades, según R1-14; antes 0.55, 1.5 y 0.55), `CONTACT_SHADOW_RESOLUTION = 256`, `CONTACT_SHADOW_OPACITY = 0.5`, `CONTACT_SHADOW_BLUR_TEXELS = 3`, `CONTACT_SHADOW_SPREAD = 1.6`, `CONTACT_SHADOW_REACH = 0.8`, `CONTACT_SHADOW_FLOOR_OFFSET = 0.004`, `SHADOW_MAP_ENABLED = false`, `SHADOW_MAP_SIZE = 1024`, `TONE_MAPPING = "canvas"` | `test/three.test.ts` | Aceptada; valores por calibrar en R4 |
| R1-11 | 6b (calibración T11c) | Las cifras de [`docs/calibracion-fibra-3d.md`](../calibracion-fibra-3d.md) (brillo medio, p98, borde, contraste) **dejan de ser referencia** con la escena nueva. R4 las rehace contra las fotos. La E2E de calibración solo registra (no tiene aserciones de valores), así que no cambia | E2E de calibración en verde | Aceptada |
| R1-12 | 9 (dependencias) | **Sin dependencias nuevas**: `RoomEnvironment`, `HorizontalBlurShader` y `VerticalBlurShader` vienen de `three/addons` 0.186.1. Sin `drei` ni `postprocessing`. El fragmento del visor pasa de 251 a **255 KB con gzip** | Tamaño medido en el PR | Aceptada |
| R1-13 | 6 (rendimiento con WebGL por software) | **Se espera a la GPU del entorno una vez, en el primer `setScene` con piezas** (lectura de un píxel antes de subir la escena), no al montar ni en `silhouettes`. Caras del entorno de `ENVIRONMENT_SIZE = 64` px (three usa 256). Motivo: en SwiftShader el PMREM deja de 1 a 2 s de trabajo de GPU (sobre todo compilar sus sombreadores) que se cobra recién al presentar un frame. Sin esperar, lo pagaba la 1.ª o 2.ª edición (`editToPaint` de 2.100 a 2.300 ms) y CA4-P5 marcaba validaciones dentro de esa ventana. Esperando al montar, CA4-P9 (tope, siluetas) marcaba una tarea larga de 929 ms. **Costo aceptado**: una tarea larga en la carga de una escena con piezas (ver riesgos) y, si la escena empieza en siluetas y baja del tope con una edición, esa edición la paga una vez | CA4-P5 en 0 en todos los escenarios; CA4-P9: peor tarea al cargar 143 ms (antes 118), ninguna al editar | Aceptada, con riesgo abierto (R7) |
| R1-15 | 5 y 6 (sombra y latencia) | **El horneado de la sombra sale de la edición.** Una escena nueva (partes agregadas o quitadas, la primera, la vuelta desde siluetas, la restauración del contexto) se hornea al momento, como antes. Una edición de piezas que ya estaban (rearmadas, copias o matrices distintas) la **difiere**: se hornea cuando la geometría lleva `CONTACT_SHADOW_SETTLE_MS = 600` ms sin cambiar y el hilo queda libre (`requestIdleCallback` con tope `CONTACT_SHADOW_IDLE_TIMEOUT_MS = 1000`), y pide un frame. Una ráfaga de ediciones se junta en un horneado al final; `snapshot` hornea lo pendiente antes de capturar; `dispose` y las siluetas cancelan. `stats` agrega `contactShadowPending`; la opción `scheduleIdle` del renderer permite un programador manual en las pruebas. Motivo: en la CI (Linux, SwiftShader) el escenario de 60.900 puntos fallaba CA4-P5 en el intento y en el reintento (una validación dentro de una respuesta del editor; `edit-to-feedback` p50 100 ms contra 30 en `main`): cada tecla horneaba la sombra de 60.900 puntos, y ese trabajo de GPU, que en SwiftShader comparte el proceso con la composición de la página, demoraba la respuesta del editor. En local (M1) no se reproducía; un A/B en `/dev/visor-3d` con la escena degradada daba unos 12 a 15 ms por edición del horneado y otros tantos del entorno | Con el cambio, 50 ediciones del escenario de 60.900 puntos hornean **0** veces (antes, 50); `edit-to-feedback` p95 44 ms y CA4-P5 en 0 en local; 6 ediciones seguidas de `/dev/visor-3d` dan 1 horneado. Guardia nueva en `latencia-visor.spec.ts`: a lo más 5 horneados en las 50 ediciones. Lo que sigue costando por frame es el entorno (ver riesgos) | Aceptada; la CI lo confirma en el PR #21 |
| R1-14 | 6b (exposición) | **Calibración de la exposición contra el visor anterior**: el color percibido de la pieza tiene que parecerse al de la lana elegida. Con 0,55 / 1,5 / 0,55 (entorno, principal, relleno) los colores salían más claros: ΔE2000 medio **9,74** contra `main` (crudo L\* 86 contra 75, rosado 80 contra 65). Bajan a **0,3 / 0,8 / 0,3**: ΔE2000 medio **1,30**, máximo 2,36. Tone mapping sin cambios (R4). **E2E nueva**: color medio de cada parte (CIELAB, solo píxeles de la parte por `pick`) contra la referencia de `main`, con ΔE2000 ≤ 4 por parte y ≤ 3 de promedio | Tabla antes y después abajo; E2E "la exposición conserva el color de la lana" | Aceptada; R4 recalibra contra las fotos |

**Calibración de la exposición (R1-14)**. Medido en `/dev/visor-3d` (SwiftShader, 1440 × 900, aspecto por fibra activado) con `pieceColor(3)` de la API de desarrollo: dibuja, lee el búfer y promedia en CIELAB (D65) solo los píxeles cuyo `pick` cae en la parte y cuyos vecinos también (sin bordes, fondo ni sombra), uno cada 3 píxeles. Barrido de intensidades (entorno, principal, relleno): (0,55; 1,5; 0,55) → ΔE00 medio 9,74; (0,35; 0,95; 0,35) → 3,46; **(0,3; 0,8; 0,3) → 1,30**; (0,25; 0,7; 0,25) → 2,76; (0,4; 0,7; 0,3) → 4,37; (0,2; 1,0; 0,3) → 4,20. El entorno es lo que más pesa. De espaldas queda en 32,2 / 49,7 = **65 %** (criterio ≥ 50 %) y la sombra de contacto no cambia (suelo bajo la pieza 127,6 contra fondo 239,4).

| Parte (escena) | Lana | `main` L\* | R1 sin calibrar L\* | ΔE00 contra `main` (antes) | R1 calibrado L\* | ΔE00 contra `main` (después) | ΔE00 contra la lana: `main` / antes / después |
|---|---|---|---|---|---|---|---|
| Cuerpo (fixture A) | crudo `#E9DDBE` | 75,0 | 86,4 | 8,49 | 75,5 | 0,97 | 9,68 / 6,70 / 9,68 |
| Panel | rosado `#EC9DB0` | 65,0 | 80,1 | 12,36 | 66,5 | 1,57 | 7,12 / 9,68 / 6,58 |
| Brazo (muñeco) | azul marino `#1A2540` | 6,8 | 20,8 | 9,53 | 10,6 | 2,36 | 5,90 / 3,93 / 4,14 |
| Cabeza (muñeco) | crudo | 74,9 | 85,9 | 8,24 | 74,9 | 0,98 | 9,77 / 6,70 / 10,05 |
| Cuerpo (muñeco) | crudo | 75,4 | 86,1 | 8,00 | 74,9 | 0,89 | 9,40 / 6,60 / 9,97 |
| Oreja (muñeco) | rosado | 64,4 | 78,8 | 11,84 | 65,0 | 1,01 | 7,62 / 8,95 / 7,54 |
| **Promedio** | | | | **9,74** | | **1,30** | 8,25 / 7,09 / 7,99 |

`main` ya dejaba el crudo más oscuro que el hex de la lana (ΔE00 9,7). El objetivo de R1 es no cambiar el color percibido respecto del visor anterior; acercarlo al hex es trabajo de R4 (tone mapping y fotos de R0).

**Rendimiento de las E2E con R1** (detalle en el anexo): `edit-to-paint-3d` texto p95 25,7 ms (25,1 en `main`); bloques p95 27,2 ms (17,2); cambio de lana p95 24,2 ms; vista previa p95 4,5 ms (12,2); `limites-60k` `edit-to-feedback` p95 29,6 ms (26,2). Todo queda bajo el presupuesto de la CI (150 ms, T12-7) y bajo los 100 ms de la regla de oro 7. Los presupuestos de la sección 6 **no cambian**.

#### Lo que no coincide

- **Brillo de espaldas**: el borrador dice 0,65 en R1-2 y 0,64 en su tabla; QA midió 64 %. Vale 0,64; la diferencia es de redondeo y el criterio es ≥ 0,5.
- **Frame del dibujo frente a la tabla de la sección 6**: con el entorno, el frame del fixture A en `/dev/visor-3d` (`renderCost`, p50) pasa de unos 25 ms a **35–45 ms en SwiftShader** (con carga ajena), por encima de la fila "Dibujo del frame: 30 ms". Esa tabla es para el equipo de referencia con GPU real (la CI tiene su propio presupuesto, sección "Medición"), así que no es un incumplimiento; con GPU real no está medido.
- **Orden de los ID**: en el borrador R1-13 va antes que R1-12. Se conservan los números del borrador para que las referencias del código y del README sigan valiendo.

#### Riesgos abiertos

- **Tarea larga del PMREM en la carga** (R1-13): de **0,9 a 1,2 s** en el M1 con SwiftShader, y más en la CI (de 5 a 10 veces más lenta). **Ninguna prueba la limita**: CA4-P9 solo mide la carga sobre el tope, donde no se espera. Con GPU real se espera que sean milisegundos, sin medir. **Queda asignado a R7** (calidad adaptativa y mediciones). Si molesta, el cambio de diseño propuesto es generar el entorno después del primer dibujo con una espera no bloqueante (`fenceSync`) y recompilar una vez; eso cambia la cuenta de programas al montar y necesita su enmienda.
- **Costo por frame del entorno**: ver "Lo que no coincide". R7 lo mide con GPU real y en el equipo de referencia, junto con la confirmación de `LOD_STITCH_BUDGET` (T12-4), que se midió sin entorno.
- **Horneado de la sombra**: ya no va dentro de la edición (R1-15). La sombra queda desactualizada unos 600 ms después de una edición de forma (se ve la de antes), y si la usuaria retoma la escritura justo cuando corre el horneado, esa tecla lo comparte con la GPU una vez.
- **Costo del entorno por frame en la CI**: con el horneado fuera de la edición, lo que R1 sigue sumando a cada frame es el muestreo del entorno (unos 12 a 15 ms en el M1 con SwiftShader en la escena de 60.900 puntos). Si la CI vuelve a acercarse a CA4-P5 o CA4-P8, la alternativa es la irradiancia del entorno como armónicos esféricos (`LightProbe`), con su enmienda.
- **Sombra "de suelo"**: una pieza ubicada sobre otra no le hace sombra a la de abajo, y con varias piezas en fila el plano cubre toda la huella con 256² texeles y la sombra se ve más borrosa.
- **Capturas y calibración desactualizadas**: la luz fija cambia las capturas de T11c y las miniaturas (de espaldas se ve menos contraste de relieve), y el entorno aporta difuso de todos lados con `metalness = 0`. Los valores de fibra se recalibran en R4 (R1-11).

### 7. Aviso de prototipo digital (regla de oro 8)

- Junto al visor, siempre visible y sin poder cerrarse, va un aviso como este: "Vista aproximada. La forma y el tamaño reales dependen de tu tensión, la lana y el relleno. El relleno redondea la pieza y puede cambiar sus medidas. El amigurumi se teje más apretado que una muestra plana: teje una muestra con tu aguja para comprobar. El halo y el brillo de la fibra son una aproximación visual." (enmienda C-11, F4-44, F4-54 y F4-79). El texto final lo redacta `documentador` y lo valida `experto-tejido`.
- **Medidas**: "≈ 12 cm de alto, ≈ 8 cm de ancho, estimación", con "supuesto" si la muestra es supuesta.
- La captura (`snapshot`) para miniaturas lleva el aviso en el pie cuando se muestre fuera del estudio (PDF y vista pública, fase 7).

### 8. Accesibilidad

- **Lienzo**: enfocable, con `aria-label` y una descripción textual derivada del modelo (partes, vueltas, conteo final, medidas estimadas y posición relativa). `describeWritten` vive en `pattern-render`, como `describeChart`. En T11 el visor usa una descripción propia y más corta; la completa la suma T14 (enmienda T11-9).
- **Sin WebGL**: o si se pierde el contexto y no se recupera, se muestra la silueta de cada parte con `profileToSvg`, más la descripción. El estudio sigue usable.
- **Movimiento**: `prefers-reduced-motion` desactiva la rotación automática y las transiciones de cámara.
- **Daltonismo**: el visor no es la única forma de saber qué lana lleva un punto. El editor muestra la letra de la lana en cada bloque y en el texto (`@B`).
- **Baja visión**: "Colores planos" (sección 6b) quita el halo y el brillo para ver el color sin efectos, con la misma preferencia que el estudio de colorwork.

### 9. Paquete `packages/viewer-3d`: contrato y dependencias

| Parte | Qué contiene | Depende de | Se prueba con |
|---|---|---|---|
| `@loopitalab/viewer-3d` (`src/`) | `buildPartMesh`, `shapeSignature`, `colorizePartMesh`, `surfaceFrame`, `buildScene`, `profileToSvg`, tipos | Solo `@loopitalab/pattern-core`. Sin terceros | `node:test` y propiedades con semilla (ADR 0002) |
| `@loopitalab/viewer-3d/three` (`src/three/`) | `createThreeRenderer`, materiales, textura procedural, selección con el puntero | `three` (dependencia par, *peer*) | `node:test` con `three` como dependencia de desarrollo (geometría y atributos sin WebGL); capturas en Playwright |
| `apps/web/src/components/amigurumi/` | Componente r3f, controles, aviso, conexión con el almacén | `@react-three/fiber`, `three`, `viewer-3d` | Vitest y Playwright |

Misma convención que `follow` y `stitch-render`: TypeScript sin compilar, `exports` con `"."` y `"./three"`, job en la CI ("Núcleo" para la parte pura) y `@loopitalab/viewer-3d` en `transpilePackages` de `apps/web`. **`three` y `@react-three/fiber` no van en `transpilePackages`**: el prototipo T3b compila y carga sin eso (enmienda V-5).

**Propiedades obligatorias** (con semilla, sobre partes `savable` aleatorias con aumentos, disminuciones, grupos, rangos, colores y las tres construcciones):

| # | Propiedad |
|---|---|
| G1 | En revolución, `rings.length === concreteRounds(part).length + 1` y `rings[i].stitches === concreteRounds(part)[i − 1].count.produced`; en panel, `rows.length === concreteRounds(part).length` con el mismo conteo por fila |
| G2 | `zCm` es no decreciente; `radiusCm ≥ 0`; con anillo mágico, `rings[0].radiusCm === 0` |
| G3 | (Enmienda C-4.) Con `|Δr| ≤ s`, la distancia entre anillos sobre el meridiano es `s` (± 1e−6) y `strain === 1`. Con `s < |Δr| ≤ s × tolerancia`, `Δz === 0`, `radiusCm === r*` y `strain === 1`. Con `|Δr| > s × tolerancia`, `Δz === 0`, `|rᵢ − rᵢ₋₁| === s × tolerancia` (± 1e−6; o `radiusCm === 0` si el acotado bajaría de 0) y `strain !== 1`. La V1 sobre anillo mágico no se acota (sección 2) |
| G4 | La cantidad de puntos de la malla es `Σ produced` (`roundStart.at(-1)`), y cada triángulo apunta a un punto existente (`faceStitch`) |
| G5 | Todo vértice lleva la lana de su punto según `expandRound` |
| G6 | Si solo cambian las lanas (`shapeSignature` igual), `colorizePartMesh` deja la malla igual a `buildPartMesh` desde cero |
| G7 | La malla parcial con `limit` es un prefijo exacto de la completa (mismos vértices y mismo orden). **Redefinida por R2-5**: vale para la geometría de los puntos; el borde y los topes rematados quedan fuera |
| G8 | Reordenar las partes, cambiar el título o las notas no cambia ninguna malla |
| G9 | `surfaceFrame` devuelve una normal unitaria y perpendicular a la tangente; acota la vuelta y el punto fuera de rango sin lanzar |
| G10 | Ninguna función lanza con documentos `savable`; `positions` no tiene `NaN` ni infinitos |
| G11 | `partDimensions` coincide con `bounds` de la malla completa (± el alto de una vuelta). **Precisada por R2-6**: vale para la geometría de los puntos; `bounds` incluye el borde |
| G12 | Con `reuse: { mesh, fromRound: k }`, donde `mesh` es la malla de una parte que coincide con la nueva en las vueltas anteriores a `k`, el resultado es igual a `buildPartMesh` desde cero (sección 6c). Si `reuse` no es aplicable (otra firma de forma en el prefijo, `k` fuera de rango), se ignora |
| G13 | El uso `sceneStitches` de `recommendedLimitUsage` (ADR 0011, sección 3b) es igual a `stitchCount` de `buildScene` (Σ de `roundStart.at(-1)` por instancia) |

**Dependencias nuevas** (se justifican en el PR, como pide `CLAUDE.md`):

- **`three`**:
  - geometría, materiales con mapa de normales, cámaras, selección por rayos y controles orbitales (`three/addons`);
  - escribir eso sobre WebGL2 (opción C) son miles de líneas sin valor de producto;
  - es dependencia par de `viewer-3d` y dependencia directa de `apps/web`, con la versión fijada en el *lockfile*;
  - se carga solo en el estudio amigurumi (`next/dynamic`). El PR informa cuánto crece el paquete de esa ruta.
- **`@react-three/fiber`**:
  - es el stack fijado en `CLAUDE.md`;
  - aporta el ciclo de vida ligado a React (montar, desmontar y liberar), el cambio de tamaño, los eventos de puntero con selección por rayos y el dibujo bajo demanda. Sin r3f (opción B) habría que escribir y mantener todo eso;
  - el riesgo de r3f (re-renderizar React por punto) se evita con la regla de la sección 5: la malla se actualiza de forma imperativa;
  - **versiones confirmadas por T3b** (enmienda V-5), fijadas en el *lockfile*: `three` **0.186.1**, `@react-three/fiber` **9.8.2** (pide `react >=19 <19.4`) y `@types/three` **0.186.0** (desarrollo). Funcionan con React 19.2 y Next 16 sin `transpilePackages` para `three` ni r3f.
  - **riesgo de rango**: `apps/web` declara `react ^19.2.0`, que admite React 19.4 y saldría del rango de r3f 9.8.2. `devops` decide si acota `react` a `>=19.2 <19.4` (o lo fija) o vigila la actualización con r3f; hasta entonces, subir React a 19.4 exige subir r3f a la vez.
- **Tamaño**: el fragmento del visor del prototipo pesa **246 KB con gzip** y se carga **solo** por `next/dynamic` (T3b). CA4-P7 comprueba que el estudio de colorwork no lo pide.
- **`drei`: no en la v1.**
  - Lo que se usaría de `drei` (controles orbitales, centrar la cámara, etiquetas) está en `three/addons` o es poco código propio;
  - `drei` arrastra muchas dependencias transitivas para usar dos componentes.
  - Se reevalúa si aparece una necesidad concreta (por ejemplo, un control de transformación con manijas) y se registra como enmienda.

## Alternativas descartadas

- **Simulación física (forma B)**: no es determinista entre dispositivos, es cara en cada tecla y no se puede probar con propiedades simples. Si las tejedoras piden más realismo (relleno que abomba), se evalúa como una capa opcional de "inflado" sobre la forma A, sin cambiar el contrato.
- **Formas predefinidas (forma C)**: no siguen el patrón y esconderían errores de conteo, que son justamente lo que el 3D ayuda a ver.
- **Perfil en `viewer-3d` (perfil B)**: el validador (avisos de crecimiento) y las medidas en centímetros necesitan el mismo cálculo. Duplicarlo arriesga que el aviso y el 3D no coincidan; depender del visor rompería el ADR 0002. La malla, las normales y el nivel de detalle sí son del visor.
- **`three` sin r3f (biblioteca B)**: menos dependencias, pero obliga a reimplementar el ciclo de vida, los eventos y el dibujo bajo demanda. Va contra el stack fijado.
- **WebGL2 propio (biblioteca C)**: mucho código y pruebas difíciles para una escena de pocos miles de puntos.
- **Babylon.js (biblioteca D)**: es más pesado y no es el stack del proyecto.
- **Vértices compartidos entre puntos**: la malla es más liviana, pero el color de un punto se mezcla con el del vecino y el color por punto deja de ser nítido.
- **Reconstruir toda la escena en cada edición**: es simple, pero con 10 partes multiplica el costo por 10 sin necesidad.
- **Componente r3f dentro de `viewer-3d`**: obligaría al paquete a depender de React y de r3f, y mezcla dominio con vista.
- **Sin aspecto por fibra en el 3D de la fase 4** (opción recomendada de la decisión 10): la usuaria eligió tenerlo desde ya. El costo se acota con la tabla por lana en uniformes.
- **`viewer-3d` dependiente de `stitch-render` o de `yarn-catalog`**: acoplaría el visor 3D al render 2D y al catálogo. `SurfaceLook` con la misma forma y el cálculo en la aplicación dan lo mismo sin el acoplamiento.
- **Una fórmula de aspecto propia del 3D** (otra lectura de `fibras.json`): el 2D y el 3D de la misma lana podrían contradecirse. Se reutiliza `yarnLook`.
- **Color por vértice como atributo** (`color` de `three`, reescrito al cambiar una lana): cambiar el color de una lana obligaría a recorrer y subir todos sus vértices. Con la tabla por lana es un uniforme.
- **Aspecto en `defines` del shader** (un programa por combinación): cada cambio de lana o de "Colores planos" recompilaría, con pausas de decenas de milisegundos.
- **Pelaje por capas** (*shell fur*) para el halo, o `MeshPhysicalMaterial` con `sheen`: más realistas, pero multiplican el dibujo o el costo por fragmento. Se reevalúan con medición si las tejedoras lo piden.
- **Texturas fotográficas de lanas**: pesan, no siguen al color elegido y podrían venir de productos de marcas (regla de oro 9).
- **Límites recomendados como topes duros** (opción a original de la decisión 5): la usuaria pidió que sean solo advertencia. Garantizar la regla de oro 7 en todo tamaño no es posible; se garantiza dentro de los límites y se degrada de forma explícita fuera.

## Consecuencias

- Un error de conteo se **ve**: una vuelta con aumentos de más ondula y una con disminuciones de más frunce, siempre con el aviso del validador al lado.
- El 3D parcial de la fase 6 es `limit` sobre la misma malla. `follow` entrega el puntero y `viewer-3d` no cuenta nada.
- `pattern-core` gana `shapeMetrics` (con `gaugeStitch`), `partProfile`, `partDimensions`, `STITCH_HEIGHT_FACTOR`, `PROFILE_RADIAL_TOLERANCE` y dos avisos informativos. No cambia la forma del documento por este ADR (la v2 viene del ADR 0011).
- La forma es de revolución: un hocico o una barriga hechos con aumentos en un solo lado se ven simétricos en la v1. El aviso de prototipo lo cubre; si las tejedoras lo piden, la distribución angular de los aumentos se puede usar después sin cambiar el contrato.
- La CI necesita WebGL por software para las pruebas E2E del visor (T3).
- Los valores de `STITCH_HEIGHT_FACTOR` y `PROFILE_RADIAL_TOLERANCE`, el criterio del disco plano y los textos de los avisos los fijó T1 (enmiendas C-4 a C-6): T5 puede empezar. Siguen siendo "validar con tejedora", así que T1b puede moverlos con una enmienda; las pruebas los llevan con el comentario `// validar con tejedora`.
- El 2D y el 3D comparten el aspecto por fibra y la preferencia "Colores planos". Un cambio en `yarnLook` o en `fibras.json` cambia los dos, y las capturas de los dos se revisan juntas.
- La regla de oro 7 se garantiza dentro de los límites recomendados. Fuera de ellos, el editor sigue inmediato y el 3D se degrada de forma visible (sección 6c); por encima de `SCENE_HARD_STITCH_CAP`, el 3D pasa a siluetas.

## Enmiendas por las decisiones de la usuaria (2026-11-13)

La usuaria aprobó el ADR con la [opción (a) de la decisión 1](../roadmap.md#decisiones-de-la-fase-4-aprobadas-el-2026-11-13). Dos decisiones cambian el texto propuesto:

- **Decisión 5 (límites solo como advertencia)**: nueva sección 6c. La meta de 100 ms se exige dentro de los límites recomendados; fuera de ellos, nivel de detalle `"smooth"` forzado, editor que nunca espera al 3D, indicador "Actualizando 3D…" y siluetas sobre `SCENE_HARD_STITCH_CAP`. Se agregan `buildScene().stitchCount`, `PartMeshOptions.reuse` y las propiedades G12 y G13. Los topes duros del núcleo no cambian.
- **Decisión 10 (aspecto por fibra en el 3D desde la fase 4, opción b)**: nueva sección 6b. `AmigurumiRenderer.setScene` recibe `SurfaceLook[]` en vez de `yarnHex`, y se agregan `setLooks` y `setPreviewOverride`. El material usa una tabla por lana en uniformes; el cambio de color o de composición no reconstruye la malla ni sube atributos. "Colores planos" es la misma preferencia de la fase 3. Guardia de rendimiento con contadores, programas de shader y latencia A/B. Calibración visual en la tarea T11c.
- **Decisiones 3, 6, 7, 8 y 9**: sin cambios en este ADR (aplican al ADR 0011 y a la hoja de ruta).

## Enmiendas por T1 y T3b (2026-11-13)

Registradas por `arquitecto`. Las de dominio (C-*) vienen de la revisión T1 de `experto-tejido` ([casos de dominio de la fase 4](../casos-dominio-fase-4.md), "Correcciones para las enmiendas de los ADR"); los números C-* son los de ese documento. Las del visor (V-*) vienen del prototipo T3b de `visor-3d` (`apps/web/src/app/dev/visor/`, borrado en T11; hoy `/dev/visor-3d`, enmienda T11-4). Todo lo marcado "validar con tejedora" se confirma en T1b.

### Dominio (T1)

| ID | Clase | Sección | Enmienda |
|---|---|---|---|
| C-1 | Error de dominio | 6 | El cuerpo del escenario de referencia tiene **39 vueltas y 1.800 puntos**, no "unas 40 y unos 1.900" (F4-45) |
| C-2 | Error de dominio | 2 (paso 4) y 6 | El cuerpo de +6 por vuelta es un **tambor de tapas planas**, no una esfera (F4-46). Pasa a llamarse **fixture A, "cuerpo de 39 vueltas, 1.800 puntos"**, y se usa para el rendimiento. La esfera es el **fixture B** (36 vueltas, 1.384 puntos, conteos `60 · sen(π(i − 0,5)/36)`; F4-49 a F4-51) |
| C-3 | Error de dominio | 1 | `shapeMetrics(gauge, { assumed, gaugeStitch })`: recibe el punto de la muestra y convierte el alto a punto bajo (`/ STITCH_HEIGHT_FACTOR[gaugeStitch]`). La aplicación traduce `assumption` de `suggestedGauge` (`crochet-pa` → `dc`); la muestra del documento se lee como punto bajo (F4-43) |
| C-4 | Error de dominio | 2 (paso 3) y 9 (G3) | Tres tramos: `|Δr| ≤ s` (distancia `s`, `strain = 1`); `s < |Δr| ≤ s × tolerancia` (`Δz = 0`, distancia `|Δr|`, `strain = 1`); por encima, radio acotado y `strain ≠ 1`. G3 reescrita |
| C-5 | Mejora | 1 y 2 | `STITCH_HEIGHT_FACTOR`: `sc` 1, `hdc` 1,5, `dc` 2, `tr` 2,5 (rango 2,5 a 3), `inc`/`inc3`/`dec` 1; `slst` y `ch` sin valor y fuera del promedio de la vuelta. `PROFILE_RADIAL_TOLERANCE = 1,25`. Todo "validar con tejedora" |
| C-6 | Mejora | 2 (avisos) | Textos de `ROUND_GROWS_FAST` y `ROUND_SHRINKS_FAST` de F4-77 y F4-78. El umbral se decide por `Δr/s` frente a la tolerancia, no por `strain`. La V1 sobre anillo mágico no se evalúa (decisión de `arquitecto` sobre F4-1 y F4-2, para no avisar con una V1 habitual de 8) |
| C-7 | Mejora | 3 | La vuelta en hebra trasera no quiebra el perfil en la v2; solo línea de borde con relieve (F4-42) |
| C-8 | Mejora | 1 | 1,2 vueltas por punto sigue "validar con tejedora": T1b mide 5 piezas reales; si `ρ` cambia, se recalibra la tolerancia (F4-41) |
| C-9 | Mejora | 2 (paso 1); validador | Con `start: chain` y construcción `spiral` o `joined`, `ROUND_CONSUMPTION_MISMATCH` **en la V1** pasa de error a **advertencia**, con la pista "si trabajas dentro del aro, la cantidad de la primera vuelta es libre" (F4-3 y F4-4). Una cadeneta de aro de 1 no tiene sentido: con `chain` en `spiral` o `joined` y `count` 1, **advertencia** nueva `PART_START_RING_SHORT` ("la cadeneta en aro necesita al menos 2"). Es advertencia y no error para no romper la propiedad M1 de la migración (un v1 `valid` sigue `valid`). Los códigos nuevos y M1 enmendada están en el ADR 0011 (secciones 4 y 5) |
| C-10 | Mejora | 3; validador | Cuando una vuelta cerrada o una hilera no cuadra por 1 o 2 puntos, el mensaje de `ROUND_CONSUMPTION_MISMATCH` (y de `ROUND_COUNT_MISMATCH`) agrega: "¿escribiste la cadeneta de subida o el pd de unión como puntos? No cuentan" (F4-11, F4-12 y F4-83) |
| C-11 | Ambigüedad | 7 | El aviso de prototipo agrega el relleno ("redondea la pieza y puede cambiar sus medidas") y la tensión de amigurumi ("se teje más apretado que una muestra plana; teje una muestra con tu aguja") (F4-44, F4-79) |
| C-12 | Mejora | 1 y 3 | `inc`, `inc3` y `dec` son de punto bajo. No hay aumento ni disminución de mpa o pa; agregarlos exige códigos nuevos y su ADR (F4-39) |

Lo que **no** cambia: la forma A (revolución), la topología por punto, las propiedades G1, G2 y G4 a G13 y los cinco límites recomendados de la sección 6c (confirmados por T1, F4-70 a F4-76; ver el ADR 0011, enmienda C-18).

### Visor (T3b)

| ID | Sección | Enmienda |
|---|---|---|
| V-1 | 6c | `SCENE_HARD_STITCH_CAP = 200_000` al inicio (5 veces el recomendado, no "del orden de 10 veces"). T12 lo recalibra con la regla "la escena más grande que se arma completa en ≤ 1 s con CPU ×4" en el equipo de referencia |
| V-2 | 6b | Se quita la alternativa de la textura de datos: la tabla por lana va **siempre en uniformes** (64 `vec3` frente a los 256 que garantiza WebGL2). Se lee en el sombreador de vértices y pasa al de fragmentos con *varyings* `flat`; `customProgramCacheKey` explícito por nivel de detalle. "Sin WebGL" significa "sin WebGL2" |
| V-3 | 6 | Mediciones del prototipo (2.448 puntos, CPU ×4, GPU real, p95): atributos en el lugar 2,8 ms; subir y dibujar 6,4 ms; recolorear hasta el frame 2,2 ms; `setLooks` 0,7 ms de JS; 2 programas compilados al montar, sin recompilar al cambiar aspectos. Con SwiftShader, subir y dibujar p50 21 ms y p95 43 ms: la CI usa su propio presupuesto (`E2E_VIEWER_BUDGET_MS`) |
| V-4 | 6 | `LOD_STITCH_BUDGET = 20_000` como primera calibración. T12 confirma ≥ 30 fps en `"relief"` con 20.000 puntos en el equipo de referencia con razón de píxeles 2; si no se alcanza, baja a 10.000 |
| V-5 | 9 | Versiones: `three` 0.186.1, `@react-three/fiber` 9.8.2 (pide `react >=19 <19.4`), `@types/three` 0.186.0. Sin `drei`. Sin `transpilePackages` para `three` ni r3f: solo `@loopitalab/viewer-3d` lo necesita. Fragmento del visor: 246 KB con gzip, solo por `next/dynamic` |

### Riesgos abiertos

- **Rango de React** (V-5): `apps/web` pide `react ^19.2.0`; React 19.4 saldría del rango de r3f 9.8.2. Decisión para `devops`: acotar o fijar el rango de `react`, o vigilar la actualización y subir r3f a la vez.
- **Costo de la extensión del material** frente a `MeshStandardMaterial` sin extender: no se midió en T3b. Lo mide T11 (A/B con `E2E_FLAT_COLORS` y con el material base) antes de T12.
- **Malla sintética**: el `buildPartMesh` real será más lento que el prototipo. Las cifras de V-3 son del lado de la GPU y de los atributos; el armado de la malla lo mide la guardia de Node de T10 (CA4-P6).
- **Bloqueo del hilo principal cerca del tope** (V-1): una escena que tarda hasta 1 s en armarse completa no rompe CA4-P8 solo si cada edición reconstruye una sola parte y esa parte se arma rápido. Si T12 lo contradice, `reuse` pasa a obligatorio y se evalúa un *worker* (sección 6c).
- **Punto de la muestra del documento** (C-3): `Gauge` no guarda con qué punto se midió; se supone punto bajo en los patrones escritos. Si las tejedoras miden en otro punto, hará falta `Gauge.stitch` en una versión futura del esquema (no en la v2).
- **Valores "validar con tejedora"** (C-5, C-6, C-8): `STITCH_HEIGHT_FACTOR`, la tolerancia de 1,25 y `ρ = 1,2` pueden moverse con T1b. Las pruebas los llevan como valores actuales, no como reglas físicas.

## Enmiendas por la implementación de T5 (2026-11-13)

Registradas por `arquitecto` a partir de T5 de la fase 4 (commit `ca96b46`), verificadas contra `packages/pattern-core/src/profile.ts` y `validate.ts`. Son desvíos del texto de este ADR o contratos que el ADR no fijaba.

| ID | Clase | Sección | Enmienda |
|---|---|---|---|
| T5-1 | Contrato nuevo | 1 y 2 (avisos) | **`ValidateOptions.assumedGaugeStitch?: GaugeStitch`**, por omisión `"sc"`: punto con que se midió `assumedGauge`. La aplicación lo traduce desde `assumption` de `suggestedGauge` (`"crochet-pb"` → `"sc"`, `"crochet-pa"` → `"dc"`). Un valor que no sea `hdc`, `dc` ni `tr` se lee como `"sc"`. La muestra del documento se lee siempre como punto bajo (C-3). Con `weightCat`, el validador usa una **tabla interna de muestra de crochet por categoría** (`ASSUMED_CROCHET_GAUGE`: puntos, vueltas en 10 cm y punto de la muestra, `"dc"` en la categoría 0 y `"sc"` en las demás). Es una copia de `suggestedGauge(cat, "crochet")` de `yarn-catalog`, porque el núcleo no depende de él (ADR 0002). Prioridad: `gauge` del documento, después `assumedGauge` y después `weightCat`. Respeta el invariante de opciones (ADR 0003, E10): solo cambia información |
| T5-2 | Desvío | 1 | **`STITCH_HEIGHT_FACTOR` vive en `profile.ts`**, no en `stitches.ts`, junto a `PROFILE_RADIAL_TOLERANCE`, `shapeMetrics`, `roundHeightFactor`, `partProfile` y `partDimensions`. El tipo es `Readonly<Partial<Record<StitchCode, number>>>`: `slst`, `ch` y `sk` no tienen entrada. `index.ts` exporta la API pública del perfil; `revolutionProfile` y `RadialStep` son internos (los usa el validador) |
| T5-3 | Regla más estricta | 2 (avisos) | **`ROUND_GROWS_FAST` y `ROUND_SHRINKS_FAST` exigen, además del radio acotado** (`Δr/s` en valor absoluto mayor que `PROFILE_RADIAL_TOLERANCE`), que **la vuelta misma cambie el conteo en el mismo sentido** (aumenta para `GROWS`, disminuye para `SHRINKS`). Motivo: tras una vuelta acotada, el perfil sigue abriéndose o cerrándose en las vueltas siguientes sin que cambien el conteo, y un aviso con "+0 puntos" no ayuda. **Un aviso como máximo por vuelta escrita** (un rango "V5–8" cuenta como una; si cambia el conteo, ya es `ROUND_RANGE_CHANGES`). La V1 sobre anillo mágico no se evalúa (sin cambio). Solo en espiral y en vueltas unidas; en hileras no hay avisos de forma. **Validar con `experto-tejido`** (T21): es más estricto que el texto de C-6 |
| T5-4 | Precisión | 2 (paso 3) | **`CLAMP_EPSILON = 1e-9`**, interno (no se exporta): margen relativo al comparar `Δr` en valor absoluto con `s × tolerancia`. Una vuelta justo en el borde (por ejemplo, volver al conteo de dos vueltas atrás después de un acotado) no se acota por un error de coma flotante. G3 se prueba con ese margen |
| T5-5 | Precisión (regla de oro 6) | 2 (avisos) | **Sin muestra** (ni `gauge` en el documento, ni `assumedGauge`, ni `weightCat` en las opciones) **no hay avisos de forma**. El validador no inventa una muestra |
| T5-6 | Precisión | 2 (textos) | Los textos de los avisos llevan antes **"<nombre de la parte>, vuelta N:"** (por ejemplo, "Cabeza, vuelta 7: esta vuelta aumenta…"), como los demás mensajes del validador escrito. `data` trae `round`, `change`, `ratio` (redondeado a 3 decimales) y `tolerance`. "unos 6" solo aparece si la vuelta es de punto bajo (factor de alto 1) |

**Riesgos abiertos**:

- **Tabla de muestra de crochet duplicada** (T5-1): si `yarn-catalog` cambia `fibras.json`, los grosores o `ROWS_PER_STITCH_BY_ASSUMPTION`, la copia del validador se desalinea sin que nada falle. Falta una **prueba cruzada** fuera del núcleo (en `apps/web` o en un paquete de pruebas que importe los dos) que compare, para las categorías 0 a 7, `suggestedGauge(cat, "crochet")` con lo que usa el validador. Hoy la tabla es una constante privada de `validate.ts`: la prueba necesita que se exporte (por ejemplo, como `ASSUMED_CROCHET_GAUGE` de solo lectura) o que compare por comportamiento (mismos avisos con `weightCat` que con `assumedGauge` más `assumedGaugeStitch`). Se asigna a T19.
- **Regla de T5-3**: si `experto-tejido` prefiere avisar también en las vueltas que siguen a una acotada, el cambio es una enmienda del validador; no cambia el documento ni el perfil.

## Enmiendas por la implementación de T10 y T11 (2026-11-14)

Registradas por `arquitecto` a partir de T10 (commit `f803e9c`, `packages/viewer-3d`, parte pura) y T11 (commit `d7595ac`, subruta `@loopitalab/viewer-3d/three` y `apps/web/src/components/amigurumi/`). Se verificaron contra `packages/viewer-3d/src/` (`types.ts`, `mesh.ts`, `frame.ts`, `scene.ts`, `mat4.ts`, `three/renderer.ts`, `three/material.ts`), `test/perf.test.ts`, el README del paquete y `apps/web/src/components/amigurumi/` (`controller.ts`, `AmigurumiViewer.tsx`, `AmigurumiViewerLoader.tsx`). Las cifras de T11-5 a T11-7 vienen del informe de T11: no quedaron escritas en el repositorio (ver "Lo que no coincide"). Las convenciones de posición (T10-4) precisan el ADR 0011, sección 2; allí se enlazan desde [Enmiendas por T10](0011-posicion-de-partes-y-editor-escrito.md#enmiendas-por-t10-2026-11-14).

### T10: parte pura (`@loopitalab/viewer-3d`)

| ID | Clase | Sección | Enmienda |
|---|---|---|---|
| T10-1 | Contrato nuevo | 3 | **`PartMesh` agrega dos campos.** `loop: Uint8Array` es la hebra de cada vértice (`LOOP_BOTH` 0, `LOOP_FRONT` 1, `LOOP_BACK` 2, exportadas); con ella el backend dibuja la línea de borde del relieve que pide la enmienda C-7, sin cambiar la forma. `ringPhase: Float64Array` es el giro de cada anillo del perfil, en vueltas (0 a 1). Su largo es la cantidad de vueltas concretas más 1, y en hileras vale 0 (T10-2) |
| T10-2 | Desvío y contrato nuevo | 3 y 4 | **Giro por anillo.** Cada anillo gira lo necesario para que, en promedio, la base y el tope de los puntos de la vuelta queden alineados. Sin ese giro, una vuelta con los aumentos juntos ("aum x5, 8 pb") se tuerce: en el fixture B, el 1,6 % del área quedaba invertida, y con el giro queda en 5·10⁻⁶. Como en la tela, el inicio de vuelta se corre. Por eso la firma pasa a ser **`surfaceFrame(profile, round, stitch, { mesh }?)`**: con la malla del anfitrión, el marco usa su `ringPhase` y cae sobre el punto de la malla. Sin `mesh`, el marco queda sobre la superficie pero no necesariamente sobre el punto pedido. **`buildScene` siempre pasa la malla, y T16 también debe pasarla** (el modo "Posicionar" y la vista previa de un ancla). `Frame` es `{ position, normal, tangent, meridian, round, stitch, clamped }`: `position` es el centro del borde superior del punto ("entre la V10 y la V11"), se cumple `tangent × meridian = normal`, `round` es el número visible ya acotado y `stitch` es 0-based |
| T10-3 | Contrato nuevo | 4 | **`SceneResult.updates: SceneUpdate[]`**, con una entrada por parte: `{ kind: "kept" }` cuando son la misma referencia, la misma muestra y las mismas lanas, y no se toca nada; `{ kind: "recolored", from, to }` cuando la forma es la misma y `colorizePartMesh` reescribió `yarn` en el lugar, en `[from, to)`; `{ kind: "built", reusedRounds }` cuando la malla es nueva y se copiaron `reusedRounds` vueltas de la anterior. El backend lo usa para no subir de más (T11-1), y la guardia CA4-P6 para contar. Precisiones: la muestra se compara por valor (`stitchWidthCm` y `roundHeightCm`); **la caché anterior se consume** (las mallas recoloreadas se modifican en el lugar), así que `previous` no se reutiliza dos veces; `SceneCache` es opaca y su estado vive en un `WeakMap` |
| T10-4 | Precisión de contrato | 4 (y ADR 0011, sección 2) | **Convenciones de posición**: <ul><li>`SurfaceAt.rotationDeg` es `[sobre la normal, sobre la tangente, sobre el meridiano]`, en ese orden. Se aplica en el marco del ancla, con la base `[tangente, meridiano, normal]` como ejes x, y, z: `Rz(r₀) · Rx(r₁) · Ry(r₂)`.</li><li>`FreeAt.rotationDeg` usa Euler XYZ como `THREE.Euler` con orden `"XYZ"`: `Rx · Ry · Rz`.</li><li>Con `attach: "start"`, el inicio de la parte va en el ancla y la pieza crece por la normal. Con `"end"`, el borde abierto (el centro de la última vuelta, a `profile.heightCm`) va en el ancla, y la pieza se da vuelta y sale hacia afuera.</li><li>En hileras, la tangente es siempre +x, el meridiano +z y la normal −y: el panel mira hacia −y.</li><li>La ubicación automática va en fila sobre +x, en el orden de `parts` y de las copias, separada por `AUTO_PLACEMENT_GAP_CM = 2` (exportada) y **a la derecha de las piezas libres** (después del mayor x de las piezas con `FreeAt`).</li><li>Las anclas que no se resuelven (el anfitrión no existe o es la misma copia, hay un ciclo, o la cadena es más profunda que `LIMITS.maxLayoutDepth`) se ubican de forma automática y dan `ANCHOR_UNRESOLVED` con `data.reason` (`host`, `cycle` o `depth`). Solo pasa en documentos que no son `savable`.</li><li>`copies` se lee como en `recommendedLimitUsage` (omitido o inválido es 1) y se acota a `LIMITS.maxCopies`.</li></ul> |
| T10-5 | Precisión | 3 y 6c (G12) | **`reuse.fromRound` es una cota, no una promesa.** Es el índice 0-based de la vuelta concreta editada (el de `roundStart`). La función verifica con metadatos privados de cada malla (un `WeakMap` por `PartMesh`, no un campo público) qué vueltas siguen iguales en contenido, inicio, lanas y anillos del perfil, y copia solo esas. Si nada coincide, arma desde cero. **Rearma también la vuelta anterior a la editada**: la vuelta `c` usa los anillos `c` y `c + 1`, y en revolución también la subida del anillo `c` y la normal del anillo `c + 1`, que mira al `c + 2`. Editar la vuelta `k` mueve el anillo `k + 1`, así que la vuelta `k − 1` no se puede copiar. `buildScene` no sabe qué vuelta cambió: pasa `fromRound: Number.MAX_SAFE_INTEGER` y deja que decida la verificación. G12 se prueba exigiendo que la copia del prefijo se aplique en al menos un cuarto de los casos |
| T10-6 | Alcance | 3 | **`limit` es solo por parte**: corta en `roundStart[roundsDone] + stitchesDone`, en puntos **producidos** (un `aum` cuenta 2), y acota los valores fuera de rango. Armar una escena parcial, con las piezas terminadas, la actual a medias y las siguientes ocultas, **queda para la fase 6** (`follow` y `modo-tejiendo`). `buildScene` no recibe `limit` |
| T10-7 | Contrato nuevo | 4 | **`SceneNoteCode`** = `ANCHOR_CLAMPED` (vuelta o punto del ancla acotados; `data` con el anfitrión, lo pedido y lo usado), `ANCHOR_UNRESOLVED` (T10-4), `GAUGE_ASSUMED` (uno solo por escena, primero en la lista, con `data.partIds`), `SHAPE_RUFFLES` y `SHAPE_GATHERS` (anillos con `strain` mayor o menor que 1, con `data.rounds`; el mensaje nombra hasta 5 vueltas). `SceneNote` es `{ code, message, partId?, copy?, data? }`. **Los textos son provisionales y los revisa T18** (`documentador`, con `experto-tejido`) |
| T10-8 | Medición (R4-19) | 6 y "Medición" | **Referencia real en Node** (Apple M1 de 8 núcleos y 8 GB, Node 24.16; medianas en 3 ejecuciones): `partProfile` del fixture A, 0,045 ms; `buildPartMesh` del fixture A (1.800 puntos, 7.254 vértices y 3.654 triángulos), de 0,72 a 0,90 ms; `buildScene` completa del escenario de referencia (14 instancias y 4.036 puntos), de 1,6 a 1,75 ms; `buildScene` con una parte editada (1 malla reconstruida y el prefijo reutilizado), de 0,41 a 0,50 ms. **Se registra el doble** (`REFERENCE_MS` en `test/perf.test.ts`: 0,1, 1,8, 3,5 y 1 ms), como en `stitch-render`. La guardia falla a **3 veces lo registrado, y a 6 en la CI** (variable `CI`; `VIEWER_3D_PERF_FACTOR` lo cambia). Queda muy por debajo del presupuesto de la sección 6 (10 ms para la malla, 3 ms para la escena). Cierra la parte de Node de R4-19 |
| T10-9 | Precisión de firmas | 3 | `profileToSvg(profile, { widthPx?, fill?, title? })`: `fill` es el color plano de la lana inicial, que pasa la aplicación. `opts.lod` se acepta, pero la malla pura no cambia con el nivel de detalle. `colorizePartMesh` devuelve un rango vacío si no cambió ningún vértice. `shapeSignature` es conservadora: "pb, pb" y "2 pb" dan firmas distintas, así que puede reconstruir de más, nunca de menos |

### T11: backend `three` y componente (`apps/web`)

| ID | Clase | Sección | Enmienda |
|---|---|---|---|
| T11-1 | Cambio de contrato | 5 | **API real de `createThreeRenderer(opts)`**. `opts` es `{ gl, scene, camera, invalidate, setPixelRatio?, limitedContext?, background? }`: recibe los objetos del lienzo de r3f y no depende de React. El `AmigurumiRenderer` resultante tiene: <ul><li>`setScene(scene: RendererScene, looks): ViewerPolicy`, que recibe el `SceneResult` de `buildScene` (`instances`, `stitchCount?` y `updates?`) en lugar de `instances` sueltas. Con `kept` no sube nada, con `recolored` sube solo el rango de `yarn` y con `built` copia la malla en los búferes reservados. Devuelve la política aplicada.</li><li>`setLooks`, `setPreviewOverride` y `setLod`, como en la sección 5. `setLod` es un pedido: la política puede forzar `"smooth"`.</li><li>`policy` (solo lectura).</li><li>`pick(ndcX, ndcY)`, que devuelve `{ partId, copy, stitch, roundIndex, stitchInRound, point }`: `roundIndex` es la vuelta **concreta** 0-based (no el número visible), `stitchInRound` es 0-based y `point` está en cm, en coordenadas del mundo.</li><li>`setHighlight({ partId, copy?, roundIndex? } \| null)`, con **`roundIndex` en lugar de `round`**: sin `copy` resalta todas las copias, y sin `roundIndex`, toda la parte.</li><li>`bounds()`, la esfera que envuelve la escena, para encuadrar la cámara.</li><li>`snapshot({ width, height, footer? })`.</li><li>`setMaterialVariant("fiber" \| "base")`, solo para el A/B.</li><li>`stats()` y `resetStats()`, los contadores del modo de medición `?perf=1`.</li><li>`renderNow(sync?)`, que dibuja ya y espera a la GPU, para medir.</li><li>`dispose()`.</li></ul>El modelo crece hacia +z y el renderer lo muestra de pie: la raíz de la escena gira −90° sobre x |
| T11-2 | Desvío | 5 y 6b | **Las luces las pone el renderer** (hemisférica más direccional), no el componente, para que la precompilación de los dos programas (`gl.compile` con una malla de sonda) vea las luces reales y el primer frame no recompile. **El resaltado usa `gl_VertexID`** contra un rango de vértices en un uniforme (`uHighlight`), en materiales gemelos con la misma `customProgramCacheKey` y los mismos parámetros: comparten programa y **no agregan un tercero**. Siguen siendo 2 programas. La variante `"base"` agrega los suyos solo en la página de medición |
| T11-3 | Contrato nuevo | 5 y 6c | **Controlador fuera de React** (`ViewerController`, `apps/web/src/components/amigurumi/controller.ts`). Recibe cada versión del documento y **decide el modo con `recommendedLimitUsage` (`sceneStitches`) y `viewerMode` antes de armar las mallas**. Dentro del límite recomendado, `buildScene` y `setScene` van en el mismo turno. Sobre el límite hay como mucho una reconstrucción pendiente, en un turno nuevo por `MessageChannel`: la edición siguiente reemplaza a la anterior, sin cola, con "Actualizando 3D…". Sobre `SCENE_HARD_STITCH_CAP` no arma mallas (`setScene` con la escena vacía) y el componente muestra siluetas. Si solo cambiaron los aspectos (las mismas referencias de `parts`, `layout` y `gauge`, y los mismos ids de lanas en el mismo orden), llama solo a `setLooks`. **Las siluetas también se cargan por `next/dynamic`**, igual que el visor, así que **sin WebGL2 no se descarga `three`** y el perfil y el SVG no entran en el JS inicial de la ruta |
| T11-4 | Cambio de ruta | 6 y "Medición" | **`/dev/visor-3d` reemplaza a `/dev/visor`**: el prototipo sintético de T3b se borró. La página usa `viewer-3d/three` y r3f con patrones de demostración leídos por el motor. `apps/web/e2e/medir-visor-3d.ts` reemplaza a `medir-visor.ts`. No es una prueba: Playwright no lo recoge y no corre en la CI, y T12 lo extiende con `edit-to-paint-3d`, `edit-to-feedback` y `hover-to-paint-3d`. Las referencias a `/dev/visor` de este ADR y de la hoja de ruta quedan como históricas, con la nota del reemplazo |
| T11-5 | Medición (R4-19) | 6 y 6b | **A/B del material extendido frente a `MeshStandardMaterial` sin extender** (variantes `fiber`, `flat` y `base` de `medir-visor-3d.ts`): **no hay costo medible** ni en el M1 con GPU real ni en SwiftShader. Además, con el aspecto neutro, el E2E compara los píxeles con el material base y da 0 píxeles distintos en SwiftShader ("neutro = base"). **Cierra la parte del material de R4-19.** Queda la confirmación en el equipo de referencia (T12) |
| T11-6 | Medición | 6 y 6b | **Edición con CPU ×4, fixture A, p95** (del evento al frame). En el M1: editar una vuelta, 24,7 ms; recolorear, 12,1 ms; `setLooks`, 12,4 ms; vista previa al pasar el cursor, 11,8 ms. En SwiftShader: 22,3, 11,7, 11,4 y 12,6 ms. Todo queda por debajo de 100 ms con margen. No reemplaza a CA4-P1 a CA4-P5, que mide T12 con la instrumentación `edit-to-paint-3d` en el E2E y en el equipo de referencia |
| T11-7 | Tamaño | 9 | **El fragmento del visor pesa 255 KB con gzip** (246 KB en T3b), y sigue cargándose solo por `next/dynamic`. **Las rutas que usan `pattern-core` crecen 0,8 KB con gzip**, porque `recommendedLimitUsage` entra al fragmento compartido al importarlo el controlador. **Se acepta**: T14 lo necesita igual para el medidor de límites recomendados |
| T11-8 | Límites conocidos | 5, 6c y 7 | La pieza que ondula (`strain > 1`) **se dibuja lisa**, y solo el aviso `SHAPE_RUFFLES` lo dice; no hay geometría ondulada en la v1. **`snapshot` escala el lienzo actual**, no hace un render a otra resolución: una miniatura más grande que el lienzo pierde nitidez. `pick` da la vuelta concreta, y la aplicación la traduce a número visible con `concreteRounds`. El resaltado cubre el rango de vértices de la vuelta |
| T11-9 | Desvío | 8 | **La descripción accesible del visor es propia** (partes, copias y medidas estimadas del motor, con `aria-describedby` en el lienzo) y **no usa `describeWritten`**, para que el fragmento del visor no cargue `pattern-render`. **T14 puede sumar la descripción completa**, con vueltas, conteo final y posiciones en la forma de C-17, desde el estudio, que ya carga `pattern-render` |

### Lo que no coincide

- **Cifras de T11 sin respaldo en el repositorio** (T11-5 a T11-7): la medición A/B, las latencias de edición y los tamaños del fragmento salen del informe de T11. No están en `packages/viewer-3d/README.md`, ni en `apps/web/e2e/README.md`, ni en otro documento versionado, y `medir-visor-3d.ts` escribe su salida a un JSON que no se guarda. Hace falta que T12 (o el PR de T11) las deje en `docs/qa-fase-4.md` junto con la salida del script. **Cerrado por T12**: están en [`docs/qa-fase-4.md`](../qa-fase-4.md), sección "Cifras de T11", con una repetición en T12.
- **Cantidad de corridas de la referencia de Node** (T10-8): el README del paquete dice "medianas de 15 corridas, en 3 ejecuciones" y el comentario de `perf.test.ts` dice "medianas de 3 corridas". Las cifras coinciden; falta unificar la descripción.
- **Dos lecturas del crecimiento rápido**: el validador avisa `ROUND_GROWS_FAST` o `ROUND_SHRINKS_FAST` solo en la vuelta que cambia el conteo (T5-3), pero las notas `SHAPE_RUFFLES` y `SHAPE_GATHERS` de la escena listan todos los anillos con `strain` distinto de 1, también los que siguen a una vuelta acotada. Las dos cosas son correctas por diseño (C-6: `strain` es dato de la geometría), pero la usuaria puede ver "V7, V8, V9" en el 3D y un solo aviso en la V7 del validador. Lo revisan T18 (textos) y T21 (`experto-tejido`).
- **Profundidad de anclas en la escena** (T10-4): en documentos que no son `savable`, qué copia de una cadena de más de `LIMITS.maxLayoutDepth` queda sin resolver depende del orden de `parts`. La escena cuenta la profundidad desde la copia por la que empieza a resolver. Con documentos `savable` (16 anclas como máximo, `LAYOUT_DEPTH`) nunca se activa. No hace falta cambiarlo.

### Riesgos abiertos

- **T16 sin `{ mesh }`**: si el modo "Posicionar" llama a `surfaceFrame` sin la malla del anfitrión, el ancla que muestra no coincide con la que dibuja `buildScene` (T10-2). La revisión de T16 lo verifica.
- **Índices 0-based frente a números visibles** (T11-1 y T11-8): `pick` y `setHighlight` hablan en vueltas concretas 0-based, y `SurfaceAt.round` y el texto, en números visibles. La traducción la hace la aplicación con `concreteRounds`, y un error de uno en T14 o T16 movería el resaltado o el ancla una vuelta. QA (T19) lo prueba con una parte que tenga rangos ("V5–8").
- **Confirmación en el equipo de referencia** (R4-19): las cifras de T10-8, T11-5 y T11-6 son del M1 y de SwiftShader. La decisión la toma la medición de T12 en el equipo de referencia, como CA-P6.

## Enmiendas por la implementación de T12 (2026-11-16)

Propuestas por `visor-3d` (con `devops` para la CI) y registradas por `arquitecto` a partir de T12 de la fase 4 (commit `be03aa7`). Se verificaron contra `apps/web/src/lib/amigurumi/viewer-perf.ts`, `apps/web/src/components/amigurumi/controller.ts` (`afterPaint`, `backgroundTask`, `nextTask`), `packages/viewer-3d/src/three/renderer.ts` (`setHighlight`), `packages/viewer-3d/src/three/constants.ts`, `apps/web/e2e/latencia-visor.spec.ts`, `apps/web/e2e/README.md`, `apps/web/playwright.config.ts`, `.github/workflows/ci.yml` y las cifras de [`docs/qa-fase-4.md`](../qa-fase-4.md). Todas las cifras son del M1 (8 núcleos, 8 GB) y de SwiftShader. **El equipo de referencia todavía no se midió**: la guía está en `docs/qa-fase-4.md`, sección "Medición en el equipo de referencia". La medición dejó además un arreglo de la aplicación que no toca ningún contrato: `sourceIndexByNumber` (`apps/web/src/lib/amigurumi/rounds.ts`) quita una búsqueda cuadrática de `PartTextEditor` que costaba 30,8 ms por tecla con una parte de 449 vueltas.

| ID | Clase | Sección | Enmienda |
|---|---|---|---|
| T12-1 | Contrato nuevo (medición) | 6, 6b, 6c y "Medición" | **Instrumentación con `ViewerPerfRecorder`** (`apps/web/src/lib/amigurumi/viewer-perf.ts`). Se activa solo con `?perf=1` en `/dev/amigurumi`: `viewer-perf-probe.ts` escucha las entradas en fase de captura y expone `window.__loopitaViewerPerf`. En producción, cada gancho es una comparación con `null`. Cada medida va de `event.timeStamp` de la entrada a lo primero que corre después del frame pintado, como en el ADR 0004, y queda como `performance.measure`: <ul><li>**`loopita:edit-to-paint-3d:<origen>`**: hasta el frame del visor que ya dibuja el cambio. Fuera de los límites, una edición reemplazada se cierra con el frame que dibuja la última.</li><li>**`loopita:edit-to-feedback:<origen>`**: hasta que el editor de texto o de bloques muestra el texto, el conteo y los errores, sin esperar al 3D.</li><li>**`loopita:hover-to-paint-3d`**: desde `pointerover`, `pointerout` o `focusin` hasta el frame.</li></ul>El origen es `text`, `blocks`, `yarn`, `flat` u `other`. Para CA4-P5 se registran como tramos `validate:review`, `describe` y `validate:autosave`, y el resumen cuenta los que empiezan dentro de una ventana de edición. **Las E2E (`latencia-visor.spec.ts`) editan solo con teclado y puntero y no graban traza** (`trace: "off"`): con la traza activada, el mismo escenario pasaba de p50 16 a 66 ms |
| T12-2 | Desvío | 6c (y T11-3) | **La reconstrucción diferida corre después de pintar, no en un `MessageChannel`.** Sobre el límite recomendado, `ViewerController` programa la reconstrucción con `afterPaint`: el próximo `requestAnimationFrame` y, desde ahí, una tarea de prioridad baja (`scheduler.postTask` con `priority: "background"` donde existe, como en Chromium; si no, `setTimeout(0)`). `nextTask` (`MessageChannel`) queda solo para cuando no hay `requestAnimationFrame` (Node). **Motivo**: el mensaje de `MessageChannel` corría antes de que el navegador pintara, y el editor esperaba a la reconstrucción (`edit-to-feedback` daba lo mismo que `edit-to-paint-3d`; con 60.900 puntos en SwiftShader y CPU ×1, p95 72,8 frente a 84,6 ms). **Lo que no cambia**: como mucho una reconstrucción en curso, la siguiente reemplaza a las pendientes sin cola, y se muestra "Actualizando 3D…". **Costo**: fuera de los límites, el 3D espera a que pasen las teclas y React (60.900 puntos en SwiftShader con CPU ×4: `edit-to-paint-3d` p50 de 76 a 108 ms). Es lo que pide esta sección: el editor nunca espera al 3D. En una pestaña oculta, el 3D espera a que se vuelva a mostrar |
| T12-3 | Contrato precisado | 5 (y T11-1) | **`setHighlight` no vuelve a dibujar si el objetivo es el mismo** (mismo `partId`, `copy` y `roundIndex`). El estudio vuelve a fijar el resaltado en cada edición y en cada movimiento del cursor. Con SwiftShader, cada frame de más ocupaba el proceso de la GPU, que también compone la página: con 60.900 puntos y CPU ×1, `edit-to-feedback` bajó de p95 163 a 55–60 ms. `setScene` sigue recalculando el rango si cambió la malla |
| T12-4 | Calibración (V-4) | 6 | **`LOD_STITCH_BUDGET = 20_000`, confirmado en el M1**: 19.800 puntos en `"relief"`, con el aspecto por fibra, razón de píxeles 2 y CPU ×4, giran a 60 fps (frame p95 de 18,1 ms), el tope de la pantalla. SwiftShader da 22 fps y solo se informa (CA4-P4). **Lo confirma el equipo de referencia**; si no llega a 30 fps, baja a 10.000 (V-4 no cambia) |
| T12-5 | Calibración y regla nueva (V-1) | 6c | **`SCENE_HARD_STITCH_CAP` queda en 200.000.** La regla de V-1 se completa así: "la escena más grande que se arma completa en ≤ 1 s con CPU ×4 **y la parte más grande que admite se rearma en ≤ 100 ms con CPU ×4**". **Solo se sube junto con un *worker*** (T12-6). Con la primera condición sola, el M1 aceptaría unos 700.000 puntos (993 ms con 50 partes distintas), pero el tope también acota la parte más grande que se rearma en el hilo principal con cada edición. Con el tope actual, 200.000 puntos se arman en 295 ms en el M1. Ver la diferencia con las cifras en "Lo que no coincide" |
| T12-6 | Medición (R4-20) y propuesta | 6c | **R4-20 está medido** (escenario `cerca-del-tope`: una parte de 120.000 puntos y 449 vueltas, más el fixture A con 41 copias, 193.800 puntos). <ul><li>**En el M1 con GPU se cumple**: `edit-to-feedback` p95 de 40 ms (39,8) con CPU ×4.</li><li>**En SwiftShader no se cumple**: p95 de 230 a 310 ms (231 a 254 con CPU ×4, 277 a 310 con CPU ×1), por la subida de la malla entera (`PartBuffers.write`, 481.694 vértices, unos 17 MB) en el frame. Ahí solo se informa; `E2E_R420_STRICT=1` lo exige.</li><li>**`reuse` ya es obligatorio en los hechos**: `buildScene` siempre lo pasa (T10-5), y no hace falta cambiar el contrato. Tampoco alcanza solo: una edición cerca del inicio de la parte la rearma casi entera.</li><li>**Propuesta, no implementada**: si en el equipo de referencia `edit-to-feedback` da p95 ≥ 100 ms cerca del tope, se pasa `buildPartMesh` a un *worker* en modo degradado y se sube a la GPU solo desde el primer vértice que cambió. Aplicarla cambia el contrato de `setScene`/`PartBuffers` (rango de subida) y necesita su propia enmienda, con `revisor-seguridad` si el *worker* recibe el documento.</li></ul> |
| T12-7 | Calibración de la CI | "Medición" | **`E2E_VIEWER_BUDGET_MS = 150` en la CI** (`.github/workflows/ci.yml`; era 400 provisional). Cubre el p95 de `edit-to-paint-3d` (CA4-P1 a CA4-P3) y de `hover-to-paint-3d` (CA4-P10). Se fijó sin una corrida de GitHub: el peor p95 local con SwiftShader y CPU ×4 (65 ms, bloques), por 1,4 (la mayor razón entre la CI y el local que se vio en el colorwork), por 1,5 de margen, da unos 137 ms, que se redondean a 150. **Con los primeros datos de la CI se recalibra a 1,5 veces su peor p95.** `edit-to-feedback` fuera de los límites (CA4-P8) usa 100 ms fijos, también en la CI. Es una guardia de regresiones: los 100 ms de la regla de oro 7 se exigen en el equipo de referencia |
| T12-8 | Lo que no coincide | — | Ver la lista de abajo |

### Lo que no coincide (T12-8)

- **CA4-P8 con 100 ms fijos es frágil en la CI.** En una de las tres corridas con el valor final, el primer intento dio `edit-to-feedback` p95 de 318,5 ms (máximo 792) con el equipo cargado por procesos ajenos, y el reintento, 27,9 ms. Con CPU ×4 en local, el p95 llega a 57–58 ms, unos 81 ms esperados en GitHub. Si falla en la CI sin cambios de código, hay que mirar primero la duración de la corrida. T19 decide si se mantiene así.
- **CA4-P9 con CPU ×4**: al cargar la página hay tareas de más de 500 ms con cualquier escena (573 y 462 ms en el escenario sobre el tope; de 600 a 2.271 ms en el de referencia, por el primer armado y la compilación de los programas en SwiftShader). La spec exige **500 ms al editar y 500 × la limitación de CPU al cargar** (`LONG_TASK_MS * CPU_RATE`). El criterio de la hoja de ruta dice "ninguna tarea larga de más de 500 ms", sin separar carga y edición: T19 lo ajusta o lo acepta.
- **CA4-P7 falta verlo en `/disenos/[id]` con sesión**: T12 lo comprobó en `/dev/estudio`, que monta el mismo estudio de colorwork, pero el criterio nombra la ruta real. Queda para T19 (E2E con sesión).
- **`latencia.spec.ts` (colorwork) graba traza**: no fija `trace: "off"` y hereda `trace: "retain-on-failure"` de `playwright.config.ts`, que graba siempre. Puede inflar sus cifras (ver T12-1). Queda para T19, con `render-puntos`.
- **Encontrado al verificar (arquitecto)**:
  - **La regla de T12-5 y las cifras no cuadran en el M1.** Con CPU ×4, cada reconstrucción de la parte de 120.000 puntos es una tarea larga de 140 a 210 ms (unos 150 ms), y `LIMITS` deja que una sola parte llegue al tope (1.000 vueltas de hasta 50.000 puntos). Leída como "la tarea de reconstrucción dura ≤ 100 ms", la segunda condición ya no se cumple con 200.000. Leída como "`edit-to-feedback` < 100 ms con esa parte", sí se cumple en el M1 con GPU (T12-6). **Propuesta**: fijar la segunda lectura, que es la que mide el E2E, y que la decida el equipo de referencia.
  - **La CI corre con CPU ×1, no ×4.** Las secciones 6 y "Medición" dicen "SwiftShader y CPU ×4" para la CI. `ci.yml` no fija `E2E_CPU_RATE`, y las tres corridas de `docs/qa-fase-4.md` "como la CI" son con CPU ×1 (como el colorwork desde la fase 2). Lo que vale es lo que hace el código; el texto de este ADR queda como histórico.
  - `docs/qa-fase-4.md` dice "con los cambios de T12 (sin commit)"; ya están en `be03aa7`.

### Riesgos abiertos

- **Equipo de referencia sin medir**: T12-4, T12-5 y T12-6 son del M1. Si el equipo de referencia no llega, `LOD_STITCH_BUDGET` baja a 10.000 o se aplica la propuesta del *worker* (T12-6). Las dos cosas son enmiendas sin tocar el documento.
- **Presupuesto de la CI sin una corrida real** (T12-7): 150 ms viene de un sustituto local. Cuando llegue la primera corrida de GitHub, se recalibra.
- **Prioridad `background` fuera de Chromium** (T12-2): sin `scheduler.postTask`, `setTimeout(0)` corre detrás de los mensajes de React, pero no detrás de las entradas. En Firefox y Safari el comportamiento fuera de los límites no está medido.

## Enmiendas por la implementación del grupo E (2026-11-16)

Registradas por `arquitecto` (T22) a partir de dos commits:

- `c4ab055`: T21 en el visor (espiral continua, avisos por tramos y capturas de CA4-V2);
- `cd6c02a`: T20 en el núcleo (topes contra documentos hostiles).

Se verificaron contra `packages/viewer-3d/src/geometry.ts` (`ringPoint`, `ringTurn`, `ringZ`), `mesh.ts`, `frame.ts` y `scene.ts` (`roundsZone`, `SHAPE_INTENDED`, `PART_TOO_LARGE`). También contra `test/t21-espiral.test.ts`, `test/scene.test.ts`, el README del paquete y [`docs/capturas/fase-4/visor-3d/README.md`](../capturas/fase-4/visor-3d/README.md). Los topes del validador están en el [ADR 0011, enmiendas T20-1 a T20-5](0011-posicion-de-partes-y-editor-escrito.md#enmiendas-por-la-implementación-del-grupo-e-2026-11-16), y la muestra supuesta por parte, en T21-1, T21-2 y T21-8 del mismo ADR. Esas enmiendas cierran T14-5 y precisan T5-1 de este ADR: la muestra supuesta de los avisos de forma y la del 3D salen de la misma regla.

| ID | Clase | Sección | Enmienda |
|---|---|---|---|
| G-E1 | Corrección de geometría | 3 | **Espiral continua** (revisión T21: la "lengüeta" plana de la esfera). <ul><li>**Antes**: cada anillo era una hélice que solo subía en altura, con el radio y el giro fijos. En la línea de inicio de vuelta quedaba una ranura de ancho \|Δr\| por vuelta, de hasta 1,05 cm en el fixture B. En el cierre de la esfera, esas ranuras formaban una tira por la que se veía el interior.</li><li>**Ahora**: desde el anillo 2, `ringPoint(g, phase, j, f)` interpola el radio, la altura, el giro (`ringTurn`, con el paso de giro llevado a [−0,5; 0,5)) y la normal del anillo anterior (`f = 0`) al suyo (`f = 1`). El anillo 1 (la V1) no interpola el radio. **La malla y el marco de las anclas (`surfaceFrame`) usan la misma función**, así que un ancla sigue cayendo sobre la malla (T10-2).</li><li>**La sección 3 decía** "Se ve el escalón al empezar cada vuelta". **Ahora solo se ve el final de la última vuelta**, que queda abierta (F4-35): una rampa que termina en un escalón del alto de esa vuelta.</li><li>Prueba: `test/t21-espiral.test.ts`.</li></ul> |
| G-E2 | Corrección de geometría | 3 | **Abanico por punto ajustado.** El abanico de triángulos de cada punto parte del vértice de arriba a la izquierda, o del de la derecha si la base quedó corrida hacia adelante (el de arriba más cercano a la base corrida). Así, los puntos muy sesgados, como las disminuciones juntas, no se dan vuelta, y no queda área invertida en los fixtures A y B. La cantidad de triángulos por punto no cambia (`mesh.test.ts`) |
| G-E3 | Texto y precisión | 4 (T10-7) | **Avisos de forma por tramos.** `SHAPE_RUFFLES` y `SHAPE_GATHERS` nombran la zona con `roundsZone(rounds)`, exportada. Agrupa las vueltas en tramos contiguos: "en la vuelta 4", "entre la vuelta 3 y la 5", "en las vueltas 3 y 5", "en las vueltas 2 a 4, 7 y 9 a 10". Después de 4 tramos, dice "y N tramos más". Antes usaba solo la primera y la última vuelta, así que [3, 5] incluía la 4 (corrección C4 de T21). **Los dos textos cierran con "Si es lo que buscas (volante, pétalo, remate), ignora este aviso."** (`SHAPE_INTENDED`), la frase de F4-77 y F4-78, para que el cierre habitual de una pieza no parezca un error. Siguen marcados "validar con tejedora" |
| G-E4 | Contrato nuevo (defensa) | 4 y 9 | **`PART_TOO_LARGE`** (`SceneNoteCode`, commit `cd6c02a`). Una parte que pasa los topes de expansión del validador se arma **vacía** (sin vueltas), con este aviso y `data: { work, max }`. Hay dos casos: <ul><li>la parte misma pasa los topes (`exceedsExpansionLimits`);</li><li>su trabajo pasa lo que queda del presupuesto `LIMITS.maxExpansionWork` del documento.</li></ul>Solo pasa con documentos que no son `savable` (dañados, hostiles o sin validar): la vista no se cuelga, y cuesta lo que el texto de la parte. Al corregir la parte se vuelve a armar: nunca se recolorea ni se conserva la malla vacía. Junto con T20-2 del ADR 0011, `buildPartMesh` y `colorizePartMesh` expanden cada vuelta escrita como mucho una vez por lana inicial |
| G-E5 | Medición (R4-19) | 6 y "Medición" (T10-8) | **Cifra nueva de `buildPartMesh`** con el fixture A (1.800 puntos), después de G-E1 y G-E2: **unos 0,94 ms** en Node en el M1, frente a 0,72 a 0,90 ms en T10-8. Sigue bajo lo registrado (`REFERENCE_MS.mesh = 1,8`) y muy bajo el presupuesto de 10 ms de la sección 6. No hace falta cambiar la guardia CA4-P6. La cifra viene del informe de `visor-3d` de `c4ab055` (ver "Lo que no coincide") |

### Lo que no coincide

- **La cifra de G-E5 no está en el repositorio.** El comentario de `packages/viewer-3d/test/perf.test.ts` sigue diciendo "buildPartMesh 0,72 a 0,90 ms". Conviene que `visor-3d` lo actualice, junto con la diferencia entre "3 corridas" y "15 corridas en 3 ejecuciones" que ya anotó T10-8.
- **La sección 3 sigue diciendo** que un `inc` es "un abanico de una posición abajo a dos arriba". Es correcto, pero el vértice de partida ahora depende del corrimiento (G-E2). El detalle está en el README del paquete.
- **Propuestas de T21 sin implementar** (`docs/capturas/fase-4/visor-3d/README.md`, "Propuesta para mostrar mejor la última vuelta abierta"): <ul><li>marcar en el visor el borde abierto de la última vuelta, con una nota si la parte tiene `finish`;</li><li>el mismo borde como punto actual en el modo tejiendo (fase 6);</li><li>no tocar el perfil de la última vuelta sin T1b.</li></ul>Quedan como pendientes de la fase 4 que no son código (hoja de ruta, "Estado al cierre de la fase 4"). Lo mismo pasa con el destello no lineal del lurex y el relieve del pb (revisión T21, punto 6).
- **Anillos claros cerca del centro del disco plano** (`ondula.png`): son astillas de triángulos plegados por el perfil acotado con aumentos juntos. Ya estaban antes de T21 y están en "Limitaciones" del README del paquete. `experto-tejido` decide en la revisión de las capturas si hay que corregirlos antes de publicar.

### Riesgos abiertos

- **CA4-V2 sin la revisión visual de `experto-tejido`.** Las 7 capturas que pidió T21 están en `docs/capturas/fase-4/visor-3d/`, pero la revisión final la hace `experto-tejido` sobre esas imágenes, y está pendiente.
- **Equipo de referencia sin medir** (sigue de T12): G-E5 y las cifras de T12 son del M1.

## Enmiendas por R2: borde con volumen y remate (2026-11-28)

Registradas por `arquitecto` a partir de la fase R2 del [plan de realismo del visor 3D](../plan-realismo-3d.md) (rama `render-3d/r2-bordes`, desde `render-3d/r0-referencia`), con el borrador de `visor-3d` como anexo: [`docs/enmiendas/adr-0010-r2.md`](../enmiendas/adr-0010-r2.md). El dominio sale de la [referencia del punto bajo para el 3D](../referencia-pb-3d.md), secciones 3 y 4 (R0, borrador). La revisión de `qa-tester` pasa entera, con **17 de 17 E2E de WebGL** en verde. Alcance: solo la parte pura (`buildPartMesh`, `surfaceFrame`, `colorizePartMesh`) y el cálculo del rango de resaltado del backend. **No cambian** el modelo canónico, los conteos ni el perfil (regla de oro 2), ni la forma de `PartMesh` (sin campos nuevos). **Todas las cifras de forma son supuestos sin fotos** y viven en constantes con nombre.

| ID | Clase | Sección | Enmienda | Respaldo | Estado |
|---|---|---|---|---|---|
| R2-1 | Contrato (malla) | 3 | **Orden de los búferes de `PartMesh`**: primero los vértices e índices de todos los puntos, vuelta por vuelta (como hasta ahora); después, el borde con volumen. El borde pertenece a la última vuelta incluida, así que el rango de vértices de esa vuelta sigue siendo contiguo y el resaltado por `gl_VertexID` no cambia. El corte entre puntos y borde lo da `meshLayoutOf` (uso interno y pruebas, como `reusedRoundsOf`), no un campo público | `test/r2-borde.test.ts`, `mesh.test.ts` y `property.test.ts` | Aceptada |
| R2-2 | Geometría nueva | 3 | **Borde con volumen** en la vuelta abierta: tubo de sección elíptica centrado en el borde de arriba de los puntos, de alto ≈ d (`RIM_HEIGHT_YARNS = 1`) y grosor radial ≈ 2d (`RIM_DEPTH_YARNS = 2`), con una pinza de ≈ 0,2 d en cada límite de punto (`RIM_PINCH_YARNS = 0.2`). **d = `RIM_YARN_TO_STITCH_RATIO` (0,35) × ancho del punto**, deducido del perfil (`strain × 2πr / n`, o `ancho / n` en hileras). Sección de 6 lados (`RIM_SECTION_SEGMENTS`), 3 secciones por punto (`RIM_SAMPLES_PER_STITCH`), inglete en los límites (sin grietas), tapas en los extremos de un tramo abierto y tubo cerrado en vueltas unidas. El tubo lee los topes ya escritos en la malla, así que sigue la hélice, el remate y las hileras. Cada punto tiene sus propios vértices del tubo, con el `faceStitch`, la `yarn` y el `loop` de su punto. uv: u de 0 a 1 por punto y v por largo de arco en la escala del alto de la vuelta, para que el relieve no se estire | `test/r2-borde.test.ts`, propiedades con semilla: sin triángulos degenerados, área invertida ni `NaN`; color y `faceStitch` del borde | Aceptada; **cifras por validar con fotos** (referencia §5, preguntas 4 y 5) |
| R2-3 | Alcance | 3 | **Dónde va el borde**: en la última vuelta de una parte en revolución y en la fila de arriba de un panel; con `limit` a media vuelta, también en lo que sigue abierto de la vuelta anterior. **Dónde no**: en los costados y la base del panel, y en la base de una cadeneta en aro (son puntos de todas las filas o de la primera vuelta, y un borde al final de la malla rompería el rango contiguo por vuelta de R2-1); en anillos con apotema menor que 1,5 semigrosores del tubo (`RIM_MIN_APOTHEM_RATIO`: anillos de 3 o 4 puntos, cierres en punta); y en vueltas con cuerda por punto menor que un semigrosor (`RIM_MIN_CHORD_RATIO`: vueltas muy fruncidas, `strain` de 3 o más), donde el tubo se cruzaría consigo mismo | `test/r2-borde.test.ts`: "el borde existe solo donde hay vuelta abierta" y "panel: borde en la fila de arriba" | Aceptada en lo geométrico; **que no haya borde en anillos de 3 o 4 puntos ni en vueltas fruncidas es supuesto por validar con fotos** |
| R2-4 | Geometría nueva | 3 ("Remate") | **Remate invisible** en una pieza en espiral **completa** (sin `limit`, o con un `limit` que llega al último punto): los últimos `min(INVISIBLE_FINISH_STITCHES = 3, ⌊n/3⌋)` puntos bajan con *smoothstep* hacia el anillo de abajo (radio, altura, normal y, si el giro entre anillos es menor que medio tramo del remate, también el giro), hasta dejar en la costura `INVISIBLE_FINISH_SEAM_RATIO = 0.1` del alto de la vuelta (no 0, para que el último punto no sea un triángulo degenerado; el borde lo tapa). No se remata si la bajada tendría más pendiente que `INVISIBLE_FINISH_MIN_RUN = 0.25` (arco / caída; vueltas muy fruncidas). **Con `limit` antes del final se conserva el escalón** y el borde sigue la hélice hasta el punto vivo. Vueltas unidas e hileras no tienen remate. No cambia conteos, triángulos ni el perfil | `test/r2-borde.test.ts`, "R2: remate" (sin escalón en la completa, escalón con `limit`, mismos conteos y triángulos) | Aceptada; **3 puntos (2 en un cierre de 6) y costura de 0,1 son supuestos por validar con fotos** (pregunta 6) |
| R2-5 | Redefinición de propiedad | 9 (G7) y 6c | **G7 pasa a decir**: "La **geometría de los puntos** de la malla parcial con `limit` es un prefijo exacto de la de la completa (mismos vértices, mismo orden, mismos triángulos). Excepciones: el borde con volumen, que va después de los puntos y depende de dónde quedó abierta la pieza, y, en la vuelta del remate de la completa, la posición y la normal de los vértices de **tope** de los puntos rematados (desde `finishFrom`). uv, lana, hebra, índices y `faceStitch` coinciden siempre". Consecuencia de contrato: **el 3D parcial (modo tejiendo, fase 6) se arma siempre con `limit`**; recortar la malla completa (por ejemplo, con `setDrawRange` hasta `roundStart[k]`) ya no da lo mismo, porque dejaría fuera el borde y mostraría topes rematados | `assertMeshPrefix` en `test/support/fixtures.ts`, usada por G7 de `property.test.ts` y por G7 a toda la profundidad de `qa-fase4.test.ts` | Aceptada (ver "Decisiones de arquitectura") |
| R2-6 | Precisión de propiedad | 9 (G11) | **G11 vale para la geometría de los puntos** (± el alto de una vuelta, como antes). `bounds` incluye el borde, que sobresale como mucho d por lado en cada eje | `property.test.ts` | Aceptada |
| R2-7 | Precisión | 6c (G12) | **`reuse` no copia la vuelta del remate**, ni de la malla vieja ni de la nueva: sus topes no son los de una vuelta cualquiera. El borde se rearma siempre después de los puntos, así que nunca se arrastra el viejo. **G12 no cambia** (sigue siendo "igual a armar desde cero") | G12 de `property.test.ts`; `test/r2-borde.test.ts` ("reuse no arrastra el borde ni el remate viejos", "reuse desde una malla con limit", "modo tejiendo: avanzar punto a punto con reuse") | Aceptada |
| R2-8 | Contrato (anclas) | 3 (`surfaceFrame`) | Con `{ mesh }` de una pieza en espiral completa, `surfaceFrame` aplica el mismo remate en la última vuelta: el ancla cae sobre el punto rematado (T10-2). Sin `{ mesh }`, no hay remate. `attach: "end"` no cambia: el borde sube como mucho d sobre `heightCm` | `test/r2-borde.test.ts` ("surfaceFrame con { mesh } cae sobre … un punto rematado") | Aceptada |
| R2-9 | Contrato (backend) | 5 y 6b | `vertexRangeOfStitches` devuelve el tramo contiguo de vértices que empieza en el primero de esos puntos (con el borde, si va pegado). Con `limit` a media vuelta, el tramo de borde que sigue abierto sobre la vuelta anterior queda fuera del resaltado de esa vuelta: nunca se resalta otra vuelta. `colorizePartMesh` recolorea el borde por `faceStitch`, así que cambiar un color sigue siendo subir solo el rango de `yarn` (que incluye el borde solo si cambió su lana). Sin cambios en `PartBuffers` ni en la capacidad (`RESERVE_GROWTH` alcanza) | `three.test.ts`; `test/r2-borde.test.ts` (recoloreo del borde y resaltado con `limit` a media vuelta); E2E de WebGL | Aceptada |
| R2-10 | Medición | 6 y 6c | **Costo en vértices**: 21 vértices y 24 triángulos por punto del borde, más 7 vértices y 6 triángulos por tapa. Fixture A: 7.254 → 7.394 vértices (+1,9 %) y 3.654 → 3.810 triángulos; fixture B: 5.590 → 5.730 (+2,5 %); unos **140 vértices por fixture**. **Tiempos** (Node, M1, alternando procesos con `main`, 5 corridas del método de `perf.test.ts`): `buildPartMesh` del fixture A, de 0,87–0,90 a 0,90–1,04 ms (presupuesto 10 ms); `buildScene` completa del escenario de referencia, de **2,0–2,4 a 2,65–3,0 ms** en la prueba corta; con una parte editada, de 0,37–0,69 a 0,69–0,71 ms. En régimen (1.000 llamadas calentadas): completa de 1,53 a 1,70 ms y con una edición de 0,27 a **0,30 ms** (+11 % las dos); el resto de la diferencia en la prueba corta es calentamiento del JIT | `perf.test.ts` (guardia de T10-8) y la medición de QA | Aceptada |
| R2-11 | Presupuesto | 6 y 6c | **Decisión** (ver "Decisiones de arquitectura"): <ul><li>**los 3 ms de `buildScene` de la tabla de la sección 6 son del ciclo de edición**: `buildScene` con la caché y una parte editada. Con R2: 0,30 ms en régimen y 0,69–0,71 ms en la prueba corta;</li><li>**la escena completa** (al abrir, al cambiar la muestra o sin caché) **tiene una cota propia de 5 ms en el equipo de referencia**, para el escenario de referencia (14 instancias y 4.036 puntos). Con R2: 2,65–3,0 ms en la prueba corta y 1,70 ms en régimen en el M1;</li><li>**las guardias no cambian**: `perf.test.ts` sigue comparando con `REFERENCE_MS.scene = 3,5` y `REFERENCE_MS` de la edición (1 ms) por `FACTOR` (3 en local, 6 en la CI). Los 5 ms son el criterio que se revisa en el equipo de referencia y en cada fase que toque la malla (R3, R5), no una aserción nueva de la CI;</li><li>por encima de la escena de referencia rige la regla de `SCENE_HARD_STITCH_CAP` (≤ 1 s, V-1 y T12-5), que no cambia.</li></ul> | Medición de QA (R2-10) | Aceptada |

### Decisiones de arquitectura

- **G7 (R2-5)**: se acepta la redefinición. La alternativa era meter el borde dentro de la vuelta (entre sus puntos) o dibujarlo como malla aparte. La primera rompe el prefijo igual, porque el borde depende de dónde quedó abierta la pieza; la segunda obliga a una segunda geometría por parte en el backend, con su propio `pick`, resaltado y recoloreo. Con el borde al final, lo que de verdad usan los consumidores de G7 se conserva: `reuse` (G12) copia vueltas de puntos, y el 3D parcial del modo tejiendo se arma con `limit`, que da la geometría correcta por construcción. Lo que se pierde es el atajo de recortar la malla completa con `setDrawRange`, que ningún código usa hoy y que queda prohibido de forma explícita en R2-5.
- **Presupuesto (R2-11)**: la tabla de la sección 6 se titula "Presupuesto por edición", así que leer los 3 ms como el ciclo de edición es una precisión, no un cambio de criterio: es el costo que está en el camino de la regla de oro 7. Se descarta dejar la escena completa sin ninguna cifra: R2 sumó un 11 % sin que nada lo marcara, y R3 (atributo `seed`, relieve nuevo) y R5 (inflado) van a sumar más; la regla de `SCENE_HARD_STITCH_CAP` solo mira el extremo de 200.000 puntos y no avisa del crecimiento en escenas normales. Se elige **5 ms** porque deja margen sobre los 3,0 ms de hoy en la prueba corta (y sobre los 3,5 ms de `REFERENCE_MS.scene`) para R3 sin enmendar de nuevo, y porque abrir el estudio no compite con la escritura. No se convierte en una aserción de la CI porque la guardia de Node ya falla a 3 o 6 veces lo registrado, y el número que decide es el del equipo de referencia, como en T12.
- **Lo que queda fuera de R2 a propósito**: el borde en los costados del panel y en la base de una cadeneta en aro (R2-3), el remate con pd (bulto ≈ d) y el relieve propio del borde (R3).

### Pendiente de decisión de la usuaria

Estos puntos tocan el **modelo canónico**: `arquitecto` no los decide solo. Cualquiera de ellos es un campo nuevo del documento, sube `schemaVersion` y necesita su migración, con su ADR (o una enmienda del ADR 0011).

- **Remate elegible**: `finish` es texto libre, así que el visor no sabe cómo se terminó la pieza. Una pieza cerrada con dism y cosida muestra borde y remate sobre lo que en la tela es un agujero cerrado, y el remate con pd no se dibuja. La propuesta es un campo opcional por parte con tres valores, "sin rematar", "invisible" y "pd" (referencia §3), que use el visor y, si se quiere, el texto escrito. Sin el campo, el comportamiento de R2-4 queda como valor por omisión.
- **Lado visible por parte** `side: "right" | "wrong"` (referencia §1.3): una pieza tejida *inside out* que no se da vuelta muestra el revés (π con barra arriba) e invierte el signo de la deriva de la espiral. Afecta al relieve de R3, no a la malla de R2. Conviene decidirlo antes de R3, junto con las fotos de las preguntas 3 y 9.

### Supuestos por validar con fotos (R0, referencia §5)

- **d / ancho del punto = 0,35**, alto del borde ≈ d, grosor ≈ 2d y pinza de 0,2 d (preguntas 4 y 5: ¿una o dos hebras en el borde?, ¿V acostadas o cadena?).
- **3 puntos de remate** (2 en un cierre de 6) y **costura de 0,1** del alto de la vuelta (pregunta 6).
- **Sin borde en anillos de 3 o 4 puntos ni en vueltas muy fruncidas** (R2-3): es una decisión geométrica para que el tubo no se cruce, pero que en la tela no se vea un borde ahí es supuesto.
- Si las fotos mueven estas cifras, se cambian las constantes con una enmienda corta; los contratos de R2-1, R2-5 y R2-9 no dependen de los valores.

### Riesgos abiertos

- **Relieve repetido sobre el borde**: el mapa de normales del punto se repite en el tubo y la V se ve encima del borde. R3 debe dar al borde su propio campo de alturas (la fila de lazadas E3 de la referencia) o una variante del mapa. **R3 no lo cerró** ("Enmiendas por R3", "Lo que no coincide"): pasa a R4.
- **`REFERENCE_MS.scene` cerca de lo medido**: la prueba corta da hasta 3,0 ms frente a los 3,5 ms registrados. Con el factor 3 no falla, pero `visor-3d` debe decidir en R3 si vuelve a registrar las referencias (como en T10-8, el doble de lo medido) y dejar la cifra en el comentario de `perf.test.ts`, que sigue desactualizado desde G-E5.
- **Latencia de carga del PMREM** (R1-13, [sección 6d](#6d-enmiendas-por-r1-escena-e-iluminación-2026-11-28)): es de R1, no de esta fase, pero las dos ramas se mezclan juntas. Queda para R7.
- **Equipo de referencia sin medir** (sigue de T12): las cifras de R2-10 y R2-11 son del M1.

## Enmienda G-E6: método de medición de la guardia CA4-P6 (2026-11-28)

La sección 6 y `perf.test.ts` medían la mediana de 15 corridas de un solo lote. Esa mediana falló sin cambios de código: en el PR #21 (runner de GitHub, `buildScene` con una edición en 7,3 ms frente a un tope de 6 ms) y en local con `node --test` en paralelo. Ahora la guardia usa el **mínimo** de hasta 8 lotes de 25 muestras, se detiene en cuanto una baja del tope y hace `gc()` entre lotes si existe. Las referencias (`REFERENCE_MS`) y los factores (3 local, 6 en CI) no cambian. Con 20 procesos ocupados sobre 8 núcleos: antes 13 de 60 ejecuciones fallaban, ahora 0 de 360. La guardia sigue fallando con el trabajo multiplicado por 8 (pasa con 6); un ×2 no la dispara, como antes. Los presupuestos de la sección 6 no cambian.

## Enmiendas por R3: punto bajo convincente (2026-11-28)

Registradas por `arquitecto` a partir de la fase R3 del [plan de realismo del visor 3D](../plan-realismo-3d.md) (rama `render-3d/r3-pb`, desde `main` en `fccdd11`, que ya incluye R1, R2 y G-E6), con el borrador de `visor-3d` como anexo: [`docs/enmiendas/adr-0010-r3.md`](../enmiendas/adr-0010-r3.md), que trae las tablas completas de mediciones. El dominio sale de la [referencia del punto bajo para el 3D](../referencia-pb-3d.md), §0, §1.2 (revisada por `experto-tejido` sobre capturas), §1.3, §1.4 y §2. **20 de 20 E2E de WebGL** en verde con `--workers=1` (como la CI). Alcance: el relieve del backend `./three` (campo, texturas, material) y un atributo nuevo de la malla pura (`seed`). **No cambian** el modelo canónico (ni `side` ni el remate entran al documento, por decisión de la usuaria), los conteos, el perfil, la geometría de la malla, `pick`, `faceStitch`, el resaltado ni `surfaceFrame`.

**Las fotos de la usuaria (referencia §5) todavía no existen.** Por la regla de oro 6, toda cifra de forma del pb es una constante con nombre en `three/constants.ts` marcada "supuesto, validar con fotos (referencia-pb-3d §5, pregunta N)", y las de render, "valor inicial, calibrar en R4". `test/r3-relieve.test.ts` ("constantes de R3: cada cifra con su marca") exige la marca en cada una. La columna "Supuesto" dice qué pregunta de §5 la valida.

| ID | Clase | Sección | Enmienda | Respaldo | Supuesto (referencia §5) | Estado |
|---|---|---|---|---|---|---|
| R3-1 | Reemplazo (relieve) | 6 y 6b | **El relieve deja de ser la "V de jersey"** (referencia §0: era un error de dominio) y pasa a ser el **campo de alturas del pb por el derecho** de la referencia §1.2, en `three/stitch-field.ts`, puro y sin GPU. Elementos, en anchos de punto con v escalada por h/w = `PB_ASPECT_H_OVER_W` (0,9): E0 fondo (H 0,10); E1 y E2, las hebras de la V, cápsulas de perfil redondo de (0,43; 0,10) a (0,27; 0,70) y su espejo, **abiertas hacia arriba** (≈ 16,5°) y **ensanchadas hacia arriba** (`PB_LEG_WIDTH_BOTTOM` 0,36 → `PB_LEG_WIDTH_TOP` 0,46), H 0,75, que es el máximo del campo; E2v, el vértice (0,5; 0,10), radio 0,20, H 0,7; E3, la fila de lazadas del tope (v 0,88, semialto 0,17, dos lóbulos a ±6°, H 0,6), sobre la que montan las patas (máximo); E4, el surco central (v 0,20 a 0,62, ancho 0,06, H 0,3). **Contratos verificables**: el campo es finito y en [0, 1]; **periódico en u y en v** (cada elemento se evalúa también un punto a cada lado y una vuelta arriba y abajo: sin costura entre puntos y E3 continua hacia la vuelta siguiente); **tela densa**: menos del 25 % del punto en el fondo (19 % a 256 px); arriba las patas quedan a 0,08 de las del vecino y abajo se funden; la V se abre hacia arriba con la fila 0 = v 0. Normales con la pendiente real (H × d, d = 0,35 del ancho) por `PB_NORMAL_SLOPE` (0,45) | `test/r3-relieve.test.ts`, "campo de alturas del pb por el derecho" (8 pruebas) | Forma: pregunta 3; h/w: pregunta 1; d / ancho: pregunta 4; `PB_NORMAL_SLOPE`: valor inicial, R4 | Aceptada; **cifras por validar con fotos** |
| R3-1b | Geometría del relieve | 6 | **Cabos en hélice**: `PLY_COUNT = 4` cabos de amplitud `PLY_DEPTH = 0,10` sobre E1 y E2, con fase s' = s + (a lo largo) × tan(`PLY_LAY_DEG` = 25°) / r, de modo que las estrías cruzan la hebra en diagonal (no son surcos paralelos al eje). Las dos patas llevan **la misma torsión** (la hebra es una sola), así que el campo es simétrico entre E1 y E2 solo sin cabos; con cabos, la asimetría queda acotada por su amplitud. Con `PLY_COUNT = 0` la hebra es lisa | `test/r3-relieve.test.ts` ("cabos: … en hélice", "simétrico entre las dos hebras de la V") | Preguntas 3 y 4 (torsión y cantidad de cabos dependen de la lana real; R4 puede atarlo a la fibra) | Aceptada |
| R3-2 | Recurso (texturas) | 6 | Texturas de **256²** (`STITCH_NORMAL_MAP_SIZE`, antes 64²): normales RGBA8 y **campo RG8** (R = cavidad, G = altura normalizada para el parallax), `RepeatWrapping`, mipmaps, `NoColorSpace` y `flipY = false`. Unos **520 KB de GPU por visor** con mipmaps (antes unos 22 KB). Generar los datos cuesta unos 20 ms de CPU en Node en el M1 (13 a 15 ms el campo, 5 a 6 ms cavidad, normales y empaquetado), **una vez por proceso** (R3-13). `stats().stitchFieldMs` lo informa (0 si venía de la caché) | `test/r3-relieve.test.ts` ("texturas: normales RGBA y campo RG … una vez por proceso") | No (render) | Aceptada |
| R3-3 | Material (cavidad) | 6b | **La cavidad es un `aoMap` de `three`**, derivada del mismo campo (lo que queda más bajo que su entorno en un radio `CAVITY_RADIUS` = 0,10 del punto, más un término por cercanía al fondo con peso `CAVITY_DEPTH_WEIGHT` = 0,4 y ganancia `CAVITY_GAIN` = 2,5), con `aoMapIntensity = CAVITY_OCCLUSION_INTENSITY` (0,5). **Qué oscurece y qué no**: solo la luz **indirecta** (la difusa del entorno y, por `computeSpecularOcclusion`, su reflejo); **nunca la luz directa** (principal y relleno de R1). Se elige `aoMap` y no un factor propio en el sombreador porque `three` ya lo aplica en el lugar físicamente correcto, no suma programas y no hay que mantener un trozo de GLSL. Va en `baseParameters`: **está en el material extendido y en el base** (por eso no rompe R3-6). Sin uv2: usa las mismas uv de la malla | `test/r3-relieve.test.ts` ("cavidad: en [0, 1], más oscura en el fondo y el surco", "neutro = base: el material base lleva … la misma cavidad"); E2E de exposición (R3-11) | No (valores iniciales, calibrar en R4) | Aceptada |
| R3-4 | Contrato (malla) | 3 y 9 (G7, G12) | **`PartMesh` gana `seed: Uint8Array`** (0 a 255, uno por vértice), con el valor `stitchSeed(seedSalt(part.id), vuelta concreta, punto en la vuelta)`: hash entero (FNV-1a de la `id` como sal y mezcla con multiplicaciones enteras), **sin azar ni reloj** (regla de oro 1: la malla es una función del documento). Todos los vértices de un punto llevan la misma semilla, **también los de su borde con volumen (R2-2)**. No depende de la lana: `colorizePartMesh` no la toca. **Contrato con G7**: la semilla forma parte del prefijo exacto (`assertMeshPrefix` la compara), también en el tramo abierto de la vuelta anterior con `limit` a media vuelta; las excepciones de R2-5 (posición y normal del borde y de los topes rematados) **no** alcanzan a la semilla. **Contrato con G12**: la semilla es parte de la igualdad con armar desde cero (`assertMeshEqual`), y la sal entra en `startKey`, así que `reuse` no copia el prefijo de una malla con otra `id`. `stitchSeed` y `seedSalt` se exportan (para pruebas y para un futuro consumidor que necesite la misma variación, como el 2D) | `test/r3-relieve.test.ts` ("semilla por punto", 6 pruebas); `test/qa-r3.test.ts` ("semilla por punto con limit en documentos al azar (G7)") | No | Aceptada |
| R3-5 | Contrato (búferes) | 5 y 6b (presupuesto de 100 ms) | `PartBuffers` reserva y sube el atributo **`seed`** (Uint8 de 0 a 255, sin normalizar; el sombreador de vértices lo lleva a [−1, 1]). De 34 a 35 bytes por vértice (+2,9 %); una subida completa marca 7 atributos en vez de 6. Sin cambios de capacidad (`RESERVE_GROWTH` alcanza). **Recolorear sigue subiendo solo el rango de `yarn`** (CA4-P1, P8 y P10) y no programa el horneado de la sombra (R1-15) | `test/qa-r3.test.ts` ("recolorear en el renderer"); `test/r3-relieve.test.ts` ("recolorear no cambia la semilla ni la sube", "los atributos reservados llevan la semilla") | No | Aceptada |
| R3-6 | Invariante | 6b ("neutro = base") | **"Neutro = base" se mantiene sin redefinir.** Regla de construcción: lo que es igual en los dos materiales (mapa de normales nuevo y cavidad) va en `baseParameters`; lo que **solo** tiene el extendido (variación por `seed`, R3-7, y parallax, R3-8) se multiplica por la **presencia de fibra** `smoothstep(0, FIBER_PRESENCE_RAMP = 0,25, max(halo, brillo, definición))`, que vale **0 exacto** con el aspecto neutro. Toda fase posterior que agregue un término solo al extendido debe pasar por esa misma presencia. Consecuencia aceptada: con "Colores planos" o una fibra desconocida no hay variación por punto ni parallax (coherente con "solo su color") | E2E "neutro = base": **0 píxeles distintos** (`maxDelta` 0; 504.532 píxeles, 74.664 con pieza); `test/qa-r3.test.ts` ("presencia de fibra: 0 exacto con el aspecto neutro") | No | Aceptada |
| R3-7 | Material (variación por punto) | 6b | El sombreador lee `seed` como *varying* `flat` y varía el tono ± `STITCH_SEED_TONE` (3,5 %), la rugosidad ± `STITCH_SEED_ROUGHNESS` (0,05) y, en `"relief"`, corre el relieve a lo ancho ± `STITCH_SEED_PHASE` (0,03 del punto), todo por la presencia de fibra (R3-6). Las cifras van como `#define`: cambiar aspectos sigue sin recompilar | `test/qa-r3.test.ts` ("sombreador del relieve") | Pregunta 3 | Aceptada; **cifras por validar con fotos** |
| R3-8 | Material (parallax) | 6 (nivel de detalle) | **Parallax con oclusión solo en `"relief"`**: búsqueda lineal de `PARALLAX_STEPS = 2` pasos más una interpolación, sobre el canal G del campo, con el marco de derivadas de `three` (`tbn` de `normal_fragment_begin`, ya volteado en la cara de atrás); Δv corregido por la proporción del punto (\|B\| / \|T\|, acotada a [0,25; 4]); desplazamiento acotado a `PARALLAX_MAX_OFFSET` (0,12 del punto); profundidad `PARALLAX_DEPTH_SCALE` (0,6) × (cresta − fondo) × d. Interruptor de compilación `PARALLAX_ENABLED`. `"smooth"` no cambia (sin `aoMap` ni mapa de normales el bloque no se compila) y `silhouettes` no dibuja. **Siguen siendo 2 programas del material más los 4 de la escena** (R1-3) al montar; la cuenta no crece | `test/r3-relieve.test.ts` ("parallax y cavidad solo en relief", "el renderer: dos programas …"); E2E "programas al montar" | No (valores iniciales, calibrar en R4) | Aceptada |
| R3-9 | Medición y decisión | 6 (rendimiento) | **Parallax: 2 pasos, encendido en todos los entornos, también en la CI y en SwiftShader** (ver "Decisiones de arquitectura"). Medición (anexo, p50): con GPU real (M1, Metal, DPR 2) el frame no cambia de forma medible (2,6 a 3,6 ms contra 2,8 a 3,3 en `main`; 60 fps al girar). Con SwiftShader, DPR 1, fixture A, `relief` con fibra: **de 24,5 a 25,1 ms (base) a 35,8 a 37,0 ms** con el campo revisado; con 5 pasos llegaba a 50 a 52 ms y rompía la E2E de latencia con trabajadores en paralelo, por eso 2. Latencia E2E (`--workers=1`, p95): texto **23,5 ms** (23,8 en `main`), bloques 18,3, cambio de lana 20,0, color 19,1, "Colores planos" 18,3. **Condición para apagarlo** (`PARALLAX_ENABLED = false`, con una enmienda corta y la medición A/B en el PR), cualquiera de estas: (a) en la CI, el p95 de alguna E2E de CA4-P1 a P5 supera **75 ms** (la mitad del presupuesto de la CI, T12-7) en dos corridas de `main`; (b) una falla de CA4-P1 a P5 en la CI que desaparece con `PARALLAX_ENABLED = false`; (c) en el equipo de referencia, 20.000 puntos en `relief` con fibra giran a menos de 30 fps (la regla de `LOD_STITCH_BUDGET`) y sin parallax llegan | Tablas del anexo; E2E `latencia-visor.spec.ts` | No | Aceptada |
| R3-10 | Infraestructura (deriva) | 3 y 5 | **Deriva de la espiral sin dibujar**: `spiralLean(lean, { handedness, insideOut })` es pura e invierte el signo para la zurda (espejo) y para una pieza del revés; las dos juntas lo dejan igual. El campo se cizalla u' = u + lean × (v − 0,5). **`SPIRAL_LEAN_STITCHES_PER_ROUND = 0` por defecto**, y **no se cambia sin la foto de la pregunta 2**: el signo de la inclinación no tiene fuente (referencia §2). **Activarla (lean ≠ 0) exige, además de la foto, el corrimiento del anillo** (el vértice sube y se corre lean × ancho por vuelta en la malla pura): solo con la textura cizallada queda un salto de lean en el borde de v entre vueltas. Ese cambio toca posiciones, así que necesita **su propia enmienda** de G7, G12 y `surfaceFrame` (las anclas deben seguir la columna corrida). El renderer acepta `handedness?: "right" \| "left"` (por omisión `"right"`), que hoy no cambia nada; `insideOut` existe solo como parámetro de la función pura, porque el modelo no tiene `side` | `test/r3-relieve.test.ts` ("deriva de la espiral", 3 pruebas) | Pregunta 2 (signo y magnitud); pregunta 9 (del revés) | Aceptada (infraestructura); **dibujo de la deriva fuera de R3** |
| R3-11 | Medición | 6b (exposición, R1-14) | **La E2E de exposición se mantiene sin cambios** (ΔE00 ≤ 4 por parte y ≤ 3 de promedio contra el visor anterior). Con el campo revisado: 0,90 / 0,92 / 1,83 / 1,38 / 1,35 / 1,72; **promedio 1,35** (R1: 1,30). La pieza queda hasta unos 2 L\* más oscura por la cavidad y el relieve: es lo esperable y R4 recalibra contra las fotos | E2E "la exposición conserva el color de la lana" | No | Aceptada |
| R3-12 | Dependencias | 9 | **Sin dependencias nuevas**, sin `drei`. Fragmento del visor: 955 → 961 KB (255 → **257 KB con gzip**) | Tamaño medido en el PR | No | Aceptada |
| R3-13 | Contrato (caché) | 5 y 6 | **Caché del campo por proceso, de solo lectura**: `stitchFieldData(size, lean)` guarda los arreglos (`normals`, `field`) en un `Map` del módulo con clave tamaño y deriva; un segundo visor, un segundo montaje o un contexto restaurado no los rehacen (`ms` = 0). **Los arreglos son compartidos y de solo lectura por contrato**: ningún código los escribe (las `DataTexture` solo los leen); un consumidor que necesite modificarlos hace una copia. Las `DataTexture` son **de cada visor** y las libera su `dispose`; liberar un visor no toca los datos ni las texturas de otro. La caché no se vacía: con `lean` constante tiene una entrada por tamaño (hoy, una). Si R3-10 llega a variar `lean` por parte, la clave debe acotarse (por ejemplo, redondeo a 1/64) antes de mezclar | `test/qa-r3.test.ts` ("caché del campo por proceso compartida entre renderers") | No | Aceptada |
| R3-14 | Alcance | 4 y 6c (copias) | **Las copias de una parte comparten la variación por punto** (las dos orejas son iguales). Se acepta para R3: ver "Decisiones de arquitectura" | Consecuencia de la sección 4 (las copias comparten la malla) y de R3-4 | Pregunta 3 (si la variación llega a notarse) | Aceptada para R3 |

### Decisiones de arquitectura

- **Parallax en la CI y en SwiftShader (R3-9): queda encendido, no pasa a "calidad alta" en R3.** Fundamentos:
  1. **La CI tiene que probar el programa que se entrega.** Si la CI lo apaga y producción lo enciende, un error de compilación o de NaN en el bloque del parallax (que solo existe con `PARALLAX_ENABLED`) llega a la usuaria sin que ninguna E2E de WebGL lo vea; "neutro = base", exposición y los programas al montar se medirían sobre otro sombreador.
  2. **El presupuesto que manda no se acerca**: las E2E de latencia (p95 de texto 23,5 ms, igual que `main`) quedan en una sexta parte de los 150 ms de la CI (T12-7) y en un cuarto de los 100 ms de la regla de oro 7. Los ~12 ms por frame en SwiftShader son costo de dibujo, no de respuesta del editor.
  3. **SwiftShader no es el equipo de la usuaria**: con GPU real no hay diferencia medible, y la tabla de la sección 6 ("Dibujo del frame") es para el equipo de referencia (como se dejó en R1, "Lo que no coincide").
  4. **Lo que sí se pierde en SwiftShader es fluidez al girar** (fixture A: 34,8 → 25,4 fps; 20.000 puntos: 26,3 → 16,6 fps). No hay criterio de fps en la CI, pero una usuaria sin GPU (dibujo por software) lo pagaría. Eso es trabajo de **R7**: el selector de calidad detecta el dibujo por software (`failIfMajorPerformanceCaveat` o el nombre del renderer) y apaga el parallax en "calidad baja", y **la CI fuerza la calidad que incluye el parallax** para no perder el fundamento 1.
  
  Alternativa descartada: apagarlo ya en la CI o dejarlo solo para "calidad alta" de R7. Ahorra ~12 ms de frame en un entorno que no decide, a cambio de dejar sin probar un sombreador que sí se entrega. Las condiciones de R3-9 dicen cuándo se revisa.
- **`handedness` (R3-10): no se cablea en R3.** Ninguna preferencia de la aplicación expresa con qué mano teje la usuaria: "Tejer en espejo" es explícitamente independiente de ser zurda y "Botones para zurda" solo ubica los botones del modo tejiendo. Reutilizar cualquiera de las dos mezclaría conceptos y, con la deriva activada, dibujaría la columna hacia el lado equivocado. **Hace falta una preferencia nueva de la usuaria**, "Tejo con la mano izquierda", con texto de `documentador` y revisión de `ux-accesibilidad`; es una preferencia de vista (como "Colores planos"), no un campo del documento, así que **no toca el modelo canónico ni `schemaVersion`**. Su alta queda para cuando se active la deriva (R3-10 con lean ≠ 0); antes no tiene efecto visible (lean 0) y agregarla sería una opción que no hace nada. Alternativa descartada: pasar `handedness` desde "Botones para zurda" (conceptos distintos, ver arriba).
- **Copias con la misma variación (R3-14): se acepta para R3.** Fundamentos: (1) las copias comparten la malla por diseño (sección 4 y 6c: 10 orejas cuestan 10 matrices, no 10 mallas), y la semilla vive en la malla; romper eso por una variación de ±3,5 % de tono es un mal cambio; (2) en la escena las copias se ven espejadas o en lados opuestos, nunca superpuestas, y una variación sutil e idéntica en dos piezas separadas no se distingue a simple vista; (3) en la tela, dos orejas tejidas seguidas por la misma persona con la misma lana sí se parecen. **Si hiciera falta** (tejedoras de R7 o fotos de la pregunta 3), el camino es un uniforme por copia (`uSeedSalt`) que se combina con `seed` en el sombreador, sin tocar la malla, G7 ni G12, ni sumar programas; necesita su enmienda. Alternativa descartada: una malla por copia, o un atributo por instancia (pierde el costo de la sección 4).
- **Cavidad como `aoMap` (R3-3)**: se descarta un término propio de oclusión en el GLSL extendido. Con `aoMap` la cavidad está en los dos materiales sin trabajo extra (necesario para R3-6), `three` la aplica solo a la luz indirecta (la directa no se ocluye por una arruga del tejido) y no hay un trozo más de sombreador que mantener entre versiones de `three`.

### Lo que no coincide

- **Relieve propio del borde**: el riesgo de R2 ("R3 debe dar al borde su propio campo") **no se cerró**. El tubo de R2 sigue repitiendo el campo del punto (con E3 como continuación natural hacia el borde). Sigue abierto, ahora asignado a R4 junto con el material, o a R6 si se llega a la hebra geométrica.
- **Cota de 5 ms de la escena completa (R2-11): medida, se cumple.** R3 toca la malla (atributo `seed`). Medido por el orquestador con `perf.test.ts` (M1, `--expose-gc`, 3 corridas alternando `main` `fccdd11` y R3, mínimo de 25 muestras): `buildScene` completa del escenario de referencia de **1,79–1,90 ms a 1,97–2,00 ms** (+6 %); con una parte editada de 0,37–0,39 a 0,37–0,44 ms. Bien bajo la cota de 5 ms y los 3 ms de la edición. El riesgo de R2 sobre `REFERENCE_MS.scene` cerca de lo medido sigue abierto.
- **Numeración**: R3-1b, R3-13 y R3-14 no están en el borrador (los cabos estaban dentro de R3-1 y la caché dentro de R3-2; las copias, en sus riesgos). Se conservan los números del borrador para que las referencias del código y del README sigan valiendo.

### Supuestos por validar con fotos (referencia §5)

| Constante | Valor | Pregunta |
|---|---|---|
| `PB_ASPECT_H_OVER_W` | 0,9 | 1 (h/w del pb) |
| `SPIRAL_LEAN_STITCHES_PER_ROUND` | 0 (sin signo con fuente) | 2 (deriva y su signo); 9 para el revés |
| `PB_FLOOR_H`, `PB_LEG_BOTTOM`, `PB_LEG_TOP`, `PB_LEG_H`, `PB_VERTEX_*`, `PB_TOP_LOOPS_*`, `PB_GROOVE_*` | tabla §1.2 revisada (R3-1). El signo de la inclinación de los lóbulos de E3 no tiene fuente | 3 (derecho y revés con luz rasante) |
| `PB_LEG_WIDTH_BOTTOM`, `PB_LEG_WIDTH_TOP`, `PB_YARN_TO_STITCH_RATIO`, `PLY_COUNT`, `PLY_DEPTH`, `PLY_LAY_DEG` | 0,36; 0,46; 0,35; 4; 0,10; 25° | 3 y 4 (ancho de la hebra) |
| `STITCH_SEED_TONE`, `STITCH_SEED_ROUGHNESS`, `STITCH_SEED_PHASE` | 0,035; 0,05; 0,03 | 3 |
| `PB_NORMAL_SLOPE`, `CAVITY_*`, `PARALLAX_*`, `FIBER_PRESENCE_RAMP` | 0,45; R3-3; R3-8; 0,25 | No son de forma: valor inicial, calibrar en R4 |

Si las fotos mueven estas cifras, se cambian las constantes con una enmienda corta; los contratos de R3-4, R3-5, R3-6, R3-8 y R3-13 no dependen de los valores. La revisión de la tabla §1.2 fue contra capturas, no contra fotos.

### Deuda de R2 encontrada por QA en R3

Las dos fallas son **anteriores a R3** (fallan igual en `main` `fccdd11`) y no las causa el relieve. Quedan como deuda de R2 asignada a `visor-3d`, con la prueba en `todo` en `test/qa-r3.test.ts` (corre y muestra el resultado, no rompe la suite). **R2-2 sigue aceptada**, pero su respaldo ("sin área invertida") no vale para estos casos hasta corregirlos.

| ID | Caso | Diagnóstico de `qa-tester` | Propuesta de corrección |
|---|---|---|---|
| R2-D1 | `R2-borde-donde` con `SEED=424242`: casos **424245, 402660 y 403146** | Última vuelta de **3 o 4 puntos** en espiral con **remate invisible** (R2-4), tras una vuelta con `strain` alto (13 a 195). Un triángulo del tubo queda casi perpendicular a sus normales (**coseno medio ≈ −0,015**; entre −0,02 y −0,14 según el caso). Hipótesis (mecanismo sin confirmar): el remate mueve el tope del último punto después de que se decidió que hay borde, y el anillo de 3 o 4 lados queda irregular; en un anillo así, R2-3 (`RIM_MIN_APOTHEM_RATIO`) normalmente no pone borde, lo que sugiere que la condición se evalúa sobre el anillo del perfil y no sobre los topes ya rematados | (1) **Evaluar las condiciones de R2-3 sobre los topes reales escritos en la malla** (después del remate), no sobre el radio del perfil; (2) **revisar el remate en vueltas de ≤ 4 puntos**: con `⌊n/3⌋` remata 1 punto y la bajada concentra la deformación; la propuesta es no rematar donde R2-3 no pondría borde, o hacerlo sin mover el giro; (3) en `joint`, tomar la normal del límite como el promedio de las de los dos trozos (`a.n1` y `c.n0`), no solo `c.n0`, para que un tope movido por el remate no tuerza el marco. Primero confirmar el mecanismo con el caso 424245 |
| R2-D2 | Semilla **400858** (barrido de 4.000 semillas): vuelta de 18 sobre 19 sin fruncir, `limit` 17 de 18 | El tramo abierto de la vuelta anterior queda en un trozo de **0,056 del punto**, apenas sobre `RIM_MIN_PIECE_SPAN` (0,05), **menor que el grosor del tubo por tan(α/2)** en su inglete: la sección del inglete se cruza con la tapa del extremo (coseno −0,91; **triángulos de 10⁻⁴ cm² invertidos**) | (1) **Trozo mínimo que dependa del ángulo**: reemplazar el umbral fijo por largo del trozo (en cm) ≥ semigrosor del tubo × tan(α/2) en cada extremo con inglete (más un margen), donde α es el quiebre en ese límite; un trozo más corto se **une al vecino** o se descarta (y su tapa pasa al trozo anterior); (2) **revisar `joint`**: el inglete se acota con `1 / max(0,5, cos(α/2))`, pero no se compara con el largo del trozo; con un trozo corto, la sección del inglete y la de la tapa deben quedar ordenadas a lo largo de la tangente (propiedad nueva: ninguna sección cruza a la siguiente). `RIM_MIN_PIECE_SPAN` queda como piso, no como regla |

Criterio de cierre: las cuatro semillas pasan sin `todo`, la propiedad `R2-borde-donde` corre con un barrido de semillas mayor en la guardia local, y la corrección se registra como enmienda corta de R2-2 y R2-3 (con la revisión de `qa-tester`). No cambia G7 ni G12: el borde ya está fuera del prefijo (R2-5).

#### Cierre de R2-D1 y R2-D2 (2026-11-28, `visor-3d`, rama `viewer-3d/r2-deuda`)

**Mecanismo confirmado con 424245.** El remate **no** es la causa: sin remate, las tres semillas de R2-D1 fallan igual. En los tres casos las dos últimas vueltas están a la misma altura y el radio sale y vuelve (el perfil se dobla sobre sí mismo). La normal del meridiano del anillo de abajo mira hacia −z y la del de arriba hacia +z, y la hélice de la espiral interpola entre ellas, así que **la normal de los topes cambia de signo dentro de la última vuelta**. `frame` toma esa normal tal cual. Entre dos secciones seguidas del tubo, el marco gira 180° alrededor de la tangente, y el vértice k de una sección se une con el opuesto de la siguiente, a través del tubo (coseno ≈ 0). El barrido de cierre encontró además dos casos que ya fallaban en `main` (405964 y 420961, coseno −0,68): con giros grandes entre anillos, **los topes de un anillo de 3 o 4 puntos van y vuelven sobre una recta** (quiebres de 150° a 180°), y R2-3 no lo ve en el radio del perfil. R2-D2 es como lo diagnosticó QA: la sección inclinada del inglete se mete en el trozo más que la mitad de su largo y cruza la sección del medio.

| ID | Enmienda de | Corrección | Respaldo | Estado |
|---|---|---|---|---|
| R2-12 | R2-2 | **Marco continuo a lo largo del tramo** (`rim.ts`, `align` y `normalAt`): cada sección toma el signo de la anterior y, si su normal apunta al lado contrario, gira 180° alrededor de la tangente (n y m cambian de signo, m × n no cambia). Como la sección es simétrica respecto de su centro, la forma del tubo es la misma; solo cambia qué vértice se une con cuál. La normal del medio de un trozo se interpola con la del segundo tope invertida cuando las dos, vistas en el plano de la sección, son opuestas. Si se comparan sin quitar la parte tangente, se invertirían por error las normales radiales de un anillo de 4 puntos, que giran 90° de un tope al otro. Propuesta (3) de R2-D1 **descartada**: en `joint`, `a.n1` y `c.n0` son el mismo tope escrito con la misma fracción, y en 4.000 semillas no difieren nunca, así que promediarlas no cambia nada | `r2-borde.test.ts`, "deuda R2-D1 y R2-D2": normal de −z a +z dentro de un punto con búferes sintéticos (peor coseno 0,099 antes y 0,577 después) y las 8 semillas conocidas | Aceptada |
| R2-13 | R2-3 | **R2-3 también sobre los topes reales**, tal como los escribe el llenado (con el remate), además de las condiciones sobre el perfil, que no cambian. Cada trozo tiene que caber junto a los ingletes de sus límites: largo ≥ 2 × `RIM_MITER_CLEARANCE` (1) × semigrosor × sin(α/2) / max(½, cos(α/2)) (`rimMiterReach`, `rimPieceFits`). Ningún quiebre puede pasar de 135° (`RIM_MAX_BEND_COS`; un anillo regular de 3 puntos quiebra 120°). La holgura de 1 deja el margen de la pinza: en un límite de punto, el semieje es 0,8 d y no d, así que el inglete llega como mucho al 40 % del trozo. Con 1,25 se perdía sin necesidad el borde de cierres de 5 y 6 puntos con remate, que quiebra hasta ≈ 110°. **Si no cabe un trozo parcial** del tramo abierto de la vuelta anterior, se descarta: no se puede unir al vecino, que es de otro punto con su lana y su `faceStitch`, y la tapa pasa al trozo de al lado. **Si no cabe un punto entero**, ese tramo no lleva borde, como en R2-3. `RIM_MIN_PIECE_SPAN` queda como piso. Propuesta (2) de R2-D1 (no rematar en vueltas de ≤ 4 puntos) **innecesaria**: el remate no era la causa. Propiedad nueva: **ninguna sección del tubo cruza a la siguiente** (`test/support/rim.ts`, `rimSectionCrossings`, en `assertRimClean`). `meshLayoutOf` gana `rimPaths` (trozos y si es cerrado, para uso interno y pruebas). `PartMesh` no cambia | `r2-borde.test.ts` (`rimPieceFits` con el caso de 400858; barrido fijo de 500 semillas desde 400000, ajustable con `R2_RIM_SWEEP`; `R2_RIM_RUNS` sube las corridas de `R2-borde-donde`); `qa-r3.test.ts` (400858 sin `todo`, sin borde en el trozo corto y con borde en el resto) | Aceptada; **que no haya borde sobre topes que vuelven sobre sí mismos es supuesto geométrico** (solo pasa en borradores, como R2-3) |

**Barrido** (generador de `R2-borde-donde`; malla con `limit` y completa): 48.000 semillas en seis rangos (0, 400000, 420000, 1000000, 7000000 y 20261103, de 8.000 cada uno), ≈ 191.000 mallas y ≈ 168.600 con borde. Ninguna tiene caras invertidas ni secciones cruzadas. Frente a aplicar solo R2-12, pierden el borde de 1 a 7 mallas de cada 8.000 semillas según el rango (medición de `visor-3d`); frente a `main` `78bffeb`, QA midió 16.000 semillas (63.832 mallas): 7 mallas sin borde desde 400000 y 5 desde 20261103, y 6 con algún trozo menos. En las cuatro muestras reales (fixtures A y B, orejas abiertas de base 5 y 6, cierres de 5, 6 y 8 con remate, con cada `limit` posible, 18.000 mallas) no se pierde borde y los bytes de los puntos son iguales a los de `main`. Los que pierden borde son los quiebres de más de 135° y dos ingletes del remate en vueltas fruncidas o de 6 puntos. **Costo**: `buildScene` sin cambio medible (5 corridas de `perf.test.ts`, mínimos de la escena completa de 1,90 a 1,95 ms antes y de 1,89 a 2,00 ms después; con una parte editada, 0,38 a 0,39 ms en los dos casos). No cambian G7, G12, conteos ni el perfil.

### Pendiente de decisión de la usuaria

- **Preferencia "Tejo con la mano izquierda"** (ver "Decisiones de arquitectura"): es de vista, no del documento. Se decide cuando se active la deriva.
- **`side` por parte** (referencia §1.3) y **remate elegible** (de R2): siguen pendientes, tocan el modelo canónico y no los decide `arquitecto` solo. `spiralLean` ya acepta `insideOut`, y el campo del revés (π con barra) no se dibuja.

### Riesgos abiertos

- **Tabla §1.2 ajustada contra capturas, no contra fotos**: el extremo de arriba de cada pata es redondo y ancho, y los cabos lo festonean un poco en los acercamientos. Se reevalúa con las preguntas 3 y 4.
- **La variación se reordena al editar**: la semilla depende del índice de la vuelta concreta y del punto, así que insertar una vuelta o un punto cambia la variación de lo que sigue (±3,5 % de tono). Es determinista y esas vueltas se rearman igual, pero puede notarse como un parpadeo leve al editar. Si molesta, se ata la semilla a una identidad más estable (por ejemplo, la de la instrucción), con su enmienda.
- **Fluidez en dibujo por software** (R3-9, fundamento 4): hasta R7, una usuaria sin GPU gira la escena de 20.000 puntos a unos 17 fps.
- **Memoria de GPU**: unos 520 KB de texturas por visor (R3-2). Con varios visores montados (miniaturas, comparaciones) se suma; las miniaturas deberían usar `smooth` o compartir las texturas. Para R7.
- **Hebra delantera y trasera** (§1.3): siguen como la línea de borde de C-7; el campo no dibuja la hebra sin trabajar.
- **Equipo de referencia sin medir** (sigue de T12): todas las cifras son del M1.

## Enmiendas por R4: material y halo (2026-11-29)

Registradas por `arquitecto` a partir de la fase R4 del [plan de realismo del visor 3D](../plan-realismo-3d.md) (rama `render-3d/r4-material`, desde `main` en `b5f8519`, que ya incluye R1, R2, R3 y el cierre de R2-D1 y R2-D2). Anexos: el borrador de `visor-3d`, [`docs/enmiendas/adr-0010-r4.md`](../enmiendas/adr-0010-r4.md), con las tablas completas de mediciones, capturas y suites, y la [calibración del aspecto por fibra en el 3D](../calibracion-fibra-3d.md), rehecha en R4. Incluye la revisión de `experto-tejido` sobre las capturas (RR4-15 a RR4-20) y los hallazgos de `qa-tester` (RR4-Q1 a RR4-Q3). **23 de 23 E2E de WebGL** y 199 de 199 pruebas de `viewer-3d` con cuatro semillas. Alcance: el material y las texturas del backend `./three`, una opción nueva del renderer (`quality`), el rango de la uv del borde y un nivel opcional del catálogo de fibras (`destello`). **No cambian** el modelo canónico ni `schemaVersion`, los conteos, el perfil, la forma de `PartMesh` (sin campos ni atributos nuevos), `pick`, `faceStitch` ni `surfaceFrame`.

**Numeración**: el prefijo es **RR4-** ("realismo, R4"). Los riesgos históricos R4-19 y R4-20 de este ADR son de la fase 4 y no tienen relación con RR4-19 y RR4-20.

**Las fotos de la usuaria (referencia §5) todavía no existen.** Por la regla de oro 6 no se hizo la recalibración "contra fotos" que pedía el plan. El **orden** entre fibras se calibró contra el 2D (`/dev/fibras-2d`, cada fibra medida contra el algodón) y el **color percibido**, contra el hex de la lana (ΔE2000). Cada cifra nueva es una constante con la marca "valor inicial; validar con fotos (referencia-pb-3d §5)", que `test/r4-material.test.ts` exige. Las "calibrar en R4" de R1 y R3 quedan revisadas (RR4-12): ninguna conserva esa marca.

| ID | Clase | Sección | Enmienda | Respaldo | Supuesto (referencia §5) | Estado |
|---|---|---|---|---|---|---|
| RR4-1 | Decisión con medición (A/B) | 6b y "Alternativas" | **`MeshPhysicalMaterial` con `sheen` no reemplaza al borde de Fresnel; queda como variante de A/B** (`setMaterialVariant("sheen")`, programas `loopita-sheen-relief` y `-smooth`, que solo se compilan al elegirla). **Costo** parecido: GPU M1, fixture A, de 2,1 a 3,0 ms contra 3,3; SwiftShader, de 52 a 69 ms contra 52 a 55. **Calidad**: el `sheen` aclara **toda** la pieza y no solo el borde. Con mohair, el centro sube de 71,5 a 88 de luminancia y el borde solo de 92 a 98. La razón borde ÷ centro baja de 1,29 a 1,12 de frente y de 2,04 a 1,77 de espaldas. El color medio se aleja del hex: ΔE00 de 5,53 a 7,11 y croma de 50,9 a 45,8. El halo de la referencia y del 2D es un borde difuso, no un velo. Además, adoptarlo obligaba a redefinir "neutro = base". `anisotropy` no se evaluó: no aplica sin el físico, pide un tercer mapa y GGX anisotrópico en todas las luces | `r4-material.test.ts` ("variante física"); E2E `r4-material-webgl.spec.ts`; capturas `ab-mohair.png` y `ab-alpaca.png` | `PHYSICAL_SHEEN_*`, solo para repetir el A/B con fotos | Aceptada |
| RR4-2 | Invariante | 6b ("neutro = base") | **Se mantiene sin redefinir**, con la regla de R3-6. Lo que usan los dos materiales, el atlas con el relieve del borde y la compensación del marco (RR4-3, RR4-4), va en las texturas comunes. Lo que solo tiene el extendido (brillo de la hebra, destellos, relleno de cavidad y aclarado del mohair) pasa por la presencia de fibra, que ahora es `max(halo, brillo, definición, metalizado)` y sigue valiendo 0 exacto con el aspecto neutro. El pelaje no se dibuja con el material base | E2E "neutro = base": 0 píxeles distintos (`maxDelta` 0) | No | Aceptada |
| RR4-3 | Geometría (uv) y recurso | 3 y 6 | **Relieve propio del borde**, que cierra el riesgo de R2 que R3 había pasado a R4. `rimSampleAt` dibuja las dos hebras de la "V acostada" (referencia §1.1 y §4) a los lados del lomo del tubo, que se juntan hacia u = 0, con cabos en hélice y el pliegue con la tela abajo. **Atlas** de 256 × 448: el punto en las filas `[0, 256)`, 32 filas de guarda (copia del punto desde v = 0), 64 del borde y 32 de guarda final. `repeat.y = 256 / 384`. **uv del borde**: `v = 1 + RIM_UV_GUARD + RIM_UV_SPAN × (RIM_UV_EDGE + (1 − 2 RIM_UV_EDGE) × s)`, con `s` la fracción del perímetro. Los puntos quedan en [0, 1] y el borde en (1,25; 1,5); es la marca v > 1 que ya existía, ahora sin ambigüedad. **Sin atributos nuevos**: G7 no cambia (el borde ya estaba fuera del prefijo, R2-5), G12 tampoco, `seed` es la misma y `colorizePartMesh` no toca la uv. El parallax se apaga en el borde | `r4-material.test.ts` ("relieve propio del borde"); `qa-r4.test.ts` (simetría s ↔ 1 − s sin cabos, límites del atlas múltiplos de 32 filas); capturas `borde-*.png` | Pregunta 5 (una o dos hebras, V acostada o cadena) y 4. **El lado hacia el que se juntan las hebras no tiene fuente** | Aceptada; **forma por validar con fotos** |
| RR4-4 | Corrección | 6 (relieve) | **Compensación del marco tangente.** `three` arma el marco del mapa de normales con las derivadas de las uv (`getTangentFrame`). Como el atlas escala v por 2/3, la pendiente vertical del punto bajaba a ≈ 0,74 de la de R3 y la del borde a ≈ 0,1, y el tubo se veía liso. `atlasNormalFrames` hornea las normales con la razón que aplica `three` y el cambio de escala del marco. El punto da el mismo sombreado que en R3 con h/w = 0,9 y el borde recupera su pendiente física | `qa-r3.test.ts`; capturas `zoom-*.png` antes y después | No | Aceptada |
| RR4-5 | Material (brillo de la hebra) | 6b | **Lóbulo de Kajiya y Kay a lo largo de la hebra**, solo con la luz principal: `FIBER_STRAND_SPECULAR` × **`max(0, brillo − metalizado)`** × peso de la hebra × sin(T, H)^`FIBER_STRAND_EXPONENT` × N·L. **La dirección sale del campo, no de atributos**: `stitchSampleAt` da el eje de la cápsula que domina en cada texel (patas de la V, lóbulos de E3, hebras del borde) con un peso de 0 a 1. El atlas lo guarda en los canales B y A como ángulo doble (cos 2θ, sin 2θ) × peso, porque el eje de una hebra no tiene sentido y así se filtra bien. El sombreador recupera (cos θ, sin θ) por el medio ángulo, sin `atan`. Solo en `"relief"` y por la presencia de fibra. El término `− metalizado` es de RR4-15. Interruptor de compilación `FIBER_HIGHLIGHTS_ENABLED` | `r4-material.test.ts` ("dirección de la hebra desde el campo", 4 pruebas); calibración: seda con razón de contraste 2,84 (2D: 2,47) | `FIBER_STRAND_*` | Aceptada; **cifras por validar con fotos** |
| RR4-6 | Catálogo y aspecto | 6b (tabla por lana) | **Destellos de lurex.** `fibras.json` gana el nivel opcional **`destello`** (bajo, medio o alto; si se omite, bajo). Hoy solo el lurex lo tiene, en "alto". `FiberInfo.destello?` y `SurfaceLook.metallic?` son opcionales. `yarnLook` pondera el destello por porcentaje en `metallic`, que **solo aparece si es mayor que 0**, así que el aspecto y la `lookKey` de las demás lanas no cambian (`lookKey` agrega `\|m…` solo cuando lo hay). La tabla por lana pasa de `vec3` a `vec4` (halo, brillo, definición, metalizado) sin sumar vectores de uniformes. Chispas por celda (`SPARKLE_CELLS_U × SPARKLE_CELLS_V` por punto), con probabilidad `min(1, metalizado × SPARKLE_DENSITY)`. **Son deterministas**: usan la semilla de R3 y la celda, con el mismo hash (lowbias32) en TypeScript (`sparkleCell`) y en GLSL ES 3.00. Con el aspecto neutro están apagadas. El SQL de referencia no cambia: ver "Deuda menor" | `r4-material.test.ts` ("destellos"); `look-fibras.test.ts`; `catalog.test.ts`; `stitch-render/test/qa-r4-metalizado.test.ts` (el 2D dibuja igual con `metallic` y sin él) | `SPARKLE_*` | Aceptada |
| RR4-7 | Opción del renderer y geometría derivada | 5, 6 y "Alternativas" | **Pelaje por capas, solo con `quality: "high"`.** La opción nueva es `quality?: "standard" \| "high"`, y por omisión vale `RENDER_QUALITY = "standard"`. **La aplicación no la pide hasta R7.** Con `"high"` y halo ≥ `FUR_MIN_HALO` (0,5: mohair y alpaca, no la mezcla 70/30), cada copia de cada parte tiene una `InstancedMesh` con la geometría de la parte. Usa de 3 a 6 capas (`furShellCount`) desplazadas por la normal hasta `FUR_LENGTH_STITCHES` × el ancho del punto. Los pelos se recortan por celda de forma determinista. Programa `loopita-fur`, compilado al montar con `"high"`; cambiar de lana no recompila. Solo con el material del visor, en `"relief"` y en el modo completo. **Queda fuera de `pick`, `bounds` y la sombra de contacto** porque el pelo es ralo: no debe mover el encuadre ni elegir puntos que la usuaria no ve. Se libera en `dispose`, y recolorear sigue subiendo solo `yarn`. **El resaltado no tiñe el pelaje** | `r4-material.test.ts`; `qa-r4.test.ts` ("pelaje en el renderer": copias, partes quitadas, crecimiento, siluetas, resaltado, calidad estándar); E2E `r4-material-webgl.spec.ts` y `qa-r4-webgl.spec.ts` (cambio de calidad en caliente) | `FUR_*` | Aceptada (solo calidad alta) |
| RR4-8 | Decisión con medición | 5 (color) y R1-9 | **Tone mapping: se queda ACES** (`TONE_MAPPING = "canvas"`). Se midió el color medio de cada parte contra el hex de su lana, en 6 partes y en la esfera `#BA222C` con 7 lanas y "Colores planos". ACES × 1 da un ΔE00 medio de 7,55. **AgX da 10,32 (× 1), 9,86 (× 1,25) y 10,36 (× 1,5)**: desatura el rojo y el rosado y oscurece el crudo con cualquier exposición | `calibracion-fibra-3d.md`, "Color contra el hex" | No | Aceptada |
| RR4-9 | Recalibración (R1-14) | 5 y 6b | **Luz × 1,35 contra el hex de la lana**: `ENVIRONMENT_INTENSITY` pasa de 0,3 a 0,4, `KEY_LIGHT_INTENSITY` de 0,8 a 1,08 y `FILL_LIGHT_INTENSITY` de 0,3 a 0,4. Barrido con ACES: × 1,25 → 4,96; × 1,3 → 4,72; **× 1,35 → 4,58**; × 1,4 → 4,54; × 1,5 → 4,78. Con las luces × 1,35 el resultado es **4,62** (antes 7,55). Se elige 1,35 y no 1,4 para dejar margen en las luces altas de la seda y el mohair. Se escalan las luces del visor, no la exposición del lienzo, que es de r3f. **E2E de exposición**: la referencia de R1-14 se medía contra el visor anterior, que ya dejaba el crudo unos 10 ΔE00 más oscuro que su hex, así que **la referencia pasa a ser la medición de R4**. La guardia sigue igual de estricta: ≤ 4 por parte y ≤ 3 de promedio. **Aserciones nuevas contra el hex**: ≤ 9 por parte y ≤ 7 de promedio en las 6 partes (antes de R4 daba 8,97 y no pasaba), y ≤ 4 en el rojo en algodón (antes 7,5). **Se puede revertir** con una enmienda corta: el anexo guarda las dos referencias | E2E "la exposición conserva el color de la lana (R1-14, recalibrada en R4 …)"; `calibracion-fibra-3d.md` | Color de la muestra en la foto, con carta gris | Aceptada; **validar con fotos** (el crudo sigue en ≈ 7,5) |
| RR4-10 | Medición | 6 (rendimiento) | **Con GPU real no hay costo medible**: 60 fps al girar, también con 20.000 puntos y con pelaje. **En SwiftShader**, tras la revisión, el frame del fixture A en `relief` con fibra pasa de **~40 ms (`main`) a ~50 ms** (algodón: de 42,1 a 50,8 ms de mediana; mohair, de 40,3 a 54,4). Las ramas del brillo y de los destellos se ejecutan enmascaradas aunque la lana no las use. El material base y `"smooth"` no cambian. **Pelaje** (fixture B con mohair): ~100 ms (de 100 a 116 ms) contra 40 ms en calidad estándar, y 9,6 fps al girar. **Condición para apagar `FIBER_HIGHLIGHTS_ENABLED`**: las mismas de R3-9 para el parallax | Anexo, "Mediciones después de la revisión" | No | Aceptada |
| RR4-11 | Contrato (programas) | 5, 6 y 6b (R1-3) | **Al montar con `"standard"` no hay cambios**: 2 programas del material más los 4 de la escena. Con `"high"` son 3 del material, porque se suma `loopita-fur`. Las variantes de A/B (`"base"` y `"sheen"`) compilan los suyos solo al elegirlas. La cuenta no crece al cambiar de aspecto, con "Colores planos", con la vista previa ni con el nivel de detalle. Con calidad estándar, las lanas con lurex no compilan programas nuevos ni hornean la sombra | E2E "programas al montar"; `qa-r4-webgl.spec.ts` | No | Aceptada |
| RR4-12 | Revisión de constantes | 6, 6b y 6d (R1-10; R3) | **Las "calibrar en R4" de R1 y R3, revisadas.** Solo cambian las tres intensidades (RR4-9). Las demás (entorno, direcciones de luz, sombras, `PB_NORMAL_SLOPE`, cavidad, parallax, `FIBER_PRESENCE_RAMP`) no tienen contra qué medirse sin fotos y pasan a "valor inicial; validar con fotos". Las `FIBER_*` de T11c se midieron contra el 2D y se mantienen | `three.test.ts`, `r3-relieve.test.ts` y `r4-material.test.ts` (marca nueva; ninguna "calibrar en R4") | Todas | Aceptada |
| RR4-13 | Recurso | 6 (memoria) | **Memoria de GPU del relieve: ≈ 1,22 MB por visor** (R3: ≈ 520 KB). El atlas tiene normales RGBA8 y campo RGBA8 con mipmaps. Generarlo cuesta de 25 a 30 ms de CPU en caliente (de 75 a 85 en frío), una vez por proceso. La tarea más larga al cargar sube de 139 a 222 ms (CA4-P9, bajo los 500) | `stats().stitchFieldMs`; E2E `latencia-visor` | No | Aceptada; miniaturas y visores múltiples, para R7 |
| RR4-14 | Dependencias | 9 | Sin dependencias nuevas, sin `drei` ni `postprocessing`. `MeshPhysicalMaterial` e `InstancedMesh` son de `three` | — | No | Aceptada |
| RR4-15 | Corrección (lurex), revisión de `experto-tejido` | 6b | La esfera 85/15 se veía como plástico mojado. **Experimento**: con `SPARKLE_INTENSITY = 0` casi no cambia (p98 de 114,5 a 112,3), y sin el bloque de brillo y chispas baja a 92,9 (algodón: 86,8). **La causa era el brillo de la hebra, no las chispas**, así que el lóbulo de RR4-5 usa `max(0, brillo − metalizado)` y el lurex brilla en puntos. Chispas: `SPARKLE_DENSITY` pasa de 4 a 1,5, `SPARKLE_INTENSITY` de 2,5 a 1,2, `SPARKLE_RADIUS` de 0,16 a 0,10 y `SPARKLE_SHARPNESS` de 220 a 6. Solo brillan sobre la hebra (× el peso del campo) y se apagan con la distancia (`SPARKLE_FADE_NEAR` 0,2, `SPARKLE_FADE_FAR` 0,5). Resultado: el 85/15 queda en 1,02 de la media y 1,06 del p98 del algodón (2D: 1,03 y 1,07). **De cerca se ve ≈ 1 chispa clara por punto** (87 en unos 100 puntos). El 100 % lurex queda en un p98 de 1,60 del algodón, bajo el mohair (1,84). **Se aparta a propósito del orden del 2D**, que lo dibuja como brillo general | E2E `calibración` (85/15: media ≤ 1,05 y p98 ≤ 1,10 del algodón); `r4-material.test.ts` | Cuántas chispas por punto y qué tan seguido al girar | Aceptada; **cantidad de chispas abierta** (usuaria) |
| RR4-16 | Material (mohair), revisión de `experto-tejido` | 6b | **Halo de frente, también en calidad estándar.** El **relleno de cavidad** baja la cavidad con el halo: `aoMapIntensity` × (1 − `FIBER_HALO_CAVITY_FILL` × halo), con 0,7, en el fragmento del extendido. Hace falta ahí porque `aoMapIntensity` es por material y el halo va por vértice. El **aclarado de base** hace `color += FIBER_HALO_BASE_LIGHTEN × halo × (blanco − color)`, sin depender del ángulo. Se usa **k = 0,015 y no ≈ 0,12** porque el 0,06 del 2D es en sRGB y el sombreador trabaja en lineal. El barrido de la razón de la media mohair ÷ algodón da 1,54 (k 0), **1,66 (0,015)**, 1,70 (0,02) y 2,25 (0,12), contra 1,64 del 2D. `FIBER_HALO_RIM` baja de 0,35 a 0,25 por el lavado rosa de la pared interior del borde. En el pelaje: `FUR_STRANDS_PER_STITCH` pasa de 10 a 16, `FUR_LENGTH_STITCHES` de 0,26 a 0,35 y `FUR_STRAND_RADIUS` de 0,26 a 0,18. Orden del halo, 3D contra 2D: mohair 1,78 / 1,78 de borde y 1,66 / 1,64 de media; alpaca 1,48 / 1,40; 70/30 1,30 / 1,24. "Neutro = base" sigue en 0 píxeles | E2E `calibración` (mohair > alpaca > 70/30 > algodón, en borde y media); "neutro = base" | `FIBER_HALO_*`, `FUR_*` | Aceptada |
| RR4-17 | Material (seda), revisión de `experto-tejido` | 6b | `FIBER_SHEEN_ROUGHNESS` pasa de 0,4 a 0,3, `FIBER_SHEEN_SPECULAR` de 0,6 a 0,4 y `FIBER_STRAND_EXPONENT` de 36 a 20. `FIBER_STRAND_SPECULAR` se queda en 0,35. Resultado: un brillo suave y largo a lo largo de la hebra, sin rayas blancas duras. La seda sigue primera en p98 (2,12 del algodón; 2D: 1,84) | Capturas `zoom-seda.png` y `esfera-seda.png` | `FIBER_STRAND_*`, `FIBER_SHEEN_*` | Aceptada |
| RR4-18 | Relieve del borde, revisión de `experto-tejido` | 6 | Visto de cerca (cilindro a ~3×), con `RIM_STRAND_HALF_S` en 0,20 y `RIM_STRAND_H` en 0,75 el borde se leía como un cordón liso. **Con 0,15 y 0,6**, desde arriba se marca una V chica por punto, pero **de costado sigue leyéndose cerca de un cordón**. Se dejan 0,15 y 0,6 | Capturas `borde-cerca-{arriba,costado}[-v1].png` | Pregunta 5 | Aceptada; **validar con fotos** |
| RR4-19 | Hallazgo sin cambio, revisión de `experto-tejido` | 6b (ponderación) | **Mezcla 70/30**: casi no se distingue del algodón. `experto-tejido` ve el halo de un 30 % de mohair más fuerte que la ponderación lineal (0,3). **Propuesta: `halo^0,6`** (0,3 → 0,49). **No se aplica** porque tiene que seguir igual que el 2D (CA4-V8) y es el caso F3-35, pendiente de tejedora | — | F3-35 | **Pendiente de tejedora** |
| RR4-20 | Catálogo, revisión de `experto-tejido` | 6b | **`destello` como eje aparte: validado por `experto-tejido`.** "Metalizado" e "hilo metálico" corresponden a `lurex`. Como el catálogo no tiene alias de fibras (solo de grosores), queda una nota en `fibras.json` y en `FiberInfo.destello`; si algún día se agregan alias de fibras, se mapean a `lurex`. Los porcentajes de las mezclas con lurex quedan "pendiente de validar por tejedora" | `catalog.test.ts` | Porcentajes de las mezclas (tejedora) | Aceptada |

### Hallazgos de QA y cómo se resuelven

| ID | Hallazgo de `qa-tester` | Resolución | Criterio de cierre |
|---|---|---|---|
| RR4-Q1 | **Chispas y pelos estirados en el borde.** En el borde, la v del tubo recorre todo el perímetro (RR4-3), así que las celdas que arman las chispas (RR4-6) y los pelos (RR4-7) sobre las uv dejan de medir un punto y se estiran a lo largo del tubo | **Corregido en esta rama** (`c3a73a5`). La función pura `cellV` (`three/sparkle.ts`) y su par GLSL `CELL_V_GLSL`: en el punto, `fract(v)`; en el borde (v > `RIM_CELL_V_THRESHOLD` = `FIBER_RIM_V`), la fracción del perímetro llevada a altos de punto (`RIM_CELL_V_SCALE` ≈ 7,65). La usan `fiberCell.y` y `vFurUv.y`; `SPARKLE_CELL_ASPECT` no cambia. Sin atributos nuevos; la v del borde queda en (1,25; 1,5) por RR4-Q2 | `r4-material.test.ts`: propiedad con semilla (avanzar ds del perímetro avanza ds × perímetro ÷ (h/w) en v de celda; en el punto, igual) y prueba de texto de que los dos sombreadores usan `fiberCellV` |
| RR4-Q2 | **Guarda del parallax.** El corrimiento del parallax tiene que caer siempre dentro de la guarda del atlas y no leer el campo del borde, también en los mipmaps | **Corregido en esta rama** (`c3a73a5`): `RIM_UV_GUARD` 0,125 → 0,25 (**64 filas**). Bajar el tope a ≈ 0,1 no alcanzaba (25,6 filas más la huella del mip 2 se pasan de 32). Atlas de **256 × 448** con límites de zona en 256, 320, 384 y 448 (múltiplos de 32); la uv del borde pasa a (1,25; 1,5); memoria ≈ 1,22 MB por visor | `qa-r4.test.ts`: el alcance del parallax (30,7 filas) más la huella del filtro cabe en la guarda en los mips 0, 1 y 2 (y en el 3: 46,7 de 64) |
| RR4-Q3 | **Torsión de los cabos en tramos invertidos por `align`.** El giro de 180° del marco de R2-12 invierte la s del tubo desde esa sección. Sin cabos, el campo del borde es simétrico en s ↔ 1 − s y no se nota nada. Con cabos, la hélice es quiral y cambia de sentido en ese tramo | **Queda como limitación.** Solo ocurre en perfiles que se doblan sobre sí mismos, que son borradores (los mismos casos de R2-D1), y la diferencia de altura está acotada (< 0,06 de H) | `qa-r4.test.ts` acota la diferencia, así que un cambio del campo que la agrande no pasa sin verse. Se reabre si aparece en una pieza real o si R6 dibuja la hebra geométrica |

### Decisiones de arquitectura

- **`sheen` como variante y no como material (RR4-1).** La medición es la que decide: el halo de la referencia es un **borde** y el `sheen` lo convierte en un velo. Además, adoptarlo rompía "neutro = base", porque el material base tendría que pasar a ser físico. Mantener la variante cuesta dos programas que solo se compilan al pedirlos, y permite repetir el A/B con fotos sin reescribir nada. Alternativa descartada: borrar la variante (habría que rehacerla para el A/B con fotos).
- **Dirección de la hebra desde el campo y no desde atributos (RR4-5).** Así `PartMesh`, G7, G12 y la subida de búferes (R3-5) no cambian. El campo ya conoce el eje de cada cápsula. Se guarda como ángulo doble porque el eje de una hebra no tiene sentido y el filtrado de los mipmaps no debe anular dos hebras casi paralelas. Alternativa descartada: un atributo de tangente por vértice. Costaría bytes por vértice, sería una enmienda de G7 y no daría la dirección dentro del punto.
- **El brillo de la hebra excluye el metalizado (RR4-15).** El lurex no es "seda más brillante": su brillo se concentra en puntos. El experimento muestra que el aspecto de plástico venía del lóbulo y no de las chispas. Separar los ejes en el sombreador sigue la misma validación de dominio que separó `destello` en el catálogo (RR4-20).
- **`destello` como nivel opcional y `metallic` solo si es mayor que 0 (RR4-6).** Las demás lanas conservan su `lookKey` y su aspecto byte a byte, así que no se invalida ninguna caché ni ninguna captura del 2D. Alternativa descartada: subir el brillo del lurex. Lo deja igual que la seda, que es justo el problema que se quería resolver.
- **Pelaje solo con calidad alta y fuera de la aplicación hasta R7 (RR4-7).** En SwiftShader cuesta unas 2,5 veces el frame, y la aplicación no detecta todavía el dibujo por software. Ofrecerlo sin selector castigaría a quien no tiene GPU. Queda fuera de `pick`, `bounds` y la sombra para que una opción de vista no cambie el encuadre ni lo que se puede elegir.
- **ACES con las luces × 1,35 (RR4-8, RR4-9).** AgX da ΔE 10 contra el hex con cualquier exposición, y ACES × 1,35 da 4,6. Se escalan las luces porque son del visor; la exposición del lienzo es de r3f y afectaría a otros consumidores. La E2E cambia de referencia porque el objetivo cambió (acercarse al hex, no conservar el visor anterior). Se agrega una aserción contra el hex para que el objetivo quede probado y no solo la estabilidad.
- **Mohair de frente con dos términos sin ángulo (RR4-16)** y no con más Fresnel. Subir `FIBER_HALO_RIM` lavaba de rosa la pared interior del borde. El relleno de cavidad y el aclarado de base valen 0 exacto con halo 0, así que "neutro = base" no se toca.

### Lo que no coincide

- **Recalibración "contra fotos" del plan**: no se hizo porque las fotos no existen. Se reemplazó por el 2D (orden) y el hex (color). `calibracion-fibra-3d.md` tiene la lista "Pendiente: contra fotos".
- **Lurex puro contra el orden del 2D**: en el 3D queda bajo el mohair en p98 (1,60 contra 1,84). El 2D lo dibuja como brillo general; la diferencia es intencional (RR4-15).
- **2 o 3 chispas claras por punto**, como pidió `experto-tejido`: hoy hay ≈ 1. Llegar a más exige más densidad o más intensidad, y eso se decide con las fotos.
- **Numeración**: RR4-15 a RR4-20 vienen de la revisión de `experto-tejido`, y RR4-Q1 a RR4-Q3, de QA. Se conservan los números del borrador para que las referencias del código, de las pruebas y del README sigan valiendo.

### Supuestos por validar con fotos (referencia §5)

| Constante | Valor | Qué valida |
|---|---|---|
| `RIM_STRAND_H`, `RIM_STRAND_CENTER_S`, `RIM_STRAND_CONVERGE_S`, `RIM_STRAND_HALF_S` | 0,6; 0,27; 0,10; 0,15 (RR4-18) | Preguntas 5 y 4. El lado hacia el que se juntan las hebras no tiene fuente |
| `FIBER_STRAND_SPECULAR`, `FIBER_STRAND_EXPONENT`, `FIBER_SHEEN_ROUGHNESS`, `FIBER_SHEEN_SPECULAR` | 0,35; 20; 0,3; 0,4 (RR4-17) | Brillo de la seda y del lurex |
| `SPARKLE_CELLS_U`, `_V`, `SPARKLE_DENSITY`, `_RADIUS`, `_TILT`, `_SHARPNESS`, `_INTENSITY`, `_FADE_NEAR`, `_FADE_FAR` | 4; 3; 1,5; 0,10; 0,55; 6; 1,2; 0,2; 0,5 (RR4-15) | Cuántas chispas por punto y qué tan seguido al girar |
| `FUR_MIN_HALO`, `FUR_SHELLS_MIN`, `FUR_SHELLS_MAX`, `FUR_LENGTH_STITCHES`, `FUR_STRANDS_PER_STITCH`, `FUR_STRAND_RADIUS`, `FUR_TIP_LIGHTEN` | 0,5; 3; 6; 0,35; 16; 0,18; 0,3 (RR4-16) | Largo y densidad del pelo del mohair y la alpaca |
| `FIBER_HALO_RIM`, `FIBER_HALO_CAVITY_FILL`, `FIBER_HALO_BASE_LIGHTEN` | 0,25; 0,7; 0,015 (RR4-16) | Cuánto aclara la pelusa de frente y en el borde |
| `ENVIRONMENT_INTENSITY`, `KEY_LIGHT_INTENSITY`, `FILL_LIGHT_INTENSITY` | 0,4; 1,08; 0,4 (RR4-9) | Color de la muestra en la foto, con carta gris |
| `PHYSICAL_SHEEN_HALO`, `PHYSICAL_SHEEN_ROUGHNESS` | 1; 0,5 | Solo para repetir el A/B con fotos |
| `destello` del lurex | alto | `catalogo-lanas` (¿otros hilados metalizados?, ¿"medio" en mezclas?) |

Si las fotos mueven estas cifras, se cambian las constantes con una enmienda corta. Los contratos de RR4-2, RR4-3, RR4-6, RR4-7 y RR4-11 no dependen de los valores.

### Pendiente de decisión de la usuaria

- **Mezcla 70/30** (RR4-19): casi no se distingue del algodón. La propuesta `halo^0,6` (0,3 → 0,49) cambiaría el 2D y el 3D a la vez. Está pendiente de tejedora (F3-35) y del criterio CA4-V8 (3D igual que 2D).
- **Cantidad de chispas por punto** (RR4-15): hoy hay ≈ 1 chispa clara por punto, y `experto-tejido` pidió 2 o 3. Se decide con las fotos.
- **Borde de costado** (RR4-18): de costado todavía se lee como un cordón. Falta la pregunta 5 de la referencia.
- **Exposición × 1,35** (RR4-9): todas las piezas se ven más claras y más cerca de su hex. Si la usuaria prefiere el aspecto anterior, se revierte con una enmienda corta (las dos referencias de la E2E están en el anexo).
- **Pelaje**: ¿se ofrece en la interfaz en R7 o queda solo como opción de medición? Con GPU real cuesta ≈ 1 ms en el fixture B.

### Lo que queda para R7

- **Selector de calidad**: `quality: "high"` existe, pero nadie lo pide. **No hay que ofrecer el pelaje con dibujo por software**: en SwiftShader cuesta unas 2,5 veces el frame (fixture B, ~100 ms contra 40). El texto lo redacta `documentador` y lo revisa `ux-accesibilidad`.
- **Calidad baja**: apagar `FIBER_HIGHLIGHTS_ENABLED` y `PARALLAX_ENABLED` (R3-9) con dibujo por software. Hoy son interruptores de compilación; en R7 pasan a depender de la calidad, con su enmienda de la cuenta de programas (RR4-11). La CI sigue forzando la calidad que incluye los dos (fundamento 1 de R3-9).
- **Memoria**: ≈ 1,22 MB de texturas por visor (RR4-13). Las miniaturas y los visores múltiples deberían usar `"smooth"` o compartir las texturas.
- **Resaltado y pelaje**: el resaltado (selección, vuelta actual) no tiñe las capas de pelo, así que con calidad alta se ve por debajo del pelo. Si se ofrece la calidad alta, el pelaje tiene que leer el rango de resaltado.
- **Costo en SwiftShader**: el frame del fixture A pasa de ~40 a ~50 ms, y con pelaje llega a ~100 ms. No hay criterio de fps en la CI. Las latencias de edición siguen lejos del presupuesto (texto: 23,3 ms de p95).

### Deuda menor

- **`destello` no está en `public.fibers`.** El SQL de referencia tiene columnas explícitas y no cambia, así que hoy no se rompe nada: el aspecto se arma con `yarn-catalog`. Si la base de datos llega a necesitarlo (por ejemplo, para filtrar o mostrar fibras desde Supabase), hace falta una migración aparte con `backend-supabase`, con la columna nula u omitida = bajo.

### Riesgos abiertos

- **Todo calibrado sin fotos**: el orden contra el 2D y el color contra el hex. Si las fotos contradicen el 2D, hay que recalibrar los dos (CA4-V8).
- **Las ramas enmascaradas en SwiftShader** suben el frame con cualquier lana, también la que no usa brillo ni destellos. Si el p95 de la CI se acerca a 75 ms, se aplican las condiciones de R3-9 también a `FIBER_HIGHLIGHTS_ENABLED`.
- **RR4-Q1 y RR4-Q2 cerrados** (`c3a73a5`) con sus pruebas; RR4-Q3 queda como limitación de borradores.
- **Torsión en tramos invertidos** (RR4-Q3): es una limitación aceptada para borradores, acotada por prueba.
- **Equipo de referencia sin medir** (sigue de T12): todas las cifras son del M1.

## Enmiendas por R5: relleno estimado y asimetría (2026-11-29)

Registradas por `arquitecto` con la implementación de la fase R5 (rama `render-3d/r5-relleno`, desde `main` en `3bcc59f`). La decisión y sus enmiendas (R5-1 a R5-14, RR5-Q1 a RR5-Q9) están en el [ADR 0015](0015-relleno-visual-3d.md); aquí solo se registra lo que cambia en los contratos de este ADR. **Sin `stuffing: "auto"`, ninguna malla cambia**: con la preferencia en `"off"` (y en la API pura por omisión) todo patrón da los mismos bits que `3bcc59f`, porque la asimetría solo se aplica a piezas infladas (ADR 0015, R5-6 y R5-7). La forma B ("simulación física") sigue descartada: el inflado es una capa determinista sobre la forma A, la puerta que este ADR dejó abierta.

| Contrato | Antes | Con R5 |
|---|---|---|
| **G7** (después de R2-5) | La malla parcial con `limit` es prefijo exacto de la completa | **Se compara con la completa armada con `stuffing: "off"`.** Con `limit` antes del último punto la pieza nunca se infla, y por eso tampoco tiene asimetría. Las excepciones de R2-5 (borde y remate) no cambian |
| **G11** (como R2-6) | `bounds` ≈ `partDimensions` | **Vale con `stuffing: "off"`** (sin relleno no hay asimetría). Con relleno, `bounds` queda dentro de `partDimensions` ± (alto de una vuelta + `INFLATE_MAX_RADIAL_GAIN` × radio máximo + max \|o\| + d del borde) en ancho, y el alto se informa (R5-S5). **Las medidas que ve la usuaria salen siempre de `partDimensions(profile)`**, nunca de la malla inflada, y se rotulan "sin relleno" |
| **`attach: "end"`** (sección 4) | Traslada por `profile.heightCm` | **Lleva al ancla el centro del último anillo de `mesh.shape`** (`cx`, `cy`, `z`, inflado si la pieza lo está); sin `shape` (hileras), `profile.heightCm`. Sin relleno es el mismo valor de antes |
| **`PartMesh`** (sección 9) | — | Gana **`shape: RingShape \| null`** (`r`, `z`, `cx`, `cy`, `stretch`, `stuffing`), solo en revolución, como `ringPhase` en T10-1. `surfaceFrame(…, { mesh })` y la escena lo leen; `assertMeshEqual` lo compara |
| **`reuse` (G12)** | Copia el prefijo de vueltas sin cambios | **No se aplica si la malla vieja o la nueva está inflada, ni entre una con asimetría y otra sin ella** (defensa: hoy la asimetría solo existe inflada). G12 sigue siendo "igual a armar desde cero" |
| **Borde de R2** | Se decide con los radios de la malla | **Se decide con la geometría sin relleno** y se escribe sobre los topes inflados: la topología de `"auto"` es siempre la de `"off"` (ADR 0015, R5-4) |

Riesgo que vuelve: **un hocico abierto con los aumentos de un lado se ve simétrico** (sección "Consecuencias" de este ADR), porque la asimetría quedó solo para piezas infladas.
