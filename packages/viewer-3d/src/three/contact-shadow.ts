/**
 * Sombra de contacto horneada (R1; plan de realismo 3D, sección 4): un plano horizontal bajo la pieza con una
 * textura suave. Se hornea con una cámara ortográfica que mira hacia arriba desde el suelo y dibuja las piezas a un
 * `WebGLRenderTarget` de `CONTACT_SHADOW_RESOLUTION`² (alfa = cercanía al suelo), y se desenfoca en dos pasadas
 * (horizontal y vertical, los sombreadores de `three/addons`).
 *
 * - Se hornea **solo** cuando el renderer lo pide (cambió la geometría o los `bounds`): nunca con `setLooks`, el
 *   recoloreo, la vista previa, el resaltado ni el A/B. Fuera de esos casos el plano es el mismo objeto con la misma
 *   textura: idéntico en las dos variantes de "neutro = base".
 * - Las piezas se dibujan con mallas *sustitutas* que comparten la geometría (sin copiar ni subir atributos) en una
 *   escena propia: no corre `onAfterRender` de la escena de la aplicación (sus mediciones de fin de frame) ni se
 *   tocan las capas, el fondo o el material de las piezas.
 * - El plano no entra en `pick` ni en `bounds` (el renderer solo mira las mallas de las partes).
 * - Cuatro programas propios, con nombre (`SCENERY_PROGRAM_NAMES`), compilados al montar con un horneado de sonda.
 */
import * as THREE from "three";
import { HorizontalBlurShader } from "three/addons/shaders/HorizontalBlurShader.js";
import { VerticalBlurShader } from "three/addons/shaders/VerticalBlurShader.js";
import { CONTACT_SHADOW_BLUR_TEXELS, CONTACT_SHADOW_OPACITY, CONTACT_SHADOW_RESOLUTION, SCENERY_PROGRAM_NAMES } from "./constants.ts";
import type { ContactShadowLayout } from "./policy.ts";

const [DEPTH_NAME, BLUR_H_NAME, BLUR_V_NAME, PLANE_NAME] = SCENERY_PROGRAM_NAMES;

/** Línea de `depth.glsl` (empaquetado básico) que se reemplaza: negro con alfa = cercanía a la cámara (al suelo). */
const DEPTH_LINE = "gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );";

export class ContactShadow {
  /** Plano que se agrega a la escena (en coordenadas del mundo). Oculto hasta el primer horneado con piezas. */
  readonly plane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /** Horneados hechos (contador del modo de medición). */
  bakes = 0;
  /** Último encuadre horneado (para las pruebas y la página de medición). */
  layout: ContactShadowLayout | null = null;

  readonly #target: THREE.WebGLRenderTarget;
  readonly #blurTarget: THREE.WebGLRenderTarget;
  readonly #camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly #depth: THREE.MeshDepthMaterial;
  readonly #blurH: THREE.ShaderMaterial;
  readonly #blurV: THREE.ShaderMaterial;
  readonly #quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly #quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly #bakeScene = new THREE.Scene();
  readonly #proxies: THREE.Mesh[] = [];
  readonly #clear = new THREE.Color();
  /** Geometría vacía de las sustitutas entre horneados: no retienen geometrías que la parte ya liberó. */
  readonly #empty = new THREE.BufferGeometry();

  constructor(resolution = CONTACT_SHADOW_RESOLUTION) {
    const size = Math.max(1, Math.min(CONTACT_SHADOW_RESOLUTION, Math.floor(resolution)));
    const rt = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, type: THREE.UnsignedByteType };
    this.#target = new THREE.WebGLRenderTarget(size, size, { ...rt, depthBuffer: true });
    this.#blurTarget = new THREE.WebGLRenderTarget(size, size, { ...rt, depthBuffer: false });
    this.#target.texture.name = "loopita-contact-shadow";
    this.#blurTarget.texture.name = "loopita-contact-shadow-blur";

    const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    depth.name = DEPTH_NAME;
    depth.toneMapped = false;
    depth.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(DEPTH_LINE, "gl_FragColor = vec4( vec3( 0.0 ), 1.0 - fragCoordZ );");
    };
    depth.customProgramCacheKey = () => DEPTH_NAME;
    this.#depth = depth;

    const blur = (shader: typeof HorizontalBlurShader | typeof VerticalBlurShader, name: string) => {
      const m = new THREE.ShaderMaterial({
        name,
        uniforms: THREE.UniformsUtils.clone(shader.uniforms),
        vertexShader: shader.vertexShader,
        fragmentShader: shader.fragmentShader,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
      return m;
    };
    this.#blurH = blur(HorizontalBlurShader, BLUR_H_NAME);
    this.#blurV = blur(VerticalBlurShader, BLUR_V_NAME);
    this.#blurH.uniforms.h!.value = CONTACT_SHADOW_BLUR_TEXELS / size;
    this.#blurV.uniforms.v!.value = CONTACT_SHADOW_BLUR_TEXELS / size;
    // Triángulo que cubre la pantalla (como `FullScreenQuad` de los addons).
    const tri = new THREE.BufferGeometry();
    tri.setAttribute("position", new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
    tri.setAttribute("uv", new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
    this.#quad = new THREE.Mesh(tri, this.#blurH);
    this.#quad.frustumCulled = false;

    // Plano horizontal que mira hacia arriba. Con el giro de −90° sobre x, la v de la geometría crece hacia −z; la
    // textura horneada crece hacia +z (la cámara mira hacia +y con su "arriba" en +z): se invierte la v.
    const geometry = new THREE.PlaneGeometry(1, 1);
    const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    const material = new THREE.MeshBasicMaterial({
      name: PLANE_NAME,
      map: this.#target.texture,
      transparent: true,
      opacity: CONTACT_SHADOW_OPACITY,
      depthWrite: false,
      toneMapped: false,
    });
    this.plane = new THREE.Mesh(geometry, material);
    this.plane.name = "loopita-contact-shadow";
    this.plane.rotation.x = -Math.PI / 2;
    this.plane.visible = false;
    this.plane.renderOrder = -1; // la primera de las transparentes: queda bajo cualquier otra cosa translúcida
    this.plane.raycast = () => {}; // nunca se toca con `pick` (aunque alguien lo intersecte)

    this.#camera.rotation.x = Math.PI / 2; // mira hacia +y, con su "arriba" en +z
    this.#bakeScene.matrixWorldAutoUpdate = false; // las sustitutas llevan la matriz del mundo de su pieza
  }

  /**
   * Hornea la sombra de `meshes` (en coordenadas del mundo, con `matrixWorld` al día) con el encuadre `layout`.
   * Con `layout` nulo o sin mallas, oculta el plano sin dibujar nada. Restaura el destino, el color de borrado y
   * `autoClear` del `WebGLRenderer`.
   */
  bake(gl: THREE.WebGLRenderer, meshes: readonly THREE.Mesh[], layout: ContactShadowLayout | null): void {
    if (!layout || meshes.length === 0) {
      this.hide();
      return;
    }
    this.layout = layout;
    const [cx, cy, cz] = layout.center;
    const half = layout.size / 2;
    const cam = this.#camera;
    cam.left = -half;
    cam.right = half;
    cam.top = half;
    cam.bottom = -half;
    cam.near = 0;
    cam.far = layout.reach;
    cam.position.set(cx, cy, cz);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);

    // Sustitutas: misma geometría (rango de dibujo incluido), matriz del mundo de la pieza, material de profundidad.
    while (this.#proxies.length < meshes.length) {
      const p = new THREE.Mesh(this.#empty, this.#depth);
      p.matrixAutoUpdate = false;
      this.#proxies.push(p);
    }
    this.#bakeScene.clear();
    meshes.forEach((m, i) => {
      const p = this.#proxies[i]!;
      p.geometry = m.geometry;
      p.matrixWorld.copy(m.matrixWorld);
      this.#bakeScene.add(p);
    });

    const prevTarget = gl.getRenderTarget();
    const prevAutoClear = gl.autoClear;
    gl.getClearColor(this.#clear);
    const prevAlpha = gl.getClearAlpha();
    gl.autoClear = false;
    try {
      gl.setClearColor(0x000000, 0);
      gl.setRenderTarget(this.#target);
      gl.clear(true, true, false);
      gl.render(this.#bakeScene, cam);
      // Dos pasadas: horizontal (target → blur) y vertical (blur → target).
      this.#blurH.uniforms.tDiffuse!.value = this.#target.texture;
      this.#quad.material = this.#blurH;
      gl.setRenderTarget(this.#blurTarget);
      gl.clear(true, false, false);
      gl.render(this.#quad, this.#quadCamera);
      this.#blurV.uniforms.tDiffuse!.value = this.#blurTarget.texture;
      this.#quad.material = this.#blurV;
      gl.setRenderTarget(this.#target);
      gl.clear(true, false, false);
      gl.render(this.#quad, this.#quadCamera);
    } finally {
      gl.setRenderTarget(prevTarget);
      gl.setClearColor(this.#clear, prevAlpha);
      gl.autoClear = prevAutoClear;
      this.#bakeScene.clear();
      for (const p of this.#proxies) p.geometry = this.#empty;
    }
    this.bakes++;
    this.plane.position.set(cx, cy, cz);
    this.plane.scale.set(layout.size, layout.size, 1);
    this.plane.updateMatrix();
    this.plane.visible = true;
  }

  hide(): void {
    this.plane.visible = false;
    this.layout = null;
  }

  dispose(): void {
    this.hide();
    this.plane.removeFromParent();
    this.plane.geometry.dispose();
    this.plane.material.dispose();
    this.#target.dispose();
    this.#blurTarget.dispose();
    this.#depth.dispose();
    this.#blurH.dispose();
    this.#blurV.dispose();
    this.#quad.geometry.dispose();
    this.#empty.dispose();
    this.#proxies.length = 0;
  }
}
