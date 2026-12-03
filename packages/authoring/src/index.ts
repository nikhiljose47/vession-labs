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
