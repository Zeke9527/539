(function () {
  'use strict';

  const API = 'https://api.taiwanlottery.com/TLCAPIWeB/Lottery/Daily539Result';
  const ANCHOR_PERIOD = '115000070';
  const ANCHOR_MONTH = '2026-01';
  const CACHE_KEY = '539-fixed-d0-excl3-pick5-cache-v1';
  const LEDGER_KEY = '539-fixed-d0-excl3-pick5-ledger-v1';
  const MAX_LEDGER_ROWS = 500;
  const $ = id => document.getElementById(id);

  let draws = [];
  let currentForecast = null;
  let currentRecord = null;
  let sourceMode = 'none';
  let busy = false;

  const pad2 = number => String(number).padStart(2, '0');
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));

  function taipeiTime(value) {
    if (!value) return '—';
    return new Date(value).toLocaleString('zh-TW', {
      timeZone: 'Asia/Taipei', hour12: false
    });
  }

  function prettyDate(value) {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return match ? `${match[1]}/${match[2]}/${match[3]}` : (value || '—');
  }

  function setSourceStatus(message, state = 'ok') {
    $('sourceText').textContent = message;
    $('sourceBadge').className = `source-badge ${state}`;
  }

  function storageGet(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function storageSet(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (_) {
      return false;
    }
  }

  function monthList() {
    const today = new Date();
    const start = new Date(`${ANCHOR_MONTH}-01T12:00:00`);
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    const end = new Date(today.getFullYear(), today.getMonth(), 1);
    const months = [];
    while (cursor <= end) {
      months.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`);
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return months;
  }

  function normalizeResult(result) {
    let numbers = result?.drawNumberAppear;
    if (typeof numbers === 'string') numbers = numbers.split(/[,，、\s]+/).filter(Boolean);
    if (!Array.isArray(numbers)) return null;

    const period = String(result.period || '');
    const date = String(result.lotteryDate || '').slice(0, 10);
    const parsed = numbers.map(Number);
    if (!/^\d{9}$/.test(period) || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        parsed.length !== 5 || parsed.some(n => !Number.isInteger(n) || n < 1 || n > 39) ||
        new Set(parsed).size !== 5) return null;

    return { period, date, numbers: parsed.sort((a, b) => a - b) };
  }

  async function fetchMonth(month) {
    const url = new URL(API);
    url.searchParams.set('month', month);
    url.searchParams.set('pageSize', '500');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}（${month}）`);
      const payload = await response.json();
      const records = payload?.content?.daily539Res;
      if (!Array.isArray(records)) throw new Error(`官方資料格式異動（${month}）`);
      return records;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function fetchDrawHistory() {
    const months = monthList();
    const allRecords = [];
    const failures = [];

    // Parallelize in small batches to avoid overwhelming the source endpoint.
    for (let offset = 0; offset < months.length; offset += 4) {
      const batch = months.slice(offset, offset + 4);
      const results = await Promise.all(batch.map(async month => {
        try { return await fetchMonth(month); }
        catch (error) { failures.push(error.message); return []; }
      }));
      results.forEach(records => allRecords.push(...records));
    }

    if (failures.length) {
      throw new Error(`歷史資料未完整取得：${failures.join('；')}`);
    }

    const unique = new Map();
    allRecords.map(normalizeResult).filter(Boolean)
      .filter(draw => Number(draw.period) >= Number(ANCHOR_PERIOD))
      .forEach(draw => unique.set(draw.period, draw));

    const output = [...unique.values()].sort((a, b) => b.period.localeCompare(a.period));
    if (output.length < 55) throw new Error(`有效歷史資料不足：目前只有${output.length}期`);
    return output;
  }

  function getLedger() {
    const ledger = storageGet(LEDGER_KEY, []);
    return Array.isArray(ledger) ? ledger : [];
  }

  function saveLedger(ledger) {
    return storageSet(LEDGER_KEY, ledger.slice(0, MAX_LEDGER_ROWS));
  }

  function validateLedgerAgainstResults(ledger, availableDraws) {
    const byPeriod = new Map(availableDraws.map(draw => [draw.period, draw]));
    let verifiedCount = 0;
    const updated = ledger.map(record => {
      if (record.actualNumbers || !record.targetPeriod) {
        if (record.actualNumbers) verifiedCount += 1;
        return record;
      }
      const actual = byPeriod.get(String(record.targetPeriod));
      if (!actual) return record;
      const picked = new Set(record.picks || []);
      const hitNumbers = actual.numbers.filter(number => picked.has(number));
      verifiedCount += 1;
      return {
        ...record,
        actualNumbers: actual.numbers,
        resultDate: actual.date,
        hitNumbers,
        hitCount: hitNumbers.length,
        validatedAt: new Date().toISOString(),
        validationStatus: 'verified'
      };
    });
    return { ledger: updated, verifiedCount };
  }

  function makeSealedRecord(prediction) {
    return {
      key: `${M539FixedD0Model.MODEL_ID}|${prediction.targetPeriod}`,
      version: M539FixedD0Model.VERSION,
      modelId: M539FixedD0Model.MODEL_ID,
      modelName: M539FixedD0Model.MODEL_ID,
      targetPeriod: prediction.targetPeriod,
      savedAt: new Date().toISOString(),
      validationStatus: 'pending',
      d0Period: prediction.d0.period,
      d0Date: prediction.d0.date || null,
      d0Numbers: prediction.d0.numbers,
      gapPeriod: prediction.gapDraw.period,
      gapNumbers: prediction.gapDraw.numbers,
      excludedPeriods: prediction.excludedPeriods,
      excludedNumbers: prediction.excludedNumbers,
      trainingStart: prediction.historyStart,
      trainingEnd: prediction.historyEnd,
      trainingCount: prediction.historyCount,
      dataCount: prediction.dataCount,
      triggerSamples: prediction.transition.perTrigger.map(item => ({
        trigger: item.trigger,
        samples: item.samples
      })),
      picks: prediction.picks,
      top15: prediction.top15.map(item => item.number),
      survivors: prediction.survivors.map(item => item.number),
      ranking: prediction.ranking.map(item => ({
        rank: item.originalRank,
        number: item.number,
        score: item.score
      })),
      scoreMap: prediction.transition.scores,
      randomBaseline: prediction.randomBaseline
    };
  }

  function sealOrLoadCurrentForecast(prediction) {
    const ledger = getLedger();
    const existing = ledger.find(record =>
      record.modelId === M539FixedD0Model.MODEL_ID &&
      String(record.targetPeriod) === String(prediction.targetPeriod)
    );
    if (existing) return { record: existing, created: false, persisted: true };

    const record = makeSealedRecord(prediction);
    ledger.unshift(record);
    const persisted = saveLedger(ledger);
    return { record, created: true, persisted };
  }

  function formatPercent(value) {
    return `${Number(value || 0).toFixed(2)}%`;
  }

  function renderBalls(numbers, className = 'mini-ball') {
    return (numbers || []).map(number => `<span class="${className}">${pad2(number)}</span>`).join('');
  }

  function renderLatestAndContext(prediction) {
    const latest = prediction.latestDraw;
    $('latestPeriod').textContent = latest.period;
    $('latestDate').textContent = prettyDate(latest.date);
    $('latestBalls').innerHTML = renderBalls(latest.numbers, 'ball');
    $('drawCount').textContent = `${prediction.dataCount}期`;
    $('rangeText').textContent = `${prettyDate(draws[draws.length - 1].date)} ～ ${prettyDate(latest.date)}`;

    const context = [
      { label: 'D0觸發期', role: 'trigger', draw: prediction.d0 },
      { label: '間隔期（不排除）', role: 'gap', draw: prediction.gapDraw },
      ...prediction.excludedDraws.map((draw, index) => ({
        label: `最近排除期 ${index + 1}`,
        role: 'excluded',
        draw
      }))
    ];

    $('contextGrid').innerHTML = context.map(item => `
      <div class="context-item ${item.role}">
        <div class="context-label"><span>${escapeHtml(item.label)}</span><span>${item.role === 'trigger' ? 'D0' : item.role === 'gap' ? 'GAP' : '排除'}</span></div>
        <div class="context-period">${escapeHtml(item.draw.period)}</div>
        <div class="context-balls">${renderBalls(item.draw.numbers)}</div>
      </div>`).join('');
    $('excludedNumbers').innerHTML = renderBalls(prediction.excludedNumbers, 'excluded-ball');
    $('targetPeriod').textContent = prediction.targetPeriod;
    $('forecastSubtitle').textContent = `D0 ${prediction.d0.period} → 排除最近3期 → 預測目標 ${prediction.targetPeriod}`;
  }

  function renderForecast(prediction, record, created, persisted) {
    const pickNumbers = record?.picks || prediction.picks;
    const savedAt = record?.savedAt;
    $('forecastPicks').innerHTML = pickNumbers.map((number, index) => `
      <div class="forecast-pick">
        <span class="forecast-ball">${pad2(number)}</span>
        <small>第${index + 1}碼</small>
      </div>`).join('');

    const statusText = created
      ? (persisted ? '本期首次預測已封存' : '本期預測已產生，但瀏覽器未能保存封存')
      : `沿用首次封存紀錄：${taipeiTime(savedAt)}`;
    $('sealStatus').textContent = statusText;
    $('sealStatus').className = persisted ? 'seal-status success' : 'seal-status warning';
    $('forecastMeta').innerHTML = `
      <span>固定D0：${escapeHtml(record?.d0Period || prediction.d0.period)}</span>
      <span>排除：最近3期</span>
      <span>T49：${escapeHtml(record?.trainingStart || prediction.historyStart)}～${escapeHtml(record?.trainingEnd || prediction.historyEnd)}</span>`;
  }

  function renderRanking(prediction, record) {
    const ranking = record?.ranking || prediction.ranking.map(item => ({
      rank: item.originalRank, number: item.number, score: item.score
    }));
    const top15 = new Set(record?.top15 || prediction.top15.map(item => item.number));
    const excluded = new Set(record?.excludedNumbers || prediction.excludedNumbers);
    const picks = new Set(record?.picks || prediction.picks);
    const survivorRanks = new Map((record?.survivors || prediction.survivors.map(item => item.number))
      .map((number, index) => [number, index + 1]));

    $('triggerSamples').innerHTML = prediction.transition.perTrigger.map(item =>
      `<span class="sample-chip">D0 ${pad2(item.trigger)}：${item.samples}個樣本</span>`
    ).join('');

    $('rankingBody').innerHTML = ranking.map(item => {
      const number = Number(item.number);
      let state = 'TOP15以外';
      let stateClass = 'state-muted';
      if (picks.has(number)) {
        state = `Pick 5 · 第${[...picks].indexOf(number) + 1}碼`;
        stateClass = 'state-picked';
      } else if (top15.has(number) && excluded.has(number)) {
        state = 'TOP15內・近期排除';
        stateClass = 'state-removed';
      } else if (top15.has(number)) {
        state = `存活候選 #${survivorRanks.get(number)}`;
        stateClass = 'state-kept';
      }
      const score = Number(item.score);
      return `<tr class="${picks.has(number) ? 'selected-row' : top15.has(number) ? 'top-row' : ''}">
        <td>${item.rank ?? item.originalRank}</td>
        <td class="num-cell">${pad2(number)}</td>
        <td>${(score * 100).toFixed(6)}%</td>
        <td class="${stateClass}">${escapeHtml(state)}</td>
      </tr>`;
    }).join('');
  }

  function summarizeVerified(ledger) {
    const verified = ledger.filter(record => Array.isArray(record.actualNumbers) &&
      Number.isInteger(record.hitCount));
    const distribution = Array.from({ length: 6 }, (_, hits) =>
      verified.filter(record => record.hitCount === hits).length);
    const anyHit = verified.filter(record => record.hitCount >= 1).length;
    const twoPlus = verified.filter(record => record.hitCount >= 2).length;
    return { verified, distribution, anyHit, twoPlus };
  }

  function renderRandomComparison(ledger) {
    const baseline = M539FixedD0Model.randomHitDistribution(5);
    const stats = summarizeVerified(ledger);
    const count = stats.verified.length;
    const baselineByHits = new Map(baseline.map(item => [item.hits, item]));

    $('randomP0').textContent = formatPercent(baseline.filter(item => item.hits >= 1)
      .reduce((sum, item) => sum + item.percent, 0));
    $('randomP1').textContent = formatPercent(baselineByHits.get(1).percent);
    $('randomP2plus').textContent = formatPercent(baseline.filter(item => item.hits >= 2)
      .reduce((sum, item) => sum + item.percent, 0));
    $('verifiedCount').textContent = `${count}期`;
    $('verifiedAtLeastOne').textContent = count ?
      `${stats.anyHit}/${count}（${formatPercent(stats.anyHit / count * 100)}）` : '尚無驗證結果';
    $('verifiedAtLeastTwo').textContent = count ?
      `${stats.twoPlus}/${count}（${formatPercent(stats.twoPlus / count * 100)}）` : '尚無驗證結果';

    $('randomBody').innerHTML = baseline.map(item => {
      const actualCount = stats.distribution[item.hits] || 0;
      const actualPercent = count ? formatPercent(actualCount / count * 100) : '—';
      const expectedCount = count ? (count * item.probability).toFixed(2) : '—';
      return `<tr>
        <td>${item.hits}碼</td>
        <td>${formatPercent(item.percent)}</td>
        <td>${expectedCount}${count ? '期' : ''}</td>
        <td>${count ? `${actualCount}期` : '—'}</td>
        <td>${actualPercent}</td>
      </tr>`;
    }).join('');

    $('randomVerifiedNote').textContent = count
      ? `目前本機已封存並完成實際開獎驗證 ${count} 期。隨機預期期數依純隨機選5碼的理論分布計算；驗證樣本較少時，實測差距容易波動。`
      : '尚無已驗證的事前封存紀錄。上表為每期從01～39純隨機選5碼的理論機率；累積新期數後，這裡會自動對照實際驗證結果。';
  }

  function renderLedger(ledger) {
    const stats = summarizeVerified(ledger);
    $('sealedCount').textContent = `${ledger.length}筆`;
    $('archiveBody').innerHTML = ledger.length ? ledger.slice(0, 80).map(record => {
      const isVerified = Array.isArray(record.actualNumbers) && Number.isInteger(record.hitCount);
      const hitClass = isVerified && record.hitCount > 0 ? 'hit-positive' : 'hit-neutral';
      return `<tr>
        <td>${escapeHtml(taipeiTime(record.savedAt))}</td>
        <td>${escapeHtml(record.targetPeriod)}</td>
        <td>${(record.picks || []).map(number => `<span class="archive-pick">${pad2(number)}</span>`).join('')}</td>
        <td>${isVerified ? renderBalls(record.actualNumbers, 'archive-ball') : '<span class="pending-label">等待開獎</span>'}</td>
        <td>${isVerified ? `<strong class="${hitClass}">${record.hitCount}碼</strong><small class="archive-hit-numbers">${(record.hitNumbers || []).map(pad2).join('、') || '—'}</small>` : '—'}</td>
        <td>${isVerified ? escapeHtml(prettyDate(record.resultDate)) : '未驗證'}</td>
      </tr>`;
    }).join('') : '<tr><td colspan="6" class="empty-cell">尚無封存紀錄；首次預測會在本機保存。</td></tr>';
  }

  function exportLedgerCSV() {
    const ledger = getLedger();
    if (!ledger.length) {
      alert('目前沒有事前預測封存紀錄。');
      return;
    }
    const headers = [
      'version', 'model_id', 'saved_at', 'target_period', 'picks', 'd0_period', 'd0_numbers',
      'gap_period', 'excluded_periods', 'excluded_numbers', 'training_start', 'training_end',
      'actual_numbers', 'hit_numbers', 'hit_count', 'result_date', 'validated_at', 'ranking_json'
    ];
    const lines = [headers.join(',')];
    ledger.forEach(record => {
      const values = [
        record.version, record.modelId, record.savedAt, record.targetPeriod,
        (record.picks || []).join(' '), record.d0Period, (record.d0Numbers || []).map(pad2).join(' '),
        record.gapPeriod, (record.excludedPeriods || []).join(' '),
        (record.excludedNumbers || []).map(pad2).join(' '), record.trainingStart, record.trainingEnd,
        (record.actualNumbers || []).map(pad2).join(' '), (record.hitNumbers || []).map(pad2).join(' '),
        record.hitCount ?? '', record.resultDate || '', record.validatedAt || '',
        JSON.stringify(record.ranking || [])
      ];
      lines.push(values.map(value => `"${String(value ?? '').replace(/"/g, '""')}"`).join(','));
    });

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = '539_fixed_D0_exclude3_pick5_preregistered_ledger.csv';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderAll(prediction, record, ledger, sealInfo) {
    currentForecast = prediction;
    currentRecord = record;
    renderLatestAndContext(prediction);
    renderForecast(prediction, record, sealInfo.created, sealInfo.persisted);
    renderRanking(prediction, record);
    renderRandomComparison(ledger);
    renderLedger(ledger);
    $('updatedAt').textContent = `${sourceMode === 'live' ? '即時官方資料' : '本機快取資料'} · ${taipeiTime(new Date().toISOString())}`;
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
      let freshDraws;
      try {
        freshDraws = await fetchDrawHistory();
        draws = freshDraws;
        sourceMode = 'live';
        storageSet(CACHE_KEY, { savedAt: new Date().toISOString(), draws: freshDraws });
        setSourceStatus('已連線官方資料');
      } catch (error) {
        const cache = storageGet(CACHE_KEY, null);
        if (!cache || !Array.isArray(cache.draws) || cache.draws.length < 55) throw error;
        draws = cache.draws;
        sourceMode = 'cache';
        setSourceStatus('即時更新失敗・使用快取', 'error');
        $('fallbackPanel').textContent = `即時資料抓取失敗：${error.message}。目前使用快取 ${taipeiTime(cache.savedAt)}。為避免使用過期資料事後補預測，快取模式不會新增預測封存或驗證開獎結果。`;
        $('fallbackPanel').classList.remove('hidden');
      }

      const prediction = M539FixedD0Model.buildPrediction({
        drawsNewestFirst: draws,
        historyAnchorPeriod: ANCHOR_PERIOD
      });

      let ledger = getLedger();
      if (sourceMode === 'live') {
        const verification = validateLedgerAgainstResults(ledger, draws);
        ledger = verification.ledger;
        saveLedger(ledger);
      }

      let sealInfo;
      if (sourceMode === 'live') {
        sealInfo = sealOrLoadCurrentForecast(prediction);
        ledger = getLedger();
      } else {
        const existing = ledger.find(record =>
          record.modelId === M539FixedD0Model.MODEL_ID &&
          String(record.targetPeriod) === String(prediction.targetPeriod)
        );
        if (existing) {
          sealInfo = { record: existing, created: false, persisted: true };
        } else {
          // A cached feed may be stale; show a provisional calculation but do not seal it.
          sealInfo = {
            record: makeSealedRecord(prediction),
            created: false,
            persisted: false
          };
        }
      }

      renderAll(prediction, sealInfo.record, ledger, sealInfo);
      if (!sealInfo.persisted) {
        $('sealStatus').textContent = '暫時計算，尚未封存（資料快取或本機儲存不可用）';
        $('sealStatus').className = 'seal-status warning';
      }
      if (sourceMode === 'live' && sealInfo.created && !sealInfo.persisted) {
        $('fallbackPanel').textContent = '預測已計算，但瀏覽器無法保存事前封存。請確認瀏覽器允許此網站使用本機儲存空間。';
        $('fallbackPanel').classList.remove('hidden');
      }
    } catch (error) {
      setSourceStatus('資料讀取失敗', 'error');
      $('errorPanel').textContent = `無法產生固定D0／排除3期／Pick5預測：${error.message}。請更新資料後重試。`;
      $('errorPanel').classList.remove('hidden');
    } finally {
      busy = false;
      $('refreshBtn').disabled = false;
      $('refreshBtn').textContent = '↻ 更新最新資料';
    }
  }

  $('refreshBtn').addEventListener('click', refresh);
  $('exportBtn').addEventListener('click', exportLedgerCSV);
  refresh();
})();
