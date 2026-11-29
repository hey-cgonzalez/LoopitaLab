/**
 * `@loopitalab/viewer-3d`, parte pura (ADR 0010, secciones 3, 4 y 9). Depende solo de
 * `@loopitalab/pattern-core`. El backend `three` irá en `./three` (T11).
 */
export { buildPartMesh, colorizePartMesh, seedSalt, shapeSignature, stitchSeed } from "./mesh.ts";
export { surfaceFrame } from "./frame.ts";
export { ASYM_GAIN, ASYM_GROUPED_START_FRACTION, ASYM_MAX_ARC_FRACTION, ASYM_MAX_STEP_RATIO, ASYM_MIN_EXCESS, ASYM_MIN_STREAK } from "./asymmetry.ts";
export {
  INFLATE_CONSTRAINT_PASSES,
  INFLATE_CONSTRAINT_TOLERANCE,
  INFLATE_HINGE_LOOP_FRACTION,
  INFLATE_HOOP_MIN,
  INFLATE_HOOP_STRETCH,
  INFLATE_ITERATIONS,
  INFLATE_MAX_RADIAL_GAIN,
  INFLATE_MERIDIAN_MIN,
  INFLATE_MERIDIAN_STRETCH,
  INFLATE_PRESSURE,
  INFLATE_SMOOTHING,
} from "./inflate.ts";
export { STUFFING_CLOSED_MAX_STITCHES, stuffingEligibility, type StuffingEligibility, type StuffingState } from "./stuffing.ts";
export { INVISIBLE_FINISH_MIN_RUN, INVISIBLE_FINISH_SEAM_RATIO, INVISIBLE_FINISH_STITCHES } from "./geometry.ts";
export { RIM_DEPTH_YARNS, RIM_HEIGHT_YARNS, RIM_MAX_BEND_COS, RIM_MIN_APOTHEM_RATIO, RIM_MIN_CHORD_RATIO, RIM_MIN_PIECE_SPAN, RIM_MITER_CLEARANCE, RIM_PINCH_YARNS, RIM_SAMPLES_PER_STITCH, RIM_SECTION_SEGMENTS, RIM_UV_EDGE, RIM_UV_GUARD, RIM_UV_SPAN, RIM_YARN_TO_STITCH_RATIO, rimUvV } from "./rim.ts";
export { AUTO_PLACEMENT_GAP_CM, buildScene } from "./scene.ts";
export { SILHOUETTE_FALLBACK_HEX, profileToSvg, type ProfileSvgOptions } from "./svg.ts";
export {
  LOOP_BACK,
  LOOP_BOTH,
  LOOP_FRONT,
  type Frame,
  type Lod,
  type PartMesh,
  type PartMeshOptions,
  type RingShape,
  type SceneCache,
  type SceneInput,
  type SceneInstance,
  type SceneNote,
  type SceneNoteCode,
  type SceneResult,
  type SceneUpdate,
  type SurfaceLook,
  type Vec3,
} from "./types.ts";
