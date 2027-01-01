// @vitest-environment jsdom
// Sound that starts with Play (`autoVoice`). The speech engine is a stub: whether a device really speaks is a separate check in a browser.
import { readFileSync } from 'node:fs';
import { AssetKind, Op, type IrLesson } from '@vession/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ev, lessonOf, oneScene, reflow } from '../../test-fixtures/src/builders.js';
import { localVoice } from '../src/local-voice.js';
import { createPlayer } from '../src/client.js';
import type { ClientOptions } from '../src/client-api.js';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); vi.unstubAllGlobals(); });

const voice = (name: string, lang: string, localService = true) => ({ name, lang, localService }) as SpeechSynthesisVoice;
function engine(voices: SpeechSynthesisVoice[]) {
  const target = new EventTarget();
  const e = Object.assign(target, { voices, getVoices: () => e.voices, speak: vi.fn(), cancel: vi.fn() });
  vi.stubGlobal('speechSynthesis', e);
  return e;
}
function lesson(cues = true): IrLesson {
  const base = oneScene([reflow(0, 1, 2), ev(10, Op.SET_TEXT, [1, 1])], 600);
  return lessonOf(base.scenes, cues ? { narration: [{ cueId: 1, sceneId: 1, startTick: 0, durationTicks: 100, textStringId: 1, audioAssetId: null, offsetTicks: 0 }] } : {});
}
function mount(l: IrLesson, autoVoice?: boolean) {
  const host = document.createElement('div'); document.body.append(host);
  player = mountPlayer(host, l, { showAdvancedControls: true, ...(autoVoice === undefined ? {} : { autoVoice }) });
  return { p: player, sound: host.querySelector<HTMLButtonElement>('button[aria-label="Narration sound"]') };
}

describe('localVoice', () => {
  const pick = (locale: string, ...all: SpeechSynthesisVoice[]) => localVoice({ getVoices: () => all } as unknown as SpeechSynthesis, locale)?.name ?? null;
  it('takes a woman\'s voice, the same accent first, and never a network voice', () => {
    expect(pick('en-IN', voice('Microsoft David', 'en-US'), voice('Microsoft Neerja Online (Natural)', 'en-IN', false), voice('Microsoft Zira', 'en-US'), voice('Microsoft Ravi', 'en-IN'), voice('Microsoft Heera', 'en-IN'))).toBe('Microsoft Heera');
    expect(pick('hi-IN', voice('Samantha', 'en-US'))).toBeNull(); expect(localVoice(undefined, 'en-IN')).toBeNull();
  });
  it('iPhone: another accent before a man\'s voice, and the better version of a voice', () => {
    expect(pick('en-IN', voice('Rishi', 'en-IN'), voice('Albert', 'en-US'), voice('Samantha', 'en-US'))).toBe('Samantha');
    expect(pick('en-US', voice('Samantha', 'en-US'), voice('Samantha (Enhanced)', 'en-US'))).toBe('Samantha (Enhanced)');
  });
  it('Android: names without a hint are used by accent; a man\'s voice is used when it is the only one', () => {
    expect(pick('en-IN', voice('English United States', 'en_US'), voice('English India', 'en_IN'))).toBe('English India'); expect(pick('en-IN', voice('Microsoft Ravi', 'en-IN'))).toBe('Microsoft Ravi');
  });
});

describe('autoVoice', () => {
  it('is silent until Play, then uses the voice of the device', () => {
    engine([voice('Zira', 'en-US')]); const { p, sound } = mount(lesson(), true);
    expect(sound).not.toBeNull(); expect(p.getState().voiceMode).toBe('none'); p.play(); expect(p.getState().voiceMode).toBe('tts');
  });
  it('omitted: nothing changes for existing hosts', () => {
    engine([voice('Zira', 'en-US')]); const { p, sound } = mount(lesson()); p.play(); expect(p.getState().voiceMode).toBe('none'); expect(sound).toBeNull();
  });
  it('never overrides the learner: Text only stays, and mute stays', () => {
    engine([voice('Zira', 'en-US')]); const { p, sound } = mount(lesson(), true); p.setVoiceMode('none'); p.play(); expect(p.getState().voiceMode).toBe('none');
    sound!.click(); expect(p.getState()).toMatchObject({ voiceMode: 'tts', muted: false }); sound!.click(); p.pause(); p.play(); expect(p.getState().muted).toBe(true);
  });
  it('starts when the browser lists its voices late, and plays as text when there is none', () => {
    const e = engine([]); const { p } = mount(lesson(), true); p.play(); expect(p.getState().voiceMode).toBe('none');
    e.voices = [voice('Kalpana', 'hi-IN')]; e.dispatchEvent(new Event('voiceschanged')); expect(p.getState().voiceMode).toBe('none');
    e.voices = [voice('Zira', 'en-US')]; e.dispatchEvent(new Event('voiceschanged')); expect(p.getState().voiceMode).toBe('tts');
  });
  it('a lesson with no words has no sound button', () => { engine([voice('Zira', 'en-US')]); const { p, sound } = mount(lesson(false), true); p.play(); expect(p.getState().voiceMode).toBe('none'); expect(sound).toBeNull(); });
});

describe('client app (simple controls)', () => {
  const bytes = new Uint8Array(readFileSync('packages/test-fixtures/golden/v1/features.ves'));
  async function client(options: Partial<ClientOptions>) {
    const host = document.createElement('div'); document.body.append(host);
    const handle = createPlayer(host, { approvedOrigins: [], showAdvancedControls: false, ...options }); await handle.load({ bytes });
    return { handle, button: (name: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`) };
  }
  it("voiceMode 'auto': the Play button starts the sound, and the sound button turns it off", async () => {
    engine([voice('Kalpana', 'hi-IN')]); const { handle, button } = await client({ voiceMode: 'auto' });
    expect(handle.getState().voiceMode).toBe('none'); button('Play lesson')!.click(); expect(handle.getState().voiceMode).toBe('tts');
    button('Narration sound')!.click(); expect(handle.getState().muted).toBe(true); handle.destroy();
  });
  it('omitted: silent, as in earlier versions', async () => {
    engine([voice('Kalpana', 'hi-IN')]); const { handle, button } = await client({}); button('Play lesson')!.click();
    expect(handle.getState().voiceMode).toBe('none'); expect(button('Narration sound')).toBeNull(); handle.destroy();
  });
});

describe('a lesson with a recording', () => {
  const recorded = { ...lesson(), assets: [{ id: 1, kind: AssetKind.AUDIO }] } as unknown as IrLesson;
  const start = (resolveAudioAsset?: () => Promise<null>) => { const host = document.createElement('div'); document.body.append(host); player = mountPlayer(host, recorded, { showAdvancedControls: false, autoVoice: true, ...(resolveAudioAsset ? { resolveAudioAsset } : {}) }); player.play(); return player.getState().voiceMode; };
  it('plays the recording when its files can be reached', () => { engine([voice('Zira', 'en-US')]); expect(start(async () => null)).toBe('recorded'); });
  it('uses the device voice when they cannot', () => { engine([voice('Zira', 'en-US')]); expect(start()).toBe('tts'); });
});

it('unlocks speech inside the press of Play, once', () => {
  const e = engine([voice('Zira', 'en-US')]); vi.stubGlobal('SpeechSynthesisUtterance', class { volume = 1; constructor(readonly text: string) {} });
  const { p } = mount(lesson(), true); expect(e.speak).not.toHaveBeenCalled(); p.play(); expect(e.speak.mock.calls[0]![0]).toMatchObject({ volume: 0 }); p.pause(); p.play(); expect(e.speak.mock.calls.filter(([u]) => u.volume === 0)).toHaveLength(1);
});
