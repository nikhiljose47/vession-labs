// The snapshot format now lives in the codec, shared with `vession inspect --json`.
// Re-exported under the original names so existing goldens and tests are unchanged.
export { lessonToJson as irToJson, lessonSnapshot } from '@vession/codec';
