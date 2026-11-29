/**
 * Soporte de `qa-r5.test.ts`: la esfera típica 6 → 36 (con los aumentos agrupados o repartidos) y las huellas de las
 * mallas con relleno y asimetría. Ejecutado como script (`node test/support/qa-r5.ts`), imprime las huellas en JSON:
 * la prueba de determinismo entre corridas lo lanza en un proceso aparte y compara.
 */
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { buildPartMesh, buildScene, type PartMesh } from "../../src/index.ts";
import type { Item, Part } from "@loopitalab/pattern-core";
import { meshLayoutOf } from "../../src/mesh.ts";
import { METRICS, fixtureAPart, fixtureBPart, profileOf, readPart, referenceScene, type Rng } from "./fixtures.ts";

const text = (lines: string[]) => lines.join("\n");

/**
 * Esfera 6 → 36 → 6: V2 "aum x6"; V3 a V6 con los aumentos agrupados al inicio ("aum x6, 12 pb") o repartidos
 * ("[pb 2, aum] x6"); 6 vueltas de meseta; cierre espejado. `closed: false` la deja abierta después de la meseta.
 */
export function sphereText(grouped: boolean, opts: { joined?: boolean; closed?: boolean } = {}): string {
  const L = ["Parte: Esfera", "Inicio: AM", `Construcción: ${opts.joined ? "cerrada" : "espiral"}`, "Lana: A", "V1: 6 pb en AM (6)", "V2: aum x6 (12)"];
  for (let i = 3; i <= 6; i++) L.push(grouped ? `V${i}: aum x6, ${6 * (i - 2)} pb (${6 * i})` : `V${i}: [pb ${i - 2}, aum] x6 (${6 * i})`);
  L.push("V7-12: 36 pb (36)");
  if (opts.closed === false) return L.join("\n");
  for (let i = 6; i >= 2; i--) {
    const v = 19 - i;
    if (i === 2) L.push(`V${v}: dism x6 (6)`);
    else L.push(grouped ? `V${v}: dism x6, ${6 * (i - 2)} pb (${6 * (i - 1)})` : `V${v}: [pb ${i - 2}, dism] x6 (${6 * (i - 1)})`);
  }
  return L.join("\n");
}


/**
 * Pieza al azar más variada que la de `r5-relleno`: base de 3 a 8, aumentos y disminuciones en **posiciones al azar**
 * (no solo agrupados o repartidos), `inc3` a veces, vueltas unidas o en espiral, hebra trasera o delantera,
 * cambios de color, crecimiento rápido (ondula) y, a veces, un final abierto o con 7 puntos.
 */
export function genPiece(r: Rng): Part {
  const b = r.int(3, 8);
  const joined = r.bool(0.3);
  const lines = ["Parte: Pieza", "Inicio: AM", `Construcción: ${joined ? "cerrada" : "espiral"}`, "Lana: A", `V1: ${b} pb en AM (${b})`];
  let prev = b;
  let n = 2;
  const stitchesFor = (kind: "inc" | "dec", d: number): string[] => {
    // `prev` puntos para trabajar: d de "kind" en posiciones al azar, el resto pb.
    const slots = kind === "inc" ? prev : prev - d; // cada dism usa 2
    const marks = new Set<number>();
    const mode = r.pick(["random", "grouped", "spread", "spread"] as const);
    if (mode === "grouped") for (let i = 0; i < d; i++) marks.add(i);
    else if (mode === "spread") for (let i = 0; i < d; i++) marks.add(Math.floor((i * slots) / d + (slots / d) * 0.5) % slots);
    while (marks.size < d) marks.add(r.int(0, slots - 1));
    const out: string[] = [];
    let run = 0;
    const flush = () => {
      if (run > 0) out.push(run === 1 ? "pb" : `pb ${run}`);
      run = 0;
    };
    for (let i = 0; i < slots; i++) {
      if (marks.has(i)) {
        flush();
        out.push(kind === "inc" ? (r.bool(0.1) ? "aum3" : "aum") : "dism");
      } else run++;
    }
    flush();
    return out;
  };
  const countOf = (items: string[]) => items.reduce((a, s) => a + (s === "aum" ? 2 : s === "aum3" ? 3 : s === "dism" ? 1 : s === "pb" ? 1 : Number(s.split(" ")[1])), 0);
  const push = (items: string[]) => {
    const c = countOf(items);
    lines.push(`V${n}: ${items.join(", ")} (${c})`);
    prev = c;
    n++;
  };
  const grow = r.int(1, 7);
  for (let i = 0; i < grow && prev < 90; i++) push(stitchesFor("inc", r.int(1, Math.min(prev, r.bool(0.15) ? prev : 8))));
  const plateau = r.int(0, 8);
  for (let i = 0; i < plateau; i++) push([`pb ${prev}`]);
  const target = r.bool(0.8) ? r.int(3, 6) : r.int(7, 9);
  while (prev > target && n < 80) push(stitchesFor("dec", r.int(1, Math.max(1, Math.min(Math.floor(prev / 2), prev - target)))));
  const part = readPart(text(lines), "pieza");
  const rounds = part.rounds.map((x) => structuredClone(x));
  const loopify = (items: Item[], loop: "back" | "front"): Item[] => items.map((it) => (it.type === "stitch" ? { ...it, loop } : it.type === "group" ? { ...it, items: loopify(it.items, loop) } : it));
  if (r.bool(0.25) && rounds.length > 3) {
    const k = r.int(1, rounds.length - 2);
    rounds[k] = { ...rounds[k]!, items: loopify(rounds[k]!.items, r.pick(["back", "front"] as const)) };
  }
  if (r.bool(0.4)) {
    const k = r.int(0, rounds.length - 1);
    rounds[k] = { ...rounds[k]!, items: [{ type: "color", yarn: r.pick(["B", "C"]) }, ...rounds[k]!.items] };
  }
  return { ...part, rounds };
}

/** Fracción del área de los triángulos de los puntos que mira al revés que la normal de sus vértices. */
export function flippedFraction(m: PartMesh): number {
  const L = meshLayoutOf(m);
  let total = 0;
  let bad = 0;
  for (let t = 0; t < L.stitchIndexCount / 3; t++) {
    const ids = [0, 1, 2].map((k) => m.indices[t * 3 + k]!);
    const P = ids.map((v) => [m.positions[v * 3]!, m.positions[v * 3 + 1]!, m.positions[v * 3 + 2]!]) as [number[], number[], number[]];
    const u = [P[1][0]! - P[0][0]!, P[1][1]! - P[0][1]!, P[1][2]! - P[0][2]!];
    const w = [P[2][0]! - P[0][0]!, P[2][1]! - P[0][1]!, P[2][2]! - P[0][2]!];
    const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
    const area = Math.hypot(n[0]!, n[1]!, n[2]!) / 2;
    total += area;
    let d = 0;
    for (const v of ids) d += n[0]! * m.normals[v * 3]! + n[1]! * m.normals[v * 3 + 1]! + n[2]! * m.normals[v * 3 + 2]!;
    if (!(d > 0)) bad += area;
  }
  return total > 0 ? bad / total : 0;
}

const hash = (m: PartMesh): string => {
  const h = createHash("sha256");
  for (const k of ["positions", "normals", "indices", "uvs", "seed"] as const) h.update(Buffer.from(m[k].buffer, m[k].byteOffset, m[k].byteLength));
  if (m.shape) {
    for (const k of ["r", "z", "cx", "cy", "stretch"] as const) h.update(Buffer.from(m.shape[k].buffer, m.shape[k].byteOffset, m.shape[k].byteLength));
    h.update(m.shape.stuffing);
  }
  return h.digest("hex").slice(0, 24);
};

/** Huellas de mallas con relleno y asimetría (fixtures A y B, esferas agrupadas y el escenario de referencia con "auto"). */
export function qaFingerprints(): Record<string, string> {
  const out: Record<string, string> = {};
  const Y = ["A", "B", "C"];
  for (const [id, part] of [
    ["A", fixtureAPart()],
    ["B", fixtureBPart()],
    ["agrupada", readPart(sphereText(true))],
    ["agrupada-unida", readPart(sphereText(true, { joined: true }))],
  ] as const) {
    const p = profileOf(part);
    out[`${id}:off`] = hash(buildPartMesh(part, Y, p));
    out[`${id}:auto`] = hash(buildPartMesh(part, Y, p, { stuffing: "auto" }));
  }
  const s = buildScene({ pattern: referenceScene(), metrics: () => METRICS, stuffing: { mode: "auto" } });
  for (const i of s.instances) {
    const key = `escena:${i.partId}#${i.copy}`;
    out[key] = hash(i.mesh) + Buffer.from(i.matrix.buffer).toString("hex").slice(0, 0) + createHash("sha256").update(Buffer.from(i.matrix.buffer)).digest("hex").slice(0, 8);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.stdout.write(JSON.stringify(qaFingerprints()));
