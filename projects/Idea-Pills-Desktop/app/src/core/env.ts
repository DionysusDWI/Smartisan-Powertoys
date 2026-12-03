export interface EnvMatch {
  found: boolean;
  value?: string;
  last4?: string;
}

export const DASHSCOPE_ENV_NAME = "dashscope_api_key";

export function matchUserEnv(entries: Record<string, string>, name = DASHSCOPE_ENV_NAME): EnvMatch {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(entries)) {
    if (key.toLowerCase() === wanted && value.length > 0) {
      return { found: true, value, last4: value.slice(-4) };
    }
  }
  return { found: false };
}

export function maskKey(value: string): string {
  return "****" + value.slice(-4);
}

export function parseRegQueryOutput(output: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.replace(/\r$/, "");
    const match = /^\s{4}(\S+)\s+(REG_[A-Z_]+)\s+(.*)$/.exec(line);
    if (!match) continue;
    const [, key, , value] = match;
    if (key === "(Default)") continue;
    result[key] = value;
  }
  return result;
}
