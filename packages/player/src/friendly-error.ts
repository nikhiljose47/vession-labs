/**
 * What a learner reads when something goes wrong. Exception text, codes, paths and hashes never reach the screen; the host still gets the
 * original message in the `error` / `asseterror` event for its logs.
 */
export interface FriendlyError {
  title: string;
  message: string;
  /** False when trying again cannot help (a damaged or unsupported lesson). */
  retry: boolean;
}

export function friendlyLoadError(error: unknown, online = true): FriendlyError {
  if (!online) return { title: 'You are offline', message: 'Check your internet connection, then try again.', retry: true };
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : '';
  switch (code) {
    case 'NETWORK_FAILED':
      return { title: 'We could not download this lesson', message: 'The connection may be slow, or the lesson may have moved. Try again in a moment.', retry: true };
    case 'UNSUPPORTED_VERSION': case 'UNSUPPORTED_CAPABILITY':
      return { title: 'This lesson needs a newer player', message: 'Update the app or browser, then open the lesson again.', retry: false };
    case 'ORIGIN_REJECTED':
      return { title: 'This lesson cannot be opened here', message: 'It comes from a place this app does not allow. Ask your teacher for the right link.', retry: false };
    case 'INTEGRITY_MISMATCH': case 'DECOMPRESSION_FAILED': case 'SCHEMA_INVALID': case 'SEMANTIC_INVALID': case 'REFERENCE_INVALID': case 'LIMIT_EXCEEDED':
      return { title: 'This lesson file is damaged', message: 'It may not have downloaded completely. Try again, or ask your teacher for a new copy.', retry: true };
    default:
      return { title: 'This lesson could not be opened', message: 'Try again. If it keeps happening, tell your teacher.', retry: true };
  }
}

/** Narration messages that mean playback is waiting on a recording that will not come. */
export function narrationFailed(message: string): boolean {
  return message !== '' && !/buffering|^Local voice/i.test(message);
}

/** The narration line shown to a learner; technical reasons collapse to one plain sentence. */
export function friendlyNarration(message: string): string {
  if (message === '' || /^Local voice/.test(message)) return message;
  if (/buffering/i.test(message)) return 'Loading the narration…';
  if (/local voice/i.test(message)) return 'This device has no voice for this lesson. You can read the captions instead.';
  return 'The narration could not be played. You can continue without sound.';
}
