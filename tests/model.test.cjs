const fs = require('fs');
const path = require('path');
const assert = require('assert');
const Model = require('../assets/model.js');

const fixturePath = path.join(__dirname, 'fixtures', 'history_sample_201.csv');
const fixtureRows = fs.readFileSync(fixturePath, 'utf8')
  .replace(/^\uFEFF/, '')
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map(line => {
    const [period, numbers] = line.split(',');
    return { period, numbers: numbers.trim().split(/\s+/).map(Number) };
  });

// The repository fixture contains the historical rows through 115000270.
// Append the verified public draw data used by the 168-draw research window.
const recent = {
  115000271: [7, 9, 28, 30, 33],
  115000272: [1, 19, 24, 29, 34],
  115000273: [14, 21, 29, 30, 32],
  115000274: [2, 9, 30, 37, 38],
  115000275: [8, 11, 17, 38, 39],
  115000276: [3, 6, 20, 30, 32],
  115000277: [11, 21, 22, 35, 37],
  115000278: [5, 17, 26, 32, 38],
  115000279: [20, 22, 27, 35, 39],
  115000280: [2, 10, 23, 24, 37],
  115000281: [3, 5, 7, 11, 20],
  115000282: [7, 19, 20, 28, 32],
  115000283: [4, 7, 22, 30, 34],
  115000284: [15, 19, 23, 24, 39],
  115000285: [6, 12, 29, 32, 34],
  115000286: [12, 13, 14, 21, 36],
  115000287: [8, 21, 28, 35, 39],
  115000288: [4, 12, 17, 28, 34],
  115000289: [15, 29, 31, 32, 36],
  115000290: [12, 13, 16, 28, 35],
  115000291: [17, 19, 30, 38, 39]
};

const drawsNewestFirst = [
  ...fixtureRows,
  ...Object.entries(recent).map(([period, numbers]) => ({ period, numbers }))
].sort((a, b) => b.period.localeCompare(a.period));

assert.equal(Model.VERSION, 'v8.1-fixed-D0-exclude3-Pick5');
assert.equal(Model.PICK_COUNT, 5);

const prediction = Model.buildPrediction({ drawsNewestFirst });
assert.equal(prediction.targetPeriod, '115000292');
assert.equal(prediction.latestDraw.period, '115000291');
assert.equal(prediction.d0.period, '115000287');
assert.deepEqual(prediction.d0.numbers, [8, 21, 28, 35, 39]);
assert.equal(prediction.gapDraw.period, '115000288');
assert.deepEqual(prediction.excludedPeriods, ['115000289', '115000290', '115000291']);
assert.equal(prediction.historyCount, 49);
assert.equal(prediction.historyEnd, '115000286');
assert.equal(prediction.historyStart, '115000238');
assert.equal(prediction.ranking.length, 39);
assert.equal(prediction.top15.length, 15);
assert.equal(prediction.picks.length, 5);
assert.deepEqual(prediction.picks, [2, 20, 11, 14, 37]);
assert.ok(prediction.picks.every(number => !prediction.excludedNumbers.includes(number)));
assert.ok(prediction.picks.every(number => prediction.top15.some(item => item.number === number)));

// Check full ranking order and deterministic tie-break (smaller number first).
for (let index = 1; index < prediction.ranking.length; index += 1) {
  const previous = prediction.ranking[index - 1];
  const current = prediction.ranking[index];
  assert.ok(previous.score >= current.score);
  if (previous.score === current.score) assert.ok(previous.number < current.number);
}

const random = Model.randomHitDistribution(5);
assert.equal(random.length, 6);
assert.ok(Math.abs(random.reduce((sum, item) => sum + item.probability, 0) - 1) < 1e-12);
assert.ok(Math.abs(random.find(item => item.hits === 0).percent - 48.3287220129) < 1e-9);
assert.ok(Math.abs(random.filter(item => item.hits >= 1).reduce((sum, item) => sum + item.percent, 0) - 51.6712779871) < 1e-9);

console.log('PASS: fixed D0, latest-three exclusion, T49 window, Pick5, full ranking, and random baseline.');
