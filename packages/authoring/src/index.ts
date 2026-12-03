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
