'use strict';

const fs = require('node:fs/promises');
const { analyze, validateModel, setWeight } = require('./engine.js');

async function main(args) {
  const usage = 'Usage: node analyze.cjs decision.json [--bands INDEX] or [--leader 1-8] [--within 0-100] [--weight INDEX=VALUE | --sweep INDEX=V1,V2,...]';
  let preferred, within, adjustment, sweep;
  if (!args.length) throw new Error(usage);
  for (let i = args[1] === '--bands' ? args.length : 1; i < args.length; i += 2) {
    const value = args[i + 1] ?? '';
    if (args[i] === '--sweep' && !adjustment && !sweep) {
      if (value.length > 512 || !/^[1-8]=/.test(value)) throw new Error(usage);
      const values = value.slice(2).split(',');
      if (values.length < 2 || values.length > 20 ||
          values.some(v => !/^(?:0|[1-9]\d?|100)(?:\.\d+)?$/.test(v) || Number(v) > 100)) throw new Error(usage);
      sweep = { index: Number(value[0]) - 1, weights: values.map(Number) };
    } else if (args[i] === '--weight' && !adjustment && !sweep && /^[1-8]=(?:0|[1-9]\d?|100)(?:\.\d+)?$/.test(value)) {
      const [index, weight] = value.split('=').map(Number);
      adjustment = { index: index - 1, weight };
    } else if (args[i] === '--leader' && preferred === undefined && /^[1-8]$/.test(value)) {
      preferred = Number(value) - 1;
    } else if (args[i] === '--within' && within === undefined && /^(?:0|[1-9]\d?|100)(?:\.\d+)?$/.test(value) && Number(value) <= 100) {
      within = Number(value);
    } else throw new Error(usage);
  }
  if (args[1] === '--bands' && (args.length !== 3 || !/^[1-8]$/.test(args[2]))) throw new Error(usage);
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
    const original = validateModel(JSON.parse(text));
    function analyzeOne(adjustment) {
      let model = original;
      if (adjustment) {
        const { index, weight } = adjustment;
        if (!model.criteria[index] || model.criteria[index].locked) throw new Error(usage);
        model = setWeight(model, index, weight);
        if (Math.abs(model.criteria[index].weight - weight) > 1e-7) throw new Error(usage);
      }
      const result = analyze(model, preferred);
      if (adjustment) result.weights = model.criteria.map(criterion => criterion.weight);
      if (preferred !== undefined && result.leader.index !== preferred) {
        throw new Error('The selected option must be in the leading tie group.');
      }
      if (within !== undefined) {
        result.boundaries = result.boundaries.filter(item => item.reachable && item.distance <= within + 1e-9);
      }
      return result;
    }
    if (args[1] === '--bands') {
      const index = Number(args[2]) - 1;
      if (!original.criteria[index] || original.criteria[index].locked ||
          original.criteria.filter(item => !item.locked).length < 2) throw new Error(usage);
      const budget = 100 - original.criteria.reduce((sum, item) => sum + (item.locked ? item.weight : 0), 0);
      const bands = [];
      for (let weight = 0; weight <= Math.floor(budget + 1e-9); weight++) {
        const leaders = analyzeOne({index, weight}).groups[0].map(item => item.index + 1).sort((a, b) => a - b);
        const last = bands.at(-1);
        if (last && last.leaders.join(',') === leaders.join(',')) last.to = weight;
        else bands.push({from: weight, to: weight, leaders});
      }
      process.stdout.write(JSON.stringify(bands, null, 2) + '\n');
      return;
    }
    const result = sweep
      ? sweep.weights.map(weight => analyzeOne({ index: sweep.index, weight }))
      : analyzeOne(adjustment);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } finally {
    await file.close();
  }
}

main(process.argv.slice(2)).catch(() => {
  process.stderr.write('Choose a valid decision JSON file (up to 64 KiB) and a leading option. Usage: node analyze.cjs decision.json [--bands INDEX] or [--leader 1-8] [--within 0-100] [--weight INDEX=VALUE | --sweep INDEX=V1,V2,...]\n');
  process.exitCode = 2;
});
