'use strict';

const fs = require('node:fs/promises');
const { analyze } = require('./engine.js');

async function main(args) {
  const usage = 'Usage: node analyze.cjs decision.json [--leader 1-8]';
  const hasLeader = args.length === 3 && args[1] === '--leader' && /^[1-8]$/.test(args[2]);
  if (args.length !== 1 && !hasLeader) throw new Error(usage);
  const preferred = hasLeader ? Number(args[2]) - 1 : undefined;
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
    if (hasLeader && result.leader.index !== preferred) {
      throw new Error('The selected option must be in the leading tie group.');
    }
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } finally {
    await file.close();
  }
}

main(process.argv.slice(2)).catch(() => {
  process.stderr.write('Choose a valid decision JSON file (up to 64 KiB) and a leading option. Usage: node analyze.cjs decision.json [--leader 1-8]\n');
  process.exitCode = 2;
});
