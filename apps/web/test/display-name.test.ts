import { describe, expect, it } from "vitest";
import { DISPLAY_NAME_INVALID, parseDisplayName } from "@/lib/profile/display-name";

/** T20-I4 / T10b: el nombre visible rechaza controles y marcas bidireccionales (mismo conjunto que el CHECK). */
describe("parseDisplayName", () => {
  it("acepta nombres normales, con tildes, eñe y emoji, y recorta espacios y largo", () => {
    expect(parseDisplayName("  Ana María Ñúñez 🧶 ")).toEqual({ ok: true, value: "Ana María Ñúñez 🧶" });
    expect(parseDisplayName("x".repeat(100))).toEqual({ ok: true, value: "x".repeat(80) });
  });

  it("vacío o ausente es null", () => {
    expect(parseDisplayName("   ")).toEqual({ ok: true, value: null });
    expect(parseDisplayName(null)).toEqual({ ok: true, value: null });
  });

  const forbidden = ["\u0001", "\u0007", "\t", "\n", "\u001F", "\u007F", "\u0085", "\u009F", "؜", "‎", "‏", "‪", "‫", "‬", "‭", "‮", "⁦", "⁧", "⁨", "⁩"];
  it.each(forbidden.map((c) => [c.codePointAt(0)!.toString(16).padStart(4, "0").toUpperCase(), c]))("rechaza U+%s dentro del nombre", (_hex, c) => {
    expect(parseDisplayName(`Ana${c}exe.pdf`)).toEqual({ ok: false, error: DISPLAY_NAME_INVALID });
  });

  it("no rechaza el joiner de ancho cero de los emoji compuestos (no es control ni bidi)", () => {
    expect(parseDisplayName("Tejedora 👩‍👧")).toEqual({ ok: true, value: "Tejedora 👩‍👧" });
  });
});
