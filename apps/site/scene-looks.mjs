// The six scene layouts and the six colour themes of a Teacher lesson (experimental, look/2). Pure data and functions: no DOM, no network, no AI.
// A theme is chosen once for a lesson. A layout is chosen for each scene by what the scene teaches: the AI names it in its "teaching" entry, and it decides
// only how much of the board the drawing may use and whether the tutor stands in that scene. It is authoring data: nothing here reaches the .ves file.

/** `tutor: false` gives the whole width to the drawing; the words then sit in a note under the heading. */
export const SCENE_LAYOUTS = Object.freeze([
  { id: 'big-picture', label: 'Big picture', tutor: true, rule: 'one large drawing carries the idea; short labels stand beside the parts they name.' },
  { id: 'split-board', label: 'Split board', tutor: true, rule: 'the drawing on the left (about 55% of the canvas) and its rule or formula on the right; the same colour links a part to its term.' },
  { id: 'step-ladder', label: 'Step ladder', tutor: false, rule: 'worked lines one under another from a fixed left edge, each with its reason beside it; the checked result last.' },
  { id: 'before-after', label: 'Before and after', tutor: false, rule: 'two states, methods or cases side by side at the SAME scale, with the same labels and a shared baseline.' },
  { id: 'zoom-in', label: 'Zoom in', tutor: false, rule: 'the whole at a small size on the left with the part marked, and that part enlarged on the right; enlarge both directions by the same factor.' },
  { id: 'discovery', label: 'Discovery', tutor: true, rule: 'a short question or surprising fact first, time to think, then the evidence and the answer in a later beat.' },
].map(Object.freeze));
export const LAYOUT_IDS = Object.freeze(SCENE_LAYOUTS.map((l) => l.id));
export const findLayout = (id) => SCENE_LAYOUTS.find((l) => l.id === id) ?? null;

/** board: behind everything. ink: words and lines. accent: the heading line and key terms. Light boards only. */
export const THEMES = Object.freeze([
  { id: 'clean', label: 'Clean academic', board: '#FFFFFF', ink: '#17283B', accent: '#175B9C' },
  { id: 'editorial', label: 'Modern editorial', board: '#FAFAF7', ink: '#202B35', accent: '#315E87' },
  { id: 'scientific', label: 'Scientific', board: '#F8FBFD', ink: '#17283B', accent: '#00727A' },
  { id: 'warm', label: 'Warm classroom', board: '#FFF9F0', ink: '#312D28', accent: '#80521C' },
  { id: 'cinematic', label: 'Cinematic minimal', board: '#FAFBFD', ink: '#17283B', accent: '#345D88' },
  { id: 'technical', label: 'Technical drawing', board: '#F4F7FA', ink: '#192A3A', accent: '#355B80' },
].map(Object.freeze));
export const THEME_IDS = Object.freeze(THEMES.map((t) => t.id));
/** What a request may ask for: one theme, or 'auto'. */
export const THEME_CHOICES = Object.freeze(['auto', ...THEME_IDS]);
export const findTheme = (id) => THEMES.find((t) => t.id === id) ?? null;

/** The theme for a lesson when the teacher did not choose one. The same request always gives the same theme. */
export function themeFor({ audience, subject = '', approach = null }) {
  const s = `${subject}`.toLowerCase();
  if (audience?.stage === 'school' && audience.class <= 5) return 'warm';
  if (approach === 'engineering' || /engineering/.test(`${audience?.discipline ?? ''} ${s}`) || /\b(mechanics|machines?|electronics|technology)\b/.test(s)) return 'technical';
  if (/\b(physics|chemistry|biology|sciences?|botany|zoology|geography)\b/.test(s) && !/\b(social|political|computer) sciences?\b/.test(s)) return 'scientific';
  if (/\b(english|hindi|history|civics|literature|languages?|social|political|economics|sociology|philosophy)\b/.test(s)) return 'editorial';
  return 'clean';
}

/** The colour rule of the prompt for a theme. */
export const themeRule = (t) => `Colours (theme "${t.label}"): the board is ${t.board}; Vession paints it, so do not draw a background. Ink ${t.ink} for text and lines, ${t.accent} for key terms and concepts, amber #F5C65A only for the active focus, green #176447 on #DDF7E7 only for a verified answer, red #A62C32 only for an error or a decrease. Give each quantity one colour and keep it through the whole lesson. Never colour alone: add a word, a sign or a shape.${t.board === '#FFFFFF' ? '' : ` To cover something, fill with ${t.board}, not white.`}`;
