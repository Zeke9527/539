/* 539 DATA LAB v8.1 — Fixed D0 / Exclude latest 3 / Pick 5
 * Reproducible walk-forward rule:
 * - For target T, D0 is T-5.
 * - The three draws T-3, T-2, T-1 are excluded.
 * - T-4 is the intervening draw; it is not D0 and is not part of the 3-draw exclusion set.
 * - T49 is the 49 draws strictly before D0 (newest first).
 * - Average Count, Prior50, five D0 triggers weighted equally.
 * - Rank all 39 numbers, ties go to the smaller number; take TOP15,
 *   remove numbers seen in the latest three draws, then select the first five.
 */
(function (root) {
  'use strict';

  const VERSION = 'v8.1-fixed-D0-exclude3-Pick5';
  const MODEL_ID = 'fixed-d0-exclude3-pick5';
  const NUMBERS = Array.from({ length: 39 }, (_, index) => index + 1);
  const TRAIN_WINDOW = 49;
  const PRIOR_STRENGTH = 50;
  const PRIOR_SINGLE_DRAW_RATE = 5 / 39;
  const TOP_K = 15;
  const PICK_COUNT = 5;
  const EXCLUDE_DRAWS = 3;
  const D0_OFFSET_FROM_TARGET = 5;

  function validateDraw(draw) {
    if (!draw || !Array.isArray(draw.numbers) || draw.numbers.length !== 5) {
      throw new Error('開獎資料格式錯誤：每期必須有5個號碼。');
    }
    const numbers = draw.numbers.map(Number);
    if (numbers.some(number => !Number.isInteger(number) || number < 1 || number > 39) ||
        new Set(numbers).size !== 5) {
      throw new Error('開獎號碼必須是01～39且不得重複。');
    }
    return {
      ...draw,
      period: String(draw.period),
      numbers: numbers.slice().sort((a, b) => a - b)
    };
  }

  function validateTriggers(triggers) {
    if (!Array.isArray(triggers) || triggers.length !== 5) {
      throw new Error('D0必須包含5個觸發號碼。');
    }
    const numbers = triggers.map(Number);
    if (numbers.some(number => !Number.isInteger(number) || number < 1 || number > 39) ||
        new Set(numbers).size !== 5) {
      throw new Error('D0觸發號碼必須為01～39且不得重複。');
    }
    return numbers.slice().sort((a, b) => a - b);
  }

  function average(values) {
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  }

  function combination(n, r) {
    if (!Number.isInteger(n) || !Number.isInteger(r) || r < 0 || r > n) return 0;
    let value = 1;
    const k = Math.min(r, n - r);
    for (let i = 1; i <= k; i += 1) value = value * (n - k + i) / i;
    return value;
  }

  // Pure random benchmark: choose k distinct numbers uniformly from all 39.
  // The winning draw is a uniform 5-number subset of 39.
  function randomHitDistribution(pickCount = PICK_COUNT) {
    if (!Number.isInteger(pickCount) || pickCount < 1 || pickCount > 8) {
      throw new Error('隨機基準選號數必須介於1～8碼。');
    }
    const denominator = combination(39, 5);
    const distribution = [];
    for (let hits = 0; hits <= Math.min(pickCount, 5); hits += 1) {
      const probability = combination(pickCount, hits) * combination(39 - pickCount, 5 - hits) / denominator;
      distribution.push({ hits, probability, percent: probability * 100 });
    }
    // Include impossible hit counts as explicit zeros for a consistent 0～5 table.
    for (let hits = distribution.length; hits <= 5; hits += 1) {
      distribution.push({ hits, probability: 0, percent: 0 });
    }
    return distribution;
  }

  function calculateAverageCount(historyNewestFirst, triggers) {
    if (!Array.isArray(historyNewestFirst) || historyNewestFirst.length < TRAIN_WINDOW) {
      throw new Error(`D0以前至少需要${TRAIN_WINDOW}期訓練資料。`);
    }
    const cleanTriggers = validateTriggers(triggers);
    const history = historyNewestFirst.slice(0, TRAIN_WINDOW).map(validateDraw);

    const perTrigger = cleanTriggers.map(trigger => {
      let samples = 0;
      const counts = Object.fromEntries(NUMBERS.map(number => [number, 0]));

      // Match the locked research implementation: i = 5..48, where the
      // five newer draws history[i-5..i-1] form the forward five-draw window.
      for (let index = 5; index < TRAIN_WINDOW; index += 1) {
        if (!history[index].numbers.includes(trigger)) continue;
        const followingFive = history.slice(index - 5, index);
        if (followingFive.length !== 5) continue;
        samples += 1;
        followingFive.forEach(draw => {
          draw.numbers.forEach(number => { counts[number] += 1; });
        });
      }

      const rates = {};
      NUMBERS.forEach(number => {
        rates[number] = (counts[number] + PRIOR_STRENGTH * PRIOR_SINGLE_DRAW_RATE) /
          (5 * samples + PRIOR_STRENGTH);
      });
      return { trigger, samples, counts, rates };
    });

    const scores = {};
    NUMBERS.forEach(number => {
      scores[number] = average(perTrigger.map(item => item.rates[number]));
    });

    return {
      type: 'average_count',
      trainWindow: TRAIN_WINDOW,
      priorStrength: PRIOR_STRENGTH,
      priorProbability: PRIOR_SINGLE_DRAW_RATE,
      perTrigger,
      scores,
      sampleCount: perTrigger.reduce((sum, item) => sum + item.samples, 0)
    };
  }

  function rankScores(scores) {
    return NUMBERS
      .map(number => ({ number, score: scores[number] }))
      .sort((a, b) => b.score - a.score || a.number - b.number)
      .map((item, index) => ({ ...item, originalRank: index + 1 }));
  }

  function nextPeriod(latestDraw) {
    const period = String(latestDraw.period || '');
    if (!/^\d{9}$/.test(period)) return '下一期（期別待公布）';

    if (latestDraw.date && /^\d{4}-\d{2}-\d{2}$/.test(latestDraw.date)) {
      const currentDate = new Date(`${latestDraw.date}T12:00:00+08:00`);
      const nextDate = new Date(currentDate.getTime() + 24 * 60 * 60 * 1000);
      const nextRocYear = nextDate.getFullYear() - 1911;
      const currentRocYear = Number(period.slice(0, 3));
      if (nextRocYear !== currentRocYear) {
        return `${String(nextRocYear).padStart(3, '0')}000001`;
      }
    }
    return `${period.slice(0, 3)}${String(Number(period.slice(3)) + 1).padStart(6, '0')}`;
  }

  function buildPrediction({ drawsNewestFirst, historyAnchorPeriod = '115000070' }) {
    if (!Array.isArray(drawsNewestFirst) || drawsNewestFirst.length < TRAIN_WINDOW + D0_OFFSET_FROM_TARGET + 1) {
      throw new Error(`資料不足：固定D0／T49至少需要${TRAIN_WINDOW + D0_OFFSET_FROM_TARGET + 1}期。`);
    }

    const draws = drawsNewestFirst.map(validateDraw);
    const latestDraw = draws[0];
    const targetPeriod = nextPeriod(latestDraw);

    // Target is latest draw + 1. D0 is target - 5, hence index 4
    // in a newest-first list. Latest three draws are the exclude-3 set.
    const d0 = draws[D0_OFFSET_FROM_TARGET - 1];
    const excludedDraws = draws.slice(0, EXCLUDE_DRAWS).slice().reverse(); // oldest -> newest
    const gapDraw = draws[EXCLUDE_DRAWS]; // target - 4; intentionally not in D0 or exclude set
    const historyBeforeD0 = draws
      .slice(D0_OFFSET_FROM_TARGET)
      .filter(draw => Number(draw.period) >= Number(historyAnchorPeriod));

    if (historyBeforeD0.length < TRAIN_WINDOW) {
      throw new Error(`D0以前可用歷史只有${historyBeforeD0.length}期，T49需要至少${TRAIN_WINDOW}期。`);
    }

    const trainingHistory = historyBeforeD0.slice(0, TRAIN_WINDOW);
    const transition = calculateAverageCount(trainingHistory, d0.numbers);
    const ranking = rankScores(transition.scores);
    const top15 = ranking.slice(0, TOP_K);
    const excludedNumbers = Array.from(new Set(excludedDraws.flatMap(draw => draw.numbers)))
      .sort((a, b) => a - b);
    const excludedSet = new Set(excludedNumbers);
    const exclusionMap = new Map();

    excludedDraws.forEach(draw => {
      draw.numbers.forEach(number => {
        if (!exclusionMap.has(number)) exclusionMap.set(number, []);
        exclusionMap.get(number).push({ period: draw.period, date: draw.date || null });
      });
    });

    const eliminated = top15.filter(item => excludedSet.has(item.number)).map(item => ({
      ...item,
      appearedIn: exclusionMap.get(item.number) || []
    }));
    const survivors = top15.filter(item => !excludedSet.has(item.number))
      .map((item, index) => ({ ...item, finalRank: index + 1 }));

    if (survivors.length < PICK_COUNT) {
      throw new Error(`TOP15排除最近3期後只剩${survivors.length}碼，不足以選出Pick5；不會補入已排除號碼。`);
    }

    const randomBaseline = randomHitDistribution(PICK_COUNT);
    const historyStart = trainingHistory[trainingHistory.length - 1].period;
    const historyEnd = trainingHistory[0].period;

    return {
      version: VERSION,
      modelId: MODEL_ID,
      modelName: '539 固定D0／排除最近3期／Pick 5',
      targetPeriod,
      latestDraw,
      d0,
      gapDraw,
      excludedDraws,
      excludedPeriods: excludedDraws.map(draw => draw.period),
      excludedNumbers,
      trainingHistory,
      historyCount: trainingHistory.length,
      historyStart,
      historyEnd,
      dataCount: draws.length,
      transition,
      ranking,
      top15,
      eliminated,
      survivors,
      picks: survivors.slice(0, PICK_COUNT).map(item => item.number),
      randomBaseline
    };
  }

  const api = {
    VERSION,
    MODEL_ID,
    NUMBERS,
    TRAIN_WINDOW,
    PRIOR_STRENGTH,
    TOP_K,
    PICK_COUNT,
    EXCLUDE_DRAWS,
    calculateAverageCount,
    rankScores,
    randomHitDistribution,
    buildPrediction
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.M539FixedD0Model = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
