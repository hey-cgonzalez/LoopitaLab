/**
 * QA de R4 del visor 3D (destellos): `metallic` es solo para el 3D. El 2D tiene que dibujar exactamente lo mismo con el
 * campo y sin él (el sprite y el tono de relleno), y todas las lanas sin lurex tienen el aspecto y la clave de antes.
 *
 *   SEED=7 node --test test/qa-r4-metalizado.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { FIBERS } from "@loopitalab/yarn-catalog";
import { fillTone, lookKey, yarnLook } from "../src/index.ts";
import { paintSprite, type Ctx2D } from "../src/canvas.ts";
import type { YarnLook } from "../src/types.ts";
import { forAll } from "./support/property.ts";

/** Contexto 2D que registra cada llamada y cada asignación, en orden. */
function recorder(): { ctx: Ctx2D; log: string[] } {
  const log: string[] = [];
  const gradient = { addColorStop: (o: number, c: string) => log.push(`stop ${o} ${c}`) };
  const target: Record<string | symbol, unknown> = {};
  const ctx = new Proxy(target, {
    get(_t, k) {
      if (k in target) return target[k];
      return (...args: unknown[]) => {
        log.push(`${String(k)}(${JSON.stringify(args)})`);
        return String(k).startsWith("create") ? gradient : undefined;
      };
    },
    set(_t, k, v) {
      log.push(`${String(k)} = ${JSON.stringify(v)}`);
      target[k] = v;
      return true;
    },
  }) as unknown as Ctx2D;
  return { ctx, log };
}

const paint = (look: YarnLook, f: number, rot: boolean): string[] => {
  const r = recorder();
  paintSprite(r.ctx, look, f, 24, 22, rot);
  return r.log;
};

test("QA R4: el 2D dibuja lo mismo con `metallic` y sin él (sprite y tono de relleno)", () => {
  forAll(
    "QA-R4-2d-metalizado",
    (r) => ({
      look: { hex: `#${Math.floor(r.next() * 0xffffff).toString(16).padStart(6, "0")}`, halo: r.next(), sheen: r.next(), definition: r.next() },
      metallic: r.next(),
      f: r.next(),
      rot: r.bool(),
      lod: r.bool(),
    }),
    ({ look, metallic, f, rot, lod }) => {
      const a = paint(look, f, rot);
      const b = paint({ ...look, metallic }, f, rot);
      assert.ok(a.length > 0);
      assert.deepEqual(b, a);
      assert.deepEqual(fillTone({ ...look, metallic }, f, lod), fillTone(look, f, lod));
    },
    60,
  );
});

test("QA R4: las lanas de una sola fibra sin destello tienen el aspecto y la clave de antes (sin `metallic`)", () => {
  for (const f of FIBERS) {
    const look = yarnLook({ color: { hex: "#BA222C" }, composition: [{ fiber: f.id, percent: 100 }] } as never, FIBERS, { fiberEffects: true });
    if (f.id === "lurex") {
      assert.equal(look.metallic, 1);
      assert.match(lookKey(look), /\|m1\.00$/);
    } else {
      assert.equal("metallic" in look, false, f.id);
      assert.match(lookKey(look), /^#BA222C\|\d\.\d\d\|\d\.\d\d\|\d\.\d\d$/, f.id);
    }
  }
});
