# Calibración del aspecto por fibra en el 3D (T11c, rehecha en R4)

ADR 0010, sección 6b; criterio CA4-V8; plan de realismo 3D, fase R4. El 3D y el 2D parten del mismo `yarnLook` (niveles de `fibras.json`: 0 / 0,5 / 1, más el nivel opcional `destello` desde R4). Esta calibración ajusta cómo el 3D traduce esos números a luz, para que el **orden** de brillo, halo y definición entre fibras sea el del 2D. Es una aproximación visual: no promete la lana real (regla de oro 8).

**Estado (2026-11-28, R4)**: rehecha con la escena actual (R1: entorno, luz principal fija, relleno y sombra de contacto; R3: campo del pb, cavidad y parallax; R4: brillo a lo largo de la hebra, destellos de lurex, borde con relieve propio y exposición recalibrada contra el hex). Las cifras de T11c (fase 4) dejaron de valer con R1 (enmienda R1-11) y se reemplazan por las de esta página. **Las fotos de la usuaria todavía no existen** (`docs/referencia-pb-3d.md` §5): lo que se calibró es el orden contra el 2D y el color contra el hex de la lana, no el parecido con la lana real. Ver "Pendiente: contra fotos".

## Cómo se generó

- 3D: `/dev/visor-3d` (fixture B, una esfera) con la lana A en `#BA222C`; solo cambia la composición (`FIBER_SAMPLES` de `apps/web/src/app/dev/visor-3d/demo-patterns.ts`; R4 agregó 100 % alpaca y 100 % lurex).
- 2D: `/dev/fibras-2d`, con `stitch-render` y el mismo color: un tubo de 12 × 10 puntos por lana (toma las mismas muestras).
- Captura y métricas: prueba `calibración` de `apps/web/e2e/webgl.spec.ts` (proyecto `webgl`, SwiftShader, 1440 × 900). `E2E_CAPTURAS_DIR=<dir>` guarda los PNG. Métricas sobre los píxeles de la lana (luminancia 0-255): media, percentil 98 (destellos), borde (a 5 px de la silueta) y contraste local entre vecinos del centro.
- **Cada fibra se mide contra el algodón**, en el 3D y en el 2D. Como la exposición del 3D cambió en R4 (enmienda RR4-9) y la del 2D no, se comparan **razones** contra el algodón (fibra ÷ algodón), no niveles. La prueba registra la tabla (`[calibracion-contra-algodon]`) y **exige el orden** (ver "Aserciones").

## Constantes

Primera versión de R4 y la revisión de `experto-tejido` sobre sus capturas (2026-11-28: algodón y acrílico bien; lurex, mohair y seda con ajuste; el borde, de cerca).

| Constante | T11c | R4 (1.ª) | R4 revisada | Razón |
|---|---|---|---|---|
| `ROUGHNESS_BASE` | 0,85 | 0,85 | 0,85 | Es el material neutro ("neutro = base"). |
| `FIBER_SHEEN_ROUGHNESS` | 0,40 | 0,40 | **0,30** | Seda: brillo más suave y largo, sin rayas blancas duras. |
| `FIBER_SHEEN_SPECULAR` | 0,6 | 0,6 | **0,4** | Ídem. |
| `FIBER_STRAND_SPECULAR` | — | 0,35 | 0,35 | Sin cambio. |
| `FIBER_STRAND_EXPONENT` | — | 36 | **20** | Lóbulo más ancho: brillo a lo largo de la hebra, no rayas. |
| Brillo de la hebra | — | por `brillo` | **por `max(0, brillo − metalizado)`** | El experimento del lurex (abajo): el lóbulo era la causa del "plástico mojado". |
| `FIBER_HALO_RIM` | 0,35 | 0,35 | **0,25** | El lavado rosa de la pared interior del borde del mohair era excesivo. |
| `FIBER_HALO_CAVITY_FILL` | — | — | **0,7** | Nueva: la pelusa llena la cavidad de frente (`aoMapIntensity` × (1 − 0,7 × halo)). |
| `FIBER_HALO_BASE_LIGHTEN` | — | — | **0,015** | Nueva: aclara y desatura el color con el halo, sin depender del ángulo. Ver "Mohair". |
| `FIBER_HALO_SOFTEN`, `FIBER_DEFINITION_RELIEF`, `FIBER_HALO_FRESNEL_POWER` | 0,7; 1,0; 3 | igual | igual | Sin cambio necesario. |
| `SPARKLE_DENSITY`, `SPARKLE_INTENSITY`, `SPARKLE_RADIUS` | — | 4; 2,5; 0,16 | **1,5; 1,2; 0,10** | Menos chispas, más chicas. |
| `SPARKLE_SHARPNESS` | — | 220 | **6** | Con 220 casi no se veía ninguna chispa con los valores nuevos (ver "Lurex"). |
| `SPARKLE_FADE_NEAR`, `SPARKLE_FADE_FAR` | — | — | **0,2; 0,5** celdas por píxel | Nuevas: la chispa se apaga con la distancia en vez de promediarse como brillo. Además solo cae sobre la hebra (× peso del campo). |
| `ENVIRONMENT_INTENSITY`, `KEY_LIGHT_INTENSITY`, `FILL_LIGHT_INTENSITY` | 0,3; 0,8; 0,3 (R1-14) | 0,4; 1,08; 0,4 | igual | Exposición contra el hex (RR4-9). |

Con el aspecto neutro, el píxel sigue siendo el del material base (0 píxeles distintos): halo, brillo, definición y metalizado en 0 dejan cada término en 0 o en × 1 exacto.

Todas las cifras son **valor inicial; validar con fotos (referencia-pb-3d §5)**.

### Lurex: el experimento

La esfera 85/15 se veía como plástico mojado (antes de R4 era mate, que es lo correcto). Esfera `#BA222C`, SwiftShader, media y p98 de la luminancia de la lana:

| Variante | Algodón | 85/15 algodón y lurex | 100 % lurex |
|---|---|---|---|
| R4 (1.ª) | 60,7 / 86,8 | 66,9 / 114,5 | 84,5 / 183,3 |
| `SPARKLE_INTENSITY = 0` | 60,7 / 86,8 | 66,4 / 112,3 | 84,2 / 182,8 |
| Sin el bloque (brillo de la hebra y chispas) | 60,7 / 86,8 | 62,2 / 92,9 | 67,6 / 149,2 |
| **R4 revisada** | 60,7 / 86,8 | **62,0 / 92,3** | 68,3 / 138,8 |

**Las chispas no eran la causa**: sin ellas el 85/15 casi no cambia. La causa era el **brillo a lo largo de la hebra**, que el lurex activaba con su brillo (0,15 en 85/15, 1 en 100 %). El lurex no brilla a lo largo de la hebra sino en puntos, así que el lóbulo usa ahora el brillo sin la parte metalizada. Con eso, los valores pedidos para las chispas, que caen solo sobre la hebra y se apagan con la distancia, el 85/15 queda en 1,02 de la media y 1,06 del p98 del algodón (la prueba `calibración` exige ≤ 1,05 y ≤ 1,10).

De cerca (cilindro, 85/15, DPR 2), chispas contadas como manchas claras sobre la lana en unos 100 puntos visibles: 16 con `SPARKLE_SHARPNESS` 220, 33 con 30, 62 con 12 y **87 con 6** (pequeñas y sobre la hebra). Con densidad 1,5 hay unas 2,7 celdas con chispa por punto, pero se ven las que reflejan la luz principal: **cerca de 1 por punto con brillo claro**, más tenues el resto. Llegar a 2 o 3 claras por punto pide más densidad o intensidad que las indicadas; queda para las fotos.

**Consecuencia aceptada**: el 100 % lurex ya no va sobre el mohair y la alpaca en destellos (p98 1,60 del algodón, contra 2,12 de la seda y 1,84 del mohair; en el 2D, 1,84 como la seda). El 2D dibuja el lurex como brillo general; el 3D, como puntos de luz. Es una diferencia de orden contra el 2D **a propósito** (revisión de `experto-tejido`).

### Mohair: halo de frente

La pelusa tiene que actuar también de frente y en calidad estándar. Dos términos nuevos, los dos por el halo y sin depender del ángulo: la cavidad se llena (`FIBER_HALO_CAVITY_FILL`) y el color se aclara y desatura (`FIBER_HALO_BASE_LIGHTEN`). El borde de Fresnel baja a 0,25.

El aclarado se calibró contra el `toWhite` 0,06 × halo del 2D (`stitch-render`, `fillTone`). El 2D aclara en sRGB y el sombreador en lineal: para el rojo de la calibración, 0,06 en sRGB equivale a ≈ 0,017 en lineal (por luminancia). El valor propuesto (≈ 0,12) correspondía a sRGB. Barrido de la razón de la media del mohair contra el algodón (2D: 1,64): k 0 → 1,54; 0,02 → 1,70; 0,04 → 1,84; 0,06 → 1,96; 0,12 → 2,25. **Se toma 0,015** (→ 1,66), que coincide con el cálculo.

## Medidas (lana roja `#BA222C`, R4 revisada)

Luminancia 0-255 de los píxeles de la lana. Mismo color en todas; solo cambia la composición.

| Lana | 3D media | 3D p98 | 3D borde | 3D contraste | 2D media | 2D p98 | 2D borde | 2D contraste |
|---|---|---|---|---|---|---|---|---|
| 100 % algodón | 60,7 | 86,8 | 62,2 | 6,0 | 46,2 | 84,6 | 36,1 | 9,6 |
| 100 % acrílico | 60,7 | 86,8 | 62,2 | 6,0 | 46,2 | 84,6 | 36,1 | 9,6 |
| 70/30 lana y mohair | 76,5 | 116,8 | 80,9 | 5,3 | 55,4 | 90,8 | 45,0 | 8,5 |
| 100 % seda | 88,6 | 183,8 | 78,6 | 16,5 | 59,5 | 155,7 | 46,4 | 23,8 |
| 85/15 algodón y lurex | 62,0 | 92,3 | 62,3 | 6,5 | 47,5 | 90,2 | 37,2 | 10,7 |
| 100 % mohair | 101,0 | 159,7 | 110,5 | 4,8 | 75,9 | 112,1 | 64,4 | 11,6 |
| 100 % alpaca | 91,2 | 156,1 | 92,1 | 7,8 | 61,8 | 111,2 | 50,5 | 12,7 |
| 100 % lurex | 68,3 | 138,8 | 67,6 | 9,9 | 62,0 | 156,0 | 48,6 | 22,8 |
| "Colores planos" | 60,7 | 86,5 | 61,8 | 3,7 | 50,7 | 85,2 | 40,5 | 8,6 |

### Contra el algodón (razón fibra ÷ algodón, 3D / 2D)

| Lana | Media | Destellos (p98) | Borde (halo) | Contraste (definición) |
|---|---|---|---|---|
| 70/30 lana y mohair | 1,26 / 1,20 | 1,35 / 1,07 | 1,30 / 1,24 | 0,89 / 0,88 |
| 100 % seda | 1,46 / 1,29 | 2,12 / 1,84 | 1,26 / 1,28 | 2,76 / 2,47 |
| 85/15 algodón y lurex | 1,02 / 1,03 | 1,06 / 1,07 | 1,00 / 1,03 | 1,09 / 1,11 |
| 100 % mohair | 1,66 / 1,64 | 1,84 / 1,33 | 1,78 / 1,78 | 0,81 / 1,20 |
| 100 % alpaca | 1,50 / 1,34 | 1,80 / 1,31 | 1,48 / 1,40 | 1,31 / 1,32 |
| 100 % lurex | 1,13 / 1,34 | 1,60 / 1,84 | 1,09 / 1,35 | 1,66 / 2,37 |

Lectura:

- **Halo**: el orden es el del 2D (mohair > alpaca > 70/30 > algodón) en el borde y en la media. El mohair coincide en las dos: media 1,66 contra 1,64 y borde 1,78 contra 1,78.
- **Brillo (p98)**: seda > mohair ≈ alpaca > 70/30 > algodón, como en el 2D. El lurex se aparta a propósito (arriba).
- **Definición**: el mohair difumina el punto (0,81; en el 2D 1,20, porque el 2D dibuja pelos).
- **85/15 algodón y lurex**: igual al algodón salvo por las chispas de cerca, como en el 2D (1,02 y 1,06 contra 1,03 y 1,07).

### Aserciones (prueba `calibración`)

Exige, contra el algodón:

- el acrílico, igual;
- más destellos (p98) en la seda, el mohair, la 70/30, el 85/15 y el lurex;
- la seda por encima del mohair y de la alpaca, y el lurex puro por encima del 85/15;
- en el halo (borde): mohair > alpaca > 70/30 > algodón;
- media del mohair por encima de la de la alpaca;
- el mohair, con menos contraste que el algodón;
- el 85/15 cerca del algodón: media ≤ 1,05 y p98 ≤ 1,10.

### Hallazgo de `experto-tejido`: la mezcla 70/30

La mezcla 70/30 lana y mohair se pondera linealmente (halo 0,3). En una tejedora real, un 30 % de mohair se ve con más halo que eso. **Propuesta**: `halo^0,6` (0,3 → 0,49). **No se aplicó**: tiene que seguir igual que el 2D (CA4-V8) y es el caso F3-35, pendiente de tejedora.

## Color contra el hex de la lana (tone mapping, RR4-8 y RR4-9)

Color medio de cada parte (`pieceColor`: CIELAB D65, solo píxeles de la parte, sin bordes ni fondo) contra el hex de su lana, ΔE2000. Escenas: cuerpo del fixture A (crudo `#E9DDBE`), panel (rosado `#EC9DB0`), muñeco (brazo azul marino `#1A2540`, cabeza y cuerpo crudo, oreja rosado) y la esfera en `#BA222C` con 7 lanas y "Colores planos". SwiftShader, 1440 × 900.

| Tone mapping y exposición | ΔE00 medio contra el hex | Contra la referencia de R1-14 |
|---|---|---|
| ACES (el del lienzo), × 1 (R1) | 7,55 | 1,80 |
| ACES × 1,25 | 4,96 | 3,71 |
| ACES × 1,3 | 4,72 | 4,30 |
| **ACES × 1,35 (R4)** | **4,58** (luces × 1,35: **4,62**) | 4,87 |
| ACES × 1,4 | 4,54 | 5,42 |
| ACES × 1,5 | 4,78 | 6,43 |
| AgX × 1 | 10,32 | 7,34 |
| AgX × 1,25 | 9,86 | 6,35 |
| AgX × 1,5 | 10,36 | 6,41 |

- **AgX queda peor con cualquier exposición**: desatura el rojo y el rosado y oscurece el crudo. Se queda ACES (`TONE_MAPPING = "canvas"`).
- Con la revisión de `experto-tejido` la referencia de la E2E no cambia (las partes de la escena de exposición casi no tienen halo ni brillo; el brazo, con brillo bajo, se mueve 0,36 ΔE00).
- **La exposición sube × 1,35** (las tres intensidades de luz, no la exposición del lienzo, que no es del visor): el mínimo está entre 1,35 y 1,4; 1,35 deja algo más de margen en las luces altas de la seda y el mohair.
- Con R4, por parte: crudo 7,4 a 7,8 (antes 10,5 a 11,1; un objeto difuso iluminado no llega al L\* 88 de su hex sin quemar las luces), rosado 5,5 a 5,7 (8,0 a 9,2), azul marino 3,3 (4,2), rojo en algodón 2,3 (7,5), en seda 5,4 (5,6), en mohair 6,2 (5,5; el halo lo aclara y le quita croma), "Colores planos" 2,2 (7,4).
- La E2E de exposición cambia de referencia (la de R4) y gana una aserción contra el hex (ver la enmienda RR4-9).

## Capturas

Las de la prueba (`E2E_CAPTURAS_DIR`) son las de la tabla. Las de antes y después de R4 (esfera por fibra, acercamientos del cilindro y del borde abierto, calidad alta con pelaje) se describen en el borrador de enmiendas, `docs/enmiendas/adr-0010-r4.md`.

## Pendiente: contra fotos

Nada de esta página se comparó con lana real. Con las fotos de `docs/referencia-pb-3d.md` §5 (luz difusa de un lado, fondo neutro, regla de 15 cm), y ovillos o muestras de algodón, acrílico, mezcla con mohair, mohair, alpaca, seda y lurex del mismo color si es posible:

- [ ] **Color**: color medio de la muestra en la foto (con una carta gris o blanca para el balance) contra el 3D con la misma lana. Decide si ACES × 1,35 se queda o se ajusta, y si el crudo tiene que subir más (hoy ΔE00 ≈ 7,5).
- [ ] **Brillo y destellos**: ¿la seda brilla a lo largo de la hebra como en el 3D? ¿El lurex brilla en puntos (cuántos por punto, qué tan seguido al girar)? Ajusta `FIBER_STRAND_*` y `SPARKLE_*`.
- [ ] **Halo**: ¿el borde difuso del mohair y la alpaca se parece al real? ¿Con calidad alta, el pelaje (largo, densidad, cuánto tapa el punto) se parece? Ajusta `FIBER_HALO_*` y `FUR_*`.
- [ ] **Definición**: ¿el algodón marca el punto como en la foto y el mohair lo difumina? Ajusta `FIBER_DEFINITION_RELIEF` y `FIBER_HALO_SOFTEN`.
- [ ] **Borde**: ¿la fila de lazadas acostada del borde (pregunta 5) se parece? De cerca, con las hebras de 0,20 se leía como un cordón liso; con 0,15 y cresta 0,6 se marca una V chica por punto. Ajusta `RIM_STRAND_*`.
- [ ] Métrica nueva propuesta en el plan (R0): periodo y contraste del relieve contra la foto.

Para las tejedoras ("¿se parece el 3D a la lana real?"), mostrar cada par de capturas (o el visor y `/dev/fibras-2d`):

- [ ] El algodón y el acrílico se ven iguales: ¿es aceptable, o el acrílico debería verse más liso o brillante?
- [ ] El mohair (70/30 y puro) y la alpaca: ¿el borde difuso y el punto suavizado se parecen? ¿Hace falta pelo visible (calidad alta)?
- [ ] La seda: ¿el brillo a lo largo de la hebra se ve a seda, o a plástico?
- [ ] El lurex en 85/15 y puro: ¿los destellos se parecen a un hilo metalizado?
- [ ] "Colores planos": ¿es reconocible como el color sin efecto de fibra?
- [ ] ¿El orden de brillo y de halo entre las lanas coincide con lo que ven en sus ovillos?
- [ ] ¿La mezcla de porcentajes chicos (5 % de mohair o de lurex) se ve como la real?

## Informe de cobertura de fibras (`catalogo-lanas`, T11c)

Sin cambios desde T11c salvo el nivel `destello` (R4).

| Fibra habitual en amigurumi | ¿Está? | Niveles (halo / brillo / definición; destello) | Observación |
|---|---|---|---|
| Algodón | Sí | bajo / bajo / alta | El mercerizado tiene brillo: el catálogo no distingue mercerizado. Validar con tejedora. |
| Acrílico | Sí | bajo / bajo / alta | Algodón y acrílico dan el mismo aspecto; en la realidad el acrílico suele verse algo más brillante. Validar con tejedora. |
| Poliéster | Sí | bajo / medio / media | Base de hilados tipo felpa o chenilla, pero el catálogo no describe esos hilados. |
| Mezclas | Sí, por porcentaje | promedio ponderado lineal | La ponderación lineal de porcentajes chicos de mohair o lurex es una hipótesis sin fuente (F3-35). Validar con tejedora. |
| Lurex | Sí | bajo / alto / media; **destello alto** (R4) | El único con destello. Antes de R4 solo se distinguía por el brillo, igual que la seda. `experto-tejido` validó el eje aparte. "Metalizado" e "hilo metálico" son lurex: no hay alias de fibras en el catálogo, solo la nota en `fibras.json`. Los porcentajes de las mezclas quedan pendientes de validar por tejedora. |
| Lana, merino, alpaca, mohair, seda, lino, bambú, viscosa, yute, poliamida | Sí | ver `fibras.json` | Poliamida: el propio archivo la marca "pendiente de validación". |
| Chenille, felpa, hilos de fantasía | No | n/a | Son **construcciones** del hilado, no fibras: no se agregaron sin fuente. |
| Algodón mercerizado | No como fibra | n/a | Es un acabado del algodón. |

Pendientes propuestos para T1b (sin cambios): decidir si "construcción" y "acabado" son un campo aparte de la composición; validar con tejedoras los niveles de las fibras de amigurumi y la ponderación lineal; si se agrega una construcción, definir cómo cambia el aspecto; revisar la escala 0 / 0,5 / 1.

## Limitaciones

- Valores medidos en SwiftShader, no en GPU real ni contra fotos. Una sola luz principal y un solo color de calibración (`#BA222C`): un color muy claro o muy oscuro cambia el halo.
- El pelaje por capas (calidad alta) no entra en estas cifras: la calidad por omisión es "standard" (R7 decide cuándo se usa la alta).
- El 2D no dibuja destellos ni brillo a lo largo de la hebra: en esas dos columnas el 3D va por delante del 2D, a propósito.
- La tabla de capturas de T11c (`docs/capturas/fase-4/fibra-3d/`) queda como histórico de la escena de la fase 4.
