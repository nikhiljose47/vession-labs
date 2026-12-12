// CF03.5 FIXTURE replies: deterministic sample answers written by the test author for the "A Special Delivery" brief.
// They are NOT external-AI output. They exist so the workflow can be exercised and shown end to end; every one is labelled in the UI,
// and the real-AI gate stays PARTIAL until the owner pastes a genuine reply.
import { depDigest, FRAMINGS } from './cf035-core.mjs';

const SCENES_A = [
  // id, seq, purpose, seconds, location, world, cast, props, actions, wardrobe, holds
  ['sc-gift-idea', 'seq-home', 'Maya decides on a surprise gift for her friend Priya', 16, 'home', 'room', ['maya'], ['notebook'], ['search', 'notice'], 'student-default', {}],
  ['sc-making', 'seq-home', 'She writes a note and slips it into the gift', 18, 'home', 'room', ['maya'], ['notebook'], ['reach', 'grasp', 'lift'], 'student-default', { notebook: 'maya' }],
  ['sc-packing', 'seq-home', 'She packs the gift into a parcel and ties it', 20, 'home', 'room', ['maya'], ['parcel'], ['pack-parcel', 'relief'], 'student-default', { parcel: 'maya' }],
  ['sc-leaving', 'seq-home', 'Maya picks up the parcel and leaves the house', 14, 'home', 'room', ['maya'], ['parcel'], ['carry-parcel', 'turn-and-leave'], 'student-default', { parcel: 'maya' }],
  ['sc-garden-walk', 'seq-journey', 'She walks the garden path, parcel held close', 22, 'garden', 'courtyard', ['maya'], ['parcel'], ['walk-with-notebook'], 'student-default', { parcel: 'maya' }],
  ['sc-obstacle', 'seq-journey', 'A fallen branch blocks the path; she steps over it carefully', 18, 'garden', 'courtyard', ['maya'], ['parcel'], ['step-over'], 'student-default', { parcel: 'maya' }],
  ['sc-street', 'seq-journey', 'She turns onto the street toward Priya\'s house', 20, 'street', 'street', ['maya'], ['parcel'], ['walk-with-notebook', 'arrive'], 'student-default', { parcel: 'maya' }],
  ['sc-door', 'seq-arrival', 'Maya reaches the door and knocks', 14, 'friend-home', 'room', ['maya'], ['parcel'], ['knock', 'open-door'], 'student-default', { parcel: 'maya' }],
  ['sc-handover', 'seq-arrival', 'She hands the parcel to Priya', 18, 'friend-home', 'room', ['maya'], ['parcel'], ['hand-over'], 'student-default', { parcel: 'priya' }],
  ['sc-joy', 'seq-arrival', 'Priya opens it; both smile', 20, 'friend-home', 'room', ['maya'], ['parcel'], ['joy-reaction', 'look-around'], 'student-default', { parcel: 'priya' }],
];
const SEQ_A = { 'seq-home': 'Maya prepares the gift', 'seq-journey': 'The journey, with one small obstacle', 'seq-arrival': 'The delivery and the reaction' };

// CF04 sample: a 40 s street delivery (one world, two characters). Same capability catalogue; routed by brief.fixture.
const SCENES_S = [
  ['sc-arrive', 'seq-street', 'Maya carries the parcel along the street to the door', 12, 'street', 'street', ['maya', 'priya'], ['parcel'], ['arrive'], 'student-default', { parcel: 'maya' }],
  ['sc-knock', 'seq-street', 'She stops at the door and knocks three times', 8, 'street', 'street', ['maya', 'priya'], ['parcel'], ['knock'], 'student-default', { parcel: 'maya' }],
  ['sc-handover', 'seq-street', 'Priya comes up the street and Maya hands her the parcel', 10, 'street', 'street', ['maya', 'priya'], ['parcel'], ['hand-over'], 'student-default', { parcel: 'priya' }],
  ['sc-joy', 'seq-street', 'Both of them are delighted', 10, 'street', 'street', ['maya', 'priya'], ['parcel'], ['joy-reaction'], 'student-default', { parcel: 'priya' }],
];
const SEQ_S = { 'seq-street': 'Maya delivers a parcel to her friend Priya' };
// CF04 sample: a 90 s three-world delivery (room, garden, street) built by the same lowering. FIXTURE, not external AI.
const SCENES_M = [
  ['sc-pack', 'seq-home', 'Maya packs a gift into a parcel at her desk', 14, 'home', 'room', ['maya'], ['parcel'], ['pack-parcel'], 'student-default', { parcel: 'maya' }],
  ['sc-leave', 'seq-home', 'She picks up the parcel and leaves the room', 10, 'home', 'room', ['maya'], ['parcel'], ['carry-parcel'], 'student-default', { parcel: 'maya' }],
  ['sc-path', 'seq-journey', 'She walks down the garden path with the parcel', 14, 'garden', 'courtyard', ['maya'], ['parcel'], ['carry-parcel'], 'student-default', { parcel: 'maya' }],
  ['sc-branch', 'seq-journey', 'A fallen branch lies across the path and she steps over it', 10, 'garden', 'courtyard', ['maya'], ['parcel'], ['step-over'], 'student-default', { parcel: 'maya' }],
  ['sc-arrive', 'seq-arrival', 'She comes along the street to the door', 12, 'street', 'street', ['maya', 'priya'], ['parcel'], ['arrive'], 'student-default', { parcel: 'maya' }],
  ['sc-knock', 'seq-arrival', 'She knocks three times', 8, 'street', 'street', ['maya', 'priya'], ['parcel'], ['knock'], 'student-default', { parcel: 'maya' }],
  ['sc-handover', 'seq-arrival', 'Priya arrives and Maya hands her the parcel', 10, 'street', 'street', ['maya', 'priya'], ['parcel'], ['hand-over'], 'student-default', { parcel: 'priya' }],
  ['sc-joy', 'seq-arrival', 'Both are delighted', 8, 'street', 'street', ['maya', 'priya'], ['parcel'], ['joy-reaction'], 'student-default', { parcel: 'priya' }],
];
const SEQ_M = { 'seq-home': 'Maya prepares the gift', 'seq-journey': 'The journey, with one small obstacle', 'seq-arrival': 'The delivery and the reaction' };
let SCENES = SCENES_A, SEQ = SEQ_A;
export function fixtureReply(d, inv, stage) {
  [SCENES, SEQ] = d.brief?.fixture === 'street-short' ? [SCENES_S, SEQ_S] : d.brief?.fixture === 'delivery-multi' ? [SCENES_M, SEQ_M] : [SCENES_A, SEQ_A];
  if (stage === 1) {
    const seqs = Object.keys(SEQ).map((id) => ({ id, goal: SEQ[id], scenes: SCENES.filter((s) => s[1] === id).map((s) => ({ id: s[0], purpose: s[2], seconds: s[3], location: s[4] })) }));
    return JSON.stringify({ schemaVersion: 1, productionId: d.productionId, baseRevision: d.revision, stage: 1, targetIds: [], dependencyDigest: depDigest(d, 1), proposals: [{
      ...(d.brief?.fixture === 'delivery-multi' ? { title: 'The Gift Run', synopsis: 'Maya packs a parcel, carries it through the garden past a fallen branch, and hands it to her friend in the street.' } : d.brief?.fixture === 'street-short' ? { title: 'The Parcel at the Door', synopsis: 'Maya carries a parcel along the street, knocks, and hands it to her friend Priya.' } : { title: 'A Special Delivery', synopsis: 'Maya prepares a surprise gift, carries it across a garden and a street, and delivers it to her friend.' }),
      script: d.brief?.fixture === 'delivery-multi' ? 'Maya packs a gift at her desk and sets off. In the garden she steps over a fallen branch. In the street she knocks, Priya comes up, and Maya hands her the parcel. Both smile.' : d.brief?.fixture === 'street-short' ? 'Maya walks along the street with a parcel for her friend Priya. At the door she knocks three times. Priya walks up, Maya hands her the parcel, and both of them smile.' : 'Maya wants to surprise her friend Priya. She writes a note, packs the gift into a parcel, and sets out. In the garden a fallen branch blocks the path; she steps over it, careful with the parcel. At Priya\'s door she knocks, hands over the parcel, and Priya opens it. Both of them smile.',
      characters: [{ id: 'maya', name: 'Maya', role: 'traveller' }, { id: 'priya', name: 'Priya', role: 'friend' }], beats: ['decision', 'preparation', 'departure', 'obstacle', 'arrival', 'emotional payoff'], sequences: seqs }] });
  }
  if (stage === 2) return JSON.stringify({ schemaVersion: 1, productionId: d.productionId, baseRevision: d.revision, stage: 2, targetIds: d.scenes.map((s) => s.id), dependencyDigest: depDigest(d, 2),
    proposals: d.scenes.map((s) => { const f = SCENES.find((x) => x[0] === s.id); return f ? { sceneId: s.id, world: f[5], cast: f[6], props: f[7], actions: f[8], wardrobe: { maya: f[9] }, holds: f[10], changes: f[0] === 'sc-handover' ? [{ kind: 'ownership', what: 'parcel', to: 'priya' }] : [], look: f[5] === 'courtyard' ? 'natural-overcast' : 'warm-illustrated', ambience: f[5] === 'courtyard' ? 'garden birds' : f[5] === 'street' ? 'street air' : 'room tone', unmet: [] } : null; }).filter(Boolean) });
  if (stage === 3) {
    const purposes = ['establishing', 'action', 'detail', 'reaction', 'action', 'payoff'];
    return JSON.stringify({ schemaVersion: 1, productionId: d.productionId, baseRevision: d.revision, stage: 3, targetIds: d.scenes.map((s) => s.id), dependencyDigest: depDigest(d, 3),
      proposals: d.scenes.map((s) => {
        const n = s.seconds >= 18 ? 3 : 2, len = +(s.seconds / n).toFixed(2);
        const acts = s.actionList?.length ? s.actionList : [null];
        return { sceneId: s.id, shots: Array.from({ length: n }, (_, i) => ({ id: `${s.id.replace('sc-', 'sh-')}-${i + 1}`, purpose: purposes[(i + s.id.length) % purposes.length], subject: i === 1 && s.props.length ? s.props[0] : 'maya', framing: FRAMINGS[(i + 1) % 3] === 'insert' && !s.props.length ? 'medium' : FRAMINGS[(i + s.id.length) % 3], action: acts[i % acts.length], camera: { side: i % 2 ? 'three-quarter' : 'side', move: i === n - 1 ? 'push-in' : 'static' }, start: +(i * len).toFixed(2), end: i === n - 1 ? s.seconds : +((i + 1) * len).toFixed(2), cast: s.cast, props: s.props })) };
      }) });
  }
  if (stage === 4) { const shots = d.scenes.flatMap((s) => s.shots); return JSON.stringify({ schemaVersion: 1, productionId: d.productionId, baseRevision: d.revision, stage: 4, targetIds: [], dependencyDigest: depDigest(d, 4), proposals: shots.length ? [{ id: 'f-1', target: shots[0].id, severity: 'minor', rationale: 'The opening shot could dwell a little longer before the first action.', patch: { op: 'set-shot', shot: shots[0].id, framing: 'wide' } }] : [{ id: 'f-0', target: d.scenes[0]?.id ?? 'x', severity: 'info', rationale: 'No shots to review yet.' }] }); }
  return null;
}
