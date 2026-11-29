# Calibración del aspecto por fibra en el 3D (T11c, rehecha en R4)

ADR 0010, sección 6b; criterio CA4-V8; plan de realismo 3D, fase R4. El 3D y el 2D parten del mismo `yarnLook` (niveles de `fibras.json`: 0 / 0,5 / 1, más el nivel opcional `destello` desde R4). Esta calibración ajusta cómo el 3D traduce esos números a luz, para que el **orden** de brillo, halo y definición entre fibras sea el del 2D. Es una aproximación visual: no promete la lana real (regla de oro 8).

**Estado (2026-11-28, R4)**: rehecha con la escena actual (R1: entorno, luz principal fija, relleno y sombra de contacto; R3: campo del pb, cavidad y parallax; R4: brillo a lo largo de la hebra, destellos de lurex, borde con relieve propio y exposición recalibrada contra el hex). Las cifras de T11c (fase 4) dejaron de valer con R1 (enmienda R1-11) y se reemplazan por las de esta página. **Las fotos de la usuaria todavía no existen** (`docs/referencia-pb-3d.md` §5): lo que se calibró es el orden contra el 2D y el color contra el hex de la lana, no el parecido con la lana real. Ver "Pendiente: contra fotos".

## Cómo se generó

- 3D: `/dev/visor-3d` (fixture B, una esfera) con la lana A en `#BA222C`; solo cambia la composición (`FIBER_SAMPLES` de `apps/web/src/app/dev/visor-3d/demo-patterns.ts`; R4 agregó 100 % alpaca y 100 % lurex).
- 2D: `/dev/fibras-2d`, con `stitch-render` y el mismo color: un tubo de 12 × 10 puntos por lana (toma las mismas muestras).
- Captura y métricas: prueba `calibración` de `apps/web/e2e/webgl.spec.ts` (proyecto `webgl`, SwiftShader, 1440 × 900). `E2E_CAPTURAS_DIR=<dir>` guarda los PNG. Métricas sobre los píxeles de la lana (luminancia 0-255): media, percentil 98 (destellos), borde (a 5 px de la silueta) y contraste local entre vecinos del centro.
- **Cada fibra se mide contra el algodón**, en el 3D y en el 2D. Como la exposición del 3D cambió en R4 (enmienda RR4-9) y la del 2D no, se comparan **razones** contra el algodón (fibra ÷ algodón), no niveles. La prueba registra la tabla (`[calibracion-contra-algodon]`) y **exige el orden** (ver "Aserciones").

## Constantes

| Constante | T11c | R4 | Razón |
|---|---|---|---|
| `ROUGHNESS_BASE` | 0,85 | 0,85 | Es el material neutro ("neutro = base"); moverla cambia todas las lanas, también "Colores planos". |
| `FIBER_SHEEN_ROUGHNESS` | 0,40 | 0,40 | La seda queda primera en destellos junto al lurex (los dos con brillo alto, como en el 2D), sin verse de plástico. |
| `FIBER_SHEEN_SPECULAR` | 0,6 | 0,6 | Sin cambio necesario. |
| `FIBER_HALO_RIM` | 0,35 | 0,35 | La razón del borde contra el algodón del mohair puro es 1,81 en el 3D y 1,78 en el 2D: el halo ya está en su lugar. Bajarlo a 0,3 la dejaría bajo el 2D. |
| `FIBER_HALO_SOFTEN` | 0,7 | 0,7 | El mohair difumina el punto (contraste 0,96 del algodón; en el 2D, 1,20, porque el 2D dibuja pelos): no conviene suavizar más. |
| `FIBER_DEFINITION_RELIEF` | 1,0 | 1,0 | Sin cambio necesario. |
| `FIBER_HALO_FRESNEL_POWER` | 3 | 3 | Idem. |
| `FIBER_STRAND_SPECULAR`, `FIBER_STRAND_EXPONENT` | — | 0,35; 36 | Nuevas (brillo a lo largo de la hebra, por `brillo`). Llevan la razón de contraste de la seda a 2,84 (2D 2,47) y la de destellos a 2,10 (2D 1,84). |
| `SPARKLE_*` | — | ver `constants.ts` | Nuevas (destellos, por el metalizado). Con 15 % de lurex el 60 % de las celdas tiene chispa; solo brillan las que reflejan la luz principal. |
| `ENVIRONMENT_INTENSITY`, `KEY_LIGHT_INTENSITY`, `FILL_LIGHT_INTENSITY` | 0,3; 0,8; 0,3 (R1-14) | 0,4; 1,08; 0,4 | Exposición contra el hex de la lana (RR4-9): × 1,35. Cambia los niveles, no el orden. |

Con el aspecto neutro, el píxel sigue siendo el del material base: las constantes de fibra se multiplican por 0, el brillo de la hebra y los destellos por la presencia de fibra (0 exacto), y el atlas de texturas (relieve del borde) es el mismo en los dos materiales.

Todas las cifras son **valor inicial; validar con fotos (referencia-pb-3d §5)**.

## Medidas (lana roja `#BA222C`, R4)

Luminancia 0-255 de los píxeles de la lana. Mismo color en todas; solo cambia la composición.

| Lana | 3D media | 3D p98 | 3D borde | 3D contraste | 2D media | 2D p98 | 2D borde | 2D contraste |
|---|---|---|---|---|---|---|---|---|
| 100 % algodón | 60,7 | 86,8 | 62,3 | 6,0 | 46,2 | 84,6 | 36,1 | 9,6 |
| 100 % acrílico | 60,7 | 86,8 | 62,3 | 6,0 | 46,2 | 84,6 | 36,1 | 9,6 |
| 70/30 lana y mohair | 72,7 | 115,2 | 82,5 | 5,6 | 55,4 | 90,8 | 45,0 | 8,5 |
| 100 % seda | 83,6 | 182,3 | 86,3 | 17,0 | 59,5 | 155,7 | 46,4 | 23,8 |
| 85/15 algodón y lurex | 66,9 | 114,5 | 66,1 | 8,7 | 47,5 | 90,2 | 37,2 | 10,7 |
| 100 % mohair | 90,6 | 156,9 | 112,7 | 5,8 | 75,9 | 112,1 | 64,4 | 11,6 |
| 100 % alpaca | 84,8 | 153,5 | 94,6 | 8,4 | 61,8 | 111,2 | 50,5 | 12,7 |
| 100 % lurex | 84,5 | 183,3 | 93,6 | 15,1 | 62,0 | 156,0 | 48,6 | 22,8 |
| "Colores planos" | 60,8 | 86,5 | 62,0 | 3,7 | 50,7 | 85,2 | 40,5 | 8,6 |

### Contra el algodón (razón fibra ÷ algodón, 3D / 2D)

| Lana | Media | Destellos (p98) | Borde (halo) | Contraste (definición) |
|---|---|---|---|---|
| 70/30 lana y mohair | 1,20 / 1,20 | 1,33 / 1,07 | 1,32 / 1,24 | 0,93 / 0,88 |
| 100 % seda | 1,38 / 1,29 | 2,10 / 1,84 | 1,39 / 1,28 | 2,84 / 2,47 |
| 85/15 algodón y lurex | 1,10 / 1,03 | 1,32 / 1,07 | 1,06 / 1,03 | 1,45 / 1,11 |
| 100 % mohair | 1,49 / 1,64 | 1,81 / 1,33 | 1,81 / 1,78 | 0,96 / 1,20 |
| 100 % alpaca | 1,40 / 1,34 | 1,77 / 1,31 | 1,52 / 1,40 | 1,40 / 1,32 |
| 100 % lurex | 1,39 / 1,34 | 2,11 / 1,84 | 1,50 / 1,35 | 2,52 / 2,37 |

Lectura:

- **Brillo (destellos, p98)**: el orden es el del 2D: seda ≈ lurex (brillo alto) > mohair ≈ alpaca (medio) > lana y mohair ≈ algodón y lurex > algodón = acrílico. En el 3D las diferencias son mayores (el halo aclara el borde y los destellos del lurex suman al p98), pero no cambian el orden.
- **Halo (borde)**: mohair > alpaca > lana y mohair > algodón, en los dos. Las razones del mohair coinciden (1,81 y 1,78).
- **Definición (contraste)**: algodón, seda y lurex marcados; el mohair difumina (0,96 del algodón). En el 2D el mohair no baja el contraste porque dibuja pelos; en el 3D los pelos solo están con calidad alta (pelaje por capas, R4) y no entran en esta medición.
- **Lurex**: el 85/15 brilla en puntos de luz (destellos) y no en todo el punto: la media apenas sube (1,10) y el p98 sí (1,32). En el 2D no hay destellos (1,07).
- **Colores planos**: igual al algodón sin relieve extra (el contraste baja a 3,7 porque no hay definición ni variación por punto).

### Aserciones (prueba `calibración`)

Exige, contra el algodón: acrílico igual; más destellos en seda, mohair, lana y mohair, algodón y lurex, y lurex; seda y lurex sobre el mohair y la alpaca; el lurex puro sobre la mezcla 85/15; halo del mohair sobre el de la alpaca y el de la alpaca y la mezcla 70/30 sobre el algodón; el mohair con menos contraste que el algodón. Son órdenes, no niveles: no dependen de la exposición.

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
- [ ] **Borde**: ¿la fila de lazadas acostada del borde (pregunta 5) se parece? Ajusta `RIM_STRAND_*`.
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
| Lurex | Sí | bajo / alto / media; **destello alto** (R4) | El único con destello. Antes de R4 solo se distinguía por el brillo, igual que la seda. |
| Lana, merino, alpaca, mohair, seda, lino, bambú, viscosa, yute, poliamida | Sí | ver `fibras.json` | Poliamida: el propio archivo la marca "pendiente de validación". |
| Chenille, felpa, hilos de fantasía | No | n/a | Son **construcciones** del hilado, no fibras: no se agregaron sin fuente. |
| Algodón mercerizado | No como fibra | n/a | Es un acabado del algodón. |

Pendientes propuestos para T1b (sin cambios): decidir si "construcción" y "acabado" son un campo aparte de la composición; validar con tejedoras los niveles de las fibras de amigurumi y la ponderación lineal; si se agrega una construcción, definir cómo cambia el aspecto; revisar la escala 0 / 0,5 / 1.

## Limitaciones

- Valores medidos en SwiftShader, no en GPU real ni contra fotos. Una sola luz principal y un solo color de calibración (`#BA222C`): un color muy claro o muy oscuro cambia el halo.
- El pelaje por capas (calidad alta) no entra en estas cifras: la calidad por omisión es "standard" (R7 decide cuándo se usa la alta).
- El 2D no dibuja destellos ni brillo a lo largo de la hebra: en esas dos columnas el 3D va por delante del 2D, a propósito.
- La tabla de capturas de T11c (`docs/capturas/fase-4/fibra-3d/`) queda como histórico de la escena de la fase 4.
