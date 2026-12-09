// Visual looks for Create videos, as data only. Add a look here and every compatible template offers it.
// purposeIds: '*' or the purposes it suits. ready stays false until the recipe renders real frames; the UI then
// labels it a draft and never shows a mock preview. Colours are #RRGGBB.

const look = (id, displayName, why, tokens, motionPresetIds, extra = {}) => Object.freeze({
  id, version: 1, displayName, why, tokenSet: Object.freeze(tokens), motionPresetIds,
  assetFamilyIds: [], purposeIds: '*', supportedLayouts: ['16:9', '9:16'], providedCapabilities: [], ready: false, ...extra,
});

export const LOOKS = Object.freeze([
  look('editorial-cartoon', 'Editorial cartoon', 'Good for telling a story with characters and places.',
    { background: '#FFF4E0', ink: '#1F2933', accent: '#E4572E', surface: '#BFE3F0' }, ['enter', 'drift', 'camera-push'], { assetFamilyIds: ['editorial'] }),
  look('product-showcase', 'Clean product showcase', 'Good for showing a product, its benefits and one next step.',
    { background: '#F7F8FA', ink: '#111827', accent: '#2563EB', surface: '#FFFFFF' }, ['enter', 'reveal', 'camera-push'], { assetFamilyIds: ['product'] }),
  look('whiteboard', 'Whiteboard', 'Good for explaining one idea step by step.',
    { background: '#FFFFFF', ink: '#000000', accent: '#000000', surface: '#FFFFFF' }, ['draw', 'highlight']),
]);
