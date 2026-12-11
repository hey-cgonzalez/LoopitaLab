import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DISPLAY_NAME_INVALID, FORBIDDEN_RANGES, parseDisplayName, sqlForbiddenClass } from "@/lib/profile/display-name";

/** T20-I4 / T10b: el nombre visible rechaza controles y caracteres de formato invisibles (mismo conjunto que el CHECK). */
const MIGRATION = new URL("../../../supabase/migrations/20261211044614_display_name_sin_controles.sql", import.meta.url);

describe("parseDisplayName", () => {
  it("acepta nombres normales, con tildes, eñe y emoji (también compuestos con ZWJ), y recorta espacios", () => {
    expect(parseDisplayName("  Ana María Ñúñez 🧶 ")).toEqual({ ok: true, value: "Ana María Ñúñez 🧶" });
    expect(parseDisplayName("Tejedora 👩‍👧")).toEqual({ ok: true, value: "Tejedora 👩‍👧" });
  });

  it("el tope de 80 cuenta caracteres, no unidades UTF-16 (igual que left() en Postgres), sin partir un emoji", () => {
    expect(parseDisplayName("x".repeat(100))).toEqual({ ok: true, value: "x".repeat(80) });
    expect(parseDisplayName("🧶".repeat(81))).toEqual({ ok: true, value: "🧶".repeat(80) });
  });

  it("vacío o ausente es null", () => {
    expect(parseDisplayName("   ")).toEqual({ ok: true, value: null });
    expect(parseDisplayName(null)).toEqual({ ok: true, value: null });
  });

  const forbidden = [0x0, 0x1, 0x7, 0x9, 0xa, 0x1f, 0x7f, 0x85, 0x9f, 0xad, 0x61c, 0x180e, 0x200b, 0x200e, 0x200f, 0x2028, 0x2029, 0x202a, 0x202e, 0x2060, 0x2066, 0x2069, 0xfeff, 0xe0001, 0xe0041];
  it.each(forbidden.map((c) => [c.toString(16).toUpperCase().padStart(4, "0"), c]))("rechaza U+%s dentro del nombre", (_hex, c) => {
    expect(parseDisplayName(`Ana${String.fromCodePoint(c)}exe.pdf`)).toEqual({ ok: false, error: DISPLAY_NAME_INVALID });
  });

  it("un nombre hecho solo de un carácter invisible se rechaza (no pasa como vacío)", () => {
    expect(parseDisplayName("​")).toEqual({ ok: false, error: DISPLAY_NAME_INVALID });
  });
});

describe("paridad del conjunto prohibido", () => {
  it("FORBIDDEN_RANGES es exactamente \\p{Cc}, \\p{Cf}, \\p{Zl} y \\p{Zp} menos NUL, ZWNJ y ZWJ (Unicode del motor)", () => {
    const expected = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
    const inRanges = (c: number) => FORBIDDEN_RANGES.some(([a, b]) => c >= a && c <= b);
    const diff: string[] = [];
    for (let c = 0; c <= 0x10ffff; c++) {
      if (c >= 0xd800 && c <= 0xdfff) continue;
      const want = expected.test(String.fromCodePoint(c)) && c !== 0 && c !== 0x200c && c !== 0x200d;
      if (want !== inRanges(c)) diff.push(c.toString(16));
    }
    expect(diff).toEqual([]);
  });

  it("la migración usa exactamente la clase generada, en sus tres usos, y solo ASCII en ella", () => {
    const sql = readFileSync(MIGRATION, "utf8");
    const cls = sqlForbiddenClass();
    expect(/^[\x20-\x7e]+$/.test(cls)).toBe(true);
    expect(sql.split(`'${cls}'`).length - 1).toBe(3);
    // Ningún carácter del conjunto aparece crudo en el archivo.
    expect([...sql].filter((ch) => FORBIDDEN_RANGES.some(([a, b]) => ch.codePointAt(0)! >= a && ch.codePointAt(0)! <= b) && ch !== "\n")).toEqual([]);
    expect(sql).toContain("revoke execute on function public.strip_display_controls(text) from public, anon, authenticated;");
  });
});
