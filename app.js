/* 清心 · 修仙自律打卡  —— 本地优先 PWA（支持 GitHub 私有仓库云同步） */
(() => {
'use strict';

/* ---------------- 基础工具 ---------------- */
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const todayKey = () => keyOf(new Date());
const addDay = (k, n) => { const d = parse(k); d.setDate(d.getDate() + n); return keyOf(d); };
const pick = a => a[Math.floor(Math.random() * a.length)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------------- 数据 ---------------- */
const STORE = 'qingxin-data-v1';
let db = load();
function load() {
  try { const d = JSON.parse(localStorage.getItem(STORE)); if (d && d.records) return d; } catch (e) {}
  return { v: 1, records: {}, settings: { hide: true }, lastLevel: 0, created: todayKey() };
}
function save() { localStorage.setItem(STORE, JSON.stringify(db)); }
const blank = () => ({ m: 0, s: 0, p: false, u: false, tags: [], note: '' });
const getRec = k => db.records[k];

function updateSyncUI(st) {
  const b = $('#syncBadge'), m = $('#syncMsg');
  if (b) b.textContent = st.text || '未配置';
  if (m) m.textContent = st.kind === 'unconfigured'
    ? '填入私有仓库与 Fine-grained Token 即可自动同步。'
    : '状态：' + st.text + '（改后自动上传，前台每 5 分钟同步）';
}

const sync = window.CloudSync.create({
  cfgKey: 'qingxin.sync.cfg.v1',
  metaKey: 'qingxin.sync.meta.v1',
  defaultRepo: 'mtyzggx/pwa-data',
  defaultPath: 'qingxin.json',
  app: 'qingxin',
  getState: () => ({ records: db.records, settings: db.settings }),
  applyState: st => {
    db.records = st.records || {};
    if (st.settings) db.settings = Object.assign({ hide: true }, st.settings);
    db.lastLevel = replay().level;
    save();
    render();
  },
  onStatus: updateSyncUI
});

/* ---------------- 隐修暗语 ---------------- */
const TERMS = {
  m: ['自慰', '损元'], s: ['房事', '双修'], p: ['看黄', '魔音入耳'],
  u: ['性欲来袭', '心魔来袭'], sym: ['当天症状', '内息体察'], broken: ['破戒', '破功'],
};
const T = k => TERMS[k][db.settings.hide ? 1 : 0];

const TAGS = {
  '精力': [['精力充沛', 'g'], ['神清气爽', 'g'], ['疲惫乏力', 'n'], ['昏沉嗜睡', 'n']],
  '睡眠': [['睡眠安稳', 'g'], ['早起轻盈', 'g'], ['失眠多梦', 'n'], ['熬夜晚睡', 'n']],
  '情绪': [['心境平和', 'g'], ['自信愉悦', 'g'], ['专注高效', 'g'], ['焦虑烦躁', 'n'], ['情绪低落', 'n'], ['空虚无聊', 'n']],
  '身体': [['皮肤清透', 'g'], ['晨勃有力', 'g'], ['腰膝酸软', 'n'], ['头晕耳鸣', 'n'], ['脑雾健忘', 'n'], ['脱发掉发', 'n'], ['眼睛干涩', 'n']],
};
const TAG_TYPE = {}; Object.values(TAGS).flat().forEach(([n, t]) => TAG_TYPE[n] = t);

/* ---------------- 境界体系 ---------------- */
// 35 阶：凡尘 → 炼气九层 → 筑基…大乘(各四期) → 渡劫
const LEVELS = [{ big: '凡尘', stage: '初入道途' }];
for (let i = 1; i <= 9; i++) LEVELS.push({ big: '炼气', stage: '第' + '一二三四五六七八九'[i - 1] + '层' });
['筑基', '金丹', '元婴', '化神', '合体', '大乘'].forEach(b =>
  ['初期', '中期', '后期', '圆满'].forEach(s => LEVELS.push({ big: b, stage: s })));
LEVELS.push({ big: '渡劫', stage: '羽化在即' });
// 阈值：前期每阶约 1~2 天，后期间隔以 1.15 倍渐增
const TH = [0]; for (let i = 1; i < LEVELS.length; i++) TH.push(TH[i - 1] + Math.round(12 * Math.pow(1.15, i - 1)));
const levelOf = xp => { let l = 0; while (l + 1 < TH.length && xp >= TH[l + 1]) l++; return l; };
const lvName = l => LEVELS[l].big + (LEVELS[l].big === '凡尘' || LEVELS[l].big === '渡劫' ? '' : '·' + LEVELS[l].stage);

/* ---------------- 修为规则 ----------------
 清净日：+10，连续清净每日额外 +1（上限 +20）
 斩心魔：心魔来袭而未破功，额外 +8
 魔音入耳(未破功)：当日不得修为，-5，连胜保留（道心动摇）
 破功：损元每次 30、双修每次 15，同日第 k 次叠乘 (1+0.5k)；若兼看黄再 +5
       连胜清零；但单日最多跌落一个小境界，修为不低于 0（不归零重修）            */
function dayStatus(r) {
  if (!r) return 'none';
  if (r.m + r.s > 0) return 'broken';
  if (r.u) return 'demon';
  if (r.p) return 'waver';
  return 'clean';
}
function replay() {
  const keys = Object.keys(db.records).sort();
  const today = todayKey();
  const out = { xp: 0, level: 0, maxLevel: 0, streak: 0, maxStreak: 0, demons: 0, days: {}, hist: [] };
  if (!keys.length) return out;
  let xp = 0, streak = 0;
  for (let k = keys[0]; k <= today; k = addDay(k, 1)) {
    const r = db.records[k], st = dayStatus(r);
    let d = 0;
    const before = xp, lvBefore = levelOf(xp);
    if (st === 'clean' || st === 'demon') {
      streak++; d = 10 + Math.min(streak - 1, 20);
      if (st === 'demon') { d += 8; out.demons++; }
      if (r.p) d = Math.round(d * 0.5);
    } else if (st === 'waver') { d = -5; }
    else if (st === 'broken') {
      let n = 0, pen = 0;
      for (let i = 0; i < r.m; i++) pen += 30 * (1 + 0.5 * n++);
      for (let i = 0; i < r.s; i++) pen += 15 * (1 + 0.5 * n++);
      if (r.p) pen += 5;
      d = -Math.round(pen); streak = 0;
    } else if (k !== today) { streak = 0; } // 漏记之日，连胜中断（今日未记不算）
    xp += d;
    if (d < 0) xp = Math.max(xp, TH[Math.max(0, lvBefore - 1)], 0);
    out.days[k] = { st, d: xp - before, xp };
    out.maxStreak = Math.max(out.maxStreak, streak);
    out.maxLevel = Math.max(out.maxLevel, levelOf(xp));
    out.hist.push([k, xp]);
  }
  Object.assign(out, { xp, streak, level: levelOf(xp) });
  return out;
}

/* ---------------- 文案 ---------------- */
const Q = {
  daily: ['清风入怀，今日亦是好修行。', '一念清明，万物皆温柔。', '心若止水，自有月来照。', '慢慢来，道在每一个平凡的日子里。',
    '今日的你，比昨日更轻盈一点。', '守住一寸灵台，便守住整片星河。', '花开不急，修行亦然。', '你在变好，天地都看见了。'],
  demon: ['心魔已斩，灵台澄澈如初雪。', '好厉害，这一刀斩得干净利落。', '欲念如云，你是不动的青山。', '这一次的克制，会在未来开出花来。',
    '你赢了自己一次，值得被温柔夸奖。'],
  waver: ['魔音扰耳，道心微漾，静坐片刻便好。', '看见了也没关系，回到呼吸里来。'],
  broken: ['无妨，跌倒的地方也能长出新芽。', '修行本就有起伏，明日再续清风。', '先抱抱自己，再慢慢站起来。', '道心未失，只是小憩，我们重新出发。'],
  up: ['云开月明，灵气自百会灌顶，恭喜破境！', '一念通达，瓶颈如春冰消融。', '星河为你让路，新的境界已在脚下。',
    '千日之功，凝于此刻，恭喜道友更进一步。', '花落成泥，护你根骨；风过无痕，送你登临。'],
  fall: ['境界微跌，根基仍在。歇一歇，月亮明晚还会再升起。', '修为散了一些，但你走过的路都还算数。',
    '跌落不是终点，只是换个角度看山。重振道心，我陪着你。'],
};

/* ---------------- UI 通用 ---------------- */
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2400); }
function floatXP(d, el) {
  if (!d || !el) return;
  const r = el.getBoundingClientRect(), f = document.createElement('div');
  f.className = 'float-xp' + (d < 0 ? ' neg' : ''); f.textContent = (d > 0 ? '+' : '') + d + ' 修为';
  f.style.left = (r.left + r.width / 2 - 30) + 'px'; f.style.top = (r.top - 6) + 'px';
  document.body.appendChild(f); setTimeout(() => f.remove(), 1300);
}
function modal(html, cls = '') {
  const m = $('#modal');
  m.innerHTML = `<div class="mbox ${cls}"><div class="glow"></div>${html}<button class="btn" id="mok">谨记于心</button></div>`;
  m.classList.add('on');
  if (cls !== 'fall') for (let i = 0; i < 14; i++) {
    const p = document.createElement('i'); p.className = 'petal'; p.textContent = pick(['❀', '✿', '·', '✧']);
    p.style.left = Math.random() * 100 + '%'; p.style.animationDuration = 3 + Math.random() * 3 + 's'; p.style.animationDelay = Math.random() * 1.5 + 's';
    m.querySelector('.mbox').appendChild(p);
  }
  $('#mok').onclick = () => m.classList.remove('on');
}
function openSheet(html) { const s = $('#sheet'); s.innerHTML = '<div class="grab"></div>' + html; s.classList.add('on'); $('#mask').classList.add('on'); s.scrollTop = 0; }
function closeSheet() { $('#sheet').classList.remove('on'); $('#mask').classList.remove('on'); render(); }
$('#mask').onclick = closeSheet;

/* ---------------- 记录编辑器（今日 & 补录共用） ---------------- */
function editorHTML(k) {
  const r = getRec(k) || blank(), st = dayStatus(getRec(k));
  const verdict = {
    none: ['☁︎', '尚未落笔，轻点上方「清净签到」即可。', ''],
    clean: ['❀', '清净一日，灵气缓缓充盈。', 'clean'],
    waver: ['〰', '魔音入耳，道心微动，修为小损。', ''],
    demon: ['⚔︎', '斩心魔！欲念来袭而未动，修为大涨。', 'demon'],
    broken: ['☂︎', `今日${T('broken')}，修为有所折损，明日再续清风。`, 'broken'],
  }[st];
  const tagsHTML = Object.entries(TAGS).map(([g, arr]) => `<div class="taggroup">${g}</div><div class="tags">` +
    arr.map(([n, t]) => `<button class="tag ${t} ${r.tags.includes(n) ? 'on' : ''}" data-tag="${n}">${n}</button>`).join('') + '</div>').join('');
  return `
  <div class="card" data-k="${k}">
    <h3>修行记录 <small>${k === todayKey() ? '今日' : k.slice(5).replace('-', '月') + '日'}</small></h3>
    ${getRec(k) ? '' : `<button class="btn sign" data-act="sign">清净签到</button>`}
    <div class="counters">
      <div class="counter"><div class="lab">${T('m')}<button data-act="zero" data-f="m">清零</button></div>
        <div class="row"><button class="rb" data-act="dec" data-f="m">−</button><span class="num">${r.m}</span><button class="rb" data-act="inc" data-f="m">＋</button></div></div>
      <div class="counter b"><div class="lab">${T('s')}<button data-act="zero" data-f="s">清零</button></div>
        <div class="row"><button class="rb" data-act="dec" data-f="s">−</button><span class="num">${r.s}</span><button class="rb" data-act="inc" data-f="s">＋</button></div></div>
    </div>
    <div class="toggles">
      <button class="tg warn ${r.p ? 'on' : ''}" data-act="tog" data-f="p"><span class="t">${T('p')}</span><span class="sw"></span></button>
      <button class="tg ${r.u ? 'on' : ''}" data-act="tog" data-f="u"><span class="t">${T('u')}</span><span class="sw"></span></button>
    </div>
    <div class="verdict ${verdict[2]}"><span class="ic">${verdict[0]}</span><span>${verdict[1]}</span></div>
  </div>
  <div class="card" data-k="${k}">
    <h3>${T('sym')} <small>可多选</small></h3>
    ${tagsHTML}
    <textarea data-act="note" placeholder="一句话记下今日心境…" maxlength="200">${esc(r.note)}</textarea>
  </div>`;
}
function bindEditor(root) {
  root.onclick = e => {
    const b = e.target.closest('[data-act],[data-tag]'); if (!b) return;
    const k = b.closest('[data-k]')?.dataset.k; if (!k) return;
    const before = replay(), prevSt = dayStatus(getRec(k));
    const r = getRec(k) || blank(), f = b.dataset.f;
    switch (b.dataset.act) {
      case 'inc': r[f] = Math.min(r[f] + 1, 20); break;
      case 'dec': r[f] = Math.max(r[f] - 1, 0); break;
      case 'zero': r[f] = 0; break;
      case 'tog': r[f] = !r[f]; break;
      case 'sign': break;
      case 'note': return;
      default:
        if (b.dataset.tag) { const i = r.tags.indexOf(b.dataset.tag); i < 0 ? r.tags.push(b.dataset.tag) : r.tags.splice(i, 1); }
    }
    db.records[k] = r; save(); sync.markDirty(k, false);
    const after = replay(), st = dayStatus(r);
    floatXP(after.xp - before.xp, b);
    if (st !== prevSt) {
      if (st === 'demon') toast(pick(Q.demon));
      else if (st === 'clean') toast(pick(Q.daily));
      else if (st === 'waver') toast(pick(Q.waver));
      else if (st === 'broken') toast(pick(Q.broken));
    }
    checkLevel(after);
    rerender(root, k);
  };
  root.oninput = e => {
    if (e.target.dataset.act !== 'note') return;
    const k = e.target.closest('[data-k]').dataset.k;
    const r = getRec(k) || blank(); r.note = e.target.value; db.records[k] = r; save(); sync.markDirty(k, false);
  };
}
function rerender(root, k) {
  if (root.id === 'sheet') { const y = root.scrollTop; root.innerHTML = '<div class="grab"></div>' + sheetBody(k); root.scrollTop = y; }
  else render();
}
function checkLevel(s) {
  const prev = db.lastLevel ?? 0;
  if (s.level > prev) {
    modal(`<div class="em">🌸</div><h2>破境 · ${LEVELS[s.level].big}</h2><div class="lv">${lvName(prev)} → ${lvName(s.level)}</div><p>${pick(Q.up)}</p>`);
  } else if (s.level < prev) {
    modal(`<div class="em">🍃</div><h2>境界微跌</h2><div class="lv">${lvName(prev)} → ${lvName(s.level)}</div><p>${pick(Q.fall)}</p>`, 'fall');
  }
  db.lastLevel = s.level; save();
}

/* ---------------- 今日页 ---------------- */
function ringSVG(p) {
  const C = 2 * Math.PI * 64;
  return `<svg viewBox="0 0 150 150"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#f4b6c6"/><stop offset="1" stop-color="#a9d3cb"/></linearGradient></defs>
    <circle cx="75" cy="75" r="64" fill="none" stroke="#f3ecef" stroke-width="9"/>
    <circle cx="75" cy="75" r="64" fill="none" stroke="url(#g)" stroke-width="9" stroke-linecap="round"
      stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - p)}"/></svg>`;
}
function renderToday() {
  const s = replay(), l = s.level, top = l + 1 >= TH.length;
  const p = top ? 1 : (s.xp - TH[l]) / (TH[l + 1] - TH[l]);
  const h = new Date().getHours();
  const greet = h < 6 ? '夜深了，早些安歇' : h < 11 ? '晨光正好' : h < 14 ? '午间小憩' : h < 18 ? '午后清风' : '月上柳梢';
  const today = new Date();
  $('#p-today').innerHTML = `
    <div class="head"><div><div class="sub">${today.getMonth() + 1}月${today.getDate()}日 · ${greet}</div><h1>清心</h1></div>
      <button class="pill ${db.settings.hide ? 'on' : ''}" id="hideBtn">${db.settings.hide ? '☾ 隐修中' : '☼ 明言'}</button></div>
    <div class="card realm">
      <div class="ring">${ringSVG(p)}<div class="in"><div class="big">${LEVELS[l].big}</div><div class="stage">${LEVELS[l].stage}</div></div></div>
      <div class="xp">修为 ${s.xp}${top ? ' · 已至巅峰' : ` / ${TH[l + 1]} · 距${lvName(l + 1)}尚需 ${TH[l + 1] - s.xp}`}</div>
      <div class="quote">${dailyQuote()}</div>
      <div class="chips3"><div><b>${s.streak}</b><span>连续清净</span></div><div><b>${s.demons}</b><span>斩心魔</span></div><div><b>${s.maxStreak}</b><span>最长清净</span></div></div>
    </div>
    <div id="todayEd">${editorHTML(todayKey())}</div>`;
  $('#hideBtn').onclick = toggleHide;
  bindEditor($('#todayEd'));
}
function dailyQuote() { // 每日固定一句，避免每次点击都闪变
  const k = todayKey(); let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return Q.daily[h % Q.daily.length];
}
function toggleHide() { db.settings.hide = !db.settings.hide; save(); sync.markSettingsDirty(); render(); toast(db.settings.hide ? '已入隐修，言辞皆化暗语' : '已切换为明言'); }

/* ---------------- 历程（日历） ---------------- */
let calM = new Date(); calM.setDate(1);
function renderCal() {
  const s = replay(), y = calM.getFullYear(), m = calM.getMonth(), tk = todayKey();
  const first = new Date(y, m, 1).getDay(), n = new Date(y, m + 1, 0).getDate();
  let cells = '';
  for (let i = 0; i < first; i++) cells += '<div class="day empty"></div>';
  const icon = { clean: '·', waver: '〰', demon: '⚔︎', broken: '☂︎', none: '' };
  for (let d = 1; d <= n; d++) {
    const k = `${y}-${pad(m + 1)}-${pad(d)}`, st = dayStatus(getRec(k));
    cells += `<button class="day ${st} ${k === tk ? 'today' : ''} ${k > tk ? 'future' : ''}" data-day="${k}">${d}<span class="dot">${icon[st]}</span></button>`;
  }
  // 本月小结
  let c = 0, dm = 0, b = 0;
  for (let d = 1; d <= n; d++) { const st = dayStatus(getRec(`${y}-${pad(m + 1)}-${pad(d)}`)); if (st === 'clean' || st === 'waver') c++; if (st === 'demon') dm++; if (st === 'broken') b++; }
  $('#p-cal').innerHTML = `
    <div class="head"><div><div class="sub">每一天都算数</div><h1>历程</h1></div></div>
    <div class="card">
      <div class="cal-head"><button id="pm">‹</button><b>${y}年${m + 1}月</b><button id="nm">›</button></div>
      <div class="week">${'日一二三四五六'.split('').map(w => `<span>${w}</span>`).join('')}</div>
      <div class="days">${cells}</div>
      <div class="legend"><span><i style="background:#e1f1ed"></i>清净</span><span><i style="background:linear-gradient(145deg,#efe9fb,#fbe3ea)"></i>斩心魔</span>
        <span><i style="background:#fff8ec;border:1px solid #f0e2c8"></i>道心微动</span><span><i style="background:#fde9ec"></i>${T('broken')}</span></div>
    </div>
    <div class="card"><h3>本月小结</h3><div class="grid2">
      <div class="stat"><b>${c}</b><span>清净日</span></div><div class="stat"><b>${dm}</b><span>斩心魔日</span></div>
      <div class="stat"><b>${b}</b><span>${T('broken')}日</span></div><div class="stat"><b>${s.streak}</b><span>当前连续</span></div></div>
      <div class="muted">轻点任意日期即可查看、补录或修改</div></div>`;
  $('#pm').onclick = () => { calM.setMonth(calM.getMonth() - 1); renderCal(); };
  $('#nm').onclick = () => { calM.setMonth(calM.getMonth() + 1); renderCal(); };
  $('#p-cal .days').onclick = e => { const d = e.target.closest('[data-day]'); if (d) openDay(d.dataset.day); };
}
function sheetBody(k) {
  const s = replay(), info = s.days[k];
  const d = parse(k);
  return `<div class="head" style="margin-top:0"><div><div class="sub">${info ? `当日修为变化 ${info.d > 0 ? '+' : ''}${info.d}` : '尚无记录'}</div>
    <h1 style="font-size:22px">${d.getMonth() + 1}月${d.getDate()}日</h1></div>
    ${getRec(k) ? '<button class="pill" data-del>抹去此日</button>' : ''}</div>${editorHTML(k)}`;
}
function openDay(k) {
  openSheet(sheetBody(k));
  const sh = $('#sheet'); bindEditor(sh);
  const ed = sh.onclick;
  sh.onclick = e => e.target.closest('[data-del]') ? delHandler() : ed(e);
}
function delHandler() {
  const k = $('#sheet [data-k]').dataset.k;
  if (!confirm('确定抹去这一天的记录吗？')) return;
  delete db.records[k]; save(); sync.markDirty(k, true); checkLevel(replay());
  closeSheet();
}

/* ---------------- 道果（统计） ---------------- */
function renderStat() {
  const s = replay(), now = new Date(), y = now.getFullYear(), m = now.getMonth();
  let rec = 0, clean = 0, mm = 0, ss = 0;
  for (let d = 1; d <= now.getDate(); d++) {
    const r = getRec(`${y}-${pad(m + 1)}-${pad(d)}`); if (!r) continue;
    rec++; if (r.m + r.s === 0) clean++; mm += r.m; ss += r.s;
  }
  const rate = now.getDate() ? Math.round(clean / now.getDate() * 100) : 0;
  // 症状关联：各标签在清净日 / 破功日出现的比例
  const all = Object.values(db.records), br = all.filter(r => r.m + r.s > 0), cl = all.filter(r => r.m + r.s === 0);
  const cnt = {}; all.forEach(r => r.tags.forEach(t => cnt[t] = (cnt[t] || 0) + 1));
  const top = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]).slice(0, 7);
  const pct = (arr, t) => arr.length ? Math.round(arr.filter(r => r.tags.includes(t)).length / arr.length * 100) : 0;
  const rel = top.length ? top.map(t => {
    const a = pct(cl, t), b = pct(br, t);
    return `<div class="rel"><span class="nm">${t}</span><div class="bars"><div class="bar c"><i style="width:${a}%"></i></div><div class="bar k"><i style="width:${b}%"></i></div></div><span class="v">${a}% / ${b}%</span></div>`;
  }).join('') + `<div class="legend"><span><i style="background:var(--mist)"></i>清净日出现率</span><span><i style="background:var(--pink)"></i>${T('broken')}日出现率</span></div>`
    + insight(top, cl, br, pct)
    : '<div class="muted">记录几天「' + T('sym') + '」后，这里会浮现规律</div>';
  // 30 日修为曲线
  let h = s.hist.slice(-30);
  let spark = '<div class="muted">开始记录后可见修为走势</div>';
  if (h.length === 1) h = [['', 0], h[0]];
  if (h.length > 1) {
    const max = Math.max(...h.map(x => x[1]), 1), min = Math.min(...h.map(x => x[1]));
    const pts = h.map((x, i) => [i / (h.length - 1) * 300, 80 - (x[1] - min) / ((max - min) || 1) * 68]);
    const line = pts.map(p => p.join(',')).join(' ');
    spark = `<svg class="spark" viewBox="0 0 300 90" preserveAspectRatio="none"><defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f4b6c6" stop-opacity=".45"/><stop offset="1" stop-color="#f4b6c6" stop-opacity="0"/></linearGradient></defs>
      <polygon points="0,90 ${line} 300,90" fill="url(#sg)"/><polyline points="${line}" fill="none" stroke="#e9a7b8" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
  }
  const ladder = LEVELS.map((L, i) => ({ L, i })).filter(({ L, i }) => L.stage === '初期' || i <= 1 || L.big === '渡劫' || i === s.level)
    .map(({ L, i }) => `<div class="${i === s.level ? 'cur' : i <= s.maxLevel ? 'got' : ''}"><span>${lvName(i)}</span><span>${TH[i]}</span></div>`).join('');
  $('#p-stat').innerHTML = `
    <div class="head"><div><div class="sub">山高水长，步步生莲</div><h1>道果</h1></div></div>
    <div class="card"><h3>修行看板</h3><div class="grid2">
      <div class="stat"><b>${lvName(s.level)}</b><span>当前境界</span></div>
      <div class="stat"><b>${lvName(s.maxLevel)}</b><span>历史最高</span></div>
      <div class="stat"><b>${s.streak} 天</b><span>连续清净</span></div>
      <div class="stat"><b>${s.demons} 次</b><span>累计斩心魔</span></div>
      <div class="stat"><b>${mm} 次</b><span>本月${T('m')}</span></div>
      <div class="stat"><b>${ss} 次</b><span>本月${T('s')}</span></div></div>
      <div style="margin-top:14px;font-size:12px;color:var(--ink2);display:flex;justify-content:space-between"><span>本月清净率</span><span>${clean} / ${now.getDate()} 天 · ${rate}%</span></div>
      <div class="bar"><i style="width:${rate}%"></i></div></div>
    <div class="card"><h3>修为走势 <small>近 30 日</small></h3>${spark}</div>
    <div class="card"><h3>${T('sym')} × ${T('broken')} <small>关联观察</small></h3>${rel}</div>
    <div class="card"><h3>境界图谱</h3><div class="ladder">${ladder}</div></div>`;
}
function insight(top, cl, br, pct) {
  if (br.length < 2 || cl.length < 2) return '';
  let best = null, diff = 0;
  top.forEach(t => { const d = pct(br, t) - pct(cl, t); if (TAG_TYPE[t] === 'n' && d > diff) { diff = d; best = t; } });
  return best && diff >= 15 ? `<div class="verdict" style="margin-top:10px"><span class="ic">✎</span><span>${T('broken')}之日更常伴随「${best}」，多留意这份身体的提醒。</span></div>` : '';
}

/* ---------------- 洞府（设置） ---------------- */
function renderSet() {
  const n = Object.keys(db.records).length;
  const cfg = sync.getCfg();
  $('#p-set').innerHTML = `
    <div class="head"><div><div class="sub">本机秒开 · 云端私密同步</div><h1>洞府</h1></div></div>
    <div class="card">
      <button class="row-item" id="sHide"><span>一键隐修<small>敏感词化为修仙暗语</small></span><span class="tg ${db.settings.hide ? 'on' : ''}" style="padding:0;border:0;background:none"><span class="sw"></span></span></button>
      <div class="row-item"><span>已记录<small>本地存储，可配合私有仓库同步</small></span><span>${n} 天</span></div>
    </div>
    <div class="card"><h3>云端同步 <small id="syncBadge">未配置</small></h3>
      <div class="sync-status" id="syncMsg" style="margin-top:0"></div>
      <div class="sync-row">
        <button class="btn ghost" id="syncCfgToggle">${sync.isConfigured() ? '修改配置' : '配置'}</button>
        <button class="btn" id="syncNow">立即同步</button>
      </div>
      <div class="sync-cfg" id="syncConfig" hidden>
        <input class="sync-input" id="syncRepo" type="text" value="${esc(cfg.repo)}" placeholder="私有仓库 (如 mtyzggx/pwa-data)" autocomplete="off" autocapitalize="off">
        <input class="sync-input" id="syncToken" type="password" value="${esc(cfg.token)}" placeholder="粘贴 GitHub Fine-grained Token" autocomplete="off">
        <button class="btn" id="syncSave">保存配置</button>
      </div>
    </div>
    <div class="card"><h3>典籍备份 <small>防止 iOS 清理缓存</small></h3>
      <div class="rule">建议每隔一两周导出一次，存入「文件」或备忘录。</div>
      <button class="btn" id="exJ">导出备份（JSON）</button>
      <button class="btn ghost" id="exC">导出表格（CSV）</button>
      <button class="btn ghost" id="imJ">从备份恢复</button>
    </div>
    <div class="card"><h3>修行法则</h3><div class="rule">
      <b>清净日</b>：+10 修为，连续清净每日再 +1（至多 +20）<br>
      <b>斩心魔</b>：${T('u')}而未${T('broken')}，额外 +8<br>
      <b>${T('p')}</b>：道心动摇，当日修为减半；若无清净则 −5，连续不断<br>
      <b>${T('m')}</b>：每次 −30（损元最重）<br>
      <b>${T('s')}</b>：每次 −15<br>
      <b>同日多次</b>：第 k 次按 ×(1+0.5k) 叠加<br>
      <b>温和兜底</b>：单日至多跌落一个小境界，永不归零重修。<br>
      漏记之日连续清净会中断，记得每天来轻点一下哦。</div></div>
    <div class="card"><button class="btn ghost" id="wipe" style="color:#c27c88;margin:0">清空全部数据</button></div>
    <div class="muted">清心 · 愿你心有清风，日日自在</div>`;
  updateSyncUI(sync.getStatus());
  $('#syncCfgToggle').onclick = () => {
    const cfgEl = $('#syncConfig');
    cfgEl.hidden = !cfgEl.hidden;
    $('#syncCfgToggle').textContent = cfgEl.hidden ? (sync.isConfigured() ? '修改配置' : '配置') : '收起';
  };
  $('#syncSave').onclick = () => {
    sync.saveCfg({ repo: $('#syncRepo').value, token: $('#syncToken').value });
    $('#syncConfig').hidden = true;
    $('#syncCfgToggle').textContent = sync.isConfigured() ? '修改配置' : '配置';
    toast('云同步配置已保存');
  };
  $('#syncNow').onclick = () => {
    const cfgEl = $('#syncConfig');
    if (!cfgEl.hidden) {
      sync.saveCfg({ repo: $('#syncRepo').value, token: $('#syncToken').value });
      cfgEl.hidden = true;
      $('#syncCfgToggle').textContent = sync.isConfigured() ? '修改配置' : '配置';
    }
    if (!sync.isConfigured()) {
      cfgEl.hidden = false;
      $('#syncCfgToggle').textContent = '收起';
      return toast('请先填写仓库和 Token');
    }
    sync.sync('manual').then(r => toast(r.msg));
  };
  $('#sHide').onclick = toggleHide;
  $('#exJ').onclick = () => download(`清心备份-${todayKey()}.json`, JSON.stringify(db, null, 1), 'application/json');
  $('#exC').onclick = exportCSV;
  $('#imJ').onclick = () => $('#file').click();
  $('#wipe').onclick = () => {
    if (!confirm('将清空所有修行记录，且无法恢复。建议先导出备份。确定吗？')) return;
    if (!confirm('再确认一次：真的清空吗？')) return;
    const oldKeys = Object.keys(db.records);
    localStorage.removeItem(STORE); db = load(); sync.markAllDeleted(oldKeys); render(); toast('洞府已焕然一新');
  };
}
function exportCSV() {
  const s = replay();
  const rows = [['日期', T('m'), T('s'), T('p'), T('u'), '状态', '修为变化', '累计修为', T('sym'), '备注']];
  const name = { clean: '清净', waver: '道心微动', demon: '斩心魔', broken: T('broken') };
  Object.keys(db.records).sort().forEach(k => {
    const r = db.records[k], i = s.days[k] || {};
    rows.push([k, r.m, r.s, r.p ? '是' : '否', r.u ? '是' : '否', name[dayStatus(r)], i.d ?? '', i.xp ?? '', r.tags.join('|'), r.note]);
  });
  const csv = '\ufeff' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  download(`清心记录-${todayKey()}.csv`, csv, 'text/csv');
}
async function download(name, text, type) {
  const blob = new Blob([text], { type });
  try {
    const file = new File([blob], name, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  toast('已导出，请妥善保存');
}
$('#file').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const d = JSON.parse(rd.result);
      if (!d || typeof d.records !== 'object') throw 0;
      for (const k in d.records) { if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) throw 0; d.records[k] = Object.assign(blank(), d.records[k]); }
      if (!confirm(`备份中含 ${Object.keys(d.records).length} 天记录，将覆盖当前数据，确定恢复吗？`)) return;
      db = Object.assign(load(), d); db.settings = Object.assign({ hide: true }, d.settings);
      db.lastLevel = replay().level; save(); sync.markAllDirty(Object.keys(d.records)); render(); toast('典籍已归位，修行继续');
    } catch (err) { toast('这份文件似乎不是清心的备份'); }
  };
  rd.readAsText(f); e.target.value = '';
};

/* ---------------- 导航与启动 ---------------- */
let cur = 'today';
document.querySelector('.tabbar').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  cur = b.dataset.p;
  document.querySelectorAll('.tabbar button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'p-' + cur));
  render();
};
function render() {
  ({ today: renderToday, cal: renderCal, stat: renderStat, set: renderSet })[cur]();
}
// 跨日自动刷新
let lastDay = todayKey();
document.addEventListener('visibilitychange', () => { if (!document.hidden && todayKey() !== lastDay) { lastDay = todayKey(); render(); } });

db.lastLevel = db.lastLevel ?? replay().level;
render();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadCtrl = !!navigator.serviceWorker.controller;
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadCtrl || refreshing) return;
    refreshing = true; location.reload();
  });
  navigator.serviceWorker.register('sw.js').then(reg => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update(); });
  });
}
})();
