import { prepareLesson } from './simulation-hooks.js';
import { decodeLessonStrict, unpackVespack } from '@vession/codec';
import { checkCompatibility, PROTOCOL_SUPPORT, VessionError, type IrLesson, type RuntimeSupport } from '@vession/protocol';

/** Existing canonical decoder and bounded offline decompressor, with the same capability gate as delivery. */
export async function decodePlaybackBytes(bytes: Uint8Array, support: RuntimeSupport = PROTOCOL_SUPPORT): Promise<IrLesson> {
  const packed = bytes[0] === 0x56 && bytes[1] === 0x50 && bytes[2] === 0x4b && bytes[3] === 0;
  const canonical = packed ? await unpackVespack(bytes) : bytes;
  const lesson = decodeLessonStrict(canonical);
  const compatibility = checkCompatibility({
    major: canonical[4]!, minor: canonical[5]!, requiredCapabilities: lesson.metadata.requiredCapabilities,
  }, support);
  if (!compatibility.ok) throw new VessionError(compatibility.code, '/metadata/requiredCapabilities', compatibility.message);
  await prepareLesson(lesson);
  return lesson;
}
