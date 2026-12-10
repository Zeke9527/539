const fs = require('fs');
const path = require('path');
const assert = require('assert');
const Model = require('../assets/pick6-model.js');

const fixturePath = path.join(__dirname, 'fixtures', 'history_115000070_to_115000297.csv');
const rows = fs.readFileSync(fixturePath, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1);
const drawsNewestFirst = rows.map(line => {
  const [period, numberText] = line.split(',');
  return { period, numbers: numberText.trim().split(/\s+/).map(Number) };
}).sort((a, b) => b.period.localeCompare(a.period));

assert.equal(drawsNewestFirst.length, 228);
assert.equal(drawsNewestFirst[0].period, '115000297');
assert.deepEqual(drawsNewestFirst[0].numbers, [10, 11, 12, 25, 26]);
assert.deepEqual(Model.STRATEGIES.map(x => x.config.pickCount), [6, 6]);
assert.equal(new Set(Model.STRATEGIES.map(x => x.id)).size, 2);

const csvRecord = strategy => ({ strategyId: strategy.id, strategyName: strategy.name, version: strategy.version, targetPeriod: '115000298', picks: [1, 2, 3, 4, 5, 6], config: strategy.config });
const searchCSV = Model.ledgerToCSV(Model.STRATEGIES[0], [csvRecord(Model.STRATEGIES[0])]);
const baselineCSV = Model.ledgerToCSV(Model.STRATEGIES[1], [csvRecord(Model.STRATEGIES[1])]);
assert.ok(searchCSV.includes(Model.STRATEGIES[0].id));
assert.ok(!searchCSV.includes(Model.STRATEGIES[1].id));
assert.ok(baselineCSV.includes(Model.STRATEGIES[1].id));
assert.ok(!baselineCSV.includes(Model.STRATEGIES[0].id));
assert.throws(() => Model.ledgerToCSV(Model.STRATEGIES[0], [csvRecord(Model.STRATEGIES[1])]));

const search = Model.buildPrediction({ drawsNewestFirst, strategy: Model.STRATEGIES[0] });
assert.equal(search.targetPeriod, '115000298');
assert.equal(search.d0.period, '115000291');
assert.deepEqual(search.d0.numbers, [17, 19, 30, 38, 39]);
assert.deepEqual(search.excludedDraws.map(x => x.period), ['115000294', '115000295', '115000296', '115000297']);
assert.equal(search.historyCount, 99);
assert.equal(search.historyStart, '115000192');
assert.equal(search.historyEnd, '115000290');
assert.equal(search.config.topM, 18);
assert.equal(search.eligible, true);
assert.deepEqual(search.picks, [32, 34, 2, 8, 28, 6]);

const baseline = Model.buildPrediction({ drawsNewestFirst, strategy: Model.STRATEGIES[1] });
assert.equal(baseline.targetPeriod, '115000298');
assert.equal(baseline.d0.period, '115000293');
assert.deepEqual(baseline.d0.numbers, [8, 9, 26, 32, 38]);
assert.deepEqual(baseline.excludedDraws.map(x => x.period), ['115000295', '115000296', '115000297']);
assert.equal(baseline.historyCount, 49);
assert.equal(baseline.historyStart, '115000244');
assert.equal(baseline.historyEnd, '115000292');
assert.equal(baseline.config.topM, 15);
assert.equal(baseline.eligible, true);
assert.deepEqual(baseline.picks, [32, 20, 28, 39, 22, 35]);

for (const prediction of [search, baseline]) {
  assert.equal(prediction.ranking.length, 39);
  assert.equal(prediction.picks.length, 6);
  assert.ok(prediction.picks.every(n => prediction.candidates.some(c => c.number === n)));
  assert.ok(prediction.picks.every(n => !prediction.excludedNumbers.includes(n)));
  for (let i = 1; i < prediction.ranking.length; i += 1) {
    const previous = prediction.ranking[i - 1];
    const current = prediction.ranking[i];
    assert.ok(previous.score >= current.score);
    if (previous.score === current.score) assert.ok(previous.number < current.number);
  }
}

const random = Model.randomHitDistribution(6);
assert.equal(random.length, 6);
assert.ok(Math.abs(random.reduce((sum, item) => sum + item.probability, 0) - 1) < 1e-12);
assert.ok(Math.abs(random.find(item => item.hits === 0).percent - 41.2215570110) < 1e-9);
assert.ok(Math.abs(random.find(item => item.hits === 1).percent - 42.6429900114) < 1e-9);
console.log('PASS: Pick6 search-first and v8.1-baseline configurations, D0/T windows, TOPM -> exclusion -> Pick6, ranking, and random distribution.');
