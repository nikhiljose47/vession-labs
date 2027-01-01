export { compile, type CompileOptions, type CompileResult, type CompileStats, type OptimizationResult } from './compile.js';
export { optimize, type OptimizeReport } from './optimize.js';
export { semanticTimeline, firstDifference, DEFAULT_STYLE } from './equivalence.js';
export { mapStringRefs, compactStrings } from './strings.js';
export { parseStrictJson, utf8Length, MAX_SOURCE_BYTES, MAX_JSON_DEPTH, type JsonParseResult } from './json.js';
export { LESSON_SCHEMA } from './schema.js';
export { validateSchema } from './schema-validate.js';
export { lower, type Lowered, type SourceMap } from './lower.js';
export { toSourcePath, mapDiagnostics } from './source-paths.js';
export { KIND_NAMES, AUTHORING_OPS, OP_FIELD_KEYS, EXTENDED_KEYS, type KindName } from './fields.js';
export type * from './source.js';
export { liftLesson, liftBytes, type LiftResult } from './lift.js';
export { convertProposal, isProposal, PROPOSAL_FORMAT, type ProposalConversion } from './proposal.js';
export {
  parseSemantic, compileSemantic, VSI_VERSION, VSI_LIMITS, VSI_AUDIENCES, VSI_THEMES, VSI_VIEWS,
  type SemanticParse, type SemanticCompile, type SemanticCounts, type SemanticDocument,
  type SemanticAudience, type SemanticTheme, type SemanticView,
} from './semantic.js';
export {
  draw2d, STYLE_PROFILES, STYLE_PROFILE_NAMES, TEXT_SIZES, estimateTextWidth, wrapText,
  roundedRectPath, smoothPath, calloutPath, hatchPath,
  type StyleProfile, type StyleProfileName, type Point, type Box, type DrawOptions, type TextRole, type CardContent, type TableSpec,
} from './draw2d.js';
export {
  carRecipe, jetCoreRecipe, modelPlacement, viewCamera, orbitTrack, cameraMove, cameraFocus, pinLabel, cutaway, ringInstance, spinTrack, moveTrack, labelPart, MATERIALS_3D,
  type CarOptions, type FocusOptions, type PinOptions, type JetCoreOptions, type ModelPlacement, type MaterialRecipe, type Recipe3d, type Recipe3dEvent, type View3d, type Vec3m,
} from './recipes3d.js';
export { mediaEmitter, assertMediaBudget, MEDIA_LIMITS, MEDIA_RECIPE_VERSION, type MediaRecipe, type MediaBuild, type MediaKind } from "./media3d.js";
export { bakeTracks, type BakeTransform, type BakeOptions, type BakedMotion } from './bake3d.js';
export { conveyorDiverter, type ConveyorOptions, type ConveyorRecipe } from './conveyor3d.js';
export {
  environmentPreset, lightingPreset, groundPath, alongPath, repeatSpaced, onSurface, relativeTo, seededRandom,
  ENVIRONMENT_PRESETS, ENVIRONMENT_LAYERS, LIGHTING_PRESETS, ENVIRONMENT_TRIANGLE_BUDGET, PLACEMENT_LIMIT, SCENE_MATERIALS,
  type EnvironmentPreset, type EnvironmentLayer, type EnvironmentOptions, type EnvironmentBuild, type LightingPreset, type LightingBuild,
  type GroundPath, type Placed3d,
} from './scene3d.js';
export {
  sampledTrack, countTracks, meshPhaseDeg, gearPair, crankSliderMachine, coupledEmitters, flowArrow, showDuring, SCENE_TRACK_LIMIT,
  type SampledTrackOptions, type GearPairOptions, type GearPair, type CrankSliderOptions, type CrankSliderMachine, type RunSegment,
  type StrokeWindow, type MachineRun, type FlowWindow, type CoupledEmitOptions,
} from './behaviour3d.js';
export {
  mechanism, speedSchedule, startRunStop, MECHANISM_LIMITS,
  type MechanismSpec, type BodySpec, type BodyKind, type MechanismAxis, type RelationSpec, type SpeedStage, type MechanismMarker, type MechanismRun, type Mechanism,
} from './mechanism3d.js';
export {
  composeMechanism, motorGearbox, beltDrive, openBeltLoop, beltConveyor, crankPress, statusLamp, TECH_MATERIALS, eventTriangles,
  type MachineDetail, type MechanismFragment, type ComposedMechanism, type MotorGearboxOptions, type BeltDriveOptions, type BeltConveyorOptions, type BeltConveyorFragment, type CrankPressOptions,
} from './machines3d.js';
export {
  DETAIL_MATERIALS, DETAIL_TRIANGLES, AXIS_Z, roundedRectProfile, roundedBox, chamferedBox, steelSection, hexBolt, boltCircle, boltRect,
  pillowBlock, flangedPulley, motorFrame, outlineBox, MOTOR_FRAME_TRIANGLES, type DetailAxis, type SectionKind,
} from './detail3d.js';
export {
  titleScene, theoryScene, sidePanel, splitViewMove, easeStages, presentationIssues, PRESENT_TEXT,
  type PresentScene, type TheoryLine, type SidePanel, type PresentationIssue,
} from './present2d.js';
export {
  smoothSpeed, boundsOf, unionBounds, frameBounds, shotCamera, moveToShot, splitLayout, focusOutline, dipToWhite, beatTimeline,
  FULL_BOARD, SPEAKING_RATE_WPS,
  type SpeedKey, type SmoothSpeed, type Bounds3, type BoardRegion, type Shot, type SplitLayout, type FocusOutline, type BeatMode, type BeatSpec, type TimedBeat,
} from './teach3d.js';
export {
  solvedCube, applyMove, applyMoves, invertMove, invertMoves, verifyScrambleInverse, cubeGraspAnchors, cubeProblems, isSolved, cubeRecipe, assertVariantCompatible, cubeTurnSchedule, assertTurnsDoNotOverlap, CUBE_FACES, CUBE_MOVES, CUBE_LIMITS, FACE_NORMAL, FACE_RGB,
  type CubeFace, type CubeState, type Cubie, type Sticker, type CubeOptions, type CubeRecipe, type CubeVariant, type CubeTurn,
} from './cube3d.js';
export {
  vehicleModel, vehicleRecipe, checkVehicleSpec, stoppingDistance, VEHICLE_LIMITS,
  type VehicleSpec, type DrivePlan, type DriveSegment, type Vehicle, type VehicleState, type VehicleRecipe, type VehicleOptions, type VehicleAnchor, type WheelName,
} from './vehicle3d.js';
