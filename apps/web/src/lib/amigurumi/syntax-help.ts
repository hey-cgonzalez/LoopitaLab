import {
  LIMITS,
  PARSE_LIMITS,
  RECOMMENDED_WRITTEN_LIMITS,
  STITCHES,
  LOOPS,
  countRound,
  newWrittenPattern,
  parsePart,
  parseRound,
  validatePattern,
  type Issue,
  type Part,
  type ReadingMode,
  type StitchCode,
  type WrittenPattern,
} from "@loopitalab/pattern-core";

/*
 * Ayuda de sintaxis del editor de texto amigurumi. Fuente única de los ejemplos: la interfaz los muestra tal cual y
 * `test/amigurumi-ayuda-sintaxis.test.ts` los lee con el lector real (`parsePart`, `parseRound`) y el validador, y
 * comprueba el conteo. Si cambia la gramática de `pattern-core`, la prueba falla y la ayuda no queda desfasada
 * (regla de oro 1). Las abreviaturas de los puntos no se repiten aquí: la tabla sale de `STITCHES` y `LOOPS`.
 * Redacción provisional: la valida `experto-tejido` y la pule `documentador`. // validar con tejedora
 */

/** Lo que el lector debe entender de un ejemplo. El conteo (`produced`) es el de la última vuelta. */
export interface Expect {
  produced: number;
  /** Vueltas concretas de la parte (un rango cuenta cada vuelta). */
  rounds?: number;
  name?: string;
  copies?: number;
  startYarn?: string;
  start?: { type: "magic_ring" } | { type: "chain"; count: number };
  construction?: Part["construction"];
  finish?: string;
  /** Nota de la primera vuelta que tiene una. */
  note?: string;
  /** Avisos de lectura (`PARSE_COMMENT`). */
  warnings?: string[];
}

/** Qué se pega con "Insertar": un trozo dentro de la línea, o una línea entera (las vueltas se renumeran). */
export interface Insertion {
  kind: "inline" | "line";
  text: string;
}

export interface SyntaxExample {
  id: string;
  /** Lo que se escribe, tal cual (puede traer varias líneas). */
  text: string;
  meaning: string;
  expect: Expect;
  /** Modo de lectura con que se prueba. Por omisión, `es-us`. */
  mode?: ReadingMode;
  /** `uk`: solo se lee con terminología UK; `us`: no se lee con terminología UK. Sin valor: se lee siempre. */
  scope?: "us" | "uk";
  /** Trozo de `text` que tienen reemplazo (`key`) y las otras formas que el lector acepta en su lugar (`alts`). */
  key?: string;
  alts?: string[];
  /** Equivalencia en el editor de bloques, si aplica. */
  blocks?: string;
  insert?: Insertion;
  /** Aviso extra bajo el ejemplo. */
  note?: string;
}

export interface SyntaxCategory {
  id: string;
  title: string;
  intro?: string;
  examples: SyntaxExample[];
}

/** Lo que muestra la ayuda de un error: el texto que falla y el que lo corrige, con los códigos reales. */
export interface ErrorExample {
  id: string;
  title: string;
  /** Texto con el error. */
  bad: string;
  /** Código del lector (`PARSE_*`) o del validador. */
  code: string;
  mode?: ReadingMode;
  /** Cómo corregirlo, en palabras. */
  how: string;
  /** Texto corregido (se lee y se valida sin errores). */
  fix: string;
  fixProduced: number;
}

const R1 = "V1: 6 pb en AM (6)";
const R2 = "V2: aum x6 (12)";
const R12 = `${R1}\n${R2}`;

export const SYNTAX_CATEGORIES: SyntaxCategory[] = [
  {
    id: "parte-completa",
    title: "Una parte completa",
    examples: [
      {
        id: "completa",
        text: [
          "Parte: Oreja",
          "Cantidad: 2",
          "Inicio: AM",
          "Construcción: espiral",
          "Lana: A",
          "V1: 6 pb en AM (6)",
          "V2: aum x6 (12)",
          "> Coloca un marcador al inicio de la vuelta.",
          "V3: [pb, aum] x6 (18)",
          "V4-6: 18 pb (18)",
          "V7: [pb, dism] x6 (12)",
          "Cierre: no rellenar; aplanar y coser abierta.",
          "> Deja una hebra larga para coser.",
        ].join("\n"),
        meaning: "Una oreja que se teje 2 veces: aumenta hasta 18, sigue recta en 3 vueltas y cierra a 12.",
        expect: {
          produced: 12,
          rounds: 7,
          name: "Oreja",
          copies: 2,
          start: { type: "magic_ring" },
          construction: "spiral",
          startYarn: "A",
          finish: "no rellenar; aplanar y coser abierta.\nDeja una hebra larga para coser.",
        },
      },
    ],
  },
  {
    id: "encabezados",
    title: "Encabezados de la parte",
    intro: "Antes de las vueltas, una línea por dato. Todos son opcionales: sin ellos, la parte se llama «Parte», empieza con anillo mágico, en espiral, con la lana A y se teje una vez.",
    examples: [
      {
        id: "parte",
        text: `Parte: Cabeza\n${R1}`,
        meaning: "Nombre de la parte, en una sola línea. En inglés: «Part:».",
        key: "Parte: Cabeza",
        alts: ["Part: Cabeza"],
        expect: { produced: 6, name: "Cabeza" },
        blocks: "El nombre se cambia en la lista de partes.",
        insert: { kind: "line", text: "Parte: Cabeza" },
      },
      {
        id: "cantidad",
        text: `Cantidad: 2\n${R1}`,
        meaning: "Cuántas veces se teje la parte (de 1 a 50), por ejemplo, dos orejas iguales.",
        key: "Cantidad: 2",
        alts: ["Cantidad 2", "Hacer 2", "Hacer: 2", "Piezas: 2", "Tejer 2", "Make 2"],
        expect: { produced: 6, copies: 2 },
        blocks: "La cantidad se cambia en la lista de partes.",
        insert: { kind: "line", text: "Cantidad: 2" },
      },
      {
        id: "lana",
        text: `Lana: B\n${R1}`,
        meaning: "Lana con que empieza la parte, por su identificador (letras, números, «_» y «-»). Debe existir en la lista de lanas.",
        key: "Lana: B",
        alts: ["Lana: @B", "Yarn: B"],
        expect: { produced: 6, startYarn: "B" },
        insert: { kind: "line", text: "Lana: B" },
      },
    ],
  },
  {
    id: "inicio",
    title: "Cómo empieza la parte",
    intro: "«Inicio:» dice con qué se parte. La primera vuelta se escribe con todos sus puntos.",
    examples: [
      {
        id: "inicio-am",
        text: `Inicio: AM\n${R1}`,
        meaning: "Anillo mágico. La primera vuelta puede tener cualquier cantidad de puntos (lo más común es 6, a veces 4 u 8).",
        key: "Inicio: AM",
        alts: ["Inicio: anillo mágico", "Inicio: anillo magico", "Inicio: MR", "Inicio: magic ring", "Start: AM"],
        expect: { produced: 6, start: { type: "magic_ring" } },
        insert: { kind: "line", text: "Inicio: AM" },
      },
      {
        id: "v1-en-am",
        text: R1,
        meaning: "«en AM» al final de la V1 aclara dónde se tejen los puntos y no cambia el conteo. Si la V1 lo dice, la parte empieza con anillo mágico.",
        key: "en AM",
        alts: ["en el anillo mágico", "en anillo", "in MR", "into the magic ring"],
        expect: { produced: 6, start: { type: "magic_ring" } },
        note: "Si no escribes «Inicio:», «en anillo» se entiende como anillo mágico (supuesto). Para un aro de cadeneta usa «Inicio: cad N».",
        insert: { kind: "line", text: R1 },
      },
      {
        id: "inicio-cadena",
        text: `Inicio: cad 6\nConstrucción: cerrada\nV1: 6 pb (6)`,
        meaning: "Cadeneta inicial de 6 puntos. La V1 trabaja sobre esos 6 puntos. Si la cadeneta se cierra en aro y trabajas dentro del aro, la cantidad de la V1 es libre: el editor solo avisa.",
        key: "Inicio: cad 6",
        alts: ["Inicio: 6 cad", "Inicio: cadeneta 6", "Inicio: ch 6", "Inicio: 6 ch", "Start: ch 6"],
        expect: { produced: 6, start: { type: "chain", count: 6 }, construction: "joined" },
        insert: { kind: "line", text: "Inicio: cad 6" },
      },
    ],
  },
  {
    id: "construccion",
    title: "Construcción: espiral, cerrada o hileras",
    intro: "«Construcción:» dice cómo se avanza. Si no la escribes, es espiral.",
    examples: [
      {
        id: "espiral",
        text: `Construcción: espiral\n${R12}`,
        meaning: "Vueltas en espiral continua, sin cerrar cada vuelta. Es lo habitual en amigurumi.",
        key: "espiral",
        alts: ["spiral"],
        expect: { produced: 12, construction: "spiral", rounds: 2 },
        insert: { kind: "line", text: "Construcción: espiral" },
      },
      {
        id: "cerrada",
        text: `Inicio: cad 6\nConstrucción: cerrada\nV1: 6 pb (6)\nV2: 6 pb (6)`,
        meaning: "Vueltas cerradas: cada vuelta se une al terminar. No se escriben ni se cuentan (convención del editor). Si tu patrón usa cad 3 como primer pa, escribe ese pa como parte de los puntos de la vuelta.",
        key: "cerrada",
        alts: ["cerradas", "unida", "joined"],
        expect: { produced: 6, construction: "joined", rounds: 2 },
        insert: { kind: "line", text: "Construcción: cerrada" },
      },
      {
        id: "hileras",
        text: `Inicio: cad 7\nConstrucción: hileras\nH1: 6 pb (6)\nH2: 6 pb (6)`,
        meaning: "Hileras de ida y vuelta (pieza plana). Se numeran con H. Sobre una cadeneta de 7, la primera hilera de puntos bajos trabaja 6 puntos (la primera cadeneta desde el ganchillo no se trabaja). Con puntos más altos el número cambia y el editor solo avisa, no da error.",
        key: "hileras",
        alts: ["plano", "flat", "rows"],
        expect: { produced: 6, construction: "flat", rounds: 2, start: { type: "chain", count: 7 } },
        insert: { kind: "line", text: "Construcción: hileras" },
      },
    ],
  },
  {
    id: "vueltas",
    title: "Cómo se escribe una vuelta",
    intro: "Una vuelta por línea: número, dos puntos, los puntos y, al final, el conteo entre paréntesis. Las vueltas se numeran 1, 2, 3… sin saltar ninguna.",
    examples: [
      {
        id: "vuelta",
        text: R12,
        meaning: "«V2:» es la vuelta 2: 6 aumentos sobre los 6 puntos de la V1, y quedan 12.",
        key: "V2:",
        alts: ["Vta 2:", "Vta. 2:", "Vuelta 2:", "R2:", "Rnd 2:", "Round 2:", "Row 2:", "V.2:", "v2:"],
        expect: { produced: 12 },
        blocks: "Cada vuelta es un árbol de bloques; «Agregar vuelta al final» la crea con el número que sigue.",
        insert: { kind: "line", text: R2 },
        note: "El número de vuelta es lo que cuenta: V, Vta, Vuelta, R, Rnd y Round son lo mismo. En hileras, también H, Hilera, F, Fila y Row.",
      },
      {
        id: "hilera",
        text: `Inicio: cad 7\nConstrucción: hileras\nH1: 6 pb (6)\nH2: 6 pb (6)`,
        meaning: "En una parte por hileras se escribe «H2:».",
        key: "H2:",
        alts: ["Hilera 2:", "Fila 2:", "F2:", "Row 2:"],
        expect: { produced: 6, construction: "flat", rounds: 2 },
        insert: { kind: "line", text: "H2: 6 pb (6)" },
      },
      {
        id: "rango",
        text: `${R12}\nV3-5: 12 pb (12)`,
        meaning: "Rango: las vueltas 3, 4 y 5 son iguales, y se escriben en una sola línea. Cada una trabaja 12 puntos y deja 12, así que el rango no puede aumentar ni disminuir.",
        key: "V3-5:",
        alts: ["V3–5:", "V3—5:", "V3 a 5:", "V3 a V5:", "V3-V5:", "V3 to 5:"],
        expect: { produced: 12, rounds: 5 },
        blocks: "Un rango es una sola vuelta de bloques que dice «cada una» en su conteo.",
        insert: { kind: "line", text: "V3-5: 12 pb (12)" },
      },
    ],
  },
  {
    id: "puntos",
    title: "Puntos: cantidad y forma de escribirlos",
    intro: "La tabla de abreviaturas está más abajo. La cantidad va antes, después o con una «x»; sin cantidad es 1. Los puntos se escriben con espacio: «6 pb», no «6pb».",
    examples: [
      {
        id: "cantidad-punto",
        text: R1,
        meaning: "Seis puntos bajos. «6 pb», «pb 6» y «pb x6» son lo mismo; al salir de la línea, el editor la reescribe como «6 pb».",
        key: "6 pb",
        alts: ["pb 6", "pb x6", "pb ×6", "pb × 6", "pb X6", "6 sc"],
        expect: { produced: 6 },
        blocks: "Bloque «Punto»: punto pb, cantidad 6.",
        insert: { kind: "inline", text: "6 pb" },
      },
      {
        id: "alturas",
        text: `${R12}\nV3: 6 pb, 3 mpa, 2 pa, pad (12)`,
        meaning: "Los puntos se separan con comas y se tejen en ese orden: 6 puntos bajos, 3 medios puntos altos, 2 puntos altos y 1 punto alto doble.",
        expect: { produced: 12 },
        blocks: "Un bloque «Punto» por cada punto, en el mismo orden.",
        insert: { kind: "inline", text: "6 pb, 3 mpa, 2 pa, pad" },
      },
      {
        id: "pd",
        text: `${R12}\nV3: 10 pb, 2 pd (12)`,
        meaning: "El punto deslizado (pd) usa un punto de la vuelta anterior y deja uno.",
        expect: { produced: 12 },
        insert: { kind: "inline", text: "2 pd" },
      },
      {
        id: "cad",
        text: `${R12}\nV3: 12 pb, 2 cad (14)`,
        meaning: "La cadeneta (cad) no usa puntos de la vuelta anterior y deja uno por cada una: aquí quedan 14.",
        key: "2 cad",
        alts: ["2 ch", "cad x2"],
        expect: { produced: 14 },
        note: "Se cuenta cada cadeneta como un punto de la vuelta siguiente (se trabaja en cada una, no en el arco).",
        insert: { kind: "inline", text: "2 cad" },
      },
      {
        id: "saltar",
        text: `${R12}\nV3: 10 pb, 2 saltar (10)`,
        meaning: "«saltar» pasa de largo un punto de la vuelta anterior: usa uno y no deja ninguno. Aquí se trabajan 12 puntos y quedan 10. Se usa junto a «cad», para saltar los puntos bajo un arco de cadeneta.",
        key: "2 saltar",
        alts: ["2 sk", "2 skip"],
        expect: { produced: 10 },
        insert: { kind: "inline", text: "2 saltar" },
      },
    ],
  },
  {
    id: "aum-dism",
    title: "Aumentos y disminuciones",
    intro: "En esta versión, «aum» y «dism» existen solo en punto bajo: no hay aumento ni disminución en punto alto.",
    examples: [
      {
        id: "aum",
        text: R12,
        meaning: "Aumento: 2 puntos bajos en el mismo punto. «aum x6» usa 6 puntos y deja 12.",
        key: "aum x6",
        alts: ["6 aum", "aum 6", "inc x6", "6 inc"],
        expect: { produced: 12 },
        blocks: "Bloque «Punto»: punto aum, cantidad 6.",
        insert: { kind: "inline", text: "aum x6" },
      },
      {
        id: "aum3",
        text: `${R1}\nV2: aum3 x6 (18)`,
        meaning: "Aumento triple: 3 puntos bajos en el mismo punto. Usa 6 puntos y deja 18.",
        key: "aum3",
        alts: ["inc3"],
        expect: { produced: 18 },
        note: "Ojo: «aum3» (pegado) es un aumento triple; «aum 3» o «3 aum» son tres aumentos seguidos. «aum3» e «inc3» son extensiones sin validar: el CYC no las define.",
        insert: { kind: "inline", text: "aum3 x6" },
      },
      {
        id: "dism",
        text: `${R12}\nV3: [pb, dism] x4 (8)`,
        meaning: "Disminución: 2 puntos bajos tejidos juntos. Cada «dism» usa 2 puntos y deja 1; el grupo usa 3 y deja 2, cuatro veces: 12 puntos y quedan 8.",
        key: "dism",
        alts: ["dec"],
        expect: { produced: 8 },
        insert: { kind: "inline", text: "[pb, dism] x4" },
      },
      {
        id: "invdec",
        text: `${R12}\nV3: [pb, invdec] x4 (8)`,
        meaning: "Disminución invisible: es una técnica (se pasa el ganchillo solo por la hebra delantera de los dos puntos), no cambia el conteo. Para el patrón vale igual que «dism»: usa 2 puntos y deja 1. Al guardar, el editor la escribe como «dism», así que anota la técnica en una nota «>» si quieres conservarla.",
        note: "El 2D y el 3D no distinguen la forma de la disminución.",
        key: "invdec",
        alts: [],
        expect: { produced: 8 },
        insert: { kind: "inline", text: "invdec" },
      },
      {
        id: "dism-us",
        scope: "us",
        text: `${R12}\nV3: [pb, sc2tog] x4 (8)`,
        meaning: "En terminología de EE. UU. (US), la disminución también se llama «sc2tog».",
        mode: "es-us",
        expect: { produced: 8 },
      },
      {
        id: "dism-uk",
        scope: "uk",
        text: `${R12}\nV3: [dc, dc2tog] x4 (8)`,
        meaning: "En terminología del Reino Unido (UK), el punto bajo es «dc» y la disminución es «dc2tog». Solo se lee si tu cuenta está en UK.",
        mode: "es-uk",
        expect: { produced: 8 },
      },
      {
        id: "aum-grupo",
        text: `${R12}\nV3: [pb 2, aum] x4 (16)`,
        meaning: "Un aumento cada 3 puntos: «pb 2, aum» usa 3 puntos y deja 4; cuatro veces, 12 usados y 16 que quedan.",
        expect: { produced: 16 },
        insert: { kind: "inline", text: "[pb 2, aum] x4" },
      },
    ],
  },
  {
    id: "grupos",
    title: "Repeticiones: grupos entre corchetes",
    intro: "Lo que se repite va entre corchetes [ ] y el número de veces después. Los paréntesis y los asteriscos no agrupan: los paréntesis solo se usan para el conteo final.",
    examples: [
      {
        id: "grupo",
        text: `${R12}\nV3: [pb, aum] x6 (18)`,
        meaning: "Se repite 6 veces «un pb y un aum»: usa 12 puntos y deja 18.",
        key: "[pb, aum] x6",
        alts: ["[pb, aum] ×6", "[pb, aum] x 6", "[pb, aum] *6", "[pb, aum] 6 veces", "[pb, aum] 6 times", "[pb, aum]x6"],
        expect: { produced: 18 },
        blocks: "Bloque «Grupo»: se repite 6 veces, con un bloque «Punto» pb y otro aum adentro. «Agrupar» junta bloques en un grupo.",
        insert: { kind: "inline", text: "[pb, aum] x6" },
      },
      {
        id: "anidado",
        text: `${R12}\nV3: [[pb, aum] x2, 2 pb] x2 (16)`,
        meaning: `Un grupo dentro de otro. Caben hasta ${LIMITS.maxNesting - 1} grupos uno dentro de otro. Aquí el grupo de adentro usa 4 puntos y deja 6; con 2 pb, el de afuera usa 6 y deja 8; se repite 2 veces.`,
        expect: { produced: 16 },
        blocks: "Los grupos hasta el nivel 2 se editan con bloques; los más hondos se ven en solo lectura y se editan en el texto.",
        insert: { kind: "inline", text: "[[pb, aum] x2, 2 pb] x2" },
      },
    ],
  },
  {
    id: "conteo",
    title: "Conteo al final de la vuelta",
    intro: "Es opcional, pero muy útil: el editor lo compara con lo que dan las instrucciones y avisa si no cuadran.",
    examples: [
      {
        id: "conteo",
        text: R12,
        meaning: "«(12)» declara que la vuelta deja 12 puntos. Si las instrucciones dan otra cantidad, el validador avisa.",
        key: "(12)",
        alts: ["(12 pt)", "(12 pts)", "(12 puntos)", "(12 st)", "(12 sts)", "(12 stitches)"],
        expect: { produced: 12 },
        blocks: "Bajo cada vuelta aparece «El patrón declara 12»; si no cuadra, el botón «Declarar N» lo corrige.",
        insert: { kind: "inline", text: "(12)" },
      },
    ],
  },
  {
    id: "hebras",
    title: "Hebra delantera y hebra trasera",
    intro: "Se escribe después del punto. Sin hebra, se trabaja bajo las dos. La hebra delantera es la más cercana a ti. En hileras, al volver, cambia respecto al derecho de la pieza.",
    examples: [
      {
        id: "ht",
        text: `${R12}\nV3: 12 pb ht (12)`,
        meaning: "Doce puntos bajos tejidos solo en la hebra trasera. Es lo que en inglés se llama BLO.",
        key: "pb ht",
        alts: ["pb hebra trasera", "pb en ht", "ht pb", "pb blo", "sc blo", "sc in blo", "blo sc"],
        expect: { produced: 12 },
        blocks: "En el bloque «Punto», Hebra: Trasera.",
        note: "«ht» y «hd» son abreviaturas provisionales: están pendientes de validar con tejedoras.",
        insert: { kind: "inline", text: "pb ht" },
      },
      {
        id: "hd",
        text: `${R12}\nV3: 12 pb hd (12)`,
        meaning: "Doce puntos bajos tejidos solo en la hebra delantera. Es lo que en inglés se llama FLO.",
        key: "pb hd",
        alts: ["pb hebra delantera", "pb en hd", "hd pb", "pb flo", "sc flo", "sc in flo", "flo sc"],
        expect: { produced: 12 },
        blocks: "En el bloque «Punto», Hebra: Delantera.",
        insert: { kind: "inline", text: "pb hd" },
      },
      {
        id: "hebra-grupo",
        text: `${R12}\nV3: [pb ht, pb hd] x6 (12)`,
        meaning: "La hebra va con cada punto: un punto en la trasera y otro en la delantera, seis veces.",
        expect: { produced: 12 },
        insert: { kind: "inline", text: "[pb ht, pb hd] x6" },
      },
      {
        id: "hebra-uk",
        scope: "uk",
        text: `${R12}\nV3: 12 dc blo (12)`,
        meaning: "En UK, el punto bajo es «dc» y la hebra trasera se escribe «blo». Solo se lee si tu cuenta está en UK.",
        mode: "es-uk",
        expect: { produced: 12 },
      },
    ],
  },
  {
    id: "lanas",
    title: "Cambios de color o de lana",
    intro: "«@» y el identificador de la lana (A, B…). El cambio vale desde ese punto y la vuelta siguiente sigue con la lana con que terminó la anterior. Las lanas se definen en el panel de lanas.",
    examples: [
      {
        id: "cambio-vuelta",
        text: `${R12}\nV3: @B, 12 pb (12)\nV4: @A, 12 pb (12)`,
        meaning: "La V3 se teje en la lana B y la V4 vuelve a la A.",
        key: "@B",
        expect: { produced: 12 },
        blocks: "Bloque «Cambio de lana»: pasa a la lana B.",
        note: "En la tela, el cambio de color se hace en la última lazada del punto anterior; el editor colorea desde el punto siguiente (convención).",
        insert: { kind: "inline", text: "@B" },
      },
      {
        id: "cambio-punto",
        text: `${R12}\nV3: [@B, 2 pb, @A, 2 pb] x3 (12)`,
        meaning: "Color por punto: dentro del grupo, 2 puntos en B y 2 en A, tres veces.",
        expect: { produced: 12 },
        blocks: "Un bloque «Cambio de lana» antes de cada tramo, dentro del grupo.",
        insert: { kind: "inline", text: "[@B, 2 pb, @A, 2 pb] x3" },
      },
    ],
  },
  {
    id: "notas",
    title: "Notas, cierre y comentarios",
    examples: [
      {
        id: "nota",
        text: `${R1}\n> Coloca un marcador al inicio de la vuelta.\n${R2}`,
        meaning: "Una línea que empieza con «>» es una nota de la vuelta de arriba. Puedes poner varias líneas seguidas.",
        expect: { produced: 12, note: "Coloca un marcador al inicio de la vuelta." },
        insert: { kind: "line", text: "> Coloca un marcador al inicio de la vuelta." },
      },
      {
        id: "cierre",
        text: `${R12}\nCierre: rellenar y cerrar con una hebra larga.`,
        meaning: "Cierre o remate de la parte: texto libre, sin conteo. Si sigue en otra línea, se continúa con «>».",
        key: "Cierre:",
        alts: ["Terminación:", "Terminacion:", "Finish:"],
        expect: { produced: 12, finish: "rellenar y cerrar con una hebra larga." },
        note: "No existe un punto «remate» ni un encabezado «Remate:»: el remate se escribe como texto en «Cierre:».",
        insert: { kind: "line", text: "Cierre: rellenar y cerrar con una hebra larga." },
      },
      {
        id: "cierre-largo",
        text: `${R12}\nCierre: no rellenar; aplanar y coser abierta.\n> Deja una hebra larga para coser.`,
        meaning: "Después de «Cierre:», las líneas con «>» son más líneas del cierre, no notas de una vuelta.",
        expect: { produced: 12, finish: "no rellenar; aplanar y coser abierta.\nDeja una hebra larga para coser." },
        insert: { kind: "line", text: "Cierre: no rellenar; aplanar y coser abierta." },
      },
      {
        id: "comentario",
        text: `# Esto es un apunte mío\n${R1}`,
        meaning: "Una línea que empieza con «#» es un comentario: el editor la ignora y no se guarda. Aparece un aviso para recordártelo. Para guardar una nota, usa «>».",
        expect: { produced: 6, warnings: ["PARSE_COMMENT"] },
      },
    ],
  },
];

/** Errores frecuentes. El mensaje que se muestra sale del lector y del validador reales, no de esta lista. */
export const ERROR_EXAMPLES: ErrorExample[] = [
  { id: "sin-dos-puntos", title: "Falta el «:» después del número", bad: "V2 aum x6 (12)", code: "PARSE_LINE", how: "Escribe el número de la vuelta seguido de dos puntos.", fix: `${R1}\nV2: aum x6 (12)`, fixProduced: 12 },
  { id: "punto-desconocido", title: "Abreviatura que no se reconoce", bad: "V1: 6 pbb en AM (6)", code: "PARSE_UNKNOWN_STITCH", how: "Revisa la tabla de abreviaturas: el punto bajo es «pb».", fix: R1, fixProduced: 6 },
  { id: "sc-en-uk", title: "Abreviatura de EE. UU. con la cuenta en UK", bad: "V1: 6 sc en AM (6)", code: "PARSE_UNKNOWN_STITCH", mode: "es-uk", how: "En UK, «dc» es el punto bajo. Usa «dc» o «pb», o cambia la terminología en tu cuenta.", fix: "V1: 6 dc en AM (6)", fixProduced: 6 },
  { id: "htr-en-us", title: "Abreviatura de UK con la cuenta en EE. UU.", bad: "V1: 6 htr en AM (6)", code: "PARSE_UNKNOWN_STITCH", how: "Para el medio punto alto usa «mpa» o «hdc»; «htr» es de UK.", fix: "V1: 6 mpa en AM (6)", fixProduced: 6 },
  { id: "grupo-sin-veces", title: "Grupo sin cuántas veces se repite", bad: `${R12}\nV3: [pb, aum]`, code: "PARSE_GROUP_TIMES", how: "Agrega «x» y el número después del corchete que cierra.", fix: `${R12}\nV3: [pb, aum] x6 (18)`, fixProduced: 18 },
  { id: "corchete-abierto", title: "Corchete sin cerrar", bad: `${R12}\nV3: [pb, aum x6`, code: "PARSE_BRACKETS", how: "Cada «[» necesita su «]».", fix: `${R12}\nV3: [pb, aum] x6 (18)`, fixProduced: 18 },
  { id: "parentesis", title: "Paréntesis en lugar de corchetes", bad: `${R12}\nV3: (pb, aum) x6`, code: "PARSE_UNKNOWN_STITCH", how: "Los grupos van entre corchetes [ ]. Los paréntesis son solo para el conteo final.", fix: `${R12}\nV3: [pb, aum] x6 (18)`, fixProduced: 18 },
  { id: "asterisco", title: "Asteriscos para repetir", bad: `${R12}\nV3: *pb, aum* x6`, code: "PARSE_UNKNOWN_STITCH", how: "Usa corchetes: «[pb, aum] x6». El asterisco solo se lee como signo de veces: «[pb, aum] *6».", fix: `${R12}\nV3: [pb, aum] x6 (18)`, fixProduced: 18 },
  { id: "coma-doble", title: "Coma de más", bad: "V1: pb,, 5 pb en AM (6)", code: "PARSE_EMPTY_ITEM", how: "Quita la coma que sobra.", fix: R1, fixProduced: 6 },
  { id: "cantidad-cero", title: "Cantidad cero", bad: "V1: 0 pb en AM", code: "PARSE_COUNT", how: "La cantidad de un punto es 1 o más.", fix: R1, fixProduced: 6 },
  { id: "rango-atras", title: "Rango hacia atrás", bad: `${R12}\nV5-3: 12 pb (12)`, code: "PARSE_RANGE", how: "El primer número del rango es el menor.", fix: `${R12}\nV3-5: 12 pb (12)`, fixProduced: 12 },
  { id: "anidado-hondo", title: "Demasiados grupos uno dentro de otro", bad: `V1: [[[[[[pb] x2] x2] x2] x2] x2] x2`, code: "PARSE_NESTING", how: `Caben hasta ${LIMITS.maxNesting - 1} niveles. Junta repeticiones o divide la vuelta.`, fix: "V1: [[[[[pb] x2] x2] x2] x2] x2 (32)", fixProduced: 32 },
  { id: "remate", title: "Encabezado que no existe", bad: `${R1}\nRemate: coser`, code: "PARSE_HEADER", how: "El remate se escribe en «Cierre:».", fix: `${R1}\nCierre: coser`, fixProduced: 6 },
  { id: "ovalo", title: "Inicio en óvalo", bad: `Inicio: óvalo 10\n${R1}`, code: "PARSE_START", how: "Todavía no se lee. Puedes aproximarlo con «Inicio: AM» y la V1 con los mismos puntos, pero la base se dibujará redonda, no ovalada. Es un supuesto: revisa la forma al tejer la muestra.", fix: `Inicio: AM\n${R1}\n> Base ovalada aproximada con anillo mágico.`, fixProduced: 6 },
  { id: "construccion", title: "Construcción desconocida", bad: `Construcción: redonda\n${R1}`, code: "PARSE_CONSTRUCTION", how: "Usa espiral, cerrada o hileras.", fix: `Construcción: espiral\n${R1}`, fixProduced: 6 },
  { id: "cantidad-letras", title: "Cantidad de la parte con letras", bad: `Cantidad: dos\n${R1}`, code: "PARSE_COPIES", how: "Escribe el número: «Cantidad: 2».", fix: `Cantidad: 2\n${R1}`, fixProduced: 6 },
  { id: "nota-suelta", title: "Nota antes de la primera vuelta", bad: `> Usa un marcador\n${R1}`, code: "PARSE_NOTE", how: "Una nota con «>» va debajo de una vuelta o del cierre.", fix: `${R1}\n> Usa un marcador`, fixProduced: 6 },
  { id: "sin-vueltas", title: "Parte sin vueltas", bad: "Parte: Oreja", code: "PARSE_NO_ROUNDS", how: "Escribe al menos la V1.", fix: `Parte: Oreja\n${R1}`, fixProduced: 6 },
  { id: "varias-partes", title: "Más de una línea «Parte:» en el mismo texto", bad: `Parte: Oreja\n${R1}\nParte: Ala\n${R1}`, code: "PARSE_MULTIPLE_PARTS", how: "Cada parte tiene su propio texto: usa «Nueva parte» para agregar otra. Si las dejas juntas, se usa el nombre de la última.", fix: `Parte: Ala\n${R1}`, fixProduced: 6 },
  { id: "ss-en-us", title: "«ss» (UK) con la cuenta en EE. UU.", bad: `${R12}\nV3: 10 pb, 2 ss (12)`, code: "PARSE_UNKNOWN_STITCH", how: "El punto deslizado es «pd» (en US, «sl st»; «ss» es de UK).", fix: `${R12}\nV3: 10 pb, 2 pd (12)`, fixProduced: 12 },
  { id: "miss-en-us", title: "«miss» (UK) con la cuenta en EE. UU.", bad: `${R12}\nV3: 10 pb, 2 miss (10)`, code: "PARSE_UNKNOWN_STITCH", how: "Para saltar un punto usa «saltar» (en US, «sk»; «miss» es de UK).", fix: `${R12}\nV3: 10 pb, 2 saltar (10)`, fixProduced: 10 },
  { id: "slst-en-uk", title: "«sl st» (US) con la cuenta en UK", bad: `${R12}\nV3: 10 pb, 2 sl st (12)`, code: "PARSE_UNKNOWN_STITCH", mode: "es-uk", how: "En UK el punto deslizado es «ss»; también vale «pd».", fix: `${R12}\nV3: 10 pb, 2 pd (12)`, fixProduced: 12 },
  { id: "conteo-no-cuadra", title: "El conteo declarado no cuadra", bad: `${R1}\nV2: aum x6 (13)`, code: "ROUND_COUNT_MISMATCH", how: "Corrige el número entre paréntesis o las instrucciones.", fix: R12, fixProduced: 12 },
  { id: "puntos-no-cuadran", title: "No se trabaja sobre los puntos que dejó la vuelta anterior", bad: `${R1}\nV2: 10 pb (10)`, code: "ROUND_CONSUMPTION_MISMATCH", how: "La vuelta debe usar tantos puntos como dejó la anterior (6). Revisa si faltan o sobran puntos.", fix: `${R1}\nV2: 6 pb (6)`, fixProduced: 6 },
  { id: "numeracion", title: "Vueltas que saltan un número", bad: `${R1}\nV3: 6 pb (6)`, code: "ROUND_NUMBERING", how: "Numera 1, 2, 3… sin saltar.", fix: `${R1}\nV2: 6 pb (6)`, fixProduced: 6 },
  { id: "rango-cambia", title: "Rango que aumenta o disminuye", bad: `${R1}\nV2-3: aum x6 (12)`, code: "ROUND_RANGE_CHANGES", how: "Un rango debe mantener el conteo. Escribe cada vuelta por separado.", fix: `${R1}\n${R2}\nV3: aum x12 (24)`, fixProduced: 24 },
  { id: "lana-desconocida", title: "Lana que no existe", bad: `${R1}\nV2: @Z, aum x6 (12)`, code: "COLOR_UNKNOWN_YARN", how: "Usa una lana de la lista (A, B…) o agrégala en el panel de lanas.", fix: `${R1}\nV2: @B, aum x6 (12)`, fixProduced: 12 },
];

/**
 * «No se acepta, escríbelo así»: lo que una tejedora escribiría de forma natural y el editor no entiende (o entiende
 * distinto). Cada fila se prueba: lo que se escribe da de verdad un error o un aviso con ese código, y la corrección es válida.
 */
export const NOT_ACCEPTED: ErrorExample[] = [
  { id: "na-en-cada-punto", title: "«pb en cada punto»", bad: `${R1}\nV2: pb en cada punto (6)`, code: "PARSE_UNKNOWN_STITCH", how: "Escribe la cantidad: tantos puntos como tenga la vuelta anterior.", fix: `${R1}\nV2: 6 pb (6)`, fixProduced: 6 },
  { id: "na-juntos", title: "«2 pb juntos»", bad: `${R12}\nV3: 2 pb juntos x6`, code: "PARSE_UNKNOWN_STITCH", how: "Una disminución en punto bajo es «dism» (usa 2 puntos y deja 1).", fix: `${R12}\nV3: dism x6 (6)`, fixProduced: 6 },
  { id: "na-pb2tog", title: "«pb2tog»", bad: `${R12}\nV3: pb2tog x6`, code: "PARSE_UNKNOWN_STITCH", how: "Usa «dism». En terminología US también se lee «sc2tog».", fix: `${R12}\nV3: dism x6 (6)`, fixProduced: 6 },
  { id: "na-parentesis", title: "Paréntesis para repetir: «(pb, aum) x 6»", bad: `${R12}\nV3: (pb, aum) x 6`, code: "PARSE_UNKNOWN_STITCH", how: "Los grupos van entre corchetes. Los paréntesis son solo para el conteo final.", fix: `${R12}\nV3: [pb, aum] x6 (18)`, fixProduced: 18 },
  { id: "na-asteriscos", title: "«*pb, aum* repetir 6 veces»", bad: `${R12}\nV3: *pb, aum* repetir 6 veces`, code: "PARSE_UNKNOWN_STITCH", how: "Encierra lo que se repite entre corchetes y escribe «x6» o «6 veces» después.", fix: `${R12}\nV3: [pb, aum] 6 veces (18)`, fixProduced: 18 },
  { id: "na-cad-girar", title: "«cad 1 y girar»", bad: `Inicio: cad 7\nConstrucción: hileras\nH1: 6 pb (6)\nH2: cad 1 y girar, 6 pb (6)`, code: "PARSE_UNKNOWN_STITCH", how: "La cadeneta para girar no se escribe como punto ni se cuenta. Anótala en una nota con «>».", fix: `Inicio: cad 7\nConstrucción: hileras\nH1: 6 pb (6)\nH2: 6 pb (6)\n> Cad 1 y girar.`, fixProduced: 6 },
  { id: "na-pd-unir", title: "«pd para unir»", bad: `Inicio: cad 6\nConstrucción: cerrada\nV1: 6 pb (6)\nV2: 6 pb, pd (6)`, code: "ROUND_COUNT_MISMATCH", how: "El pd de unión no se escribe como punto: no cuenta. Anótalo en una nota con «>».", fix: `Inicio: cad 6\nConstrucción: cerrada\nV1: 6 pb (6)\nV2: 6 pb (6)\n> Une con un pd en el primer punto.`, fixProduced: 6 },
  { id: "na-hebra-larga", title: "«pb en la hebra trasera»", bad: `${R12}\nV3: 12 pb en la hebra trasera (12)`, code: "PARSE_UNKNOWN_STITCH", how: "Escribe la hebra pegada al punto: «pb ht» o «pb hebra trasera».", fix: `${R12}\nV3: 12 pb ht (12)`, fixProduced: 12 },
  { id: "na-pegado-6pb", title: "«6pb» pegado", bad: "V1: 6pb en AM (6)", code: "PARSE_UNKNOWN_STITCH", how: "Separa la cantidad del punto con un espacio.", fix: R1, fixProduced: 6 },
  { id: "na-pegado-pb2", title: "«pb2» pegado", bad: `${R1}\nV2: pb2, aum x2 (6)`, code: "PARSE_UNKNOWN_STITCH", how: "Separa con un espacio: «pb 2» o «2 pb».", fix: `${R1}\nV2: 2 pb, aum x4 (10)`, fixProduced: 10 },
  { id: "na-conteo-pb", title: "«(12 pb)» como conteo", bad: `${R1}\nV2: aum x6 (12 pb)`, code: "PARSE_UNKNOWN_STITCH", how: "El conteo final es un número, con «pts» o «puntos» si quieres: «(12)» o «(12 puntos)».", fix: `${R1}\nV2: aum x6 (12 puntos)`, fixProduced: 12 },
  { id: "na-mismo-punto", title: "«3 pb en el mismo punto»", bad: `${R1}\nV2: 3 pb en el mismo punto`, code: "PARSE_UNKNOWN_STITCH", how: "Tres puntos bajos en un punto es «aum3». Con «aum3 x6» son 6 aumentos triples.", fix: `${R1}\nV2: aum3 x6 (18)`, fixProduced: 18 },
  { id: "na-aum-doble", title: "«aum doble»", bad: `${R1}\nV2: aum doble x6`, code: "PARSE_UNKNOWN_STITCH", how: "Un aumento ya son 2 puntos en el mismo punto. Para 3, «aum3».", fix: `${R1}\nV2: aum x6 (12)`, fixProduced: 12 },
  { id: "na-pa-dism", title: "«pa dism» o «2 pa juntos»", bad: `${R12}\nV3: [pa dism] x4`, code: "PARSE_UNKNOWN_STITCH", how: "En esta versión «dism» y «aum» existen solo en punto bajo. Escríbela con «dism» y anota en una nota que es en punto alto.", fix: `${R12}\nV3: [pb, dism] x4 (8)\n> La disminución va en punto alto (2 pa juntos).`, fixProduced: 8 },
  { id: "na-ovalo", title: "«Inicio: óvalo 6»", bad: `Inicio: óvalo 6\n${R1}`, code: "PARSE_START", how: "Todavía no se lee. Puedes aproximarlo con «Inicio: AM» y la V1 con los mismos puntos, pero la base se dibujará redonda. Es un supuesto: revisa la forma al tejer la muestra.", fix: `Inicio: AM\n${R1}\n> Base ovalada aproximada con anillo mágico.`, fixProduced: 6 },
  { id: "na-arco", title: "Arco de cadeneta: «arco de 3 cad»", bad: `${R12}\nV3: 9 pb, arco de 3 cad`, code: "PARSE_UNKNOWN_STITCH", how: "No hay arcos. Escribe los puntos que se saltan («3 saltar») y las cadenetas («3 cad»): cada cadeneta cuenta como un punto de la vuelta siguiente. Anota el arco en una nota.", fix: `${R12}\nV3: 9 pb, 3 saltar, 3 cad (12)\n> Las 3 cad forman un arco.`, fixProduced: 12 },
];

// ---------------------------------------------------------------- límites

export interface LimitRow {
  label: string;
  value: number;
  /** `hard`: el editor no lo acepta. `recommended`: solo advierte, el patrón se guarda igual. */
  kind: "hard" | "recommended";
}

export const LIMIT_ROWS: readonly LimitRow[] = [
  { label: "Puntos que deja una vuelta", value: RECOMMENDED_WRITTEN_LIMITS.stitchesPerRound, kind: "recommended" },
  { label: "Vueltas por parte (un rango cuenta cada vuelta)", value: RECOMMENDED_WRITTEN_LIMITS.roundsPerPart, kind: "recommended" },
  { label: "Veces que se teje una parte", value: RECOMMENDED_WRITTEN_LIMITS.copiesPerPart, kind: "recommended" },
  { label: "Partes en el patrón", value: RECOMMENDED_WRITTEN_LIMITS.parts, kind: "recommended" },
  { label: "Puntos en toda la escena", value: RECOMMENDED_WRITTEN_LIMITS.sceneStitches, kind: "recommended" },
  { label: "Vueltas por parte", value: LIMITS.maxRounds, kind: "hard" },
  { label: "Veces que se repite un grupo", value: LIMITS.maxGroupTimes, kind: "hard" },
  { label: "Grupos uno dentro de otro", value: LIMITS.maxNesting - 1, kind: "hard" },
  { label: "Elementos en una vuelta (puntos, cambios de lana y grupos)", value: LIMITS.maxRoundItems, kind: "hard" },
  { label: "Puntos que trabaja una vuelta", value: LIMITS.maxRoundStitches, kind: "hard" },
  { label: "Veces que se teje una parte (Cantidad)", value: LIMITS.maxCopies, kind: "hard" },
  { label: "Partes en el patrón", value: LIMITS.maxParts, kind: "hard" },
  { label: "Lanas en el patrón", value: LIMITS.maxYarns, kind: "hard" },
  { label: "Caracteres por línea", value: PARSE_LIMITS.maxLineLength, kind: "hard" },
  { label: "Caracteres por parte", value: PARSE_LIMITS.maxTextLength, kind: "hard" },
];

// ---------------------------------------------------------- terminología

export interface StitchRow {
  code: StitchCode;
  name: string;
  consumes: number;
  produces: number;
  es: readonly string[];
  us: readonly string[];
  uk: readonly string[];
}

/** Tabla de puntos y abreviaturas, directamente de `STITCHES` (el lector). */
export function stitchRows(): StitchRow[] {
  return Object.values(STITCHES).map((s) => ({ code: s.code, name: s.nameEs, consumes: s.consumes, produces: s.produces, es: s.aliases.es, us: s.aliases.us, uk: s.aliases.uk }));
}

export interface LoopRow {
  loop: "back" | "front";
  name: string;
  es: readonly string[];
  us: readonly string[];
  uk: readonly string[];
}

export function loopRows(): LoopRow[] {
  return [
    { loop: "back", name: "Hebra trasera", es: LOOPS.back.aliases.es, us: LOOPS.back.aliases.us, uk: LOOPS.back.aliases.uk },
    { loop: "front", name: "Hebra delantera", es: LOOPS.front.aliases.es, us: LOOPS.front.aliases.us, uk: LOOPS.front.aliases.uk },
  ];
}

// -------------------------------------------------------------- análisis

const HELP_YARN = (id: string, hex: string) => ({ id, weight: 4 as const, composition: [{ fiber: "algodon", percent: 100 }], color: { hex } });
const HELP_YARNS = [HELP_YARN("A", "#E9DDBE"), HELP_YARN("B", "#BA222C")];

export interface Analysis {
  /** El texto se lee. */
  ok: boolean;
  part?: Part;
  /** Errores y avisos de lectura (`PARSE_*`). */
  parseIssues: Issue[];
  parseWarnings: Issue[];
  /** Problemas del validador (solo si se leyó). */
  issues: Issue[];
  /** Puntos que deja la última vuelta, si se leyó. */
  produced: number | null;
  rounds: number;
}

function pattern(part: Part): WrittenPattern {
  return newWrittenPattern({ id: "ayuda", title: "Ayuda", yarns: HELP_YARNS, parts: [part] });
}

/** Lee y valida un texto de ejemplo con el lector y el validador reales. Nunca lanza. */
export function analyze(text: string, mode: ReadingMode = "es-us"): Analysis {
  const r = parsePart(text, { id: "p1", name: "Parte", mode });
  if (!r.ok) return { ok: false, parseIssues: r.issues, parseWarnings: r.warnings ?? [], issues: [], produced: null, rounds: 0 };
  const part = r.value;
  const v = validatePattern(pattern(part));
  let produced: number | null = null;
  let startYarn = part.startYarn;
  let rounds = 0;
  for (const round of part.rounds) {
    const c = countRound(round, startYarn);
    produced = c.produced;
    startYarn = c.endYarn;
    rounds += (round.through ?? round.number) - round.number + 1;
  }
  return { ok: true, part, parseIssues: [], parseWarnings: r.warnings ?? [], issues: v.issues, produced, rounds };
}

/** Lee un trozo de línea como si fuera una vuelta (para los ejemplos «inline»). */
export function analyzeInline(fragment: string, mode: ReadingMode = "es-us"): { ok: boolean; produced: number | null } {
  const r = parseRound(`V1: ${fragment}`, 1, mode);
  return r.ok ? { ok: true, produced: countRound(r.value, "A").produced } : { ok: false, produced: null };
}

/** Todos los textos que la ayuda promete que se leen: el texto y cada forma alternativa. */
export function variantsOf(ex: SyntaxExample): string[] {
  if (!ex.key || !ex.alts) return [ex.text];
  const key = ex.key;
  return [ex.text, ...ex.alts.map((alt) => ex.text.replace(key, alt))];
}

/** Mensaje del lector o del validador para un texto con error. `null` si no hay ninguno con ese código. */
export function errorMessageOf(ex: ErrorExample): string | null {
  const a = analyze(ex.bad, ex.mode ?? "es-us");
  const all = [...a.parseIssues, ...a.parseWarnings, ...a.issues];
  return all.find((i) => i.code === ex.code)?.message ?? null;
}

// --------------------------------------------------------------- búsqueda

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** ¿La consulta aparece en el texto? Sin tildes ni mayúsculas; todas las palabras deben aparecer. */
export function matchesQuery(haystack: string, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const h = fold(haystack);
  return words.every((w) => h.includes(w));
}

export function exampleHaystack(ex: SyntaxExample): string {
  return [ex.text, ex.meaning, ex.blocks ?? "", ex.note ?? "", ...(ex.alts ?? [])].join(" ");
}

export function errorHaystack(ex: ErrorExample): string {
  return [ex.title, ex.bad, ex.how, ex.code, errorMessageOf(ex) ?? ""].join(" ");
}

// --------------------------------------------------------------- insertar

const ROUND_NUMBER_RE = /^\s*(?:vuelta|vta|v|rnd|round|row|r|hilera|h|fila|f)\s*(?:\.\s*)?(-?\d+)(?:\s*(?:-|–|—|a|to)\s*(?:(?:vuelta|vta|v|rnd|r|hilera|h|fila|f)\s*)?(-?\d+))?\s*:/i;

/** Número de la vuelta que sigue a la última del texto (1 si no hay ninguna). */
export function nextRoundNumber(text: string): number {
  let last = 0;
  for (const line of text.split(/\r?\n/)) {
    if (line.length > PARSE_LIMITS.maxLineLength) continue;
    const m = ROUND_NUMBER_RE.exec(line);
    if (!m) continue;
    const n = Number(m[2] ?? m[1]);
    if (Number.isSafeInteger(n) && n > last) last = n;
  }
  return last + 1;
}

/** Cambia el número de la vuelta de una línea (y el final de su rango, conservando su ancho). Otras líneas, intactas. */
export function renumberRound(line: string, next: number): string {
  const m = ROUND_NUMBER_RE.exec(line);
  if (!m) return line;
  const from = Number(m[1]);
  const to = m[2] !== undefined ? Number(m[2]) : undefined;
  const prefix = /^\s*[A-Za-zÁ-ú]+\s*(?:\.\s*)?/.exec(line)?.[0] ?? "V";
  const range = to !== undefined && to > from ? `-${next + (to - from)}` : "";
  return `${prefix}${next}${range}:${line.slice(m[0].length)}`;
}

interface Span {
  start: number;
  end: number;
  /** Para un grupo: dónde está su «]». */
  close?: number;
}

/** Elementos de un cuerpo de vuelta (puntos, cambios de lana y grupos, en todos los niveles), con su posición en `text`. */
function elementSpans(text: string, from: number, to: number): Span[] {
  const spans: Span[] = [];
  const levels: Array<{ start: number; close?: number }> = [{ start: from }];
  const flush = (lv: { start: number; close?: number }, end: number) => {
    let x = lv.start;
    let y = end;
    while (x < y && /\s/.test(text[x] as string)) x++;
    while (y > x && /\s/.test(text[y - 1] as string)) y--;
    if (x < y) spans.push(lv.close !== undefined ? { start: x, end: y, close: lv.close } : { start: x, end: y });
  };
  for (let i = from; i < to; i++) {
    const ch = text[i];
    if (ch === "[") levels.push({ start: i + 1 });
    else if (ch === "]" && levels.length > 1) {
      flush(levels.pop() as { start: number }, i);
      (levels[levels.length - 1] as { close?: number }).close = i;
    } else if (ch === ",") {
      flush(levels[levels.length - 1] as { start: number }, i);
      levels[levels.length - 1] = { start: i + 1 };
    }
  }
  while (levels.length > 0) flush(levels.pop() as { start: number }, to);
  return spans;
}

/**
 * Lleva una posición del cuerpo de una vuelta a un límite de elemento: nunca dentro de una palabra, de un número ni de
 * un grupo. `dir` dice hacia dónde se corre si cae dentro de un elemento (`end` por omisión; `start` al principio de una
 * selección). Entre dos elementos, o justo dentro de un corchete, se queda donde está.
 */
function snapToBoundary(spans: Span[], c: number, dir: "start" | "end"): number {
  let inner: Span | null = null;
  for (const sp of spans) {
    if (sp.start < c && c < sp.end && (inner === null || sp.end - sp.start < inner.end - inner.start)) inner = sp;
  }
  if (!inner) return c;
  if (inner.close !== undefined && c <= inner.close) return c; // dentro de los corchetes pero entre elementos
  return dir === "start" ? inner.start : inner.end;
}

const COUNT_TAIL_RE = /\s*\(\s*\d+\s*(?:(?:pts?|puntos|sts?|stitches)\s*)?\)\s*$/i;

/** Inicio de la línea que contiene `at` y su fin (sin el salto). */
function lineBounds(text: string, at: number): { start: number; eol: number } {
  const start = text.lastIndexOf("\n", at - 1) + 1;
  const e = text.indexOf("\n", at);
  return { start, eol: e < 0 ? text.length : e };
}

/** Líneas de vuelta del texto: `[inicio de línea, fin de línea, fin del encabezado «Vn:»]`. */
function roundLines(text: string): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  let pos = 0;
  for (const line of text.split("\n")) {
    if (line.length <= PARSE_LIMITS.maxLineLength) {
      const m = ROUND_NUMBER_RE.exec(line);
      if (m) out.push([pos, pos + line.length, pos + m[0].length]);
    }
    pos += line.length + 1;
  }
  return out;
}

function insertInline(text: string, a: number, b: number, ins: Insertion): { text: string; caret: number } {
  const rounds = roundLines(text);
  if (rounds.length === 0) {
    // Sin ninguna vuelta: el trozo abre la V1 en una línea nueva.
    const lead = text === "" || text.endsWith("\n") ? "" : "\n";
    const piece = `${lead}V1: ${ins.text}`;
    return { text: text + piece, caret: text.length + piece.length };
  }
  const here = lineBounds(text, a);
  let target = rounds.find((r) => r[0] === here.start);
  let atCaret = a;
  let atEnd = b;
  if (!target || a < target[2]) {
    // Cursor en un encabezado, en una nota, en una línea vacía o antes del «Vn:»: el final de esa vuelta, o el de la
    // vuelta de abajo (o la de arriba, si no hay).
    target = target ?? rounds.find((r) => r[0] > here.start) ?? [...rounds].reverse().find((r) => r[0] < here.start) ?? rounds[0];
    atCaret = atEnd = Number.MAX_SAFE_INTEGER;
  }
  const [lineStart, eol, headerEnd] = target as [number, number, number];
  const lineText = text.slice(lineStart, eol);
  const countAt = COUNT_TAIL_RE.exec(lineText.slice(headerEnd - lineStart));
  const bodyEnd = countAt ? headerEnd + countAt.index : eol;
  const isCount = /^\(\d+\)$/.test(ins.text);
  let bodyStart = headerEnd;
  while (bodyStart < bodyEnd && /\s/.test(text[bodyStart] as string)) bodyStart++;

  if (isCount) {
    // El conteo final es uno solo: reemplaza al que ya está, al final de la línea.
    const trimmedEnd = countAt ? headerEnd + countAt.index : eol;
    const before = text.slice(0, trimmedEnd).replace(/[ \t]+$/, "");
    const piece = `${before.endsWith(":") ? "" : " "}${ins.text}`;
    return { text: before + piece + text.slice(eol), caret: before.length + piece.length };
  }

  const clamp = (x: number) => Math.max(bodyStart, Math.min(x, bodyEnd));
  const spans = elementSpans(text, bodyStart, bodyEnd);
  let s = snapToBoundary(spans, clamp(atCaret), atEnd === atCaret ? "end" : "start");
  let e = atEnd === atCaret ? s : snapToBoundary(spans, clamp(atEnd), "end");
  if (e < s) e = s;
  if (e > s) {
    // Una selección que empieza y termina en niveles distintos de corchetes no se reemplaza: se inserta al final de donde empieza.
    let depth = 0;
    let balanced = true;
    for (const ch of text.slice(s, e)) {
      if (ch === "[") depth++;
      else if (ch === "]" && --depth < 0) balanced = false;
    }
    if (depth !== 0) balanced = false;
    if (!balanced) s = e = snapToBoundary(spans, clamp(atCaret), "end");
  }
  // Vecinos: el primer carácter que no es espacio a cada lado, dentro del cuerpo.
  let l = s;
  while (l > bodyStart && /\s/.test(text[l - 1] as string)) l--;
  const leftCh = l > bodyStart ? (text[l - 1] as string) : "";
  let r = e;
  while (r < bodyEnd && /\s/.test(text[r] as string)) r++;
  const rightCh = r < bodyEnd ? (text[r] as string) : "";

  let lead = "";
  if (leftCh === "") lead = s === headerEnd ? " " : "";
  else if (leftCh === "[") lead = "";
  else if (leftCh === ",") lead = /\s$/.test(text.slice(0, s)) ? "" : " ";
  else {
    lead = ", ";
    s = l; // sin espacios sobrantes antes de la coma
  }
  let trail = "";
  if (rightCh === "" ) {
    trail = r >= bodyEnd && bodyEnd < eol && !/^\s/.test(text.slice(e)) ? " " : "";
  } else if (rightCh === "," || rightCh === "]") trail = "";
  else {
    trail = ", ";
    e = r; // sin espacios sobrantes tras la coma
  }
  const piece = lead + ins.text;
  return { text: text.slice(0, s) + piece + trail + text.slice(e), caret: s + piece.length };
}

/**
 * Nuevo texto al insertar `ins` en la posición del cursor. `inline` va dentro del cuerpo de una vuelta, siempre en un
 * límite de elemento (nunca partiendo una palabra, un número o el conteo final) y con la coma o el espacio que
 * hagan falta; si el cursor está en un encabezado, una nota o antes del «Vn:», va en la vuelta de abajo (o la de
 * arriba si no hay). `line` va en su propia línea, debajo de la vuelta del cursor (con sus notas) o en la línea si está
 * vacía, con el número de vuelta que sigue. Devuelve el texto y dónde queda el cursor.
 */
export function insertIntoText(text: string, start: number, end: number, ins: Insertion): { text: string; caret: number } {
  const a = Math.max(0, Math.min(start, text.length));
  let b = Math.max(a, Math.min(end, text.length));
  if (ins.kind === "inline") {
    if (b > a && text.slice(a, b).includes("\n")) b = a; // una selección de varias líneas no se reemplaza
    return insertInline(text, a, b, ins);
  }
  const eolAt = text.indexOf("\n", b);
  const eol0 = eolAt < 0 ? text.length : eolAt;
  const lineStart = text.lastIndexOf("\n", a - 1) + 1;
  const current = text.slice(lineStart, eol0);
  let eol = eol0;
  if (ROUND_NUMBER_RE.test(ins.text) && current.trim() !== "") {
    // Una vuelta nueva va después de la vuelta del cursor y de las notas que ya tiene.
    const rounds = roundLines(text);
    const owner = [...rounds].reverse().find((rd) => rd[0] <= lineStart);
    if (owner) {
      eol = Math.max(eol0, owner[1]);
      for (;;) {
        const nextStart = eol + 1;
        if (nextStart > text.length) break;
        const nl = text.indexOf("\n", nextStart);
        const lineEnd = nl < 0 ? text.length : nl;
        if (!/^\s*>/.test(text.slice(nextStart, lineEnd))) break;
        eol = lineEnd;
      }
    }
  }
  // La vuelta sigue a la última que está arriba del cursor; si hay más abajo, el validador avisará de la numeración.
  const body = renumberRound(ins.text, nextRoundNumber(text.slice(0, eol)));
  if (current.trim() === "") {
    return { text: text.slice(0, lineStart) + body + text.slice(eol), caret: lineStart + body.length };
  }
  const piece = `\n${body}`;
  return { text: text.slice(0, eol) + piece + text.slice(eol), caret: eol + piece.length };
}
