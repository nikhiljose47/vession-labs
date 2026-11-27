import { AudioCache, budgetCap, UsageLedger } from './cache.js';
import { CONTROLS, describeModulation } from './capabilities.js';
import { enrollmentCostInr } from './estimate.js';
import { CONSENT_NOTICE, deleteVoice, enrollVoice, listPersonalVoices, listRemoteVoices, renameVoice } from './clone.js';
import { loadConfig, profileFor } from './config.js';
import { ACADEMIC_PROFILES, EXAMS, PERSONALITIES, SUBJECTS, findProfile, listUserProfiles, resetProfile, saveProfile } from './profiles.js';
import { AudioError } from './types.js';
import { ExitCode, type Io } from '../output.js';

export interface AdminFlags {
  config?: string | undefined; name?: string | undefined; language?: string | undefined; from?: string | undefined;
  set?: string[] | undefined; consent?: boolean | undefined; confirm?: boolean | undefined; remote?: boolean | undefined; 'keep-noise'?: boolean | undefined;
  'budget-inr'?: string | undefined;
}

const row = (p: { id: string; label: string; speakingPace: number; personality: string; teachingPauseTicks: number }): string =>
  `  ${p.id.padEnd(16)} ${p.label.padEnd(26)} pace ${p.speakingPace}  pauses ${p.teachingPauseTicks / 10}s  personality ${p.personality}`;

/** Handles the commands that take no lesson file. Returns undefined when `sub` is not one of them. */
export async function adminCommand(sub: string, args: readonly string[], f: AdminFlags, root: string, io: Io): Promise<number | undefined> {
  const [action, target] = args;
  if (sub === 'profile') {
    if (action === 'list' || action === undefined) {
      const user = listUserProfiles(root);
      io.out(`Academic profiles (built in; editable by saving a copy):\n${ACADEMIC_PROFILES.map(row).join('\n')}\n${user.length > 0 ? `Your saved profiles:\n${user.map(row).join('\n')}\n` : ''}Personalities: ${PERSONALITIES.map((p) => p.id).join(', ')}\nSubjects: ${SUBJECTS.map((p) => p.id).join(', ')}\nExams: ${EXAMS.map((p) => p.id).join(', ')}\n`);
      return ExitCode.OK;
    }
    if (action === 'show') {
      if (!target) throw new AudioError('audio profile show <id>');
      io.out(`${JSON.stringify(findProfile(target, root), null, 2)}\n`);
      return ExitCode.OK;
    }
    if (action === 'save') {
      if (!target) throw new AudioError('audio profile save <name> [--from <profile>] [--set key=value ...]');
      const p = saveProfile(root, target, f.from ?? 'custom', f.set ?? []);
      io.out(`saved profile "${p.id}" in local/vession-audio/profiles/ (private, not part of any lesson)\n`);
      return ExitCode.OK;
    }
    if (action === 'reset') {
      if (!target) throw new AudioError('audio profile reset <name>');
      resetProfile(root, target);
      io.out(`removed saved profile "${target}"; built-in defaults apply again\n`);
      return ExitCode.OK;
    }
    throw new AudioError('audio profile list | show <id> | save <name> | reset <name>');
  }

  if (sub === 'modulation') {
    const profile = profileFor(f.config ? loadConfig(f.config).config : undefined, root);
    io.out(`Profile "${profile.id}". APPLIED settings change the audio or timing; ADVISORY settings only guide the script.\n${describeModulation(profile).map((l) => `  ${l}`).join('\n')}\n`);
    return ExitCode.OK;
  }

  if (sub === 'guide') {
    const config = f.config ? loadConfig(f.config).config : undefined;
    const profile = profileFor(config, root);
    const personality = PERSONALITIES.find((p) => p.id === (config?.personality ?? profile.personality))!;
    const subject = SUBJECTS.find((p) => p.id === (config?.subject ?? 'general'));
    const exam = EXAMS.find((p) => p.id === config?.exam);
    const advisory = CONTROLS.filter((c) => !c.applied).map((c) => c.setting)
      .map((k) => `${k}: ${String((profile as unknown as Record<string, unknown>)[k] ?? '')}`.trim()).filter((l) => !l.endsWith(':'));
    io.out([
      `Script brief (advisory: for the author or Caretaker; nothing here is sent to the voice)`,
      `  Level: ${profile.label}. Personality: ${personality.label}: ${personality.guidance}`,
      ...(subject ? [`  Subject: ${subject.label}: ${subject.guidance}`] : []), ...(exam ? [`  Exam: ${exam.label}: ${exam.guidance}`] : []),
      `  Preferences: ${advisory.join('; ')}`,
      `  Teaching rules: docs/teaching/ (teaching-intelligence.md, classroom-narration-rules.md, teaching-quality-rubric.md)`,
      `  Always: calm, professional and friendly; no cartoon voices or exaggerated excitement; write maths as spoken words; one idea per cue.`,
    ].join('\n') + '\n');
    return ExitCode.OK;
  }

  if (sub === 'voice') {
    if (action === 'list' || action === undefined) {
      const voices = listPersonalVoices(root);
      io.out(`${voices.length === 0 ? 'No personal voices registered locally.\n' : `Personal voices (local registry):\n${voices.map((v) => `  ${v.id}  ${v.name}  ${v.language}  enrolled ${v.createdAt.slice(0, 10)}`).join('\n')}\n`}`);
      if (f.remote) {
        const remote = await listRemoteVoices();
        io.out(`Voices in the Sarvam workspace (may include other people's; read-only):\n${remote.map((v) => `  ${v.id}  ${v.name}  ${v.language}`).join('\n') || '  (none)'}\n`);
      }
      return ExitCode.OK;
    }
    if (action === 'add') {
      if (!target) throw new AudioError('audio voice add <reference-recording> --name N --language en-IN --consent');
      // Enrollment goes through the same monthly ledger as speech: reserved before the request, never auto-refunded.
      const enrollment = enrollmentCostInr();
      if (enrollment > 0) {
        const ledger = new UsageLedger(new AudioCache(root));
        ledger.acquire();
        try { ledger.reserve(enrollment, budgetCap(f['budget-inr'])); } finally { ledger.release(); }
      }
      const v = await enrollVoice(root, { file: target, name: f.name ?? '', language: f.language ?? '', consent: f.consent === true, removeNoise: f['keep-noise'] !== true });
      io.out(`enrolled ${v.id} ("${v.name}", ${v.language}). The recording itself was not copied; only its hash is kept locally.\nUse it with --voice ${v.id} (or "voice" in a config scene or cue).\n${enrollment > 0
        ? `  reserved INR ${enrollment.toFixed(2)} for enrollment in this month's ledger (local estimate, not billing)\n`
        : `  Sarvam's pricing page states no enrollment fee, so nothing was reserved. Set VESSION_CLONE_ENROLL_INR if your account is charged one.\n`}`);
      return ExitCode.OK;
    }
    if (action === 'rename') {
      if (!target || !f.name) throw new AudioError('audio voice rename <voice-id> --name N');
      renameVoice(root, target, f.name);
      io.out('renamed in the local registry (Sarvam has no documented rename endpoint)\n');
      return ExitCode.OK;
    }
    if (action === 'delete') {
      if (!target) throw new AudioError('audio voice delete <voice-id> --confirm');
      io.out(`${target} ${await deleteVoice(root, target, f.confirm === true)}\n`);
      return ExitCode.OK;
    }
    throw new AudioError(`audio voice list [--remote] | add <file> --name N --language L --consent | rename <id> --name N | delete <id> --confirm\nConsent statement for --consent: ${CONSENT_NOTICE}`);
  }
  return undefined;
}
