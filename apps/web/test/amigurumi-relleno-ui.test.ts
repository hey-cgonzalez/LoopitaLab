/**
 * Interfaz del relleno estimado (R5, ADR 0015): preferencia de vista, reglas de la etiqueta y los interruptores y
 * textos. Los componentes se prueban en el navegador (E2E `r5-relleno-ui*.spec.ts`); aquí, la lógica pura.
 */
import { describe, expect, it } from "vitest";
import { ViewerController } from "@/components/amigurumi/controller.ts";
import {
  hasInflatedPart,
  inflatedPartIds,
  offerPartToggle,
  parseStuffingMode,
  pruneOffParts,
  readStuffingMode,
  STUFFING_STORAGE_KEY,
  toggleOffPart,
  writeStuffingMode,
} from "@/components/amigurumi/stuffing-pref.ts";
import { measureText, VIEWER_3D_TEXTS as T } from "@/components/amigurumi/texts.ts";

const store = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
};

describe("preferencia loopita:vista:relleno", () => {
  it("la clave es la del ADR", () => {
    expect(STUFFING_STORAGE_KEY).toBe("loopita:vista:relleno");
  });
  it('por omisión es "auto"; solo "off" apaga; cualquier otro valor es "auto"', () => {
    expect(readStuffingMode(store())).toBe("auto");
    expect(readStuffingMode(store({ [STUFFING_STORAGE_KEY]: "off" }))).toBe("off");
    expect(readStuffingMode(store({ [STUFFING_STORAGE_KEY]: "auto" }))).toBe("auto");
    for (const bad of ["", "OFF", "1", "true", "{}", "null", " off"]) expect(readStuffingMode(store({ [STUFFING_STORAGE_KEY]: bad }))).toBe("auto");
    for (const bad of [undefined, null, 0, {}, ["off"]]) expect(parseStuffingMode(bad)).toBe("auto");
  });
  it("es seguro sin almacenamiento (SSR) y con el almacenamiento bloqueado", () => {
    expect(readStuffingMode(null)).toBe("auto");
    const blocked = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceeded");
      },
    };
    expect(readStuffingMode(blocked)).toBe("auto");
    expect(() => writeStuffingMode("off", blocked)).not.toThrow();
    expect(() => writeStuffingMode("off", null)).not.toThrow();
    // Sin `localStorage` en Node (el caso del servidor): los valores por omisión.
    expect(readStuffingMode()).toBe("auto");
  });
  it("escribe y vuelve a leer", () => {
    const s = store();
    writeStuffingMode("off", s);
    expect(s.data.get(STUFFING_STORAGE_KEY)).toBe("off");
    expect(readStuffingMode(s)).toBe("off");
    writeStuffingMode("auto", s);
    expect(readStuffingMode(s)).toBe("auto");
  });
});

describe("etiqueta e interruptores", () => {
  const states = [
    { partId: "cuerpo", state: "inflated" },
    { partId: "oreja", state: "open-end" },
    { partId: "ojo", state: "off" },
  ] as const;
  it('la etiqueta se muestra si y solo si alguna parte está "inflated"', () => {
    expect(hasInflatedPart(states)).toBe(true);
    expect(hasInflatedPart([])).toBe(false);
    expect(hasInflatedPart(states.filter((s) => s.state !== "inflated"))).toBe(false);
    expect([...inflatedPartIds(states)]).toEqual(["cuerpo"]);
  });
  it('"ver esta pieza sin relleno" se ofrece a las inflada y a las ya apagadas en la sesión, y no con "off" global', () => {
    expect(offerPartToggle("auto", "inflated", "cuerpo", [])).toBe(true);
    expect(offerPartToggle("auto", "off", "cuerpo", ["cuerpo"])).toBe(true);
    expect(offerPartToggle("auto", "open-end", "oreja", [])).toBe(false);
    expect(offerPartToggle("auto", "off", "ojo", [])).toBe(false);
    expect(offerPartToggle("auto", undefined, "x", [])).toBe(false);
    expect(offerPartToggle("off", "inflated", "cuerpo", [])).toBe(false);
    expect(offerPartToggle("off", "off", "cuerpo", ["cuerpo"])).toBe(false);
  });
  it("la lista de la sesión alterna, no repite y descarta partes que ya no existen", () => {
    expect(toggleOffPart([], "b")).toEqual(["b"]);
    expect(toggleOffPart(["b"], "a")).toEqual(["a", "b"]);
    expect(toggleOffPart(["a", "b"], "a")).toEqual(["b"]);
    expect(pruneOffParts(["a", "b"], ["b", "c"])).toEqual(["b"]);
  });
  it("la preferencia por parte no se escribe en el almacenamiento", () => {
    const s = store();
    toggleOffPart([], "cuerpo");
    expect(s.data.size).toBe(0);
  });
});

describe("controlador con la preferencia", () => {
  it('por omisión del controlador es "off" (API pura) y toma la preferencia que le pasa la aplicación', () => {
    expect(new ViewerController().stuffing).toEqual({ mode: "off" });
    const c = new ViewerController({ stuffing: { mode: "auto" } });
    expect(c.stuffing).toEqual({ mode: "auto" });
    c.setStuffing({ mode: "auto", offParts: ["b", "a", "a"] });
    expect(c.stuffing).toEqual({ mode: "auto", offParts: ["a", "b"] });
  });
});

describe("textos del relleno", () => {
  it("las medidas dicen «sin relleno» solo cuando la pieza se dibuja con relleno", () => {
    expect(measureText(12, 8, false)).toBe("≈ 12 cm de alto, ≈ 8 cm de ancho, estimación");
    expect(measureText(12, 8, false, true)).toBe("≈ 12 cm de alto y ≈ 8 cm de ancho (estimado, sin relleno)");
    expect(measureText(12, 8, false, true, true)).toBe("aprox. 12 cm de alto y aprox. 8 cm de ancho (estimado, sin relleno)");
    expect(measureText(12, 8, true, true)).toContain("(estimado, sin relleno, supuesto)");
  });
  it("el aviso de prototipo lleva la frase del relleno del ADR y conserva lo anterior", () => {
    expect(T.avisoPrototipo).toContain("El relleno es una estimación y solo se dibuja en piezas cerradas; las medidas son sin relleno.");
    expect(T.avisoPrototipo).toContain("teje una muestra con tu ganchillo");
  });
  it("etiqueta, interruptores y siluetas", () => {
    expect(T.rellenoEtiqueta).toBe("Relleno estimado");
    expect(T.rellenoGlobal).toBe("Ver sin relleno");
    expect(T.rellenoGlobalAyuda).toBe("Muestra las piezas sin relleno. No cambia el diseño.");
    expect(T.rellenoParte).toBe("Ver esta pieza sin relleno (solo por ahora)");
    expect(T.rellenoExplicacion).toBe("Solo en piezas que empiezan y terminan cerradas, como una bola o una cabeza. No sabe cuánto vas a rellenar.");
    expect(T.rellenoParteAyuda).toBe("Vale solo en esta sesión: al recargar, vuelve el relleno estimado.");
    expect(T.siluetaSinRelleno).toBe("Las siluetas no llevan relleno: el relleno estimado solo se ve en la vista 3D.");
    expect(T.siluetaEtiqueta).toBe("Silueta sin relleno");
  });
});
