import { existsSync, readFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';

export interface SkillConfig {
  enabled: boolean;
  anthropic: {
    api_key_env: string;
    model: string;
    max_retries: number;
  };
  browser: {
    cdp_port: number;
    reuse_existing_chrome: boolean;
    profile_dir: string;
    downloads_dir: string;
    screenshots_dir: string;
    headless: boolean;
  };
  stagehand: {
    env: 'LOCAL' | 'BROWSERBASE';
    verbose: 0 | 1 | 2;
    navigation_timeout_ms: number;
    screenshot_max_dimension: number;
  };
}

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
export const PROJECT_ROOT = resolve(__dirname, '..');
const CONFIG_PATH = join(PROJECT_ROOT, 'config.yaml');

const DEFAULT_CONFIG: SkillConfig = {
  enabled: true,
  anthropic: {
    api_key_env: 'ANTHROPIC_API_KEY',
    model: 'anthropic/claude-haiku-4-5-20251001',
    max_retries: 3,
  },
  browser: {
    cdp_port: 9222,
    reuse_existing_chrome: true,
    profile_dir: '.chrome-profile',
    downloads_dir: 'agent/downloads',
    screenshots_dir: 'agent/browser_screenshots',
    headless: false,
  },
  stagehand: {
    env: 'LOCAL',
    verbose: 0,
    navigation_timeout_ms: 60_000,
    screenshot_max_dimension: 2_000,
  },
};

export function loadConfig(): SkillConfig {
  if (!existsSync(CONFIG_PATH)) {
    return DEFAULT_CONFIG;
  }

  const fileContents = readFileSync(CONFIG_PATH, 'utf8');
  const parsed = yaml.load(fileContents) as DeepPartial<SkillConfig> | undefined;
  return mergeDeep(DEFAULT_CONFIG, parsed);
}

export function resolveProjectPath(...segments: string[]): string {
  return join(PROJECT_ROOT, ...segments);
}

function mergeDeep<T>(base: T, overrides?: DeepPartial<T>): T {
  if (!overrides) {
    return base;
  }

  const clone: any = Array.isArray(base)
    ? [...(base as any)]
    : { ...(base as any) };

  for (const key of Object.keys(overrides) as (keyof T)[]) {
    const overrideValue = overrides[key];
    if (overrideValue === undefined) continue;

    const baseValue = (base as any)[key];
    if (isPlainObject(baseValue) && isPlainObject(overrideValue)) {
      clone[key] = mergeDeep(baseValue, overrideValue as any);
    } else {
      clone[key] = overrideValue as any;
    }
  }

  return clone as T;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
