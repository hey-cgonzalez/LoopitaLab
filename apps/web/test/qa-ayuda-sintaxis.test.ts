/**
 * QA de la ayuda de sintaxis: lo que `amigurumi-ayuda-sintaxis.test.ts` no recorre.
 * - Cada «Insertar» se prueba sobre un texto real, en el cursor, y el resultado completo se lee y se valida.
 * - Propiedades con semilla de `insertIntoText` (el texto fuera de la selección no se toca, el cursor cae dentro).
 * - Los límites «tope» que la ayuda anuncia: el valor dicho se acepta y el siguiente se rechaza.
 */
import { LIMITS, PARSE_LIMITS, parsePart, parseRound, type Item } from "@loopitalab/pattern-core";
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

function isSubsequence(small: string[], big: string[]): boolean {
  let k = 0;
  for (const x of big) if (x === small[k]) k++;
  return k === small.length;
}
function containsRun(big: string[], run: string[]): boolean {
  for (let i = 0; i + run.length <= big.length; i++) if (run.every((x, j) => big[i + j] === x)) return true;
  return false;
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
      expect(r.text).toContain(inl.text);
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

  /** Puntos y grupos de una vuelta como lista plana de marcas, para comparar sin depender del formato. */
  const flat = (items: Item[]): string[] =>
    items.flatMap((it) => (it.type === "color" ? [`@${it.yarn}`] : it.type === "group" ? ["[", ...flat(it.items), `]x${it.times}`] : [`${it.stitch}${it.count}${it.loop ?? ""}`]));

  it("para cualquier posición del cursor, el trozo entra como elementos completos y el resto de la vuelta conserva los suyos", () => {
    const TEXT = "Parte: Cabeza\nInicio: AM\nV1: 6 pb en AM (6)\nV2: [aum, pb 2] x3, @B, 3 pb ht (12)\n> una nota\nV3: [[pb, aum] x2, pb] x2 (14)\nCierre: rellenar";
    const rand = rng(SEED);
    const pieces = INSERTABLE.map((e) => e.insert as Insertion).filter((i) => i.kind === "inline" && !/^\(\d+\)$/.test(i.text));
    let checked = 0;
    const cases: Array<[number, number, Insertion]> = [];
    for (let c = 0; c <= TEXT.length; c++) cases.push([c, c, pieces[Math.floor(rand() * pieces.length)]!]);
    for (let n = 0; n < 300; n++) {
      const a = Math.floor(rand() * (TEXT.length + 1));
      cases.push([a, Math.min(TEXT.length, a + Math.floor(rand() * 10)), pieces[Math.floor(rand() * pieces.length)]!]);
    }
    for (const [a, b, ins] of cases) {
      const r = insertIntoText(TEXT, a, b, ins);
      const where = `a=${a} b=${b} ins=${ins.text}\n${r.text}`;
      // El texto completo se sigue leyendo.
      expect(parsePart(r.text, { id: "p" }).ok, where).toBe(true);
      // Exactamente una vuelta cambió, y las demás líneas son las mismas.
      const before = TEXT.split("\n");
      const after = r.text.split("\n");
      expect(after.length, where).toBe(before.length);
      const changed = after.map((l, i) => i).filter((i) => after[i] !== before[i]);
      expect(changed.length, where).toBe(1);
      const i = changed[0]!;
      const oldRound = parseRound(before[i]!);
      const newRound = parseRound(after[i]!);
      expect(oldRound.ok && newRound.ok, where).toBe(true);
      if (!oldRound.ok || !newRound.ok) continue;
      const piece = parseRound(`V1: ${ins.text}`);
      expect(piece.ok).toBe(true);
      if (!piece.ok) continue;
      const o = flat(oldRound.value.items);
      const p = flat(piece.value.items);
      const n = flat(newRound.value.items);
      // Los elementos de antes siguen en orden; los nuevos son exactamente los del trozo, seguidos y completos.
      expect(containsRun(n, p), where).toBe(true);
      if (a === b) {
        // Sin selección no se pierde nada: los de antes siguen en orden y los de más son los del trozo.
        expect(n.length, where).toBe(o.length + p.length);
        expect(isSubsequence(o, n), where).toBe(true);
      } else {
        // Con una selección se reemplazan elementos completos: nunca se parten.
        expect(n.length, where).toBeLessThanOrEqual(o.length + p.length);
      }
      // El conteo final de la vuelta no se toca.
      expect(newRound.value.expected, where).toBe(oldRound.value.expected);
      checked++;
    }
    expect(checked).toBe(cases.length);
  });

  it("insertar y volver a insertar lo mismo no cambia el resultado según el número de intentos (determinista)", () => {
    const ins: Insertion = { kind: "line", text: "V9: 6 pb (6)" };
    const once = insertIntoText(BASE, BASE.length, BASE.length, ins);
    const twice = insertIntoText(once.text, once.caret, once.caret, ins);
    expect(twice.text.split("\n").slice(-2)).toEqual(["V3: 6 pb (6)", "V4: 6 pb (6)"]);
    expect(parsePart(twice.text, { id: "p" }).ok).toBe(true);
  });
});

describe("QA ayuda: cursor en medio de una palabra", () => {
  const T = "V1: 6 pb en AM (6)\nV2: 6 aum";
  const ins: Insertion = { kind: "inline", text: "pb ht" };
  it("cursor dentro de «aum» inserta después de la palabra completa", () => {
    const r = insertIntoText(T, T.length - 1, T.length - 1, ins);
    expect(r.text.split("\n").at(-1)).toBe("V2: 6 aum, pb ht");
  });
  it("cursor justo antes de una palabra no la pega", () => {
    const r = insertIntoText(T, T.length - 3, T.length - 3, ins);
    expect(r.text).not.toMatch(/htaum/);
  });
  it("cursor al inicio del texto no pega el trozo a «V1:»", () => {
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
