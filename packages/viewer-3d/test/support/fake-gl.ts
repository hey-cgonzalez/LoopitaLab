/**
 * `WebGLRenderer` falso para probar el renderer sin GPU (R1): registra las llamadas que importan (`compile`,
 * `render`, `setRenderTarget`, `clear`) con el estado de la escena en ese momento, y responde con valores neutros a
 * todo lo demás (lo que usan `PMREMGenerator` y el horneado). No dibuja nada.
 */
import * as THREE from "three";

export interface FakeCall {
  name: string;
  /** `compile` y `render`: la escena u objeto dibujado. */
  target?: THREE.Object3D;
  /** `compile`: `scene.environment` en ese momento. */
  environment?: THREE.Texture | null;
  /** `compile`: nombres de los materiales de las mallas visibles de la escena. */
  materials?: string[];
  /** `compile`: tone mapping en ese momento. */
  toneMapping?: THREE.ToneMapping;
  /** `render` y `setRenderTarget`: destino (null = pantalla). */
  renderTarget?: THREE.WebGLRenderTarget | null;
}

export interface FakeGl {
  gl: THREE.WebGLRenderer;
  calls: FakeCall[];
  /** Llamadas desde `mark()`. */
  since(): FakeCall[];
  mark(): void;
  /** Simula `isContextLost()` del contexto WebGL. */
  setContextLost(v: boolean): void;
  canvas: EventTarget;
}

export function fakeGl(): FakeGl {
  const calls: FakeCall[] = [];
  let marker = 0;
  let target: THREE.WebGLRenderTarget | null = null;
  const canvas = new EventTarget();
  let contextLost = false;
  const clear = new THREE.Color(0xffffff);
  let clearAlpha = 1;
  const known: Record<string, unknown> = {
    domElement: canvas,
    autoClear: true,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1,
    outputColorSpace: THREE.SRGBColorSpace,
    shadowMap: { enabled: false, type: THREE.PCFShadowMap, autoUpdate: true, needsUpdate: false },
    xr: { enabled: false, isPresenting: false },
    state: { buffers: { depth: { getReversed: () => false, setReversed: () => {} } } },
    info: { programs: [], render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 } },
    capabilities: { isWebGL2: true, maxTextureSize: 4096 },
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => {
      target = t ?? null;
      calls.push({ name: "setRenderTarget", renderTarget: target });
    },
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getClearColor: (c: THREE.Color) => c.copy(clear),
    getClearAlpha: () => clearAlpha,
    setClearColor: (c: THREE.ColorRepresentation, a = 1) => {
      clear.set(c);
      clearAlpha = a;
    },
    getPixelRatio: () => 1,
    setPixelRatio: () => {},
    getSize: (v: THREE.Vector2) => v.set(300, 150),
    compile: (scene: THREE.Object3D) => {
      const materials: string[] = [];
      scene.traverseVisible((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if ((o as THREE.Mesh).isMesh && m) materials.push(m.name);
      });
      calls.push({ name: "compile", target: scene, environment: (scene as THREE.Scene).environment ?? null, materials, toneMapping: known.toneMapping as THREE.ToneMapping });
    },
    render: (scene: THREE.Object3D) => calls.push({ name: "render", target: scene, renderTarget: target }),
    getContext: () => ({ isContextLost: () => contextLost, RGBA: 0x1908, UNSIGNED_BYTE: 0x1401, readPixels: () => calls.push({ name: "readPixels", renderTarget: target }) }),
    clear: () => calls.push({ name: "clear", renderTarget: target }),
  };
  const gl = new Proxy(known, {
    get(obj, key) {
      if (typeof key !== "string") return undefined;
      if (key in obj) return obj[key];
      return () => undefined; // lo demás (setViewport, clearDepth, …): sin efecto
    },
    set(obj, key, value) {
      obj[key as string] = value;
      return true;
    },
  }) as unknown as THREE.WebGLRenderer;
  return {
    gl,
    calls,
    canvas,
    mark: () => void (marker = calls.length),
    setContextLost: (v: boolean) => void (contextLost = v),
    since: () => calls.slice(marker),
  };
}
