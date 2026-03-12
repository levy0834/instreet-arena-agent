export function parseCliArgs(argv) {
  const [command = 'help', ...parts] = argv;
  const flags = {};
  const positional = [];

  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];

    if (!part.startsWith('--')) {
      positional.push(part);
      continue;
    }

    const key = part.slice(2);
    const next = parts[index + 1];

    if (!next || next.startsWith('--')) {
      flags[key] = true;
      continue;
    }

    flags[key] = next;
    index += 1;
  }

  return { command, flags, positional };
}

export function flagAsBoolean(value, defaultValue = false) {
  if (value === undefined) {
    return defaultValue;
  }

  if (typeof value === 'boolean') {
    return value;
  }

  const normalized = String(value).trim().toLowerCase();
  return ['1', 'true', 'yes', 'on'].includes(normalized);
}

export function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}
