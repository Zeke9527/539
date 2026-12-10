/* 539 DATA LAB Pick6 Dual Strategy Model
 * Strategy A: research candidate selected from the 396,900-combination search.
 * Strategy B: v8.1 parameter baseline, evaluated at Pick6 (does not alter v8.1 Pick5).
 * Both strategies use the same walk-forward, TOPM -> exclude -> pick ordering.
 */
(function (root) {
  'use strict';

  const NUMBERS = Array.from({ length: 39 }, (_, i) => i + 1);
  const PICK_COUNT = 6;
  const PRIOR_SINGLE_DRAW_RATE = 5 / 39;
  const STRATEGIES = [
    {
      id: 'pick6-search-first',
      name: '搜尋第一名配置 · Pick 6',
      shortName: '搜尋第一名',
      version: 'pick6-search-first-2026-12-10',
      description: '396,900 組搜尋的綜合排名第一；仍屬候選策略，需持續前瞻驗證。',
      config: {
        d0Lag: 7,
        trainingWindow: 99,
        priorStrength: 75,
        observationWindow: 3,
        aggregation: 'equal',
        topM: 18,
        excludeDraws: 4,
        pickCount: 6
      }
    },
    {
      id: 'pick6-v81-baseline',
      name: 'v8.1 基準設定延伸 · Pick 6',
      shortName: 'v8.1 基準',
      version: 'pick6-v81-baseline-2026-12-10',
      description: '保留 v8.1 的 D0／T49／Prior50／觀察5期／TOP15／排除3期，只將輸出顆數延伸為6碼。原正式 v8.1 Pick5 頁面不變。',
      config: {
        d0Lag: 5,
        trainingWindow: 49,
        priorStrength: 50,
        observationWindow: 5,
        aggregation: 'equal',
        topM: 15,
        excludeDraws: 3,
        pickCount: 6
      }
    }
  ];

  function validateDraw(draw) {
    if (!draw || !Array.isArray(draw.numbers) || draw.numbers.length !== 5) {
      throw new Error('開獎資料格式錯誤：每期必須有5個號碼。');
    }
    const numbers = draw.numbers.map(Number);
    if (numbers.some(n => !Number.isInteger(n) || n < 1 || n > 39) || new Set(numbers).size !== 5) {
      throw new Error('開獎號碼必須是01～39且不得重複。');
    }
    return { ...draw, period: String(draw.period), numbers: [...numbers].sort((a, b) => a - b) };
  }

  function average(values) {
    return values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : 0;
  }

  function combination(n, r) {
    if (!Number.isInteger(n) || !Number.isInteger(r) || r < 0 || r > n) return 0;
    let result = 1;
    const k = Math.min(r, n - r);
    for (let i = 1; i <= k; i += 1) result = result * (n - k + i) / i;
    return result;
  }

  function randomHitDistribution(pickCount = PICK_COUNT) {
    const denominator = combination(39, 5);
    const distribution = [];
    for (let hits = 0; hits <= 5; hits += 1) {
      const probability = hits > pickCount ? 0 :
        combination(pickCount, hits) * combination(39 - pickCount, 5 - hits) / denominator;
      distribution.push({ hits, probability, percent: probability * 100 });
    }
    return distribution;
  }

  function nextPeriod(latestDraw) {
    const period = String(latestDraw.period || '');
    if (!/^\d{9}$/.test(period)) return '下一期（期別待公布）';
    if (latestDraw.date && /^\d{4}-\d{2}-\d{2}$/.test(latestDraw.date)) {
      const date = new Date(`${latestDraw.date}T12:00:00+08:00`);
      const next = new Date(date.getTime() + 86400000);
      const nextRoc = next.getFullYear() - 1911;
      if (nextRoc !== Number(period.slice(0, 3))) return `${String(nextRoc).padStart(3, '0')}000001`;
    }
    return `${period.slice(0, 3)}${String(Number(period.slice(3)) + 1).padStart(6, '0')}`;
  }

  function calculateScores(historyNewestFirst, triggers, config) {
    const windowSize = config.observationWindow;
    const trainingWindow = config.trainingWindow;
    const prior = config.priorStrength;
    if (historyNewestFirst.length < trainingWindow) throw new Error(`訓練資料不足：需要${trainingWindow}期。`);
    if (!Array.isArray(triggers) || triggers.length !== 5 || new Set(triggers).size !== 5) {
      throw new Error('D0 必須提供5個不重複觸發號碼。');
    }
    const history = historyNewestFirst.slice(0, trainingWindow).map(validateDraw);
    const perTrigger = triggers.slice().sort((a, b) => a - b).map(trigger => {
      let samples = 0;
      const counts = Object.fromEntries(NUMBERS.map(n => [n, 0]));
      // Newest-first history: each matching trigger at index i is followed by
      // the more recent `windowSize` draws history[i-windowSize .. i-1].
      for (let i = windowSize; i < trainingWindow; i += 1) {
        if (!history[i].numbers.includes(trigger)) continue;
        const following = history.slice(i - windowSize, i);
        if (following.length !== windowSize) continue;
        samples += 1;
        following.forEach(draw => draw.numbers.forEach(n => { counts[n] += 1; }));
      }
      const rates = {};
      NUMBERS.forEach(n => {
        const denominator = windowSize * samples + prior;
        rates[n] = denominator > 0
          ? (counts[n] + prior * PRIOR_SINGLE_DRAW_RATE) / denominator
          : PRIOR_SINGLE_DRAW_RATE;
      });
      return { trigger, samples, counts, rates };
    });

    const scores = {};
    NUMBERS.forEach(n => {
      if (config.aggregation === 'weighted') {
        const totalSamples = perTrigger.reduce((sum, item) => sum + item.samples, 0);
        scores[n] = totalSamples
          ? perTrigger.reduce((sum, item) => sum + item.rates[n] * item.samples, 0) / totalSamples
          : PRIOR_SINGLE_DRAW_RATE;
      } else if (config.aggregation === 'pooled') {
        const totalSamples = perTrigger.reduce((sum, item) => sum + item.samples, 0);
        const totalCount = perTrigger.reduce((sum, item) => sum + item.counts[n], 0);
        const denominator = windowSize * totalSamples + prior;
        scores[n] = denominator > 0
          ? (totalCount + prior * PRIOR_SINGLE_DRAW_RATE) / denominator
          : PRIOR_SINGLE_DRAW_RATE;
      } else {
        scores[n] = average(perTrigger.map(item => item.rates[n]));
      }
    });
    return { perTrigger, scores, sampleCount: perTrigger.reduce((sum, item) => sum + item.samples, 0) };
  }

  function rankScores(scores) {
    return NUMBERS.map(number => ({ number, score: scores[number] }))
      .sort((a, b) => b.score - a.score || a.number - b.number)
      .map((item, index) => ({ ...item, originalRank: index + 1 }));
  }

  function ledgerToCSV(strategy, records) {
    if (!strategy || !strategy.id || !Array.isArray(records) ||
        records.some(record => record.strategyId !== strategy.id)) {
      throw new Error('CSV封存資料必須只包含同一策略的紀錄。');
    }
    const headers = ['strategyId','strategyName','version','targetPeriod','savedAt','D0期別','D0號碼','排除期別','排除號碼','訓練起期','訓練迄期','訓練期數','Pick6','實際開獎','命中號碼','命中數','驗證狀態','D0lag','trainingWindow','priorStrength','observationWindow','aggregation','TOPM','excludeDraws'];
    const rows = [headers];
    records.forEach(record => {
      const c = record.config || {};
      rows.push([
        record.strategyId, record.strategyName, record.version, record.targetPeriod, record.savedAt,
        record.d0Period, (record.d0Numbers || []).map(n => String(n).padStart(2, '0')).join(' '), (record.excludedPeriods || []).join(' '),
        (record.excludedNumbers || []).map(n => String(n).padStart(2, '0')).join(' '), record.trainingStart, record.trainingEnd, record.trainingCount,
        (record.picks || []).map(n => String(n).padStart(2, '0')).join(' '), (record.actualNumbers || []).map(n => String(n).padStart(2, '0')).join(' '),
        (record.hitNumbers || []).map(n => String(n).padStart(2, '0')).join(' '), record.hitCount ?? '', record.validationStatus,
        c.d0Lag, c.trainingWindow, c.priorStrength, c.observationWindow, c.aggregation, c.topM, c.excludeDraws
      ]);
    });
    return '\uFEFF' + rows.map(row => row.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  }

  function buildPrediction({ drawsNewestFirst, strategy, historyAnchorPeriod = '115000070' }) {
    if (!strategy || !strategy.config) throw new Error('缺少策略設定。');
    const cfg = strategy.config;
    const draws = drawsNewestFirst.map(validateDraw).sort((a, b) => b.period.localeCompare(a.period));
    if (draws.length < cfg.d0Lag + cfg.trainingWindow) {
      throw new Error(`資料不足：D0前需要${cfg.trainingWindow}期訓練資料。`);
    }
    const latestDraw = draws[0];
    const targetPeriod = nextPeriod(latestDraw);
    const d0 = draws[cfg.d0Lag - 1];
    if (!d0) throw new Error('找不到指定 D0 期別。');
    const excludedDraws = draws.slice(0, cfg.excludeDraws).slice().reverse();
    const gapDraws = draws.slice(cfg.excludeDraws, cfg.d0Lag - 1).slice().reverse();
    const trainingHistory = draws.slice(cfg.d0Lag)
      .filter(draw => Number(draw.period) >= Number(historyAnchorPeriod))
      .slice(0, cfg.trainingWindow);
    if (trainingHistory.length < cfg.trainingWindow) {
      throw new Error(`D0以前可用歷史只有${trainingHistory.length}期，訓練窗需要${cfg.trainingWindow}期。`);
    }

    const transition = calculateScores(trainingHistory, d0.numbers, cfg);
    const ranking = rankScores(transition.scores);
    const candidates = ranking.slice(0, cfg.topM);
    const excludedNumbers = [...new Set(excludedDraws.flatMap(draw => draw.numbers))].sort((a, b) => a - b);
    const excludedSet = new Set(excludedNumbers);
    const eliminated = candidates.filter(item => excludedSet.has(item.number));
    const survivors = candidates.filter(item => !excludedSet.has(item.number))
      .map((item, index) => ({ ...item, finalRank: index + 1 }));
    const picks = survivors.slice(0, cfg.pickCount).map(item => item.number);
    const eligible = survivors.length >= cfg.pickCount;

    return {
      strategyId: strategy.id,
      strategyName: strategy.name,
      version: strategy.version,
      config: { ...cfg },
      targetPeriod,
      latestDraw,
      d0,
      excludedDraws,
      gapDraws,
      excludedNumbers,
      trainingHistory,
      historyCount: trainingHistory.length,
      historyStart: trainingHistory[trainingHistory.length - 1].period,
      historyEnd: trainingHistory[0].period,
      dataCount: draws.length,
      transition,
      ranking,
      candidates,
      eliminated,
      survivors,
      picks,
      eligible,
      randomBaseline: randomHitDistribution(cfg.pickCount)
    };
  }

  const api = { NUMBERS, PICK_COUNT, STRATEGIES, validateDraw, randomHitDistribution, calculateScores, rankScores, ledgerToCSV, buildPrediction };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.M539Pick6Model = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
