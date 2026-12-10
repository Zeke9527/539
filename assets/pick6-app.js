(function () {
  'use strict';

  const API = 'https://api.taiwanlottery.com/TLCAPIWeB/Lottery/Daily539Result';
  const ANCHOR_PERIOD = '115000070';
  const ANCHOR_MONTH = '2026-01';
  const CACHE_KEY = '539-pick6-dual-cache-v1';
  const MAX_LEDGER_ROWS = 500;
  const $ = id => document.getElementById(id);
  const Model = window.M539Pick6Model;
  const strategies = Model.STRATEGIES;
  let draws = [];
  let predictions = [];
  let sourceMode = 'none';
  let busy = false;

  const pad2 = n => String(n).padStart(2, '0');
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const percent = value => `${Number(value || 0).toFixed(2)}%`;

  function taipeiTime(value) {
    return value ? new Date(value).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }) : '—';
  }
  function prettyDate(value) {
    const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[1]}/${m[2]}/${m[3]}` : (value || '—');
  }
  function setSourceStatus(message, state = 'ok') {
    $('sourceText').textContent = message;
    $('sourceBadge').className = `source-badge ${state}`;
  }
  function storageGet(key, fallback) {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
    catch (_) { return fallback; }
  }
  function storageSet(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (_) { return false; }
  }
  function ledgerKey(strategy) { return `539-pick6-ledger-${strategy.id}-v1`; }
  function getLedger(strategy) {
    const data = storageGet(ledgerKey(strategy), []);
    return Array.isArray(data) ? data : [];
  }
  function saveLedger(strategy, rows) { return storageSet(ledgerKey(strategy), rows.slice(0, MAX_LEDGER_ROWS)); }

  function monthList() {
    const today = new Date();
    const [year, month] = ANCHOR_MONTH.split('-').map(Number);
    const cursor = new Date(year, month - 1, 1);
    const end = new Date(today.getFullYear(), today.getMonth(), 1);
    const result = [];
    while (cursor <= end) {
      result.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`);
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return result;
  }
  function normalizeResult(item) {
    let values = item?.drawNumberAppear;
    if (typeof values === 'string') values = values.split(/[,，、\s]+/).filter(Boolean);
    if (!Array.isArray(values)) return null;
    const period = String(item.period || '');
    const date = String(item.lotteryDate || '').slice(0, 10);
    const numbers = values.map(Number);
    if (!/^\d{9}$/.test(period) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || numbers.length !== 5 ||
        numbers.some(n => !Number.isInteger(n) || n < 1 || n > 39) || new Set(numbers).size !== 5) return null;
    return { period, date, numbers: numbers.sort((a, b) => a - b) };
  }
  async function fetchMonth(month) {
    const url = new URL(API);
    url.searchParams.set('month', month);
    url.searchParams.set('pageSize', '500');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}（${month}）`);
      const payload = await response.json();
      if (!Array.isArray(payload?.content?.daily539Res)) throw new Error(`官方資料格式異動（${month}）`);
      return payload.content.daily539Res;
    } finally { clearTimeout(timer); }
  }
  async function fetchHistory() {
    const months = monthList();
    const records = [];
    const failures = [];
    for (let offset = 0; offset < months.length; offset += 4) {
      const batch = months.slice(offset, offset + 4);
      const parts = await Promise.all(batch.map(async month => {
        try { return await fetchMonth(month); }
        catch (error) { failures.push(error.message); return []; }
      }));
      parts.forEach(part => records.push(...part));
    }
    if (failures.length) throw new Error(`歷史資料未完整取得：${failures.join('；')}`);
    const unique = new Map();
    records.map(normalizeResult).filter(Boolean)
      .filter(draw => Number(draw.period) >= Number(ANCHOR_PERIOD))
      .forEach(draw => unique.set(draw.period, draw));
    const result = [...unique.values()].sort((a, b) => b.period.localeCompare(a.period));
    if (result.length < 110) throw new Error(`有效歷史資料不足：目前只有${result.length}期，研究策略至少需要106期左右。`);
    return result;
  }

  function validateLedger(strategy, rows, availableDraws) {
    const byPeriod = new Map(availableDraws.map(draw => [String(draw.period), draw]));
    return rows.map(row => {
      if (row.actualNumbers || !row.targetPeriod) return row;
      const actual = byPeriod.get(String(row.targetPeriod));
      if (!actual) return row;
      const selected = new Set(row.picks || []);
      const hitNumbers = actual.numbers.filter(n => selected.has(n));
      return {
        ...row,
        actualNumbers: actual.numbers,
        resultDate: actual.date,
        hitNumbers,
        hitCount: hitNumbers.length,
        validatedAt: new Date().toISOString(),
        validationStatus: 'verified'
      };
    });
  }

  function makeRecord(prediction) {
    return {
      key: `${prediction.strategyId}|${prediction.targetPeriod}`,
      strategyId: prediction.strategyId,
      strategyName: prediction.strategyName,
      version: prediction.version,
      targetPeriod: prediction.targetPeriod,
      savedAt: new Date().toISOString(),
      validationStatus: 'pending',
      config: prediction.config,
      d0Period: prediction.d0.period,
      d0Date: prediction.d0.date || null,
      d0Numbers: prediction.d0.numbers,
      excludedPeriods: prediction.excludedDraws.map(d => d.period),
      excludedNumbers: prediction.excludedNumbers,
      gapPeriods: prediction.gapDraws.map(d => d.period),
      trainingStart: prediction.historyStart,
      trainingEnd: prediction.historyEnd,
      trainingCount: prediction.historyCount,
      dataCount: prediction.dataCount,
      triggerSamples: prediction.transition.perTrigger.map(x => ({ trigger: x.trigger, samples: x.samples })),
      picks: prediction.picks,
      candidateNumbers: prediction.candidates.map(x => x.number),
      survivors: prediction.survivors.map(x => x.number),
      ranking: prediction.ranking.map(x => ({ rank: x.originalRank, number: x.number, score: x.score })),
      scoreMap: prediction.transition.scores,
      randomBaseline: prediction.randomBaseline
    };
  }
  function sealOrLoad(strategy, prediction, allowSeal) {
    const ledger = getLedger(strategy);
    const prior = ledger.find(row => row.strategyId === strategy.id && String(row.targetPeriod) === String(prediction.targetPeriod));
    if (prior) return { record: prior, created: false, persisted: true, ledger };
    const record = makeRecord(prediction);
    if (!allowSeal || !prediction.eligible) return { record, created: false, persisted: false, ledger };
    ledger.unshift(record);
    const persisted = saveLedger(strategy, ledger);
    return { record, created: true, persisted, ledger: persisted ? getLedger(strategy) : ledger };
  }

  function renderBalls(numbers, cls = 'mini-ball') {
    return (numbers || []).map(n => `<span class="${cls}">${pad2(n)}</span>`).join('');
  }
  function renderConfig(config) {
    return [
      `D0＝T−${config.d0Lag}`, `訓練${config.trainingWindow}期`, `Prior${config.priorStrength}`,
      `觀察${config.observationWindow}期`, `TOP${config.topM}`, `排除${config.excludeDraws}期`, '等權平均', 'Pick6'
    ].map(x => `<span>${escapeHtml(x)}</span>`).join('');
  }
  function renderContext(prediction) {
    const gap = prediction.gapDraws.length
      ? prediction.gapDraws.map(d => `${d.period}（${d.numbers.map(pad2).join('、')}）`).join('；')
      : '無間隔期';
    const excluded = prediction.excludedDraws.map(d => `${d.period}（${d.numbers.map(pad2).join('、')}）`).join('；');
    const training = `${prediction.historyStart} ～ ${prediction.historyEnd}（${prediction.historyCount}期）`;
    return `<div class="pick6-context">
      <div class="pick6-context-row"><strong>D0觸發期</strong><span>${escapeHtml(prediction.d0.period)}：${renderBalls(prediction.d0.numbers)}</span></div>
      <div class="pick6-context-row"><strong>間隔資料</strong><span>${escapeHtml(gap)}</span></div>
      <div class="pick6-context-row"><strong>排除期別</strong><span>${escapeHtml(excluded)}</span></div>
      <div class="pick6-context-row"><strong>訓練資料</strong><span>${escapeHtml(training)}</span></div>
      <div class="pick6-context-row"><strong>排除號碼</strong><span>${renderBalls(prediction.excludedNumbers, 'excluded-ball')}</span></div>
    </div>`;
  }
  function renderRanking(prediction) {
    const selected = new Set(prediction.picks);
    const candidates = new Set(prediction.candidates.map(x => x.number));
    const excluded = new Set(prediction.excludedNumbers);
    return `<div class="table-wrap"><table class="ranking-table pick6-rank-table">
      <thead><tr><th>排名</th><th>號碼</th><th>分數</th><th>狀態</th></tr></thead><tbody>
      ${prediction.ranking.map(item => {
        let state = 'TOPM以外'; let rowClass = '';
        if (selected.has(item.number)) { state = '選入6碼'; rowClass = 'picked'; }
        else if (candidates.has(item.number) && excluded.has(item.number)) { state = '近期排除'; rowClass = 'removed'; }
        else if (candidates.has(item.number)) state = '候選存活';
        return `<tr class="${rowClass}"><td>${item.originalRank}</td><td class="num-cell">${pad2(item.number)}</td><td>${(item.score * 100).toFixed(4)}%</td><td>${state}</td></tr>`;
      }).join('')}
      </tbody></table></div>`;
  }
  function summarizeLedger(ledger) {
    const verified = ledger.filter(x => Number.isInteger(x.hitCount));
    const counts = Array.from({ length: 6 }, (_, i) => verified.filter(x => x.hitCount === i).length);
    const ge2 = verified.filter(x => x.hitCount >= 2).length;
    const ge3 = verified.filter(x => x.hitCount >= 3).length;
    const mean = verified.length ? verified.reduce((s, x) => s + x.hitCount, 0) / verified.length : 0;
    return { verified: verified.length, pending: ledger.length - verified.length, counts, ge2, ge3, mean };
  }
  function renderLedger(strategy, ledger) {
    const stat = summarizeLedger(ledger);
    const rows = ledger.slice(0, 20).map(row => `<tr>
      <td>${escapeHtml(taipeiTime(row.savedAt))}</td><td>${escapeHtml(row.targetPeriod)}</td>
      <td>${(row.picks || []).map(pad2).join('、')}</td>
      <td>${row.actualNumbers ? row.actualNumbers.map(pad2).join('、') : '待開獎'}</td>
      <td class="${row.hitCount >= 2 ? 'hit-positive' : 'hit-neutral'}">${Number.isInteger(row.hitCount) ? `${row.hitCount}碼${row.hitNumbers?.length ? `（${row.hitNumbers.map(pad2).join('、')}）` : ''}` : '—'}</td>
    </tr>`).join('');
    return `<div class="pick6-ledger-stats">
      <div><span>已封存</span><strong>${ledger.length}筆</strong></div>
      <div><span>已驗證</span><strong>${stat.verified}期</strong></div>
      <div><span>至少中2碼</span><strong>${stat.verified ? percent(stat.ge2 / stat.verified * 100) : '—'}</strong></div>
      <div><span>至少中3碼</span><strong>${stat.verified ? percent(stat.ge3 / stat.verified * 100) : '—'}</strong></div>
      <div><span>平均命中</span><strong>${stat.verified ? stat.mean.toFixed(3) : '—'}</strong></div>
    </div>
    <div class="pick6-hit-summary">${stat.counts.map((n, i) => `<span>中${i}碼：${n}</span>`).join('')}</div>
    <div class="table-wrap"><table class="archive-table pick6-ledger-table"><thead><tr><th>封存時間</th><th>目標期</th><th>預測6碼</th><th>實際開獎</th><th>命中</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="empty-cell">尚無封存紀錄</td></tr>'}</tbody></table></div>
    <p class="footnote">封存保存在目前瀏覽器本機；兩組策略分開保存。請定期匯出CSV備份。</p>`;
  }

  function renderStrategyCard(strategy, prediction, sealInfo) {
    const chosen = sealInfo.record?.picks || prediction.picks;
    const status = !prediction.eligible
      ? `TOP${prediction.config.topM}排除後只剩${prediction.survivors.length}碼，不足6碼；本期不補號、不封存。`
      : sealInfo.created
        ? (sealInfo.persisted ? '本期六碼已首次封存。' : '本期六碼已計算，但本機儲存不可用，尚未封存。')
        : sealInfo.persisted ? '本目標期已有首次封存紀錄，沿用原紀錄、不覆寫。' : '暫時計算，尚未封存（快取資料）。';
    const statusClass = !prediction.eligible || !sealInfo.persisted ? 'warning' : 'success';
    return `<article class="detail-card strategy-card">
      <div class="strategy-title-row"><div><div class="eyebrow">${escapeHtml(strategy.id === strategies[0].id ? 'RESEARCH CANDIDATE' : 'V8.1 PARAMETER BASELINE')}</div><h3>${escapeHtml(strategy.name)}</h3></div><span class="strategy-tag ${strategy.id === strategies[0].id ? 'candidate' : ''}">${strategy.id === strategies[0].id ? 'SEARCH #1' : 'BASELINE'}</span></div>
      <p class="strategy-desc">${escapeHtml(strategy.description)}</p>
      <div class="pick6-params">${renderConfig(prediction.config)}</div>
      <div class="pick6-picks">${chosen.map(n => `<span class="pick6-pick-ball">${pad2(n)}</span>`).join('') || '<span class="pick6-empty">目前無可封存的完整六碼組合</span>'}</div>
      <div class="pick6-state ${statusClass}">${escapeHtml(status)}</div>
      ${renderContext(prediction)}
      <div class="pick6-subhead">01～39 完整排名／TOP${prediction.config.topM}／近期排除狀態</div>
      ${renderRanking(prediction)}
    </article>`;
  }

  function renderComparison() {
    const body = predictions.map(({ strategy, prediction, sealInfo }) => {
      const picks = sealInfo.record?.picks || prediction.picks;
      return `<tr><td><strong>${escapeHtml(strategy.shortName)}</strong></td><td>T−${prediction.config.d0Lag}</td><td>${prediction.config.trainingWindow}</td><td>${prediction.config.priorStrength}</td><td>${prediction.config.observationWindow}</td><td>${prediction.config.topM}</td><td>${prediction.config.excludeDraws}</td><td class="num-cell">${picks.map(pad2).join('、') || '—'}</td><td>${prediction.eligible ? '可選滿6碼' : `候選不足（${prediction.survivors.length}/6）`}</td></tr>`;
    }).join('');
    $('comparisonBody').innerHTML = body;
  }
  function renderRandom() {
    const dist = Model.randomHitDistribution(6);
    const ge = threshold => dist.filter(x => x.hits >= threshold).reduce((s, x) => s + x.percent, 0);
    $('randomAtLeast1').textContent = percent(ge(1));
    $('randomAtLeast2').textContent = percent(ge(2));
    $('randomAtLeast3').textContent = percent(ge(3));
    $('randomBody').innerHTML = dist.map(x => `<tr><td>中${x.hits}碼</td><td>${percent(x.percent)}</td><td>${(x.probability * 100).toFixed(2)}期</td></tr>`).join('');
  }
  function renderAll() {
    const latest = draws[0];
    $('latestPeriod').textContent = latest.period;
    $('latestDate').textContent = prettyDate(latest.date);
    $('latestBalls').innerHTML = renderBalls(latest.numbers, 'ball');
    $('drawCount').textContent = `${draws.length}期`;
    $('rangeText').textContent = `${prettyDate(draws[draws.length - 1].date)} ～ ${prettyDate(latest.date)}`;
    $('targetPeriod').textContent = predictions[0]?.prediction.targetPeriod || '—';
    $('strategyGrid').innerHTML = predictions.map(x => renderStrategyCard(x.strategy, x.prediction, x.sealInfo)).join('');
    renderComparison();
    renderRandom();
    $('ledgerGrid').innerHTML = predictions.map(x => `<article class="detail-card ledger-card"><h3>${escapeHtml(x.strategy.name)}</h3>${renderLedger(x.strategy, x.ledger)}</article>`).join('');
    $('updatedAt').textContent = `${sourceMode === 'live' ? '即時官方資料' : '本機快取資料'} · ${taipeiTime(new Date().toISOString())}`;
  }

  function exportCSV() {
    const headers = ['strategyId','strategyName','version','targetPeriod','savedAt','D0期別','D0號碼','排除期別','排除號碼','訓練起期','訓練迄期','訓練期數','Pick6','實際開獎','命中號碼','命中數','驗證狀態','D0lag','trainingWindow','priorStrength','observationWindow','aggregation','TOPM','excludeDraws'];
    const rows = [headers];
    strategies.forEach(strategy => getLedger(strategy).forEach(record => {
      const c = record.config || {};
      rows.push([
        record.strategyId, record.strategyName, record.version, record.targetPeriod, record.savedAt,
        record.d0Period, (record.d0Numbers || []).map(pad2).join(' '), (record.excludedPeriods || []).join(' '),
        (record.excludedNumbers || []).map(pad2).join(' '), record.trainingStart, record.trainingEnd, record.trainingCount,
        (record.picks || []).map(pad2).join(' '), (record.actualNumbers || []).map(pad2).join(' '),
        (record.hitNumbers || []).map(pad2).join(' '), record.hitCount ?? '', record.validationStatus,
        c.d0Lag, c.trainingWindow, c.priorStrength, c.observationWindow, c.aggregation, c.topM, c.excludeDraws
      ]);
    }));
    const csv = rows.map(row => row.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '539_dual_strategy_pick6_preregistered_ledger.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function refresh() {
    if (busy) return;
    busy = true;
    $('refreshBtn').disabled = true;
    $('refreshBtn').textContent = '更新中…';
    $('errorPanel').classList.add('hidden');
    $('fallbackPanel').classList.add('hidden');
    setSourceStatus('正在更新台灣彩券資料', 'loading');
    try {
      try {
        draws = await fetchHistory();
        sourceMode = 'live';
        storageSet(CACHE_KEY, { savedAt: new Date().toISOString(), draws });
        setSourceStatus('已連線官方資料');
      } catch (error) {
        const cache = storageGet(CACHE_KEY, null);
        if (!cache || !Array.isArray(cache.draws) || cache.draws.length < 110) throw error;
        draws = cache.draws;
        sourceMode = 'cache';
        setSourceStatus('即時更新失敗・使用快取', 'error');
        $('fallbackPanel').textContent = `即時資料抓取失敗：${error.message}。目前使用快取 ${taipeiTime(cache.savedAt)}；快取模式不會新增封存或驗證紀錄。`;
        $('fallbackPanel').classList.remove('hidden');
      }

      predictions = strategies.map(strategy => {
        const prediction = Model.buildPrediction({ drawsNewestFirst: draws, strategy, historyAnchorPeriod: ANCHOR_PERIOD });
        let ledger = getLedger(strategy);
        if (sourceMode === 'live') {
          ledger = validateLedger(strategy, ledger, draws);
          saveLedger(strategy, ledger);
        }
        const sealInfo = sealOrLoad(strategy, prediction, sourceMode === 'live');
        ledger = sourceMode === 'live' ? getLedger(strategy) : sealInfo.ledger;
        return { strategy, prediction, sealInfo, ledger };
      });
      renderAll();
    } catch (error) {
      setSourceStatus('資料讀取失敗', 'error');
      $('errorPanel').textContent = `無法產生雙模型 Pick6 預測：${error.message}。請更新資料後重試。`;
      $('errorPanel').classList.remove('hidden');
    } finally {
      busy = false;
      $('refreshBtn').disabled = false;
      $('refreshBtn').textContent = '↻ 更新最新資料';
    }
  }

  $('refreshBtn').addEventListener('click', refresh);
  $('exportBtn').addEventListener('click', exportCSV);
  renderRandom();
  refresh();
})();
