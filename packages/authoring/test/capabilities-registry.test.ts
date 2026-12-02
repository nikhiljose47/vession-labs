import { readFileSync } from 'node:fs';
import { MANDATORY_CAPABILITIES, PROTOCOL_SUPPORT } from '@vession/protocol';
import { describe, expect, it } from 'vitest';
import { AUTHORING_OPS } from '../src/fields.js';

/** R01: knowledge/capabilities.json is derived from code; drift fails here. */
describe('knowledge/capabilities.json', () => {
  it('equals what the protocol and authoring packages declare', () => {
    const file = JSON.parse(readFileSync(new URL('../../../knowledge/capabilities.json', import.meta.url), 'utf8'));
    expect(file.wire).toEqual({ major: PROTOCOL_SUPPORT.major, maxMinor: PROTOCOL_SUPPORT.maxMinor });
    expect(file.capabilities).toEqual([...PROTOCOL_SUPPORT.capabilities]);
    expect(file.mandatory).toEqual([...MANDATORY_CAPABILITIES]);
    expect(file.authoringOps).toEqual(Object.keys(AUTHORING_OPS));
  });
});
