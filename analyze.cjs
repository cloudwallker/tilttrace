'use strict';

const fs = require('node:fs/promises');
const { analyze } = require('./engine.js');

async function main(args) {
  const usage = 'Usage: node analyze.cjs decision.json [--leader 1-8] [--within 0-100]';
  let preferred, within;
  if (!args.length) throw new Error(usage);
  for (let i = 1; i < args.length; i += 2) {
    const value = args[i + 1] ?? '';
    if (args[i] === '--leader' && preferred === undefined && /^[1-8]$/.test(value)) {
      preferred = Number(value) - 1;
    } else if (args[i] === '--within' && within === undefined && /^(?:0|[1-9]\d?|100)(?:\.\d+)?$/.test(value) && Number(value) <= 100) {
      within = Number(value);
    } else throw new Error(usage);
  }
  const file = await fs.open(args[0], 'r');
  try {
    const limit = 65536;
    if (!(await file.stat()).isFile()) throw new Error('Choose a decision JSON file.');
    const bytes = Buffer.alloc(limit + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await file.read(bytes, length, bytes.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > limit) throw new Error('Decision file exceeds 64 KiB.');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
    const result = analyze(JSON.parse(text), preferred);
    if (preferred !== undefined && result.leader.index !== preferred) {
      throw new Error('The selected option must be in the leading tie group.');
    }
    if (within !== undefined) {
      result.boundaries = result.boundaries.filter(item => item.reachable && item.distance <= within + 1e-9);
    }
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } finally {
    await file.close();
  }
}

main(process.argv.slice(2)).catch(() => {
  process.stderr.write('Choose a valid decision JSON file (up to 64 KiB) and a leading option. Usage: node analyze.cjs decision.json [--leader 1-8] [--within 0-100]\n');
  process.exitCode = 2;
});
