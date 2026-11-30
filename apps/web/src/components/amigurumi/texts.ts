/**
 * Textos del visor 3D amigurumi (ADR 0010, secciones 5 a 8; enmienda C-11). Redacción provisional de `visor-3d`:
 * el texto final lo redacta `documentador` y lo valida `experto-tejido` (sección 7).
 */
export const VIEWER_3D_TEXTS = {
  /**
   * Aviso de prototipo digital (regla de oro 8; enmienda C-11, F4-44, F4-54 y F4-79): siempre visible junto al
   * visor y sin botón para cerrarlo.
   */
  avisoPrototipo:
    "Vista aproximada: la forma y el tamaño reales cambian con tu tensión, la lana y el relleno. El amigurumi suele tejerse más apretado que una muestra plana, así que teje una muestra con tu ganchillo. El relleno es una estimación y solo se dibuja en piezas cerradas; las medidas son sin relleno. El halo y el brillo de la fibra son aproximados, y la pelusa del mohair no se dibuja.",
  etiquetaLienzo: "Vista 3D del amigurumi. Flechas: girar; + y −: acercar y alejar; 0: volver a la vista inicial.",
  cargando: "Cargando la vista 3D…",
  actualizando: "Actualizando 3D…",
  coloresPlanos: "Colores planos",
  coloresPlanosAyuda: "Muestra cada lana solo con su color, sin el halo ni el brillo de la fibra. No cambia el diseño.",
  nivel: "Detalle",
  nivelRelieve: "Relieve del punto",
  nivelLiso: "Liso",
  nivelForzado: "La escena tiene muchos puntos: el 3D se dibuja liso para seguir fluido.",
  sobreRecomendado: "Esta escena supera los puntos recomendados: la vista previa puede ir más lenta. El editor sigue igual.",
  sobreTope:
    "Esta escena tiene demasiados puntos para armar el 3D sin trabar la página. Se muestran las siluetas de las piezas; editar y guardar siguen igual.",
  sinWebgl: "Este navegador no tiene WebGL 2, así que no se puede mostrar la vista 3D. Se muestran las siluetas de las piezas.",
  contextoPerdido: "Se perdió la vista 3D (el navegador liberó la tarjeta gráfica). Se muestran las siluetas mientras se recupera.",
  soloEn3d: "Las siluetas usan el color plano de cada lana: el halo y el brillo solo se ven en la vista 3D.",
  medidasTitulo: "Medidas",
  /*
   * Relleno estimado (R5, ADR 0015, sección 7). Redacción provisional de `frontend-editor`: el texto final lo redacta
   * `documentador` y lo valida `experto-tejido`.
   */
  rellenoEtiqueta: "Relleno estimado",
  rellenoExplicacion: "Solo en piezas que empiezan y terminan cerradas, como una bola o una cabeza. No sabe cuánto vas a rellenar.",
  rellenoGlobal: "Ver sin relleno",
  rellenoGlobalAyuda: "Muestra las piezas sin relleno. No cambia el diseño.",
  rellenoParte: "Ver esta pieza sin relleno (solo por ahora)",
  rellenoParteAyuda: "Vale solo en esta sesión: al recargar, vuelve el relleno estimado.",
  rellenoParteActiva: (name: string) => `${name} se muestra sin relleno.`,
  rellenoParteInactiva: (name: string) => `${name} se muestra con relleno estimado.`,
  sinRelleno: "sin relleno",
  conRellenoEstimado: "con relleno estimado",
  siluetaEtiqueta: "Silueta sin relleno",
  siluetaSinRelleno: "Las siluetas no llevan relleno: el relleno estimado solo se ve en la vista 3D.",
  avisosTitulo: "Avisos de la vista 3D",
  estimacion: "estimación",
  estimado: "estimado",
  supuesto: "supuesto",
  muestraSupuesta: "Las medidas y la forma usan una muestra supuesta: teje una muestra para comprobar.",
  seleccion: "Punto elegido",
  sinSeleccion: "Toca la pieza para ver la vuelta y el punto.",
} as const;

/**
 * "≈ 12 cm de alto, ≈ 8 cm de ancho, estimación" (sección 7), con "supuesto" si la muestra es supuesta. Si la pieza se
 * dibuja con relleno estimado (R5; las medidas salen siempre del perfil, nunca de la malla inflada), "≈ 12 cm de alto y
 * ≈ 8 cm de ancho (estimado, sin relleno)". `spoken`: "aprox." en vez de "≈" (para el lector de pantalla).
 */
export function measureText(heightCm: number, widthCm: number, assumed: boolean, unstuffed = false, spoken = false): string {
  const cm = (x: number) => (Number.isFinite(x) ? (Math.round(x * 10) / 10).toLocaleString("es-CL") : "—");
  const approx = spoken ? "aprox." : "≈";
  if (unstuffed) return `${approx} ${cm(heightCm)} cm de alto y ${approx} ${cm(widthCm)} cm de ancho (${VIEWER_3D_TEXTS.estimado}, ${VIEWER_3D_TEXTS.sinRelleno}${assumed ? `, ${VIEWER_3D_TEXTS.supuesto}` : ""})`;
  return `${approx} ${cm(heightCm)} cm de alto, ${approx} ${cm(widthCm)} cm de ancho, ${VIEWER_3D_TEXTS.estimacion}${assumed ? `, ${VIEWER_3D_TEXTS.supuesto}` : ""}`;
}
