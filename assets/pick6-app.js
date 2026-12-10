(function () {
  'use strict';
  const Model = window.M539Pick6Model;
  const API = 'https://api.taiwanlottery.com/TLCAPIWeB/Lottery/Daily539Result';
  const ANCHOR_PERIOD = '115000070';
  const CACHE_KEY = '539-pick6-dual-cache-v1';
  const MAX_ROWS = 500;
  const $ = id => document.getElementById(id);
  const ledgers = new Map();
  let draws = [];
  let sourceMode = 'none';
  let busy = false;
  const pad = n => String(n).padStart(2, '0');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const taipeiTime = s => s ? new Date(s).toLocaleString('zh-TW', { timeZone:'Asia/Taipei', hour12:false }) : '—';
  function get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (_) { return fallback; } }
  function put(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (_) { return false; } }
  const keyFor = strategy => `539-pick6-ledger-${strategy.id}`;
  const loadLedger = strategy => { const rows = get(keyFor(strategy), []); return Array.isArray(rows) ? rows : []; };
  const saveLedger = (strategy, rows) => put(keyFor(strategy), rows.slice(0, MAX_ROWS));
  function monthList() {
    const [sy, sm] = [2026, 1];
    const now = new Date(); const out = [];
    for (let d = new Date(sy, sm - 1, 1); d <= new Date(now.getFullYear(), now.getMonth(), 1); d.setMonth(d.getMonth() + 1)) out.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`);
    return out;
  }
  function normalize(item) {
    let nums = item?.drawNumberAppear;
    if (typeof nums === 'string') nums = nums.split(/[,，、\s]+/).filter(Boolean);
    const draw = { period:String(item?.period || ''), date:String(item?.lotteryDate || '').slice(0,10), numbers:Array.isArray(nums) ? nums.map(Number) : [] };
    if (!/^\d{9}$/.test(draw.period) || !/^\d{4}-\d{2}-\d{2}$/.test(draw.date) || draw.numbers.length !== 5) return null;
    try { return Model.validateDraw(draw); } catch (_) { return null; }
  }
  async function fetchMonth(month) {
    const url = new URL(API); url.searchParams.set('month', month); url.searchParams.set('pageSize','500');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch(url, { headers:{Accept:'application/json'}, cache:'no-store', signal:controller.signal });
      if (!response.ok) throw new Error(`官方資料 ${month} 回應 ${response.status}`);
      const payload = await response.json();
      if (!Array.isArray(payload?.content?.daily539Res)) throw new Error(`官方資料 ${month} 格式異動`);
      return payload.content.daily539Res;
    } finally { clearTimeout(timer); }
  }
  async function fetchHistory() {
    const records = [];
    const months = monthList();
    const failures = [];
    for (let offset=0; offset<months.length; offset+=4) {
      const batch = months.slice(offset,offset+4);
      const parts = await Promise.all(batch.map(async month => {
        try { return await fetchMonth(month); }
        catch (error) { failures.push(error.message); return []; }
      }));
      parts.forEach(part => records.push(...part));
    }
    if (failures.length) throw new Error(`歷史資料未完整取得：${failures.join('；')}`);
    const unique = new Map();
    records.map(normalize).filter(Boolean).filter(d => Number(d.period) >= Number(ANCHOR_PERIOD)).forEach(d => unique.set(d.period,d));
    const result = [...unique.values()].sort((a,b) => b.period.localeCompare(a.period));
    if (result.length < 110) throw new Error(`有效歷史資料僅${result.length}期`);
    return result;
  }
  function nextTarget(latest) {
    if (latest.date) {
      const date = new Date(`${latest.date}T12:00:00+08:00`); date.setDate(date.getDate()+1);
      const roc = date.getFullYear()-1911;
      if (roc !== Number(latest.period.slice(0,3))) return `${String(roc).padStart(3,'0')}000001`;
    }
    return `${latest.period.slice(0,3)}${String(Number(latest.period.slice(3))+1).padStart(6,'0')}`;
  }
  function validateLedger(strategy, rows) {
    const byPeriod = new Map(draws.map(d => [d.period,d]));
    const revised = rows.map(row => {
      if (Number.isInteger(row.hitCount)) return row;
      const actual = byPeriod.get(String(row.targetPeriod));
      return actual ? Model.validateRecord(row,actual) : row;
    });
    return Model.cumulative(revised);
  }
  function recordFor(prediction) {
    return {
      strategyId:prediction.strategyId, strategyName:prediction.strategyName, version:prediction.version,
      targetPeriod:prediction.targetPeriod, savedAt:new Date().toISOString(), validationStatus:'pending',
      picks:[...prediction.picks], cost:Model.COST, config:prediction.config
    };
  }
  function seal(strategy, prediction, maySeal, rows) {
    const found = rows.find(r => r.strategyId === strategy.id && r.targetPeriod === prediction.targetPeriod);
    if (found) return { record:found, rows, sealed:false, persisted:true };
    const record = recordFor(prediction);
    if (!maySeal || !prediction.eligible) return { record, rows, sealed:false, persisted:false };
    rows = [record, ...rows];
    const persisted = saveLedger(strategy,rows);
    return { record, rows, sealed:true, persisted };
  }
  function ballRow(nums) { return (nums||[]).map(n => `<span class="pick-ball">${pad(n)}</span>`).join(''); }
  function summaryText(prediction) {
    const cfg = prediction.config;
    if (!cfg?.d0Lag) return '規則：先收集 A/B/C 至少兩組共同號碼，再依 A→B→C 補足六碼。';
    return `D0＝T−${cfg.d0Lag} · 訓練${cfg.trainingWindow}期 · Prior${cfg.priorStrength} · 觀察${cfg.observationWindow}期 · TOP${cfg.topM} · 排除${cfg.excludeDraws}期`;
  }
  function renderCard(strategy, prediction, sealInfo) {
    const nums = sealInfo.record?.picks || prediction.picks;
    const status = !prediction.eligible ? '本期無法依既定規則產生完整六碼。' : sealInfo.sealed ? (sealInfo.persisted ? '本期預測已首次封存。' : '本機儲存不可用，尚未完成封存。') : sealInfo.persisted ? '本目標期沿用原封存紀錄。' : '快取資料僅供暫時計算，未建立新封存。';
    return `<article class="model-card"><div class="card-heading"><div><small>事前封存預測</small><h2>${esc(strategy.name)}</h2></div><span>${prediction.eligible ? '六碼' : '資料不足'}</span></div><div class="balls">${ballRow(nums)}</div><p class="model-rule">目標期 ${esc(prediction.targetPeriod)}　·　${esc(summaryText(prediction))}</p><p class="seal-state ${prediction.eligible && sealInfo.persisted ? 'good' : 'warn'}">${esc(status)}</p></article>`;
  }
  function renderLedger(strategy, rows) {
    const chronological = [...rows].sort((a,b) => String(a.targetPeriod).localeCompare(String(b.targetPeriod)));
    let total = 0;
    const cumulativeByTarget = new Map();
    chronological.forEach(r => { if (Number.isInteger(r.netProfit)) { total += r.netProfit; cumulativeByTarget.set(r.targetPeriod,total); } });
    const body = [...rows].sort((a,b) => String(b.targetPeriod).localeCompare(String(a.targetPeriod))).slice(0,50).map(r => {
      const actual = r.actualNumbers ? r.actualNumbers.map(pad).join('、') : '待開獎';
      const hit = Number.isInteger(r.hitCount) ? `${r.hitCount}碼` : '—';
      const net = Number.isInteger(r.netProfit) ? r.netProfit : '—';
      const cumulative = cumulativeByTarget.get(r.targetPeriod) ?? '—';
      return `<tr><td>${esc(r.targetPeriod)}</td><td>${esc(taipeiTime(r.savedAt))}</td><td>${(r.picks||[]).map(pad).join('、')}</td><td>${actual}</td><td>${hit}</td><td>${net}</td><td>${cumulative}</td></tr>`;
    }).join('');
    return `<article class="ledger-card"><div class="ledger-head"><h3>${esc(strategy.name)}封存驗證</h3><button class="export" data-model="${esc(strategy.id)}">匯出CSV</button></div><div class="table-scroll"><table><thead><tr><th>期別</th><th>封存時間</th><th>預測六碼</th><th>實際開獎</th><th>命中數</th><th>每期淨損益 NT$</th><th>累積損益 NT$</th></tr></thead><tbody>${body || '<tr><td colspan="7">尚無事前封存紀錄</td></tr>'}</tbody></table></div><p>封存與驗證記錄只保存在此瀏覽器；請定期匯出備份。</p></article>`;
  }
  function exportCSV(strategy) {
    const rows = Model.cumulative(loadLedger(strategy));
    const csv = Model.ledgerToCSV(strategy,rows);
    const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const a = document.createElement('a'); a.href = url; a.download = `539_${strategy.id}_sealed.csv`; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function refresh() {
    if (busy) return; busy=true; $('refreshBtn').disabled=true; $('status').textContent='正在更新開獎資料…'; $('error').textContent='';
    try {
      try { draws=await fetchHistory(); sourceMode='live'; put(CACHE_KEY,{savedAt:new Date().toISOString(),draws}); $('status').textContent='資料來源：台灣彩券即時資料'; }
      catch (e) { const cache=get(CACHE_KEY,null); if (!Array.isArray(cache?.draws) || cache.draws.length<110) throw e; draws=cache.draws; sourceMode='cache'; $('status').textContent=`官方資料更新失敗，使用 ${taipeiTime(cache.savedAt)} 快取；不新增封存或結算。`; }
      const basePredictions = Model.STRATEGIES.slice(0,3).map(s => Model.buildPrediction(draws,s,ANCHOR_PERIOD));
      const dBase = { strategy:Model.STRATEGIES[3], strategyId:Model.STRATEGIES[3].id, strategyName:Model.STRATEGIES[3].name, version:Model.STRATEGIES[3].version, config:Model.STRATEGIES[3].config, targetPeriod:basePredictions[0].targetPeriod };
      const all = [...basePredictions,Model.buildAFirstPrediction(dBase,basePredictions)];
      const results = [];
      for (let i=0;i<Model.STRATEGIES.length;i++) {
        const strategy=Model.STRATEGIES[i]; let rows=loadLedger(strategy);
        if (sourceMode==='live') { rows=validateLedger(strategy,rows); saveLedger(strategy,rows); }
        const sealInfo=seal(strategy,all[i],sourceMode==='live',rows);
        rows=sealInfo.persisted ? loadLedger(strategy) : sealInfo.rows;
        ledgers.set(strategy.id,rows); results.push({strategy,prediction:all[i],sealInfo});
      }
      $('latest').textContent=`最新開獎 ${draws[0].period}：${draws[0].numbers.map(pad).join('・')}`;
      $('target').textContent=`預測目標期：${all[0].targetPeriod}`;
      $('predictions').innerHTML=results.map(x=>renderCard(x.strategy,x.prediction,x.sealInfo)).join('');
      $('ledgers').innerHTML=Model.STRATEGIES.map(s=>renderLedger(s,ledgers.get(s.id)||[])).join('');
      document.querySelectorAll('[data-model]').forEach(button=>button.addEventListener('click',()=>{const s=Model.STRATEGIES.find(x=>x.id===button.dataset.model);if(s)exportCSV(s);}));
    } catch(e) { $('status').textContent='更新失敗'; $('error').textContent=`無法更新四組預測：${e.message}`; }
    finally { busy=false; $('refreshBtn').disabled=false; }
  }
  $('refreshBtn').addEventListener('click',refresh);
  refresh();
})();
