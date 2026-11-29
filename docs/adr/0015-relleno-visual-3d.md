# ADR 0015: Relleno visual estimado y asimetría por aumentos en el 3D del amigurumi

- Estado: **Propuesta** (2026-11-29, `arquitecto`). Fase R5 del [plan de realismo del visor 3D](../plan-realismo-3d.md). La implementa `visor-3d`; revisan `experto-tejido`, `qa-tester`, `ux-accesibilidad` y, en los textos, `documentador`.
- Fecha: 2026-11-29
- Paquetes: `packages/viewer-3d` (parte pura y, sin cambios de contrato, `./three`), `apps/web` (preferencia de vista, etiqueta, interruptor y aviso)
- Relacionado: [ADR 0010](0010-geometria-3d-amigurumi.md) (forma A de revolución, alternativa B "simulación física" descartada, G7, G9, G11, G12, `surfaceFrame`, `pick`, presupuesto R2-11, "neutro = base", aviso de la sección 7), [ADR 0011](0011-posicion-de-partes-y-editor-escrito.md) (enmienda C-13: `Part.stuffing` fuera del modelo; `SurfaceAt`, `attach`), [ADR 0002](0002-nucleo-sin-dependencias.md), [referencia del pb para el 3D](../referencia-pb-3d.md) (§5, preguntas 10 a 17, nuevas)

## Contexto

Hoy cada parte en redondo es una superficie de revolución sin relleno (ADR 0010, sección 2, forma A). Un tambor de 6 → 60 → 6 (fixture A) se ve con tapas planas y paredes rectas. Una pieza rellena real se abomba, y un hocico con los aumentos de un solo lado se ve simétrico (ADR 0010, "Consecuencias"). El ADR 0010 descartó la simulación física (forma B) porque no es determinista entre plataformas, es cara en cada tecla y no se prueba con propiedades simples. También dejó una puerta abierta: "una capa opcional de inflado sobre la forma A, sin cambiar el contrato". El ADR 0011 (C-13) dejó `Part.stuffing` fuera del modelo porque no hay regla de forma con fuente para una pieza rellena.

La especificación de dominio de `experto-tejido` para R5, en resumen:

- **Cerrada** es lo que el modelo puede verificar: la pieza empieza en 6 puntos o menos (anillo mágico) y termina en 6 o menos después de disminuir. Un inicio en cadeneta (aro) no se puede leer como cerrado. `finish` y `note` son texto libre: **nunca se decide con ellos**.
- **Casos ambiguos**: orejas, aletas y colas cerradas que no se rellenan; brazos, patas y cabezas que se rellenan y se cosen abiertos; piezas cerradas que se dejan sin relleno a propósito.
- **Regla conservadora**: se infla solo una pieza cerrada y completa (sin `limit` a medias). Una pieza completa pero abierta tampoco se infla.
- **Efecto**: un abombado de pocos % del radio, tramos rectos que se vuelven barril, huecos que se abren entre puntos y un alto que puede acortarse. **Todo es supuesto sin fuente** y hay que validarlo con fotos.
- **Asimetría**: los aumentos de un lado desplazan y abultan la pieza hacia el lado con más puntos. Se deriva de la posición del aumento en la vuelta. Si la posición no es fiable, no se muestra. La magnitud es supuesta.
- **Riesgos**: no derivar medidas en cm de la malla inflada; el aviso de prototipo debe decir que el relleno cambia la forma y el tamaño; etiquetar "estimado" y ofrecer "ver sin relleno".

Lo que ya existe en el código y condiciona el diseño:

- La malla (`mesh.ts`), el remate (`finishedRingPoint`) y las anclas (`frame.ts`) evalúan la superficie con **las mismas funciones** de `geometry.ts` (`revolutionGeometry` → `RingGeometry`, `ringPoint`). Por eso un ancla cae siempre sobre la malla. El borde de R2 (`rim.ts`) lee los topes ya escritos en la malla.
- `ringPhase` se calcula con las vueltas anteriores y sobre la vuelta entera aunque haya `limit` (G7). Ya conoce la posición angular de cada punto producido.
- Presupuestos vigentes: CA4-P1 (< 100 ms por tecla), `buildPartMesh` del fixture A ≤ 10 ms (se mide de 0,9 a 1,04 ms), `buildScene` con una parte editada ≤ 3 ms (0,30 ms en régimen) y la escena completa ≤ 5 ms en el equipo de referencia (R2-11; 1,70 ms en régimen y hasta 3,0 ms en la prueba corta, en el M1).
- `attach: "end"` ubica la pieza hija con `profile.heightCm` (`scene.ts`). Las medidas que ve la usuaria salen de `partDimensions(profile)`, no de la malla.

Hay que decidir:

1. cómo se decide qué pieza se infla sin cambiar el modelo canónico;
2. el algoritmo determinista del inflado y cómo conserva los contratos del ADR 0010;
3. si hace falta un *worker*;
4. cómo se deriva la asimetría y cuándo se apaga;
5. la interacción con el modo tejiendo, el borde abierto, las hileras y las siluetas;
6. aviso, etiqueta e interruptor;
7. criterios de aceptación, pruebas y supuestos;
8. el plan de implementación.

## Opciones

### Quién decide que una pieza se infla

- **D-a. Regla estructural conservadora más una preferencia de vista** ("Relleno estimado: automático / apagado"), guardada fuera del documento.
- **D-b. Campo en el modelo** (`Part.stuffing`, v3, sube `schemaVersion` y necesita migración).
- **D-c. Leer `finish` o `note`** ("rellenar", "sin relleno").
- **D-d. Heurística por nombre de parte** ("oreja", "brazo").
- **D-e. Clasificar con IA.**
- **D-f. Persistir un "sin relleno" por parte fuera del documento** (en `localStorage` o en una tabla de la base, por diseño y parte).

### Algoritmo del inflado

- **A-a. Física de masa y resorte sobre la malla 3D** (la forma B del ADR 0010).
- **A-b. Desplazamiento analítico por la normal** con un perfil de "joroba" fijo (por ejemplo, `sen(π·s/L)` sobre el largo del meridiano).
- **A-c. Relajación del meridiano en 1D** (un punto por anillo), con un número fijo de iteraciones, solo aritmética básica de IEEE, presión hacia afuera y límites de estiramiento a lo largo de la vuelta y del meridiano.
- **A-d. Relajación 2D sobre la malla por punto**, con iteraciones fijas.

### Dónde corre

- **W-a. En el hilo principal**, dentro de `buildPartMesh`.
- **W-b. En un *worker*.** Se muestra primero la forma sin inflar y se cambia cuando llega el resultado.

### Asimetría

- **S-a. Corrimiento del centro de cada anillo** según el primer armónico del exceso de puntos de la vuelta (aumentos y disminuciones en su ángulo), acumulado y causal.
- **S-b. Modulación del radio por ángulo** con la densidad local de aumentos (armónicos altos).
- **S-c. Asimetría solo en las piezas infladas.**

## Decisión

**D-a, A-c, W-a y S-a.** El inflado y la asimetría son derivados puros de la malla de `viewer-3d`. No tocan el modelo canónico, los conteos ni el perfil de `pattern-core`. Se aplican **sobre la `RingGeometry`** que ya comparten la malla, el remate y las anclas, así que todo lo que hoy se apoya en esa geometría sigue encima de la superficie inflada sin una segunda implementación.

### 1. Elegibilidad: regla estructural y preferencia de vista

**Regla** (pura, en `viewer-3d`, `src/stuffing.ts`). Solo lee los conteos del motor (`concreteRounds`, `count.produced` y `count.consumed`) y no cuenta nada (regla de oro 2):

```ts
export type StuffingState =
  | "inflated"      // se infló
  | "off"           // la preferencia está en "apagado" (global o de la parte, en la sesión)
  | "panel"         // hileras: nunca
  | "chain-start"   // inicio en cadeneta (aro): no se puede leer como cerrada
  | "open-start"    // anillo mágico con la V1 de más de STUFFING_CLOSED_MAX_STITCHES
  | "open-end"      // la última vuelta no disminuye o deja más de STUFFING_CLOSED_MAX_STITCHES
  | "incomplete"    // `limit` antes del último punto (modo tejiendo)
  | "mismatch"      // alguna vuelta no consume lo que dejó la anterior (borrador)
  | "unstable";     // la relajación no pasó sus comprobaciones: forma de revolución (sección 2)

export function stuffingEligibility(
  part: Part,
  profile: PartProfile,
  opts?: { limit?: PartMeshOptions["limit"] },
): Exclude<StuffingState, "off" | "inflated" | "unstable"> | "eligible";

/** 6, según experto-tejido. Supuesto, validar con fotos (referencia §5, preguntas 14 y 15). */
export const STUFFING_CLOSED_MAX_STITCHES = 6;
```

Una pieza es elegible cuando se cumplen **todas** estas condiciones:

- `profile.kind === "revolution"`;
- `start` es `magic_ring` y la V1 produce 6 puntos o menos;
- la última vuelta concreta disminuye (`produced < consumed`) y deja 6 puntos o menos;
- ninguna vuelta tiene desajuste de consumo;
- la malla incluye todos los puntos (sin `limit`, o con un `limit` que llega al último).

La regla **no mira** `finish`, `note`, el nombre de la parte, `assembly` ni `layout`.

**Preferencia de vista** (no es del patrón), con el mismo patrón que "Colores planos" (ADR 0010, 6b):

- global: `localStorage` `loopita:vista:relleno` = `"auto" | "off"`, **por omisión `"auto"`**. Se elige `"auto"` porque el inflado solo actúa sobre piezas que el modelo prueba que están cerradas, y la etiqueta "estimado" con su interruptor cumple la regla de oro 6;
- por parte: "Ver esta pieza sin relleno", **solo en la sesión** (estado del estudio en memoria; se pierde al recargar), para los casos ambiguos (una oreja cerrada que no se rellena). **No se persiste** en ningún lado: un "esta pieza no lleva relleno" guardado por diseño es información del patrón, y guardarla fuera del documento sería una copia paralela del patrón (regla de oro 1). Si la usuaria quiere que se guarde, eso es D-b (ver "Pendiente de decisión de la usuaria").

**Contrato** (aditivo, sin romper a quien llama hoy):

```ts
export interface PartMeshOptions {
  // … limit, lod, reuse sin cambios …
  /** Relleno estimado (ADR 0015). Omitido = "off": la función pura no infla salvo que se pida. */
  stuffing?: "auto" | "off";
}

export interface SceneInput {
  // … pattern, metrics, previous sin cambios …
  /** Preferencia de vista (ADR 0015). Omitido = { mode: "off" }. La aplicación pasa la de `localStorage`. */
  stuffing?: { mode: "auto" | "off"; offParts?: readonly string[] };
}

export interface SceneResult {
  // … sin cambios …
  /** Estado del relleno de cada parte, para la etiqueta y el interruptor por parte. */
  stuffing: ReadonlyArray<{ partId: string; state: StuffingState }>;
}
```

El valor por omisión es `"off"` en la API pura y `"auto"` en la aplicación. Así las pruebas y los consumidores actuales no cambian de comportamiento.

### 2. Algoritmo: relajación determinista del meridiano (A-c)

Puro, en `src/inflate.ts`:

```ts
export interface InflatedRings {
  r: Float64Array;      // radio de cada anillo, en cm
  z: Float64Array;      // altura de cada anillo, en cm
  /** Estiramiento del meridiano por tramo (largo nuevo / largo de reposo); 1 en el anillo 0. Dato, no se dibuja en R5. */
  stretch: Float64Array;
}
/** null = no pasó las comprobaciones: se usa la forma de revolución y el estado es "unstable". */
export function inflateRings(base: RingGeometry, ctx: { stitchWidthCm: number; hinge: Uint8Array }): InflatedRings | null;
```

**Estado**: un punto por anillo, `Pⱼ = (rⱼ, zⱼ)`, con los largos de reposo `ℓⱼ = |Pⱼ − Pⱼ₋₁|` y los radios de reposo `r⁰ⱼ` del perfil. Son unos 40 puntos en el fixture A y 100 como máximo dentro de los límites recomendados.

**Iteración** (`k = 0 … INFLATE_ITERATIONS − 1`, cantidad fija). Es de tipo Jacobi: cada paso lee el estado anterior y escribe uno nuevo, así el resultado no depende del orden en que se recorren los anillos.

1. **Normal** de cada anillo interior: perpendicular a `Pⱼ₊₁ − Pⱼ₋₁`, hacia afuera, con la misma convención que `revolutionGeometry`.
2. **Presión**: `Pⱼ += INFLATE_PRESSURE × w × nⱼ`.
3. **Suavizado** (rigidez de flexión): `Pⱼ += INFLATE_SMOOTHING × (½(Pⱼ₋₁ + Pⱼ₊₁) − Pⱼ)`. Se omite en los anillos **bisagra** (`hinge[j] = 1`: la vuelta trabaja la mitad o más de sus puntos solo en hebra trasera o solo en hebra delantera), para que una esquina de hebra trasera no se redondee (supuesto, pregunta 16).
4. **Restricciones**, con `INFLATE_CONSTRAINT_PASSES` pasadas de proyección:
   - del meridiano: `ℓⱼ × INFLATE_MERIDIAN_MIN ≤ |Pⱼ − Pⱼ₋₁| ≤ ℓⱼ × INFLATE_MERIDIAN_STRETCH`;
   - a lo largo de la vuelta: `r⁰ⱼ × INFLATE_HOOP_MIN ≤ rⱼ ≤ r⁰ⱼ × INFLATE_HOOP_STRETCH`. Una vuelta de `n` puntos no puede abrir su circunferencia más de lo que la tela da de sí. Esta es la restricción que deja "pocos %" de abombado y que una esfera casi no cambie;
   - el anillo 0 (anillo mágico) queda fijo en el origen; todo `rⱼ ≥ 0`.

La magnitud final la fijan sobre todo los límites de estiramiento, no la presión (la presión solo hace que se alcancen en las iteraciones fijas). `INFLATE_HOOP_STRETCH` es, en la práctica, la **firmeza del relleno** (pregunta 12).

**Comprobaciones al terminar.** Si alguna falla, se devuelve `null` y la parte se dibuja sin inflar, con estado `"unstable"`. Es el riesgo del plan: "inflado inestable con muchos aumentos seguidos".

- todo finito;
- el meridiano no se cruza consigo mismo (O(J²) segmentos; 10.000 pares con 100 anillos);
- las restricciones se cumplen dentro de 1e-6 relativo (si no convergió en las iteraciones fijas, no se dibuja algo a medias);
- `max |rⱼ − r⁰ⱼ| ≤ INFLATE_MAX_RADIAL_GAIN × max r⁰`.

**Determinismo**:

- **Solo `+ − × ÷` y `Math.sqrt` en `Float64`**, que IEEE 754 exige redondear de forma exacta. Sin `Math.sin`, `cos`, `exp`, `pow`, `random` ni `Date` en `inflate.ts`. Con eso, el mismo documento da los mismos bits en cualquier motor de JS que cumpla la norma, que es justo lo que la forma B no podía asegurar. Una prueba revisa el texto del módulo.
- Las iteraciones, las pasadas y el orden son fijos. No hay criterio de parada por tolerancia (cambiaría la cantidad de pasos entre plataformas).
- El paso a 3D (`cos` y `sin` del ángulo) es el mismo de hoy. No agrega no determinismo nuevo.

**Integración**. El resultado reemplaza `r`, `z` y `dz` de la `RingGeometry`, y las normales del meridiano se recalculan con la regla de `revolutionGeometry`. `ringPoint`, `finishedRingPoint`, `invisibleFinish`, el borde de R2 y `surfaceFrame` no saben que la pieza está inflada: leen la misma geometría. El perfil de `pattern-core` **no se modifica** (no se fabrica un `RevolutionProfile` falso).

**Constantes** (todas en `src/inflate.ts`, marcadas "supuesto, validar con fotos (referencia-pb-3d §5, pregunta N)"; `visor-3d` ajusta los valores iniciales para cumplir R5-S5):

| Constante | Valor inicial | Pregunta |
|---|---|---|
| `INFLATE_ITERATIONS` | 64 | (numérica; R5-S5 exige convergencia) |
| `INFLATE_CONSTRAINT_PASSES` | 2 | (numérica) |
| `INFLATE_PRESSURE` | 0,05 (× ancho del punto por iteración) | 10 y 11 |
| `INFLATE_SMOOTHING` | 0,25 | 10 y 11 |
| `INFLATE_HOOP_STRETCH` / `INFLATE_HOOP_MIN` | 1,04 / 0,98 | 10, 11 y 12 |
| `INFLATE_MERIDIAN_STRETCH` / `INFLATE_MERIDIAN_MIN` | 1,06 / 0,97 | 11 y 12 |
| `INFLATE_MAX_RADIAL_GAIN` | 0,12 | 10 |
| `INFLATE_HINGE_LOOP_FRACTION` | 0,5 | 16 |

### 3. Asimetría por aumentos de un lado (S-a)

Pura, en `src/asymmetry.ts`. **Es parte de la forma base**, no del relleno: un hocico abierto con los aumentos de un lado también se tuerce. El interruptor "ver sin relleno" no la quita, igual que no quita la ondulación de `strain`.

Para cada vuelta concreta `c` desde la V2 (la V1 sobre el anillo mágico o la cadeneta admite cualquier distribución, como en la sección 2 del ADR 0010):

```
A_c = Σ sobre los puntos de la vuelta (produces − consumes) · e^{iθ}
```

- θ es el ángulo del centro del tope del punto **tal como lo dibuja la malla** (`ringPhase[c + 1]` y su posición en la vuelta). Así el bulto cae donde se ven los aumentos.
- Un `inc` suma +1, un `inc3` +2 y un `dec` −1. Un `sc` no suma nada.
- Una vuelta con los aumentos repartidos de forma pareja ("(2 pb, aum) x6") da `A_c ≈ 0` por simetría.

**Umbral suave** contra el ruido de redondeo y los aumentos sueltos: `A'_c = A_c × max(0, |A_c| − ASYM_MIN_EXCESS) / |A_c|`. Es continuo: no hay saltos al cruzar el umbral.

**Corrimiento acumulado del centro del anillo**:

```
o_{c+1} = o_c + clamp(ASYM_GAIN × w × A'_c / 2π, |·| ≤ ASYM_MAX_STEP_RATIO × s_c)
```

Con `ASYM_GAIN = 1`, el valor geométrico, todo el crecimiento de radio de la vuelta queda del lado de los aumentos y el lado opuesto no crece. Es supuesto (pregunta 13).

**Causal**: el centro del anillo `j` depende solo de las vueltas anteriores a `j`, como `ringPhase`. Por eso se conservan G7 (con `limit`) y G12 (`reuse`) sin redefinirlos.

**Cuándo se apaga** (la posición no es fiable):

- desde la primera vuelta con desajuste de consumo, `A'_c = 0` para esa y las siguientes. El centro se congela, no vuelve al eje, para que siga siendo causal;
- en hileras y en las siluetas;
- con `ASYM_GAIN = 0`, que es el interruptor de compilación si las fotos lo desmienten.

**Integración**. `RingGeometry` gana `cx` y `cy` (ceros por omisión). `ringPoint` devuelve también el centro, interpolado en espiral como el radio, y una normal que incluye la inclinación del meridiano por el corrimiento. Es el producto cruz de la tangente de la vuelta `(−sen θ, cos θ, 0)` por la dirección del meridiano `(Δr cos θ + Δcx, Δr sen θ + Δcy, Δz)`, normalizado. La malla escribe `x = cx + r cos θ` y `y = cy + r sen θ`. El remate interpola el centro hacia el anillo de abajo, igual que el radio.

Fuera de R5 queda el **segundo armónico** (piezas ovaladas por dos grupos opuestos de aumentos); el inicio en óvalo sigue fuera de la v2 (C-13).

| Constante | Valor inicial | Pregunta |
|---|---|---|
| `ASYM_GAIN` | 1 | 13 |
| `ASYM_MIN_EXCESS` | 2 puntos | 13 |
| `ASYM_MAX_STEP_RATIO` | 0,5 del alto de la vuelta | 13 |

### 4. Contratos del ADR 0010 con el inflado y la asimetría

| Contrato | Qué pasa | Cambio |
|---|---|---|
| `PartMesh` | Gana `shape: RingShape \| null` (solo en revolución): `{ r, z, cx, cy, stretch, stuffing: StuffingState }` con los anillos que se usaron. `surfaceFrame` y la escena lo leen. `assertMeshEqual` lo compara | Aditivo, como `ringPhase` en T10-1 |
| G7 (prefijo con `limit`) | Una malla con `limit` antes del final nunca se infla. **G7 pasa a comparar contra la completa armada con `stuffing: "off"`.** La asimetría es causal y queda dentro del prefijo. Con inflado, la completa difiere en la posición y la normal de **todos** los vértices; uv, lana, hebra, `seed`, índices, `faceStitch` y `roundStart` coinciden siempre | Redefinición explícita (enmienda de G7 en el ADR 0010, después de R2-5) |
| G12 (`reuse`) | **`reuse` no se aplica si la malla vieja o la nueva está inflada**: el inflado depende de la pieza entera. G12 sigue siendo "igual a armar desde cero", porque si no es aplicable se ignora. Sin inflado, `reuse` funciona como hoy, también con asimetría (es causal) | Precisión, sin redefinir |
| G9 y G10 | La normal sigue unitaria y perpendicular a la tangente; nada lanza ni produce `NaN` | Sin cambios |
| G11 (`partDimensions` ≈ `bounds`) | **Vale con `stuffing: "off"` y sin asimetría.** Con inflado o asimetría, `bounds` queda dentro de `partDimensions` ± (alto de una vuelta + `INFLATE_MAX_RADIAL_GAIN` × radio máximo + max \|o\|) | Precisión, como R2-6 |
| Medidas | **Siempre de `partDimensions(profile)`**, sin relleno. La interfaz dice "sin relleno". Nunca de la malla inflada | Regla nueva (riesgo de `experto-tejido`) |
| `pick`, `faceStitch`, resaltado por `gl_VertexID` | La topología y el orden de vértices no cambian; el rayo cae sobre la superficie inflada | Sin cambios |
| Borde de R2 y remate | El borde lee los topes ya escritos (inflados). `edgeOk` y el remate usan los radios de la geometría inflada. `d` sale del ancho del punto, que no cambia | Sin cambios de contrato |
| `seed` (R3) | No depende de la posición | Sin cambios |
| `surfaceFrame(profile, round, stitch, { mesh })` | Con `mesh.shape`, usa esos anillos y el centro corrido: el ancla cae sobre la malla inflada y asimétrica, y **las partes cosidas se apoyan en la superficie inflada**. Sin `{ mesh }`, la forma de revolución (como el remate en R2-8) | Precisión de T10-2 |
| `attach: "end"` | Hoy traslada por `profile.heightCm`. Pasa a usar el **centro del último anillo** de `mesh.shape` (`cx`, `cy`, `z` del anillo J), con `profile.heightCm` como respaldo sin `shape` | Cambio en `scene.ts` |
| `bounds`, sombra de contacto, ubicación automática | Salen de las posiciones, así que incluyen el inflado. Cambiar el interruptor cambia la geometría: un horneado diferido (R1-15) | Sin cambios |
| Caché de la escena | La clave de la parte agrega el estado pedido (`auto` u `off` efectivo). Cambiar la preferencia rearma solo las partes cuyo estado cambia (`built`). Recolorear una parte inflada sigue siendo `recolored` | Precisión |
| "Neutro = base" | El inflado es geometría, no material: las dos variantes dibujan la misma malla. La E2E corre con una pieza inflada y debe dar **0 píxeles distintos** | Sin redefinir |
| Copias | Comparten la malla inflada, como hoy | Sin cambios |

### 5. Sin *worker* en R5 (W-a), con criterio para revisarlo

Costo estimado:

- `inflateRings`: unos 40 anillos × 64 iteraciones × unas 60 operaciones, del orden de 0,1 ms en el fixture A y menos de 0,5 ms con 100 anillos;
- la asimetría: una pasada por los puntos, que ya recorre el cálculo de `ringPhase`;
- lo que sí sube es que una pieza inflada **pierde `reuse`**: editar el fixture A inflado rearma la malla entera, de unos 0,3 ms a unos 1,0–1,1 ms en régimen. Queda dentro de los 3 ms del ciclo de edición y muy lejos de los 10 ms de `buildPartMesh`.

Un *worker* agregaría asincronía (estado viejo, orden con la caché y anclas de las piezas hijas que esperan la forma del anfitrión) para ahorrar fracciones de milisegundo. La propuesta de *worker* de T12-6, para armar mallas grandes, sigue como está y es independiente.

**Se pasa a un *worker*** (con una enmienda de este ADR) si se cumple cualquiera de estas condiciones, medida con `STUFFING` en A/B (preferencia en `"off"` frente a `"auto"`):

1. `inflateRings` de una parte de 100 vueltas supera **2 ms** en el equipo de referencia, o la guardia de Node (`perf.test.ts`) lo marca;
2. `buildScene` completa del escenario de referencia con `"auto"` supera **5 ms** en el equipo de referencia (R2-11), o la de una parte editada supera **3 ms**;
3. alguna de CA4-P1 a P10 falla en la CI y deja de fallar con la preferencia en `"off"`.

Contrato del *worker* si llega: `inflateRings` trabaja con `Float64Array` y no tiene dependencias, así que se mueve tal cual. La escena muestra la forma sin inflar, cambia a la inflada al llegar el resultado y descarta los resultados viejos con un contador de generación.

### 6. Modo tejiendo, borde abierto, hileras y siluetas

- **Modo tejiendo** (`limit`, fase 6): la parte que se está tejiendo **nunca se infla**, aunque esté en sus últimas disminuciones. Se infla recién con el último punto, que es la regla conservadora: se acepta el "salto" visual al terminar. La asimetría sí crece punto a punto (es causal). Las partes ya terminadas siguen la preferencia del visor.
- **Pieza completa y abierta** (`open-end`): no se infla. Un brazo relleno y cosido abierto se ve sin relleno; el aviso lo cubre (pregunta 15).
- **Borde y agujero de cierre**: una pieza cerrada termina en 6 puntos o menos y hoy muestra ese agujero con su borde (R2-3 lo quita en anillos de 3 o 4 puntos). **R5 no cierra el agujero**: cerrar con la hebra por las hebras delanteras es una decisión de terminación que el modelo guarda como texto. Va junto con el "remate elegible" pendiente de R2.
- **Hileras y paneles**: nunca se inflan ni tienen asimetría.
- **Siluetas** (`profileToSvg`, sin WebGL o sobre `SCENE_HARD_STITCH_CAP`): **sin relleno ni asimetría**. La descripción dice "silueta sin relleno".
- **Modo degradado**: el inflado se mantiene (es barato).

### 7. Aviso, etiqueta e interruptor (aplicación)

Los textos finales los redacta `documentador` y los valida `experto-tejido`. `ux-accesibilidad` revisa el control. Propuestas:

- **Aviso de prototipo** (ADR 0010, sección 7), frase nueva: "El relleno que ves es estimado: lo dibujamos solo en piezas que empiezan y terminan cerradas, y no sabe cuánto vas a rellenar. El relleno cambia la forma y el tamaño; las medidas que mostramos son sin relleno."
- **Etiqueta** "Relleno estimado" junto al visor, visible solo si al menos una parte está en `"inflated"`, con una explicación corta (qué piezas se rellenan y por qué) asociada con `aria-describedby`.
- **Interruptor global** "Ver sin relleno", que es la preferencia `"off"`. Texto: "Muestra las piezas sin relleno. No cambia el diseño." Es una casilla accesible con teclado, como "Colores planos".
- **Por parte**, en el panel de la parte: "Ver esta pieza sin relleno (solo ahora)". Aparece solo si la parte está en `"inflated"`. Se pierde al recargar, y el texto lo dice.
- **Medidas**: "≈ 12 cm de alto sin relleno (estimación)".
- **Descripción accesible** (`describeWritten` o la del visor): agrega "con relleno estimado" por cada parte inflada.
- `snapshot` dibuja lo que se ve (con o sin relleno).

### 8. Plan de implementación

**`visor-3d`** (opus), rama `render-3d/r5-relleno` desde `main`:

1. `src/stuffing.ts`: `stuffingEligibility`, `StuffingState` y `STUFFING_CLOSED_MAX_STITCHES`. Pruebas R5-S1.
2. `src/inflate.ts`: `inflateRings` y sus constantes marcadas. Pruebas R5-S3 a R5-S5, más la prueba del texto del módulo (sin funciones trascendentes).
3. `src/asymmetry.ts`: corrimientos de centro desde los planes de vuelta y `ringPhase`. Pruebas R5-S10.
4. `geometry.ts`: `cx` y `cy` en `RingGeometry` y en `RingPoint`, la normal con inclinación y el remate con el centro. `mesh.ts`: `PartMeshOptions.stuffing`, `PartMesh.shape`, la regla de `reuse` y las uv y la topología sin cambios. `frame.ts`: usar `mesh.shape`. Actualizar `assertMeshPrefix` (G7 contra `"off"`) y `assertMeshEqual` (incluye `shape`).
5. `scene.ts`: `SceneInput.stuffing`, la clave de caché, `attach: "end"` con el centro del último anillo y `SceneResult.stuffing`.
6. `./three`: sin cambios de contrato. Verificar el horneado diferido al cambiar la preferencia y los programas al montar.
7. Medición: guardia de `perf.test.ts` para `inflateRings` (fixture A y 100 anillos) y `buildScene` con `"auto"`; A/B en `/dev/visor-3d`; capturas sin relleno y con relleno de los fixtures A, B y un hocico asimétrico para `experto-tejido`.
8. README de `viewer-3d` (Forma, Relleno, Asimetría y Limitaciones) y el borrador de las enmiendas en `docs/enmiendas/adr-0015-r5.md` (R5-1…), más la propuesta de enmienda de G7, G11 y `attach` del ADR 0010 para `arquitecto`.

**`frontend-editor`** (sonnet), después del paso 5: la preferencia en `localStorage`, la etiqueta, el interruptor global y el de parte en la sesión, el texto de las medidas y el paso de `stuffing` a `buildScene`. Con `ux-accesibilidad` para el foco, `aria` y el móvil. `documentador` para los textos de la sección 7.

**`qa-tester`**: las pruebas de la sección siguiente. Con modelo opus, porque la complejidad es alta.

## Criterios de aceptación

Pruebas puras (`node:test`, propiedades con semilla sobre partes `savable` aleatorias con las tres construcciones, como G1 a G13):

| ID | Criterio |
|---|---|
| R5-S1 | `stuffingEligibility` da `"eligible"` **si y solo si** se cumplen las cinco condiciones de la sección 1. Nunca con `limit` antes del final, en hileras, con cadeneta, con desajuste, ni por el contenido de `finish`, `note` o el nombre (cambiar esos textos no cambia el resultado) |
| R5-S2 | Con `stuffing: "off"` y una pieza sin asimetría (todas las `A'_c = 0`, como los fixtures A y B), la malla es **idéntica bit a bit** a la de `main` antes de R5: huella de posiciones, normales e índices de los fixtures A y B y del escenario de referencia, registrada en `3bcc59f` |
| R5-S3 | Determinismo: dos llamadas dan los mismos bits. `inflate.ts` no contiene `Math.sin`, `cos`, `tan`, `exp`, `log`, `pow`, `random` ni `Date` (prueba sobre el texto del módulo) |
| R5-S4 | Validez con inflado: sin `NaN`, `r ≥ 0`, meridiano sin cruces, sin triángulos degenerados ni con área invertida (ayudante de R2), normales unitarias. Si una comprobación falla, el estado es `"unstable"` y la malla es igual a la de `"off"` |
| R5-S5 | Magnitudes (supuestos, se recalibran con fotos). En el fixture A: el radio máximo crece de 1 % a 6 %; la tapa de abajo se abomba (su centro queda por debajo de su borde más de 0,2 altos de vuelta); el alto cambia como mucho ± 15 % y la cifra se informa. En el fixture B (esfera): el radio cambia como mucho 4 %. Convergencia: con 2 × `INFLATE_ITERATIONS` el resultado se mueve menos de 1e-3 del ancho del punto |
| R5-S6 | La topología se conserva: uv, `yarn`, `loop`, `seed`, `indices`, `faceStitch`, `roundStart` y `ringPhase` son iguales con `"auto"` y con `"off"` |
| R5-S7 | G7 redefinida (contra `"off"`) y G12 con `reuse` sobre piezas infladas (se ignora y el resultado es igual a armar desde cero) |
| R5-S8 | Las anclas caen sobre la malla inflada: para `(round, stitch)` al azar, la distancia entre `surfaceFrame(…, { mesh }).position` y el centro del tope del punto en la malla es menor que 1e-5 cm, y el ángulo entre la normal del marco y la de la malla es menor que 1° |
| R5-S9 | `attach: "end"` de una hija inflada ubica el centro de su último anillo inflado en el ancla |
| R5-S10 | Asimetría: con los aumentos repartidos de forma pareja, los corrimientos valen **0 exacto**; con "aum x6, 12 pb", el corrimiento apunta al ángulo medio de los aumentos (producto escalar > 0,9); la vuelta espejada da el corrimiento espejado; editar la vuelta `k` no cambia los centros de los anillos ≤ `k`; con un desajuste, el centro se congela desde esa vuelta |
| R5-S11 | G9 y G10 sobre piezas infladas y asimétricas |
| R5-S12 | `partDimensions` no cambia con la preferencia; G11 precisada (sección 4) |

Rendimiento:

| ID | Criterio |
|---|---|
| R5-P1 | `inflateRings`: fixture A ≤ 0,3 ms y 100 anillos ≤ 1 ms en Node (M1), con guardia en `perf.test.ts` (referencia registrada × `FACTOR`) |
| R5-P2 | `buildScene` completa del escenario de referencia con `"auto"` ≤ 5 ms en el equipo de referencia (R2-11); con una parte inflada editada, ≤ 3 ms. Se informa el M1 en el PR |
| R5-P3 | CA4-P1 a P10 en verde. `edit-to-paint-3d` p95 con `"auto"` no sube más de 10 % frente a `"off"`. Cambiar la preferencia se ve en < 100 ms p95 |
| R5-P4 | Recolorear una parte inflada: 0 llamadas a `buildPartMesh` y solo el rango de `yarn` subido (CA4-P1, P8 y P10) |

E2E de WebGL (proyecto `webgl`):

| ID | Criterio |
|---|---|
| R5-E1 | "Neutro = base" con una pieza inflada: 0 píxeles distintos |
| R5-E2 | Con "Ver sin relleno", el escenario de referencia (sin asimetría) da 0 píxeles distintos contra la referencia de `main` |
| R5-E3 | `pick` sobre una pieza inflada devuelve el punto de `faceStitch` bajo el cursor; la pieza hija toca al anfitrión inflado |
| R5-E4 | La cantidad de programas al montar no cambia, y cambiar la preferencia no compila programas |
| R5-E5 | Cambiar la preferencia produce a lo más un horneado de la sombra (diferido, R1-15) |
| R5-E6 | La etiqueta "Relleno estimado" aparece si y solo si hay una parte inflada; los interruptores se usan con teclado y tienen nombre accesible; las medidas dicen "sin relleno" |
| R5-E7 | Sin WebGL: siluetas sin relleno, con el texto correspondiente |

## Supuestos (validar con fotos, referencia §5)

| Supuesto | Valor | Pregunta |
|---|---|---|
| Cerrada = anillo mágico con V1 ≤ 6 y final ≤ 6 después de disminuir | 6 | 14 y 15 |
| Las piezas cerradas se rellenan (salvo los casos ambiguos) | regla | 14 |
| Abombado a lo largo de la vuelta (firmeza) | +4 % / −2 % | 10, 11 y 12 |
| Estiramiento del meridiano | +6 % / −3 % | 11 y 12 |
| Las tapas planas se abomban y las paredes rectas se vuelven barril | forma | 11 |
| El alto puede acortarse | ± 15 % | 11 |
| Una esfera casi no cambia | ≤ 4 % | 10 |
| Una esquina de hebra trasera rellena sigue marcada (bisagra) | ≥ 50 % de la vuelta | 16 |
| Los aumentos de un lado corren la pieza hacia ese lado; ganancia geométrica | 1; umbral 2 puntos | 13 |
| Los huecos que se abren entre puntos **no se dibujan** en R5 (queda el dato `stretch`) | — | 12 |
| Un "abombado entre vueltas" (festón por vuelta) sería relieve, no forma: fuera de R5 | — | 11 |

Si las fotos mueven estas cifras, se cambian las constantes con una enmienda corta. Los contratos de las secciones 1 a 4 no dependen de los valores.

## Pendiente de decisión de la usuaria

Toca el **modelo canónico**, así que `arquitecto` no lo decide solo:

- **Campo de relleno por parte** (opción D-b, **no adoptada**): por ejemplo `Part.stuffing?: "stuffed" | "unstuffed" | "flattened"`, en una v3 del documento (`schemaVersion: 3`, migración de v2 a v3 sin pérdida, clave en `SCHEMA_KEYS` y lectura en el editor escrito). Con el campo, la regla estructural pasa a ser el valor por omisión y la usuaria puede decir "esta oreja no lleva relleno" de forma persistente, también para el texto escrito y el PDF. Conviene decidirlo **junto con el remate elegible y `side`** (pendientes de R2), para hacer una sola migración v3 con su ADR. Mientras no se decida, rige este ADR: la regla y la preferencia de vista, sin persistir nada por parte.

## Alternativas descartadas

- **D-b (campo en el modelo)**: es la opción más expresiva, pero sube `schemaVersion` y cambia el modelo canónico. Queda como decisión de la usuaria (arriba).
- **D-c (leer `finish` o `note`)**: son texto libre en cualquier idioma y dialecto. `experto-tejido` lo prohíbe de forma explícita, y daría resultados distintos según cómo se redacte.
- **D-d (nombre de la parte)**: es frágil, depende del idioma e inventa datos (regla de oro 6). Una "oreja" puede ir rellena.
- **D-e (IA)**: no es determinista, cuesta dinero en cada edición y pondría a un LLM a decidir la forma (contra el espíritu de las reglas de oro 2 y 3).
- **D-f (persistir el "sin relleno" por parte fuera del documento)**: sería una copia paralela de información del patrón (regla de oro 1), no viajaría con la exportación ni con el diseño público y se desincronizaría al renombrar o borrar partes.
- **Preferencia por omisión en "apagado"**: la descarta el valor del producto. La regla ya es conservadora y la etiqueta "estimado" con su interruptor cumple la regla de oro 6. Se revierte cambiando una constante.
- **A-a (física 3D)**: son las mismas razones del ADR 0010 (no determinista, cara, sin propiedades simples).
- **A-b (joroba analítica fija)**: abomba una esfera igual que un tambor y no distingue formas. Es la crítica a la forma C del ADR 0010: dos patrones distintos se verían igual de inflados.
- **A-d (relajación 2D sobre la malla)**: cuesta O(vértices × iteraciones), unas 450.000 actualizaciones por tecla en el fixture A. Además exige soldar los vértices propios de cada punto (que existen por el color nítido) y no aporta nada que la asimetría de primer armónico no dé en R5.
- **W-b (*worker* ahora)**: agrega asincronía y estados viejos para ahorrar menos de un milisegundo. Queda con criterio medible (sección 5).
- **S-b (modulación del radio por ángulo)**: es más ruidosa, complica la normal y las anclas, y los ovalados quedan fuera de la v2.
- **S-c (asimetría solo en piezas infladas)**: dejaría simétricos los hocicos, que casi siempre son piezas abiertas y cosidas.

## Consecuencias

- Un tambor cerrado se ve relleno y un hocico con aumentos de un lado se ve torcido hacia ese lado, sin cambiar el documento ni los conteos.
- `PartMesh` crece con `shape` (unos cientos de bytes por parte). La API pura no cambia de comportamiento sin `stuffing: "auto"`.
- G7 se redefine contra la malla sin inflar, y G11 y `attach: "end"` se precisan. Son enmiendas del ADR 0010 que registra `arquitecto` con el borrador de R5.
- Una pieza inflada pierde `reuse`: editarla rearma su malla entera, unos 3,5 veces más caro que con `reuse`, todavía dentro del presupuesto.
- La forma base cambia en los diseños existentes que tienen aumentos concentrados (asimetría). Las capturas de esos diseños se revisan con `experto-tejido`.
- Toda cifra del relleno es supuesto hasta tener las fotos de las preguntas 10 a 17.

## Riesgos abiertos

- **Salto visual al editar una pieza cerrada**: escribir una vuelta final nueva puede hacer que la pieza pase de cerrada a abierta y vuelva, y el relleno aparece y desaparece mientras se escribe. Se acepta: es una función del documento, y una histéresis dependería del estado anterior. Si molesta, `ux-accesibilidad` puede proponer una transición en el backend (sin tocar la malla pura).
- **Salto al terminar en el modo tejiendo**: la pieza se infla con el último punto, aunque la tejedora rellena antes de las últimas disminuciones (pregunta 17: ¿en qué vuelta rellenas?).
- **Agujero de cierre visible** en las piezas infladas, hasta que se decida el remate elegible.
- **Piezas rellenas y cosidas abiertas** (brazos, cabezas): se ven sin relleno. El aviso lo cubre (pregunta 15).
- **Vueltas onduladas o fruncidas** (`strain ≠ 1`) en una pieza cerrada: la relajación parte de una forma que ya es una aproximación; puede dar `"unstable"` más seguido. Se mide en R5 con documentos al azar.
- **Igualdad bit a bit entre motores**: está garantizada para la relajación (sección 2). La conversión a 3D con `cos` y `sin` es la de hoy. Las pruebas comparan bits en el mismo motor y con tolerancia entre corridas de la CI.
- **Equipo de referencia sin medir** (sigue de T12): las cifras de R5-P1 y R5-P2 se informan del M1.
