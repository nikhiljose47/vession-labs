import { describe, expect, it } from 'vitest';
import { decodeEnvelope, encodeEnvelope, REQUIRED_SECTIONS, type Section } from '@vession/codec';

/** Independent review finding #12: the encoder must never write bytes its own decoder rejects. */
const required = (): Section[] => REQUIRED_SECTIONS.map((id) => ({ id, body: Uint8Array.from([0x80]) }));

describe('envelope encoder emits only decodable section IDs', () => {
  it('refuses reserved required-section IDs 8..127', () => {
    expect(() => encodeEnvelope([...required(), { id: 50, body: new Uint8Array(0) }])).toThrow(/reserved/);
  });
  it('refuses section ID 0', () => {
    expect(() => encodeEnvelope([...required(), { id: 0, body: new Uint8Array(0) }])).toThrow(/reserved|invalid/);
  });
  it('still writes ignorable extension sections, and the decoder reads them back', () => {
    const bytes = encodeEnvelope([...required(), { id: 128, body: Uint8Array.from([9]) }]);
    expect([...decodeEnvelope(bytes).sections.get(128)!]).toEqual([9]);
  });
});
