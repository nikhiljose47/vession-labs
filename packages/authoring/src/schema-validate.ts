import Ajv2020, { type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import type { Diagnostic } from '@vession/protocol';
import { LESSON_SCHEMA } from './schema.js';

let compiled: ValidateFunction | undefined;

function validator(): ValidateFunction {
  // strict: unknown keywords or malformed schema fail loudly at first use, not silently.
  compiled ??= new Ajv2020({ allErrors: true, strict: true, discriminator: true }).compile(LESSON_SCHEMA);
  return compiled;
}

const escapePointer = (key: string): string => key.replace(/~/g, '~0').replace(/\//g, '~1');

function toDiagnostic(e: ErrorObject): Diagnostic {
  const p = e.params as Record<string, unknown>;
  if (e.keyword === 'additionalProperties') {
    const name = String(p['additionalProperty']);
    return { code: 'SCHEMA_INVALID', severity: 'error', path: `${e.instancePath}/${escapePointer(name)}`, message: `unknown field "${name}"` };
  }
  if (e.keyword === 'required') {
    const name = String(p['missingProperty']);
    return { code: 'SCHEMA_INVALID', severity: 'error', path: `${e.instancePath}/${escapePointer(name)}`, message: `missing required field "${name}"` };
  }
  if (e.keyword === 'discriminator') {
    return { code: 'SCHEMA_INVALID', severity: 'error', path: `${e.instancePath}/op`, message: 'unknown or missing op' };
  }
  if (e.keyword === 'anyOf' || e.keyword === 'oneOf') {
    return { code: 'SCHEMA_INVALID', severity: 'error', path: e.instancePath, message: 'value does not match any allowed form' };
  }
  return { code: 'SCHEMA_INVALID', severity: 'error', path: e.instancePath, message: e.message ?? 'invalid value' };
}

/**
 * Validate parsed source against the authoring schema. Every independent error is returned.
 * Where an anyOf/oneOf failed, its per-branch errors at the same location are collapsed into
 * one, so an author sees "does not match any allowed form" rather than one line per branch.
 */
export function validateSchema(value: unknown): Diagnostic[] {
  const validate = validator();
  if (validate(value)) return [];
  const errors = (validate.errors ?? []).filter((e) => e.keyword !== 'if');

  const unionPaths = new Set(errors.filter((e) => e.keyword === 'anyOf' || e.keyword === 'oneOf').map((e) => e.instancePath));
  const kept = errors.filter((e) => {
    if (e.keyword === 'anyOf' || e.keyword === 'oneOf') return true;
    // Drop branch errors at, or nested under, a collapsed union location.
    return ![...unionPaths].some((u) => e.instancePath === u || e.instancePath.startsWith(`${u}/`));
  });

  const seen = new Set<string>();
  const out: Diagnostic[] = [];
  for (const d of kept.map(toDiagnostic)) {
    const key = `${d.path}\u0000${d.message}`;
    if (!seen.has(key)) { seen.add(key); out.push(d); }
  }
  return out;
}
