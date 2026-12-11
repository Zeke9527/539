/* Independent settlement rules for the complete B ∩ C intersection. */
(function (root) {
  'use strict';
  const COST_PER_NUMBER = 300;
  const HIT_NET_PROFIT = 1800;
  const MISS_NET_PROFIT = -300;
  const STORAGE_KEY = '539-pick6-bc-complete-ledger-v1';

  function intersectBC(bPicks, cPicks) {
    if (!Array.isArray(bPicks) || !Array.isArray(cPicks)) throw new Error('B、C 預測必須是號碼陣列。');
    const cSet = new Set(cPicks.map(Number));
    return [...new Set(bPicks.map(Number).filter(n => cSet.has(n)))].sort((a, b) => a - b);
  }
  function seal(targetPeriod, picks, sealedAt = new Date().toISOString()) {
    const numbers = [...new Set(picks.map(Number))].sort((a, b) => a - b);
    return { ledgerId: 'bc-complete-v1', targetPeriod: String(targetPeriod), sealedAt, picks: numbers, investment: numbers.length * COST_PER_NUMBER, validationStatus: 'pending' };
  }
  function settle(record, actual) {
    if (!record || !Array.isArray(record.picks) || !actual || !Array.isArray(actual.numbers)) throw new Error('封存紀錄或開獎號碼格式錯誤。');
    const actualSet = new Set(actual.numbers.map(Number));
    const hitNumbers = record.picks.filter(n => actualSet.has(Number(n)));
    const hitCount = hitNumbers.length;
    const missCount = record.picks.length - hitCount;
    const investment = record.picks.length * COST_PER_NUMBER;
    const netProfit = hitCount * HIT_NET_PROFIT + missCount * MISS_NET_PROFIT;
    return { ...record, actualNumbers: [...actual.numbers].map(Number).sort((a,b)=>a-b), resultDate: actual.date || '', hitNumbers, hitCount, missCount, investment, netProfit, validationStatus: 'verified' };
  }
  function cumulative(records) {
    const sorted = [...records].sort((a,b) => String(a.targetPeriod).localeCompare(String(b.targetPeriod)));
    let investment = 0, netProfit = 0;
    const totals = new Map();
    for (const row of sorted) {
      if (Number.isInteger(row.investment)) investment += row.investment;
      if (Number.isInteger(row.netProfit)) netProfit += row.netProfit;
      if (Number.isInteger(row.investment) || Number.isInteger(row.netProfit)) {
        totals.set(row.targetPeriod, { cumulativeInvestment: investment, cumulativeNetProfit: netProfit, cumulativeROI: investment ? netProfit / investment * 100 : 0 });
      }
    }
    return records.map(row => ({ ...row, ...(totals.get(row.targetPeriod) || { cumulativeInvestment: 0, cumulativeNetProfit: 0, cumulativeROI: 0 }) }));
  }
  function summary(records) {
    return records.reduce((s, row) => {
      if (Number.isInteger(row.investment)) s.investment += row.investment;
      if (Number.isInteger(row.netProfit)) {
        s.netProfit += row.netProfit;
        s.hitCount += row.hitCount || 0; s.missCount += row.missCount || 0;
      }
      return s;
    }, { investment: 0, netProfit: 0, hitCount: 0, missCount: 0 });
  }
  function toCSV(records) {
    const cols = ['ledgerId','targetPeriod','sealedAt','picks','actualNumbers','hitNumbers','hitCount','missCount','investmentNTD','netProfitNTD','cumulativeInvestmentNTD','cumulativeNetProfitNTD','cumulativeROIPercent','validationStatus'];
    const data = cumulative(records);
    const lines = [cols, ...data.map(r => [r.ledgerId,r.targetPeriod,r.sealedAt,(r.picks||[]).map(n=>String(n).padStart(2,'0')).join(' '),(r.actualNumbers||[]).map(n=>String(n).padStart(2,'0')).join(' '),(r.hitNumbers||[]).map(n=>String(n).padStart(2,'0')).join(' '),r.hitCount ?? '',r.missCount ?? '',r.investment ?? '',r.netProfit ?? '',r.cumulativeInvestment,r.cumulativeNetProfit,r.cumulativeROI.toFixed(2),r.validationStatus])];
    return '\uFEFF' + lines.map(row => row.map(v => '"' + String(v ?? '').replace(/"/g,'""') + '"').join(',')).join('\r\n');
  }
  const api = { COST_PER_NUMBER, HIT_NET_PROFIT, MISS_NET_PROFIT, STORAGE_KEY, intersectBC, seal, settle, cumulative, summary, toCSV };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.M539Pick6BCModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
