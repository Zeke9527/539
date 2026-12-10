/* 539 Pick6 four-model forward validation. Keep model settings immutable. */
(function (root) {
  'use strict';
  const NUMBERS = Array.from({ length: 39 }, (_, i) => i + 1);
  const COMMON = { aggregation: 'equal', pickCount: 6 };
  const STRATEGIES = [
    { id: 'pick6-a-20261210-v2', name: 'A模型', version: 'A-2026-12-10', config: { ...COMMON, d0Lag: 7, trainingWindow: 99, priorStrength: 75, observationWindow: 3, topM: 18, excludeDraws: 4 } },
    { id: 'pick6-b-20261210-v2', name: 'B模型', version: 'B-2026-12-10', config: { ...COMMON, d0Lag: 5, trainingWindow: 49, priorStrength: 50, observationWindow: 5, topM: 15, excludeDraws: 3 } },
    { id: 'pick6-c-20261210-v2', name: 'C模型', version: 'C-2026-12-10', config: { ...COMMON, d0Lag: 5, trainingWindow: 99, priorStrength: 10, observationWindow: 10, topM: 18, excludeDraws: 2 } },
    { id: 'pick6-d-a-priority-20261210-v1', name: 'A優先補號（A→B→C）', version: 'D-A-B-C-2026-12-10', config: { ...COMMON, rule: 'consensus-then-a-b-c' } }
  ];
  const COST = 400;
  const NET_BY_HITS = Object.freeze({ 0: -400, 1: -400, 2: 130, 3: 6890, 4: 105580, 5: 461900 });

  function validateDraw(draw) {
    if (!draw || !Array.isArray(draw.numbers) || draw.numbers.length !== 5) throw new Error('開獎資料必須恰有5個號碼。');
    const numbers = draw.numbers.map(Number);
    if (numbers.some(n => !Number.isInteger(n) || n < 1 || n > 39) || new Set(numbers).size !== 5) throw new Error('號碼須介於01～39且不可重複。');
    return { ...draw, period: String(draw.period), numbers: [...numbers].sort((a, b) => a - b) };
  }
  function calculateScores(history, triggers, cfg) {
    const size = cfg.observationWindow;
    if (history.length < cfg.trainingWindow) throw new Error(`訓練資料不足：需要${cfg.trainingWindow}期。`);
    const train = history.slice(0, cfg.trainingWindow).map(validateDraw);
    const perTrigger = triggers.map(trigger => {
      let samples = 0;
      const counts = Object.fromEntries(NUMBERS.map(n => [n, 0]));
      for (let i = size; i < train.length; i++) {
        if (!train[i].numbers.includes(trigger)) continue;
        samples++;
        train.slice(i - size, i).forEach(d => d.numbers.forEach(n => counts[n]++));
      }
      const rates = Object.fromEntries(NUMBERS.map(n => [n, (counts[n] + cfg.priorStrength * 5 / 39) / (size * samples + cfg.priorStrength)]));
      return rates;
    });
    const scores = Object.fromEntries(NUMBERS.map(n => [n, perTrigger.reduce((s, rates) => s + rates[n], 0) / perTrigger.length]));
    return NUMBERS.map(number => ({ number, score: scores[number] })).sort((a, b) => b.score - a.score || a.number - b.number);
  }
  function nextPeriod(latest) {
    if (latest.date) {
      const date = new Date(`${latest.date}T12:00:00+08:00`);
      date.setDate(date.getDate() + 1);
      const roc = date.getFullYear() - 1911;
      if (roc !== Number(latest.period.slice(0, 3))) return `${String(roc).padStart(3, '0')}000001`;
    }
    return `${latest.period.slice(0, 3)}${String(Number(latest.period.slice(3)) + 1).padStart(6, '0')}`;
  }
  function buildPrediction(drawsNewestFirst, strategy, anchor = 115000070) {
    const cfg = strategy.config;
    const draws = drawsNewestFirst.map(validateDraw).sort((a, b) => b.period.localeCompare(a.period));
    if (draws.length < cfg.d0Lag + cfg.trainingWindow) throw new Error(`${strategy.name}資料不足。`);
    const d0 = draws[cfg.d0Lag - 1];
    const training = draws.slice(cfg.d0Lag).filter(d => Number(d.period) >= Number(anchor)).slice(0, cfg.trainingWindow);
    if (training.length !== cfg.trainingWindow) throw new Error(`${strategy.name}訓練資料不足。`);
    const ranking = calculateScores(training, d0.numbers, cfg);
    const candidates = ranking.slice(0, cfg.topM);
    const excludedDraws = draws.slice(0, cfg.excludeDraws);
    const excluded = new Set(excludedDraws.flatMap(d => d.numbers));
    const picks = candidates.filter(x => !excluded.has(x.number)).slice(0, 6).map(x => x.number);
    const latest = draws[0];
    const targetPeriod = nextPeriod(latest);
    return { strategy, strategyId: strategy.id, strategyName: strategy.name, version: strategy.version, config: { ...cfg }, targetPeriod, latestDraw: latest, d0, excludedDraws, excludedNumbers: [...excluded].sort((a,b)=>a-b), trainingStart: training[training.length-1].period, trainingEnd: training[0].period, trainingCount: training.length, picks, eligible: picks.length === 6 };
  }
  function buildAFirstPrediction(base, sourcePredictions) {
    const ordered = sourcePredictions.flatMap((p, modelIndex) => p.picks.map((number, pickIndex) => ({ number, modelIndex, pickIndex })));
    const counts = new Map();
    ordered.forEach(({ number }) => counts.set(number, (counts.get(number) || 0) + 1));
    const priority = new Map();
    ordered.forEach(({number,modelIndex,pickIndex}) => {
      const old = priority.get(number);
      if (!old || modelIndex < old.modelIndex || (modelIndex === old.modelIndex && pickIndex < old.pickIndex)) priority.set(number,{modelIndex,pickIndex});
    });
    const consensus = [...counts].filter(([,count]) => count >= 2).map(([number]) => number)
      .sort((a,b) => counts.get(b)-counts.get(a) || priority.get(a).modelIndex-priority.get(b).modelIndex || priority.get(a).pickIndex-priority.get(b).pickIndex || a-b);
    const picks = consensus.slice(0, 6);
    for (const prediction of sourcePredictions) for (const number of prediction.picks) {
      if (picks.length < 6 && !picks.includes(number)) picks.push(number);
    }
    return { ...base, picks, eligible: picks.length === 6, sourceStrategyIds: sourcePredictions.map(p => p.strategyId), consensusNumbers: consensus };
  }
  function settle(hitCount) {
    if (!Number.isInteger(hitCount) || hitCount < 0 || hitCount > 5) throw new Error('命中數必須介於0至5。');
    return NET_BY_HITS[hitCount];
  }
  function validateRecord(record, actual) {
    const hitNumbers = actual.numbers.filter(n => record.picks.includes(n));
    return { ...record, actualNumbers: actual.numbers, resultDate: actual.date || '', hitNumbers, hitCount: hitNumbers.length, netProfit: settle(hitNumbers.length), validationStatus: 'verified' };
  }
  function cumulative(records) {
    const sorted = [...records].sort((a,b) => String(a.targetPeriod).localeCompare(String(b.targetPeriod)));
    let total = 0;
    const byKey = new Map();
    sorted.forEach(r => { if (Number.isInteger(r.netProfit)) { total += r.netProfit; byKey.set(r.targetPeriod, total); } });
    return records.map(r => ({ ...r, cumulativeProfit: byKey.get(r.targetPeriod) ?? '' }));
  }
  function ledgerToCSV(strategy, records) {
    if (records.some(r => r.strategyId !== strategy.id)) throw new Error('封存CSV不可混入其他模型。');
    const cols = ['modelId','modelName','version','targetPeriod','sealedAt','picks','actualNumbers','hitNumbers','hitCount','costNTD','netProfitNTD','cumulativeProfitNTD','validationStatus'];
    const lines = [cols, ...records.map(r => [r.strategyId,r.strategyName,r.version,r.targetPeriod,r.savedAt,(r.picks||[]).map(n=>String(n).padStart(2,'0')).join(' '),(r.actualNumbers||[]).map(n=>String(n).padStart(2,'0')).join(' '),(r.hitNumbers||[]).map(n=>String(n).padStart(2,'0')).join(' '),r.hitCount ?? '',COST,r.netProfit ?? '',r.cumulativeProfit ?? '',r.validationStatus])];
    return '\uFEFF' + lines.map(row => row.map(v => `"${String(v ?? '').replace(/"/g,'""')}"`).join(',')).join('\r\n');
  }
  const api = { NUMBERS, STRATEGIES, COST, NET_BY_HITS, validateDraw, calculateScores, buildPrediction, buildAFirstPrediction, nextPeriod, settle, validateRecord, cumulative, ledgerToCSV };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.M539Pick6Model = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
