const assert = require('assert');
const BC = require('../assets/pick6-bc-model.js');

assert.deepEqual(BC.intersectBC([1,2,3,4,5,6],[2,4,6,8]), [2,4,6]);
assert.deepEqual(BC.intersectBC([1,2,3,4,5,6],[2,4,6,8]), BC.intersectBC([1,2,3,4,5,6],[2,4,6,8]));
assert.deepEqual(BC.intersectBC([1,7],[2,3]), []);
assert.deepEqual(BC.intersectBC([1,2,3,4],[1,2,3,4]), [1,2,3,4]); // A is deliberately irrelevant.
const sealed = BC.seal('116000001',[2,4,6],'2026-12-12T00:00:00.000Z');
assert.deepEqual(sealed.picks,[2,4,6]);
const mixed = BC.settle(sealed,{period:'116000001',date:'2026-12-13',numbers:[2,3,4,9,10]});
assert.equal(mixed.hitCount,2);
assert.equal(mixed.missCount,1);
assert.equal(mixed.investment,900);
assert.equal(mixed.netProfit,3300); // 2 × 1,800 − 1 × 300; do not subtract cost again.
const miss = BC.settle(BC.seal('116000002',[1,2],'t'),{period:'116000002',numbers:[3,4,5,6,7]});
assert.equal(miss.netProfit,-600);
assert.equal(miss.investment,600);
const empty = BC.settle(BC.seal('116000003',[],'t'),{period:'116000003',numbers:[1,2,3,4,5]});
assert.equal(empty.investment,0);
assert.equal(empty.netProfit,0);
const totals=BC.summary([mixed,miss,empty]);
assert.equal(totals.investment,1500);
assert.equal(totals.netProfit,2700);
assert.equal(totals.hitCount,2);
assert.equal(totals.missCount,3);
assert.equal(totals.netProfit/totals.investment*100,180);
const pending = BC.seal('116000004',[1,2],'t');
assert.equal(BC.summary([pending]).investment,600);
assert.equal(BC.summary([pending]).netProfit,0);
assert.equal(BC.cumulative([pending])[0].cumulativeROI,0);
assert.ok(BC.toCSV([mixed]).includes('3300'));
assert.ok(BC.toCSV([mixed]).includes('cumulativeROIPercent'));
console.log('PASS: B ∩ C completeness, settlement arithmetic, empty intersection, cumulative totals, and CSV.');
