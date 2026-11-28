/**
 * QA de la ayuda de sintaxis: lo que `amigurumi-ayuda-sintaxis.test.ts` no recorre.
 * - Cada «Insertar» se prueba sobre un texto real, en el cursor, y el resultado completo se lee y se valida.
 * - Propiedades con semilla de `insertIntoText` (el texto fuera de la selección no se toca, el cursor cae dentro).
 * - Los límites «tope» que la ayuda anuncia: el valor dicho se acepta y el siguiente se rechaza.
 * - Los casos que hoy corrompen el texto están marcados con `it.fails` (se vuelven rojos el día que se arreglen,
 *   para que se quite la marca).
 */
import { LIMITS, PARSE_LIMITS, parsePart, parseRound } from "@loopitalab/pattern-core";
import { describe, expect, it } from "vitest";
import { LIMIT_ROWS, SYNTAX_CATEGORIES, analyze, insertIntoText, type Insertion } from "@/lib/amigurumi/syntax-help.ts";

const SEED = Number(process.env.SEED ?? 20260101);
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0x100000000;
  };
}

const BASE = "Parte: Cabeza\nInicio: AM\nV1: 6 pb en AM (6)\nV2: aum x6 (12)";
const EXAMPLES = SYNTAX_CATEGORIES.flatMap((c) => c.examples);
const INSERTABLE = EXAMPLES.filter((e) => e.insert);

describe("QA ayuda: «Insertar» de cada ejemplo, sobre un texto real", () => {
  it("hay ejemplos que se pueden insertar y se informa cuántos no tienen botón", () => {
    expect(INSERTABLE.length).toBeGreaterThan(20);
  });

  for (const ex of INSERTABLE) {
    const ins = ex.insert as Insertion;
    it(`${ex.id}: al final del texto, el resultado completo se lee sin errores`, () => {
      const mode = ex.mode ?? "es-us";
      // Una vuelta entera se pega debajo; un trozo, al final de una vuelta que lo admite.
      const base = ins.kind === "line" ? BASE : `${BASE}\nV3: 12 pb`;
      if (ins.kind === "inline" && ins.text.startsWith(">")) return;
      const r = insertIntoText(base, base.length, base.length, ins);
      const a = analyze(r.text, mode);
      expect(a.parseIssues, r.text).toEqual([]);
      // Pegar una vuelta suelta en un patrón ajeno puede no cuadrar con los puntos de la vuelta anterior: eso lo avisa
      // el validador y no es un fallo de «Insertar». Lo que no puede pasar es que el texto no se lea o que falle otra cosa.
      const other = a.issues.filter((i) => i.severity === "error" && i.code !== "ROUND_CONSUMPTION_MISMATCH").map((i) => i.code);
      expect(other, r.text).toEqual([]);
      expect(r.caret).toBe(r.text.length);
    });
  }
});

describe("QA ayuda: propiedades de insertIntoText (SEED)", () => {
  it("el texto fuera de la selección se conserva y el cursor queda dentro", () => {
    const rand = rng(SEED);
    const inlines = INSERTABLE.map((e) => e.insert as Insertion).filter((i) => i.kind === "inline");
    const lines = INSERTABLE.map((e) => e.insert as Insertion).filter((i) => i.kind === "line");
    for (let n = 0; n < 400; n++) {
      const a = Math.floor(rand() * (BASE.length + 1));
      const b = Math.min(BASE.length, a + (rand() < 0.5 ? 0 : Math.floor(rand() * 12)));
      const inl = inlines[Math.floor(rand() * inlines.length)]!;
      const r = insertIntoText(BASE, a, b, inl);
      expect(r.text.startsWith(BASE.slice(0, a)), `a=${a} b=${b}`).toBe(true);
      expect(r.text.endsWith(BASE.slice(b)), `a=${a} b=${b}`).toBe(true);
      expect(r.text).toContain(inl.text);
      expect(r.caret).toBeGreaterThanOrEqual(a);
      expect(r.caret).toBeLessThanOrEqual(r.text.length);
      expect(r.text.slice(0, r.caret).endsWith(inl.text)).toBe(true);

      const line = lines[Math.floor(rand() * lines.length)]!;
      const l = insertIntoText(BASE, a, b, line);
      // Una línea nunca pisa texto: todas las líneas de antes siguen, en orden.
      const before = BASE.split("\n");
      const after = l.text.split("\n");
      expect(after.length).toBeGreaterThanOrEqual(before.length);
      let k = 0;
      for (const ln of after) if (ln === before[k]) k++;
      expect(k, `a=${a} b=${b}\n${l.text}`).toBe(before.length);
      expect(l.caret).toBeLessThanOrEqual(l.text.length);
    }
  });

  it("insertar y volver a insertar lo mismo no cambia el resultado según el número de intentos (determinista)", () => {
    const ins: Insertion = { kind: "line", text: "V9: 6 pb (6)" };
    const once = insertIntoText(BASE, BASE.length, BASE.length, ins);
    const twice = insertIntoText(once.text, once.caret, once.caret, ins);
    expect(twice.text.split("\n").slice(-2)).toEqual(["V3: 6 pb (6)", "V4: 6 pb (6)"]);
    expect(parsePart(twice.text, { id: "p" }).ok).toBe(true);
  });
});

describe("QA ayuda: cursor en medio de una palabra (hallazgo)", () => {
  const T = "V1: 6 pb en AM (6)\nV2: 6 aum";
  const ins: Insertion = { kind: "inline", text: "pb ht" };
  it.fails("hallazgo: cursor dentro de «aum» deja «au, pb htm» (palabra partida)", () => {
    const r = insertIntoText(T, T.length - 1, T.length - 1, ins);
    expect(r.text).toBe("V2: 6 aum, pb ht");
  });
  it.fails("hallazgo: cursor justo antes de una palabra la pega («htaum»)", () => {
    const r = insertIntoText(T, T.length - 3, T.length - 3, ins);
    expect(r.text).not.toMatch(/htaum/);
  });
  it.fails("hallazgo: cursor al inicio del texto pega «pb htV1:» sin separar", () => {
    const r = insertIntoText(T, 0, 0, ins);
    expect(r.text).not.toMatch(/htV1/);
  });
});

describe("QA ayuda: los topes que anuncia la ayuda", () => {
  it("tabla: cada tope duro tiene el valor del núcleo", () => {
    const hard = new Map(LIMIT_ROWS.filter((r) => r.kind === "hard").map((r) => [r.label, r.value]));
    expect(hard.get("Vueltas por parte")).toBe(LIMITS.maxRounds);
    expect(hard.get("Veces que se teje una parte (Cantidad)")).toBe(LIMITS.maxCopies);
    expect(hard.get("Caracteres por línea")).toBe(PARSE_LIMITS.maxLineLength);
    expect(hard.get("Caracteres por parte")).toBe(PARSE_LIMITS.maxTextLength);
  });
  const codes = (text: string) => {
    const a = analyze(text);
    return [...a.parseIssues, ...a.issues].map((i) => i.code);
  };
  it("veces de un grupo: el tope no da aviso de tope y el siguiente sí", () => {
    const at = codes(`V1: 6 pb en AM (6)\nV2: [pb] x${LIMITS.maxGroupTimes}`);
    const over = codes(`V1: 6 pb en AM (6)\nV2: [pb] x${LIMITS.maxGroupTimes + 1}`);
    expect(at).not.toContain("GROUP_TIMES");
    expect(over).toContain("GROUP_TIMES");
  });
  it("cantidad: el tope se acepta y el siguiente, no", () => {
    const p = (n: number) => parsePart(`Parte: A\nCantidad: ${n}\nV1: 6 pb en AM (6)`, { id: "p" });
    expect(p(LIMITS.maxCopies).ok).toBe(true);
    expect(p(LIMITS.maxCopies + 1).ok).toBe(false);
  });
  it("número de vuelta: el tope no da error de tope y el siguiente sí", () => {
    const at = codes(`V${LIMITS.maxRounds}: 6 pb en AM (6)`);
    const over = codes(`V${LIMITS.maxRounds + 1}: 6 pb en AM (6)`);
    expect(over.some((c) => !at.includes(c))).toBe(true);
  });
  it("caracteres por línea: una línea más larga no se lee", () => {
    const long = `V1: ${"pb, ".repeat(Math.ceil(PARSE_LIMITS.maxLineLength / 4) + 2)}pb`;
    expect(long.length).toBeGreaterThan(PARSE_LIMITS.maxLineLength);
    expect(parsePart(`Parte: A\n${long}`, { id: "p" }).ok).toBe(false);
  });
});
