/**
 * Pistas del otro dialecto y aviso de varias líneas "Parte:" (ADR 0002 para las propiedades).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DIALECTS,
  lookupStitch,
  otherDialectHint,
  parsePart,
  type ReadingMode,
} from "../src/index.ts";
import { MULTIPLE_PARTS_WARNING } from "../src/text.ts";
import { forAll } from "./support/property.ts";

const body = "V1: 6 pb en AM (6)";

describe("pistas del otro dialecto", () => {
  const us = ["dc2tog", "ss", "miss", "htr", "dtr"];
  const uk = ["sc", "single crochet", "hdc", "sc2tog", "sl st", "slst"];

  it("es-us da pista para los términos UK y no los acepta", () => {
    for (const t of us) {
      assert.equal(lookupStitch(t, "es-us"), undefined, t);
      assert.match(otherDialectHint(t, "es-us") ?? "", /UK/, t);
    }
  });
  it("es-uk da pista para los términos US y no los acepta", () => {
    for (const t of uk) {
      assert.equal(lookupStitch(t, "es-uk"), undefined, t);
      assert.match(otherDialectHint(t, "es-uk") ?? "", /US/, t);
    }
  });
  it("dc y tr siguen aceptándose en los dos dialectos", () => {
    for (const m of ["es-us", "es-uk"] as ReadingMode[]) {
      assert.ok(lookupStitch("dc", m));
      assert.ok(lookupStitch("tr", m));
      assert.equal(otherDialectHint("dc", m), undefined);
      assert.equal(otherDialectHint("tr", m), undefined);
    }
  });
  it("el error de lectura lleva la pista", () => {
    const r = parsePart("V1: 6 dc2tog en AM", { id: "p", mode: "es-us" });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.issues[0]?.message ?? "", /dc2tog es UK/);
  });
  it("propiedad: una pista nunca coexiste con un término aceptado", () => {
    const terms = [...us, ...uk, "dc", "tr", "pb", "sk", "dec"];
    forAll("pista excluye alias", (r) => ({ t: r.pick(terms), m: r.pick<ReadingMode>(["es-us", "es-uk"]) }), ({ t, m }) => {
      if (lookupStitch(t, m)) assert.equal(otherDialectHint(t, m), undefined);
    });
  });
});

describe("PARSE_MULTIPLE_PARTS", () => {
  it("una sola línea Parte: no avisa", () => {
    const r = parsePart(`Parte: Cuerpo\n${body}`, { id: "p" });
    assert.ok(r.ok);
    assert.equal(r.warnings, undefined);
  });
  it("dos líneas avisan, en la línea de la segunda, y gana el último nombre", () => {
    const r = parsePart(`Parte: Cuerpo\n${body}\nParte: Oreja`, { id: "p" });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.value.name, "Oreja");
    const w = r.warnings ?? [];
    assert.equal(w.length, 1);
    assert.equal(w[0]?.code, "PARSE_MULTIPLE_PARTS");
    assert.equal(w[0]?.severity, "warning");
    assert.equal(w[0]?.message, MULTIPLE_PARTS_WARNING);
    assert.deepEqual(w[0]?.data, { line: 3, column: 1 });
  });
  it("propiedad: n líneas Parte: dan un solo aviso si n>1, el último nombre, y mismos conteos", () => {
    forAll("varias partes", (r) => r.int(1, 5), (n) => {
      const names = Array.from({ length: n }, (_, i) => `P${i}`);
      const res = parsePart([...names.map((x) => `Parte: ${x}`), body].join("\n"), { id: "p" });
      assert.ok(res.ok);
      if (!res.ok) return;
      assert.equal(res.value.name, names[n - 1]);
      assert.equal((res.warnings ?? []).filter((w) => w.code === "PARSE_MULTIPLE_PARTS").length, n > 1 ? 1 : 0);
      assert.equal(res.value.rounds.length, 1);
    });
  });
  void DIALECTS;
});
