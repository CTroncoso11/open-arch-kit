import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { EXPORT_THEMES } from 'oak-format/engine/theme.js';
import { formatError } from 'oak-format/engine/names.js';
import type { LintOptions } from 'oak-format/engine/visual-lint/lint.js';
import { LIMITS, RULE_IDS, findRule } from 'oak-format/engine/visual-lint/policy.js';
import { PROFILES, type RuleId } from 'oak-format/engine/visual-lint/types.js';
import { lintTexts } from '../i18n/lint.js';

export const CONFIG_NAME = 'oak-lint.json';

export const RuleSchema = z.string().transform((name, ctx): RuleId => {
  const id = findRule(name);
  if (id) return id;
  ctx.addIssue({ code: 'custom', message: lintTexts().unknownRule(name) });
  return z.NEVER;
});
export const ProfileSchema = z.enum(PROFILES);
export const ThemesSchema = z.array(z.enum(EXPORT_THEMES)).min(1);
export const WidthsSchema = z.array(z.number().positive()).min(1);

const limitKeys = Object.keys(LIMITS.standard) as (keyof (typeof LIMITS)['standard'])[];
const LimitsSchema = z.strictObject(Object.fromEntries(limitKeys.map((key) => [key, z.number().nonnegative().optional()])) as Record<(typeof limitKeys)[number], z.ZodOptional<z.ZodNumber>>);

const ConfigSchema = z.strictObject({
  profile: ProfileSchema.optional(),
  themes: ThemesSchema.optional(),
  widths: WidthsSchema.optional(),
  skip: z.array(RuleSchema).optional(),
  limits: LimitsSchema.optional(),
  exceptions: z
    .array(
      z.strictObject({
        rule: RuleSchema,
        subject: z.union([z.string().transform((one) => [one]), z.array(z.string())]),
        reason: z.string().trim().min(1),
        until: z.iso.date().optional(),
      }),
    )
    .optional(),
});

export type LintConfig = z.infer<typeof ConfigSchema>;

/** The one beside the diagram, else the one of the working folder. */
export function configFor(file: string | undefined, cwd = process.cwd()): LintConfig {
  const folders = file === undefined ? [cwd] : [dirname(resolve(cwd, file)), cwd];
  const path = folders.map((folder) => join(folder, CONFIG_NAME)).find((each) => existsSync(each));
  if (path === undefined) return {};
  try {
    return ConfigSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch (err) {
    throw new Error(lintTexts().badConfig(path, formatError(err)));
  }
}

/** What was asked for this run; it goes over what the config says. */
export interface Asked {
  profile?: z.infer<typeof ProfileSchema>;
  themes?: z.infer<typeof ThemesSchema>;
  widths?: number[];
  rules?: RuleId[];
  skip?: RuleId[];
}

export function lintOptions(config: LintConfig, asked: Asked): LintOptions {
  const profile = asked.profile ?? config.profile ?? 'standard';
  const themes = asked.themes ?? config.themes;
  const widths = asked.widths ?? config.widths;
  const skip = new Set([...(config.skip ?? []), ...(asked.skip ?? [])]);
  const { limits, exceptions } = config;
  return {
    profile,
    rules: asked.rules ?? RULE_IDS.filter((id) => !skip.has(id)),
    ...(themes ? { themes } : {}),
    ...(widths ? { widths } : {}),
    ...(limits ? { limits: Object.fromEntries(Object.entries(limits).filter(([, value]) => value !== undefined)) } : {}),
    ...(exceptions ? { exceptions: exceptions.map(({ until, ...e }) => ({ ...e, ...(until === undefined ? {} : { until }) })) } : {}),
    // The day of the person, written as the exceptions write it.
    today: new Date().toLocaleDateString('sv-SE'),
  };
}
