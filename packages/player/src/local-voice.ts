// A browser does not say whether a voice is a woman's or a man's, so the names of the voices that Windows, iPhone, iPad and Mac ship are listed here.
const FEMALE = /\b(female|heera|zira|hazel|susan|linda|catherine|kalpana|swara|neerja|veena|isha|samantha|ava|allison|nicky|joelle|zoe|karen|matilda|moira|tessa|kate|martha|serena|stephanie|fiona|lekha|kiyara|vani|ananya|piya|geeta|soumya|hortense|julie|hedda|katja|helena|laura|sabina|elsa|amelie|am[eé]lie|anna|m[oó]nica|paulina|alice|luciana|joana)\b/i;
const MALE = /\b(male|ravi|david|mark|george|james|richard|sean|hemant|madhur|prabhat|rishi|daniel|aaron|arthur|gordon|alex|fred|tom|evan|nathan|oliver|lee|neel|paul|claude|guillaume|stefan|pablo|raul|cosimo|thomas|jorge|juan|diego|luca|martin|hans|grandpa|reed|rocko|eddy|ralph|albert|junior)\b/i;
const GOOD = /\b(premium|enhanced|natural)\b/i;

/**
 * The best voice of this device for a lesson language; a woman's voice is preferred, but sound comes first. Order: a voice known to be a woman's, then the same accent ("en-IN"), then a better quality
 * version. A voice with an unknown name (Android lists "English India") comes next, and a man's voice last. Only local voices
 * count: a network voice would send the lesson's words to another company. Null when there is none, or when the browser has not listed its voices yet.
 */
export function localVoice(engine: SpeechSynthesis | undefined, locale: string): SpeechSynthesisVoice | null {
  const tag = (value: string) => value.toLowerCase().replace('_', '-');
  const want = tag(locale);
  const score = (voice: SpeechSynthesisVoice) => (FEMALE.test(voice.name) ? 4 : MALE.test(voice.name) ? -4 : 0) + (tag(voice.lang) === want ? 2 : 0) + (GOOD.test(voice.name) ? 1 : 0);
  return (engine?.getVoices() ?? [])
    .filter((voice) => voice.localService && tag(voice.lang).split('-')[0] === want.split('-')[0])
    .reduce<SpeechSynthesisVoice | null>((best, voice) => (!best || score(voice) > score(best) ? voice : best), null);
}
