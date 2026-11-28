/**
 * La ayuda de sintaxis no puede inventar nada (regla de oro 1): cada ejemplo, cada forma alternativa y cada corrección
 * se leen con el lector real de `pattern-core` y se validan con su validador; el conteo es el del motor. Si cambia la
 * gramática, estas pruebas fallan antes de que la ayuda quede desfasada.
 */
import { LIMITS, lookupLoop, lookupStitch, parsePart, parseRound, stitchAliases, loopAliases } from "@loopitalab/pattern-core";
import { describe, expect, it } from "vitest";
import {
  ERROR_EXAMPLES,
  NOT_ACCEPTED,
  LIMIT_ROWS,
  SYNTAX_CATEGORIES,
  analyze,
  analyzeInline,
  errorMessageOf,
  insertIntoText,
  loopRows,
  matchesQuery,
  nextRoundNumber,
  renumberRound,
  stitchRows,
  variantsOf,
  type SyntaxExample,
} from "@/lib/amigurumi/syntax-help.ts";

const ALL: SyntaxExample[] = SYNTAX_CATEGORIES.flatMap((c) => c.examples);

/** Errores de tejido del validador (los avisos y la información no impiden que un ejemplo sea válido). */
const errorsOf = (a: ReturnType<typeof analyze>) => a.issues.filter((i) => i.severity === "error");

describe("ayuda de sintaxis: ejemplos con el lector y el validador reales", () => {
  it("hay ejemplos, con identificadores únicos", () => {
    expect(ALL.length).toBeGreaterThan(30);
    expect(new Set(ALL.map((e) => e.id)).size).toBe(ALL.length);
    expect(new Set(ERROR_EXAMPLES.map((e) => e.id)).size).toBe(ERROR_EXAMPLES.length);
  });

  for (const ex of ALL) {
    describe(ex.id, () => {
      it("se lee, es válido y da el conteo anunciado", () => {
        const a = analyze(ex.text, ex.mode);
        expect(a.parseIssues, ex.text).toEqual([]);
        expect(errorsOf(a).map((i) => `${i.code}: ${i.message}`), ex.text).toEqual([]);
        expect(a.produced, ex.text).toBe(ex.expect.produced);
        const part = a.part!;
        if (ex.expect.rounds !== undefined) expect(a.rounds).toBe(ex.expect.rounds);
        if (ex.expect.name !== undefined) expect(part.name).toBe(ex.expect.name);
        if (ex.expect.copies !== undefined) expect(part.copies).toBe(ex.expect.copies);
        if (ex.expect.startYarn !== undefined) expect(part.startYarn).toBe(ex.expect.startYarn);
        if (ex.expect.start !== undefined) expect(part.start).toEqual(ex.expect.start);
        if (ex.expect.construction !== undefined) expect(part.construction).toBe(ex.expect.construction);
        if (ex.expect.finish !== undefined) expect(part.finish).toBe(ex.expect.finish);
        if (ex.expect.note !== undefined) expect(part.rounds.find((r) => r.note)?.note).toBe(ex.expect.note);
        expect(a.parseWarnings.map((w) => w.code)).toEqual(ex.expect.warnings ?? []);
      });

      it("cada forma alternativa se lee igual", () => {
        const base = analyze(ex.text, ex.mode).part!;
        const forms = variantsOf(ex).slice(1);
        expect(forms.length).toBe(ex.alts?.length ?? 0);
        for (const form of forms) {
          expect(form, "la forma alternativa debe cambiar el texto").not.toBe(ex.text);
          const a = analyze(form, ex.mode);
          expect(a.parseIssues, form).toEqual([]);
          expect(errorsOf(a).map((i) => i.code), form).toEqual([]);
          expect(a.produced, form).toBe(ex.expect.produced);
          expect(a.part!.construction, form).toBe(base.construction);
          expect(a.part!.start, form).toEqual(base.start);
          expect(a.part!.copies, form).toBe(base.copies);
          expect(a.part!.startYarn, form).toBe(base.startYarn);
          expect(a.part!.name, form).toBe(base.name);
        }
      });

      if (ex.insert) {
        it("lo que se inserta se lee", () => {
          const ins = ex.insert!;
          if (ins.kind === "inline") {
            const r = analyzeInline(ins.text, ex.mode);
            // Un conteo suelto, como «(12)», no es una vuelta: se prueba dentro de una.
            if (/^\(\d+\)$/.test(ins.text)) expect(analyzeInline(`aum x6 ${ins.text}`, ex.mode).ok).toBe(true);
            else expect(r.ok, ins.text).toBe(true);
          } else {
            const hasRound = /^\s*[A-Za-zÁ-ú]+\.?\s*\d+/.test(ins.text);
            const isNote = ins.text.startsWith(">");
            const text = isNote ? `V1: 6 pb en AM (6)\n${ins.text}` : hasRound ? ins.text : `${ins.text}\nV1: 6 pb en AM (6)`;
            const r = parsePart(text, { id: "p", mode: ex.mode ?? "es-us" });
            expect(r.ok, text).toBe(true);
          }
        });
      }
    });
  }

  it("las notas de terminología provisional existen para las abreviaturas dudosas", () => {
    const notes = ALL.map((e) => e.note ?? "").join(" ");
    expect(notes).toMatch(/provisional/);
  });
});

describe("ayuda de sintaxis: errores frecuentes y lo que no se acepta", () => {
  it("las filas de «No se acepta» y los errores no se repiten", () => {
    const ids = [...ERROR_EXAMPLES, ...NOT_ACCEPTED].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(NOT_ACCEPTED.length).toBeGreaterThanOrEqual(15);
  });
  for (const ex of [...ERROR_EXAMPLES, ...NOT_ACCEPTED]) {
    it(`${ex.id}: da ${ex.code} y la corrección es válida`, () => {
      const bad = analyze(ex.bad, ex.mode);
      const codes = [...bad.parseIssues, ...bad.parseWarnings, ...bad.issues].map((i) => i.code);
      expect(codes, ex.bad).toContain(ex.code);
      expect(errorMessageOf(ex)).toEqual(expect.any(String));
      const fix = analyze(ex.fix, ex.mode);
      expect(fix.parseIssues, ex.fix).toEqual([]);
      expect(errorsOf(fix).map((i) => `${i.code}: ${i.message}`), ex.fix).toEqual([]);
      expect(fix.produced).toBe(ex.fixProduced);
    });
  }
});

describe("ayuda de sintaxis: mensajes reales del núcleo", () => {
  it("el aviso de varias partes y las pistas del otro dialecto salen del lector", () => {
    const find = (id: string) => [...ERROR_EXAMPLES, ...NOT_ACCEPTED].find((e) => e.id === id)!;
    expect(errorMessageOf(find("varias-partes"))).toMatch(/más de una línea «Parte:»/);
    expect(errorMessageOf(find("ss-en-us"))).toMatch(/ss es UK/);
    expect(errorMessageOf(find("miss-en-us"))).toMatch(/miss es UK/);
    expect(errorMessageOf(find("slst-en-uk"))).toMatch(/sl st es US/);
  });
});

describe("ayuda de sintaxis: tablas", () => {
  it("cada abreviatura de la tabla la lee el lector y apunta al mismo punto", () => {
    for (const row of stitchRows()) {
      for (const a of row.es) expect(lookupStitch(a, "es-us"), a).toBe(row.code);
      for (const a of row.us) expect(lookupStitch(a, "es-us"), a).toBe(row.code);
      for (const a of row.uk) expect(lookupStitch(a, "es-uk"), a).toBe(row.code);
    }
    // Y la tabla no deja fuera ninguna abreviatura que el lector acepte.
    const shown = new Set(stitchRows().flatMap((r) => [...r.es, ...r.us, ...r.uk]));
    for (const mode of ["es-us", "es-uk"] as const) for (const [alias] of stitchAliases(mode)) expect(shown.has(alias), alias).toBe(true);
  });

  it("cada hebra de la tabla se lee", () => {
    for (const row of loopRows()) {
      for (const a of row.es) expect(lookupLoop(a, "es-us")).toBe(row.loop);
      for (const a of row.us) expect(lookupLoop(a, "es-us")).toBe(row.loop);
      for (const a of row.uk) expect(lookupLoop(a, "es-uk")).toBe(row.loop);
    }
    const shown = new Set(loopRows().flatMap((r) => [...r.es, ...r.us, ...r.uk]));
    for (const mode of ["es-us", "es-uk"] as const) for (const [alias] of loopAliases(mode)) expect(shown.has(alias), alias).toBe(true);
  });

  it("los límites son los del núcleo", () => {
    const hard = new Map(LIMIT_ROWS.filter((r) => r.kind === "hard").map((r) => [r.label, r.value]));
    expect(hard.get("Grupos uno dentro de otro")).toBe(LIMITS.maxNesting - 1);
    expect(hard.get("Veces que se repite un grupo")).toBe(LIMITS.maxGroupTimes);
    // El tope de anidación es el que dice la ayuda: 5 grupos caben y 6 no.
    const deep = (n: number) => `V1: ${"[".repeat(n)}pb${"] x2".repeat(n)}`;
    expect(parseRound(deep(LIMITS.maxNesting - 1)).ok).toBe(true);
    expect(parseRound(deep(LIMITS.maxNesting))).toMatchObject({ ok: false });
  });
});

describe("ayuda de sintaxis: buscador e insertar", () => {
  it("la búsqueda ignora tildes y mayúsculas y pide todas las palabras", () => {
    expect(matchesQuery("Hebra trasera (BLO)", "HEBRA trasera")).toBe(true);
    expect(matchesQuery("Construcción: cerrada", "construccion")).toBe(true);
    expect(matchesQuery("Construcción: cerrada", "cerrada hileras")).toBe(false);
    expect(matchesQuery("lo que sea", "   ")).toBe(true);
  });

  it("nextRoundNumber toma la última vuelta, con rangos y prefijos", () => {
    expect(nextRoundNumber("Parte: A\nInicio: AM")).toBe(1);
    expect(nextRoundNumber("V1: 6 pb (6)\nV2: aum x6 (12)")).toBe(3);
    expect(nextRoundNumber("V1: 6 pb (6)\nV2-5: 6 pb (6)\n> nota")).toBe(6);
    expect(nextRoundNumber("H1: 6 pb\nHilera 2: 6 pb")).toBe(3);
  });

  it("renumberRound cambia el número y conserva el ancho del rango", () => {
    expect(renumberRound("V3: [pb, aum] x6 (18)", 8)).toBe("V8: [pb, aum] x6 (18)");
    expect(renumberRound("V3-5: 12 pb (12)", 8)).toBe("V8-10: 12 pb (12)");
    expect(renumberRound("H2: 6 pb (6)", 4)).toBe("H4: 6 pb (6)");
    expect(renumberRound("Cantidad: 2", 4)).toBe("Cantidad: 2");
  });

  it("insertar un trozo agrega la coma que falta y el resultado se lee", () => {
    const text = "V1: 6 pb en AM (6)\nV2: 6 aum";
    const at = text.length;
    const r = insertIntoText(text, at, at, { kind: "inline", text: "pb ht" });
    expect(r.text).toBe("V1: 6 pb en AM (6)\nV2: 6 aum, pb ht");
    expect(r.caret).toBe(r.text.length);
    const empty = insertIntoText("V1: ", 4, 4, { kind: "inline", text: "6 pb" });
    expect(empty.text).toBe("V1: 6 pb");
    const inGroup = insertIntoText("V1: [", 5, 5, { kind: "inline", text: "pb" });
    expect(inGroup.text).toBe("V1: [pb");
    const replace = insertIntoText("V1: 6 aum", 4, 9, { kind: "inline", text: "6 pb" });
    expect(replace.text).toBe("V1: 6 pb");
  });

  it("insertar una vuelta la pone debajo y con el número que sigue; en una línea vacía, ahí mismo", () => {
    const text = "V1: 6 pb en AM (6)\nV2: aum x6 (12)";
    const r = insertIntoText(text, text.length, text.length, { kind: "line", text: "V9: [pb, aum] x6 (18)" });
    expect(r.text).toBe("V1: 6 pb en AM (6)\nV2: aum x6 (12)\nV3: [pb, aum] x6 (18)");
    expect(r.text.slice(0, r.caret)).toBe(r.text);
    const blank = insertIntoText("V1: 6 pb en AM (6)\n", 19, 19, { kind: "line", text: "V9: 6 pb (6)" });
    expect(blank.text).toBe("V1: 6 pb en AM (6)\nV2: 6 pb (6)");
    // En medio del texto, la vuelta sigue a la última que está arriba del cursor.
    const middle = insertIntoText(text, 3, 3, { kind: "line", text: "V9: 6 pb (6)" });
    expect(middle.text).toBe("V1: 6 pb en AM (6)\nV2: 6 pb (6)\nV2: aum x6 (12)");
    // Lo insertado se lee.
    expect(parsePart(r.text, { id: "p" }).ok).toBe(true);
  });
});
