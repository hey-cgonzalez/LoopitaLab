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
    "Vista aproximada. La forma y el tamaño reales dependen de tu tensión, la lana y el relleno. El relleno redondea la pieza y puede cambiar sus medidas. El amigurumi se teje más apretado que una muestra plana: teje una muestra con tu ganchillo para comprobar. El halo y el brillo de la fibra son una aproximación visual. La pelusa del mohair y de las lanas peludas no se dibuja. El relleno que ves es estimado: lo dibujamos solo en piezas que empiezan y terminan cerradas, y no sabe cuánto vas a rellenar. El relleno cambia la forma y el tamaño; las medidas que mostramos son sin relleno.",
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
  rellenoExplicacion:
    "Dibujamos relleno solo en las piezas que empiezan y terminan cerradas (por ejemplo, una bola o una cabeza). No sabe cuánto vas a rellenar: es una estimación.",
  rellenoGlobal: "Ver sin relleno",
  rellenoGlobalAyuda: "Muestra las piezas sin relleno. No cambia el diseño.",
  rellenoParte: "Ver esta pieza sin relleno (solo ahora)",
  rellenoParteAyuda: "Vale solo en esta sesión: al recargar la página vuelve el relleno estimado.",
  rellenoParteActiva: (name: string) => `${name} se muestra sin relleno.`,
  rellenoParteInactiva: (name: string) => `${name} se muestra con relleno estimado.`,
  sinRelleno: "sin relleno",
  conRellenoEstimado: "Con relleno estimado",
  siluetaEtiqueta: "Silueta sin relleno",
  siluetaSinRelleno: "Las siluetas se muestran sin relleno: el relleno estimado solo se ve en la vista 3D.",
  avisosTitulo: "Avisos de la vista 3D",
  estimacion: "estimación",
  supuesto: "supuesto",
  muestraSupuesta: "Las medidas y la forma usan una muestra supuesta: teje una muestra para comprobar.",
  seleccion: "Punto elegido",
  sinSeleccion: "Toca la pieza para ver la vuelta y el punto.",
} as const;

/**
 * "≈ 12 cm de alto, ≈ 8 cm de ancho, estimación" (sección 7), con "supuesto" si la muestra es supuesta y "sin relleno" si
 * la pieza se dibuja con relleno estimado (R5: las medidas salen siempre del perfil, nunca de la malla inflada).
 */
export function measureText(heightCm: number, widthCm: number, assumed: boolean, unstuffed = false): string {
  const cm = (x: number) => (Number.isFinite(x) ? (Math.round(x * 10) / 10).toLocaleString("es-CL") : "—");
  return `≈ ${cm(heightCm)} cm de alto, ≈ ${cm(widthCm)} cm de ancho${unstuffed ? `, ${VIEWER_3D_TEXTS.sinRelleno}` : ""}, ${VIEWER_3D_TEXTS.estimacion}${assumed ? `, ${VIEWER_3D_TEXTS.supuesto}` : ""}`;
}
