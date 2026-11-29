import { recommendedLimitUsage, type Part, type PartRef, type ShapeMetrics, type WrittenPattern } from "@loopitalab/pattern-core";
import { buildScene, type SceneCache, type SceneInput, type SceneInstance, type SceneNote, type StuffingState, type SurfaceLook } from "@loopitalab/viewer-3d";
import { viewerMode, type AmigurumiRenderer, type ViewerMode, type ViewerPolicy } from "@loopitalab/viewer-3d/three";
import type { PreviewTarget, YarnCandidate } from "@/components/studio/preview-controls.ts";
import { targetAnchorFrame, type WorldFrame } from "@/lib/amigurumi/anchor.ts";
import { unplacedFromScene } from "@/lib/amigurumi/placement.ts";
import { activeViewerPerf } from "@/lib/amigurumi/viewer-perf.ts";
import { LookCache, surfaceLookOf } from "./looks.ts";
import { metricsResolver, partSummaries, type PartSummary } from "./metrics.ts";

/*
 * Conexión del documento con el renderer 3D (ADR 0010, secciones 4, 5, 6b y 6c), fuera de React: el componente la
 * crea, le da el renderer al montar el lienzo y le pasa cada versión del documento. Ninguna edición vuelve a
 * renderizar un árbol de React proporcional a los puntos.
 *
 * - **Puntos de la escena** con `recommendedLimitUsage` del motor (igual a `buildScene().stitchCount`, G13): el
 *   visor no cuenta nada propio y decide el modo antes de armar mallas.
 * - **Dentro del límite recomendado**: `buildScene` y `setScene` en el mismo turno.
 * - **Sobre el límite recomendado**: como mucho una reconstrucción en curso. La edición solo deja el documento
 *   pendiente y "Actualizando 3D…"; la tarea programada (`afterPaint`: después de pintar el editor) toma el último
 *   pendiente (la siguiente edición reemplaza a las anteriores, sin cola). El editor nunca espera al 3D.
 * - **Sobre `SCENE_HARD_STITCH_CAP`**: no se arma la malla; el componente muestra las siluetas.
 * - **Solo cambió el aspecto** (color, composición, "Colores planos", vista previa): `setLooks` o
 *   `setPreviewOverride`. Sin `buildScene`, sin atributos y sin recompilar.
 */

export type Schedule = (task: () => void) => () => void;

/** Tarea en un turno nuevo: `MessageChannel`, sin el tope de 4 ms de `setTimeout`. No espera a que se pinte nada. */
export const nextTask: Schedule = (task) => {
  if (typeof MessageChannel === "undefined") {
    const t = setTimeout(task, 0);
    return () => clearTimeout(t);
  }
  const ch = new MessageChannel();
  let cancelled = false;
  ch.port1.onmessage = () => {
    ch.port1.close();
    if (!cancelled) task();
  };
  ch.port2.postMessage(0);
  return () => {
    cancelled = true;
    ch.port1.close();
  };
};

/** `scheduler.postTask` de Chromium (Prioritized Task Scheduling); no está en todos los navegadores ni en los tipos. */
type PostTask = (cb: () => void, opts: { priority: "background"; signal: AbortSignal }) => Promise<unknown>;

/**
 * Tarea de baja prioridad: `scheduler.postTask` con prioridad `background` donde existe (Chromium), que deja pasar
 * antes las entradas, el render de React y los frames; si no, `setTimeout(0)`, que corre detrás de los mensajes de
 * `MessageChannel` (el planificador de React y el recolector de las mediciones).
 */
export const backgroundTask: Schedule = (task) => {
  const post = (globalThis as { scheduler?: { postTask?: PostTask } }).scheduler?.postTask;
  if (typeof post === "function" && typeof AbortController !== "undefined") {
    const ctl = new AbortController();
    post
      .call((globalThis as unknown as { scheduler: unknown }).scheduler, task, { priority: "background", signal: ctl.signal })
      .catch(() => {}); // cancelada
    return () => ctl.abort();
  }
  const t = setTimeout(task, 0);
  return () => clearTimeout(t);
};

/**
 * Tarea después de pintar el frame que ya tiene el editor (T12 de la fase 4; riesgo R4-20): el próximo
 * `requestAnimationFrame` corre antes de pintar, y la tarea de baja prioridad que se publica desde ahí, después. Con
 * `nextTask` sola, la reconstrucción del 3D corría antes de que el navegador pintara, y el texto, el conteo y los
 * errores de lectura la esperaban (`edit-to-feedback` igual a `edit-to-paint-3d`, medido en T12). Sin
 * `requestAnimationFrame` (Node), `nextTask`. En una pestaña oculta el 3D espera a que se vuelva a mostrar.
 */
export const afterPaint: Schedule = (task) => {
  if (typeof requestAnimationFrame === "undefined") return nextTask(task);
  let cancelTask: (() => void) | null = null;
  let cancelled = false;
  const id = requestAnimationFrame(() => {
    if (!cancelled) cancelTask = backgroundTask(task);
  });
  return () => {
    cancelled = true;
    cancelAnimationFrame(id);
    cancelTask?.();
  };
};

export interface ViewerStatus {
  mode: ViewerMode;
  /** "Actualizando 3D…": hay una reconstrucción pendiente (solo sobre el límite recomendado). */
  updating: boolean;
  /** Puntos de la escena, del motor. */
  stitches: number;
  notes: SceneNote[];
  parts: PartSummary[];
  /**
   * Piezas que la escena ubicó de forma automática (`placed: false`; T16). `null` si no hay escena armada (sin
   * renderer o en siluetas): quien lo muestra usa entonces el `layout` del documento.
   */
  unplaced: PartRef[] | null;
  policy: ViewerPolicy | null;
  flatColors: boolean;
  /**
   * Estado del relleno estimado de cada parte (R5, ADR 0015; `SceneResult.stuffing`), para la etiqueta "Relleno
   * estimado" (si alguna está en `"inflated"`) y el interruptor por parte. Vacío sin escena armada.
   */
  stuffing: ReadonlyArray<{ partId: string; state: StuffingState }>;
}

/** Preferencia de vista del relleno (R5): la de `SceneInput.stuffing`. */
export type StuffingPreference = NonNullable<SceneInput["stuffing"]>;

export interface ControllerCounters {
  buildScene: number;
  partsBuilt: number;
  partsRecolored: number;
  partsKept: number;
  looksOnly: number;
  deferred: number;
  /** Reconstrucciones descartadas porque llegó una edición más nueva antes de armarlas. */
  superseded: number;
}

type RendererPort = Pick<AmigurumiRenderer, "setScene" | "setLooks" | "setPreviewOverride">;

const sceneStitches = (pattern: WrittenPattern): number => recommendedLimitUsage(pattern).find((u) => u.limit === "sceneStitches")?.value ?? 0;

const sameIds = (a: WrittenPattern, b: WrittenPattern): boolean => a.yarns.length === b.yarns.length && a.yarns.every((y, i) => y.id === b.yarns[i]?.id);

export class ViewerController implements PreviewTarget {
  #renderer: RendererPort | null = null;
  #schedule: Schedule;
  #onStatus: (s: ViewerStatus) => void;
  #pattern: WrittenPattern | null = null;
  /** Último documento dibujado con geometría (para saber si una versión nueva solo cambia aspectos). */
  #drawn: WrittenPattern | null = null;
  #cache: SceneCache | undefined;
  #pending: WrittenPattern | null = null;
  #cancel: (() => void) | null = null;
  #looks = new LookCache();
  #flat = false;
  #preview: { index: number; candidate: YarnCandidate } | null = null;
  /** Lo dibujado por última vez: instancias (malla y matriz) y la muestra con que se armaron, para el ancla. */
  #scene: { pattern: WrittenPattern; instances: readonly SceneInstance[]; metrics: (part: Part) => ShapeMetrics } | null = null;
  /**
   * Relleno estimado (R5). Por omisión `"off"`, como la API pura: la aplicación pasa la preferencia guardada
   * (`loopita:vista:relleno`, `"auto"` por omisión según el ADR 0015) con la opción `stuffing` o `setStuffing`.
   */
  #stuffing: StuffingPreference = { mode: "off" };
  #status: ViewerStatus = { mode: "full", updating: false, stitches: 0, notes: [], parts: [], unplaced: null, policy: null, flatColors: false, stuffing: [] };
  readonly counters: ControllerCounters = { buildScene: 0, partsBuilt: 0, partsRecolored: 0, partsKept: 0, looksOnly: 0, deferred: 0, superseded: 0 };

  constructor(opts: { schedule?: Schedule; onStatus?: (s: ViewerStatus) => void; flatColors?: boolean; stuffing?: StuffingPreference } = {}) {
    this.#schedule = opts.schedule ?? afterPaint;
    this.#onStatus = opts.onStatus ?? (() => {});
    this.#flat = opts.flatColors === true;
    if (opts.stuffing) this.#stuffing = normalizeStuffing(opts.stuffing);
    this.#status.flatColors = this.#flat;
  }

  get status(): ViewerStatus {
    return this.#status;
  }

  /** Último documento dibujado con geometría (o solo con aspectos nuevos); `null` sin escena. Para las mediciones. */
  get drawn(): WrittenPattern | null {
    return this.#drawn;
  }

  /** El renderer se conecta al montar el lienzo (y se desconecta con `null`). Redibuja el documento actual. */
  attach(renderer: RendererPort | null): void {
    this.#renderer = renderer;
    this.#drawn = null;
    this.#cache = undefined;
    if (renderer && this.#pattern) this.#apply(this.#pattern);
  }

  update(pattern: WrittenPattern): void {
    if (pattern === this.#pattern) return;
    this.#pattern = pattern;
    this.#apply(pattern);
  }

  setFlatColors(flat: boolean): void {
    if (flat === this.#flat) return;
    this.#flat = flat;
    this.#emit({ flatColors: flat });
    if (!this.#pattern || !this.#renderer) return;
    const { looks, changed } = this.#looks.update(this.#pattern.yarns, flat);
    const perf = activeViewerPerf();
    if (changed) {
      perf?.viewerQueued("edit");
      this.counters.looksOnly++;
      this.#renderer.setLooks(looks);
    }
    this.#syncPreview();
    if (changed) perf?.viewerApplied("latest");
  }

  /** Preferencia actual del relleno estimado (R5). */
  get stuffing(): StuffingPreference {
    return this.#stuffing;
  }

  /**
   * Cambia la preferencia del relleno estimado (R5): global (`mode`) y, en la sesión, las partes vistas sin relleno
   * (`offParts`). Rearma solo las partes cuyo relleno efectivo cambia (las demás quedan `kept`, por la caché de
   * `buildScene`); el backend sube solo esas mallas y hornea la sombra de forma diferida. No recompila programas.
   */
  setStuffing(pref: StuffingPreference): void {
    const next = normalizeStuffing(pref);
    const same = next.mode === this.#stuffing.mode && sameList(next.offParts ?? [], this.#stuffing.offParts ?? []);
    if (same) return;
    this.#stuffing = next;
    // Sin escena armada (o en siluetas, que son sin relleno), la preferencia se usa en la próxima.
    if (!this.#pattern || !this.#renderer || !this.#scene || this.#pending) return;
    activeViewerPerf()?.viewerQueued("edit");
    this.#build(this.#pattern, this.#status.stitches);
  }

  previewYarn(index: number, candidate: YarnCandidate | null): void {
    this.#preview = candidate && Number.isInteger(index) && index >= 0 ? { index, candidate } : null;
    const perf = this.#renderer ? activeViewerPerf() : null;
    perf?.viewerQueued("hover");
    this.#syncPreview();
    perf?.viewerApplied("latest");
  }

  /**
   * Marco del ancla de `target` en la escena dibujada (coordenadas de `SceneInstance.matrix`), con la malla del
   * anfitrión (T10-2): el mismo punto donde `buildScene` puso la pieza. null si no está cosida o no hay escena.
   */
  anchorFrame(target: PartRef): WorldFrame | null {
    const s = this.#scene;
    return s ? targetAnchorFrame(s.pattern, s.metrics, s.instances, target) : null;
  }

  dispose(): void {
    this.#cancel?.();
    this.#cancel = null;
    this.#renderer = null;
  }

  #syncPreview(): void {
    if (!this.#renderer) return;
    const p = this.#preview;
    const base = p ? this.#pattern?.yarns[p.index] : undefined;
    if (!p) return this.#renderer.setPreviewOverride(null);
    const look: SurfaceLook = surfaceLookOf({ ...base, color: p.candidate.color, composition: p.candidate.composition ?? base?.composition ?? [] }, this.#flat);
    this.#renderer.setPreviewOverride({ yarn: p.index, look });
  }

  #emit(patch: Partial<ViewerStatus>): void {
    this.#status = { ...this.#status, ...patch };
    this.#onStatus(this.#status);
  }

  #apply(pattern: WrittenPattern): void {
    const renderer = this.#renderer;
    const stitches = sceneStitches(pattern);
    const mode = viewerMode(stitches);
    if (!renderer) {
      this.#emit({ mode, stitches, parts: partSummaries(pattern) });
      return;
    }
    const drawn = this.#drawn;
    // Solo aspectos: las mismas partes, posiciones y muestra, y las mismas lanas en el mismo orden.
    if (drawn && drawn.parts === pattern.parts && drawn.layout === pattern.layout && drawn.gauge === pattern.gauge && sameIds(drawn, pattern) && !this.#pending) {
      const { looks, changed } = this.#looks.update(pattern.yarns, this.#flat);
      this.#drawn = pattern;
      if (this.#scene) this.#scene = { ...this.#scene, pattern };
      const perf = activeViewerPerf();
      if (changed) {
        perf?.viewerQueued("edit");
        this.counters.looksOnly++;
        renderer.setLooks(looks);
      }
      this.#syncPreview();
      if (changed) perf?.viewerApplied("latest");
      return;
    }
    if (mode === "silhouettes") {
      this.#cancelPending();
      this.#cache = undefined;
      this.#drawn = null;
      this.#scene = null;
      const { looks } = this.#looks.update(pattern.yarns, this.#flat);
      activeViewerPerf()?.viewerQueued("edit");
      const policy = renderer.setScene({ instances: [], stitchCount: stitches }, looks);
      activeViewerPerf()?.viewerApplied();
      this.#emit({ mode, stitches, updating: false, notes: [], parts: partSummaries(pattern), unplaced: null, policy, stuffing: [] });
      return;
    }
    if (mode === "degraded") {
      if (this.#pending) this.counters.superseded++;
      this.#pending = pattern;
      this.counters.deferred++;
      // Se mide desde la entrada hasta el frame que dibuja la última edición (la reemplazada se cierra con ella).
      activeViewerPerf()?.viewerQueued("edit");
      this.#emit({ mode, stitches, updating: true });
      this.#cancel ??= this.#schedule(() => {
        this.#cancel = null;
        const next = this.#pending;
        this.#pending = null;
        if (next && this.#renderer) this.#build(next, stitches);
      });
      return;
    }
    this.#cancelPending();
    activeViewerPerf()?.viewerQueued("edit");
    this.#build(pattern, stitches);
  }

  #cancelPending(): void {
    if (this.#pending) this.counters.superseded++;
    this.#cancel?.();
    this.#cancel = null;
    this.#pending = null;
  }

  #build(pattern: WrittenPattern, fallbackStitches: number): void {
    const renderer = this.#renderer;
    if (!renderer) return;
    const metrics = metricsResolver(pattern);
    const scene = buildScene({ pattern, metrics, stuffing: this.#stuffing, ...(this.#cache ? { previous: this.#cache } : {}) });
    this.counters.buildScene++;
    for (const u of scene.updates) {
      if (u.kind === "built") this.counters.partsBuilt++;
      else if (u.kind === "recolored") this.counters.partsRecolored++;
      else this.counters.partsKept++;
    }
    this.#cache = scene.cache;
    this.#drawn = pattern;
    this.#scene = { pattern, instances: scene.instances, metrics };
    const { looks } = this.#looks.update(pattern.yarns, this.#flat);
    const policy = renderer.setScene(scene, looks);
    this.#syncPreview();
    activeViewerPerf()?.viewerApplied();
    this.#emit({
      mode: policy.mode,
      stitches: Number.isFinite(scene.stitchCount) ? scene.stitchCount : fallbackStitches,
      updating: this.#pending !== null,
      notes: scene.notes,
      parts: partSummaries(pattern, metrics),
      unplaced: unplacedFromScene(scene.instances),
      policy,
      stuffing: scene.stuffing,
    });
  }
}

const normalizeStuffing = (p: StuffingPreference): StuffingPreference => ({
  mode: p?.mode === "auto" ? "auto" : "off",
  ...(Array.isArray(p?.offParts) && p.offParts.length > 0 ? { offParts: [...new Set(p.offParts)].sort() } : {}),
});

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
