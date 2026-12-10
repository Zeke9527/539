const assert = require('assert');
const Model = require('../assets/pick6-model.js');

assert.deepEqual(Model.STRATEGIES.map(s => s.name), ['A模型','B模型','C模型','A優先補號（A→B→C）']);
assert.equal(new Set(Model.STRATEGIES.map(s => s.id)).size, 4);
assert.deepEqual(Model.STRATEGIES.slice(0,3).map(s => [s.config.d0Lag,s.config.trainingWindow,s.config.priorStrength,s.config.observationWindow,s.config.topM,s.config.excludeDraws]), [
  [7,99,75,3,18,4], [5,49,50,5,15,3], [5,99,10,10,18,2]
]);
assert.deepEqual([0,1,2,3,4,5].map(Model.settle), [-400,-400,130,6890,105580,461900]);
assert.equal(Model.nextPeriod({period:'115000365',date:'2026-12-31'}), '116000001');

// Synthetic forward-only history. No actual outcomes are used to seed any ledger.
let seed = 539;
function random() { seed = (seed * 48271) % 2147483647; return seed; }
const history = [];
for (let i=0;i<228;i++) {
  const pool=Model.NUMBERS.slice();
  for(let j=pool.length-1;j>0;j--){const k=random()%(j+1);[pool[j],pool[k]]=[pool[k],pool[j]];}
  const serial=70+i;
  history.push({period:`115${String(serial).padStart(6,'0')}`,date:`2026-${String(Math.floor(i/31)+1).padStart(2,'0')}-${String((i%28)+1).padStart(2,'0')}`,numbers:pool.slice(0,5)});
}
history.reverse();
const predictions=Model.STRATEGIES.slice(0,3).map(s=>Model.buildPrediction(history,s,'115000070'));
assert.ok(predictions.every(p=>p.targetPeriod==='115000298'));
assert.ok(predictions.every(p=>p.picks.length===6));
assert.deepEqual(predictions.map(p=>p.d0.period),['115000291','115000293','115000293']);
const d=Model.buildAFirstPrediction({strategy:Model.STRATEGIES[3],strategyId:Model.STRATEGIES[3].id,strategyName:Model.STRATEGIES[3].name,version:Model.STRATEGIES[3].version,config:Model.STRATEGIES[3].config,targetPeriod:'115000298'},predictions);
assert.equal(d.picks.length,6);
const counts=new Map(); predictions.flatMap(p=>p.picks).forEach(n=>counts.set(n,(counts.get(n)||0)+1));
const selected=new Set(d.picks);
assert.ok([...counts].filter(([,count])=>count>=2).every(([n])=>selected.has(n)));

const actual={period:'115000298',date:'2026-12-10',numbers:predictions[0].picks.slice(0,5)};
const record=Model.validateRecord({strategyId:Model.STRATEGIES[0].id,targetPeriod:'115000298',picks:predictions[0].picks},actual);
assert.equal(record.hitCount,5);
assert.equal(record.netProfit,461900);
const one=Model.ledgerToCSV(Model.STRATEGIES[0],[record]);
assert.ok(one.includes('461900'));
assert.throws(()=>Model.ledgerToCSV(Model.STRATEGIES[0],[{...record,strategyId:Model.STRATEGIES[1].id}]));
assert.ok(!require('fs').readFileSync(require('path').join(__dirname,'..','pick6.html'),'utf8').match(/(?:ranking-table|rank-table|分數表|排名表)/i));
console.log('PASS: four fixed model configs, A-priority fill, independent ledgers, sealed-only settlement, and requested net P/L schedule.');
