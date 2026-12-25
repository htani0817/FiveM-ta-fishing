// ta-fishing の NUI。釣りの最中のガイド・糸の張りのミニゲーム・漁師の画面
'use strict';

const RES = typeof GetParentResourceName === 'function' ? GetParentResourceName() : null;
const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('ja-JP');

// プレイヤー名など外から来る文字は、必ずこれを通してから HTML に入れる
function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function post(name, data) {
    if (!RES) return Promise.resolve(Preview.post(name, data));
    return fetch(`https://${RES}/${name}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify(data || {}),
    }).then((r) => r.json()).catch(() => null);
}

const ICON = {
    minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>',
};

function diffText(d) {
    d = Math.round(Number(d) || 0);
    if (d > 0) return { text: `前回比 +${fmt(d)}円`, cls: 'up' };
    if (d < 0) return { text: `前回比 -${fmt(-d)}円`, cls: 'down' };
    return { text: '前回比 ±0円', cls: '' };
}

// ================== ガイド ==================

const guide = {
    el: $('guide'),
    float: $('float'),
    title: $('g-title'),
    meta: $('g-meta'),
    side: $('g-side'),
    keys: $('g-keys'),
    reel: $('reel'),
    catch: $('catch'),
};

function setKeys(list) {
    guide.keys.textContent = '';
    for (const [key, text] of list) {
        const k = document.createElement('kbd');
        k.textContent = key;
        const t = document.createElement('span');
        t.textContent = text;
        guide.keys.append(k, t);
    }
}

// 同じ文字なら書き直さない（書くたびに画面の配置を計算し直すため）
function setText(el, text) {
    if (el.textContent !== text) el.textContent = text;
}

function setGuide({ title, meta, side, float, run }) {
    guide.el.classList.remove('hidden');
    setText(guide.title, title || '');
    guide.title.classList.toggle('run', !!run);
    setText(guide.meta, meta || '');
    guide.meta.classList.toggle('hidden', !meta);
    setText(guide.side, side || '');
    guide.float.classList.toggle('bob', float === 'bob');
    guide.float.classList.toggle('sunk', float === 'sunk');
}

const STOP_KEY = ['X', '竿をしまう'];

function showWait(msg) {
    stopReel();
    guide.reel.classList.add('hidden');
    guide.catch.classList.add('hidden');
    guide.el.querySelector('.guide-main').classList.remove('hidden');
    if (msg.state === 'ready') {
        setGuide({ title: '竿を構えている', float: 'none' });
    } else {
        const where = msg.habitat === 'fresh' ? '淡水' : '海';
        setGuide({ title: 'アタリを待っている', meta: `${where}・${msg.baitLabel || '餌'} 残り ${fmt(msg.bait)}`, float: 'bob' });
    }
    setKeys([STOP_KEY]);
}

function showResult(msg) {
    stopReel();
    guide.reel.classList.add('hidden');
    if (msg.caught) {
        const f = msg.fish;
        guide.catch.classList.remove('hidden');
        $('catch-img').src = f.image;
        $('catch-name').textContent = f.label;
        $('catch-exp').textContent = `経験値 +${fmt(msg.exp)}`;
        $('catch-diamond').style.background = f.color;
        $('catch-grade').textContent = f.gradeLabel;
        const ratio = msg.need > 0 ? msg.into / msg.need : 1;
        $('catch-bar').style.transform = `scaleX(${Math.max(0, Math.min(1, ratio))})`;
        const lv = $('catch-level');
        lv.textContent = msg.leveledUp
            ? `Lv.${msg.level} に上がった`
            : (msg.need > 0 ? `Lv.${msg.level}・次まで ${fmt(msg.need - msg.into)}` : `Lv.${msg.level}・最大`);
        lv.classList.toggle('up', !!msg.leveledUp);
        setGuide({ title: '釣り上げた', float: 'none' });
        guide.el.querySelector('.guide-main').classList.add('hidden');
    } else {
        guide.catch.classList.add('hidden');
        guide.el.querySelector('.guide-main').classList.remove('hidden');
        setGuide({ title: msg.reason || '逃げられた', float: 'none' });
    }
    setKeys(msg.next === false ? [] : [STOP_KEY]);
}

function hideGuide() {
    stopReel();
    guide.el.classList.add('hidden');
    guide.el.querySelector('.guide-main').classList.remove('hidden');
}

// ================== 糸の張り ==================

const gauge = {
    el: $('gauge'),
    fill: $('gauge-fill'),
    value: $('gauge-value'),
    pull: $('pull-fill'),
    pullValue: $('pull-value'),
};

let reel = null;     // { s, dist, title, started, phase }
let reelDown = false;
let raf = null;

function startReel(msg) {
    stopReel();
    guide.el.querySelector('.guide-main').classList.remove('hidden');
    guide.catch.classList.add('hidden');
    guide.reel.classList.remove('hidden');
    const p = msg.params;
    $('gauge-danger').style.width = `${100 - p.dangerFrom}%`;
    reel = {
        s: window.TaReel.create(p),
        dist: Number(msg.distance) || 10,
        title: msg.strong ? '大物がかかった' : 'かかった',
        started: performance.now(),
        phase: null, // ガイドに出している魚の様子
    };
    reelDown = false;
    setKeys([['左クリック', '押している間 巻く'], STOP_KEY]);
    renderReel();
    let last = performance.now();
    const frame = (ts) => {
        if (!reel) return;
        const dt = Math.min(0.05, Math.max(0, (ts - last) / 1000));
        last = ts;
        window.TaReel.step(reel.s, dt, reelDown);
        renderReel();
        if (reel.s.result) {
            const result = reel.s.result;
            const ms = Math.round(performance.now() - reel.started);
            reel = null;
            raf = null;
            post('reelDone', { result: result, ms: ms });
            return;
        }
        raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
}

function stopReel() {
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    reel = null;
}

// アタリの間、毎フレーム呼ばれる。動く棒のほかは、変わったところだけ書き換える
function renderReel() {
    const s = reel.s;
    gauge.fill.style.transform = `scaleX(${s.tension / 100})`;
    gauge.pull.style.transform = `scaleX(${s.progress / 100})`;
    setText(gauge.value, String(Math.round(s.tension)));
    setText(gauge.pullValue, `${Math.round(s.progress)}%`);
    gauge.el.classList.toggle('danger', s.tension >= s.p.dangerFrom);

    const side = `あと ${(reel.dist * (1 - s.progress / 100)).toFixed(1)}m`;
    if (reel.phase === s.phase) {
        setText(guide.side, side);
        return;
    }
    reel.phase = s.phase;
    gauge.el.classList.toggle('run', s.phase === 'run');
    let title = reel.title;
    let meta = '押している間 巻く。離すと糸を引き戻される';
    if (s.phase === 'warn') {
        title = '魚が首を振った';
        meta = '指を離して備える';
    } else if (s.phase === 'run') {
        title = '魚が暴れている';
        meta = '離して耐える。巻くと糸が切れる';
    }
    setGuide({ title: title, meta: meta, side: side, float: 'sunk', run: s.phase === 'run' });
}

// ================== 漁師の画面 ==================

const dlg = {
    el: $('dialog'),
    data: null,
    tab: 'sell',
    canTrade: false,
    qty: {},          // 魚ごとの売る数
    buyQty: {},       // 餌ごとの買う数
    confirmAll: false,
    note: null,       // フッターの一言 { text, cls }
    rankKind: 'exp',
};

function fishList() {
    return dlg.data ? dlg.data.fish : [];
}

function grade(key) {
    return (dlg.data && dlg.data.grades[key]) || { label: key, color: '#6d757d' };
}

function gradeRank(key) {
    return dlg.data ? dlg.data.gradeOrder.indexOf(key) : 0;
}

function img(item) {
    return `${dlg.data.imageBase}${item}.png`;
}

function diamond(key) {
    return `<span class="diamond" style="background:${esc(grade(key).color)}"></span>`;
}

function habitatText(h) {
    return h === 'sea' ? '海' : h === 'fresh' ? '淡水' : '海・淡水';
}

// 漁師の一言。相場の動きから決める（作り話はしない）
function speech() {
    const list = fishList().filter((f) => f.diff);
    if (!list.length) return '相場は落ち着いてる。売るならいつでもいい';
    const up = list.reduce((a, b) => (b.diff > a.diff ? b : a));
    if (up.diff > 0) return `今は${up.label}が上がってる。前回比 +${fmt(up.diff)}円だ`;
    const down = list.reduce((a, b) => (b.diff < a.diff ? b : a));
    return `${down.label}が下がってる。売るなら次の更新を待つのも手だ`;
}

function openDialog(msg) {
    dlg.data = msg.data;
    dlg.canTrade = !!msg.canTrade;
    dlg.tab = msg.tab || (dlg.canTrade ? 'sell' : 'record');
    dlg.qty = {};
    dlg.buyQty = {};
    dlg.confirmAll = false;
    dlg.note = null;
    dlg.rankKind = 'exp';

    const d = dlg.data;
    $('who-name').textContent = dlg.canTrade ? d.npc.name : '釣り手帳';
    $('who-place').textContent = dlg.canTrade ? d.npc.place : '';
    $('speech').textContent = speech();
    $('speech').classList.toggle('hidden', !dlg.canTrade);
    document.querySelector('[data-tab="sell"]').classList.toggle('hidden', !dlg.canTrade);
    $('nav-tools').textContent = dlg.canTrade ? '道具を買う' : '道具';
    dlg.el.classList.remove('hidden');
    renderTab();
}

function closeDialog(notify) {
    if (dlg.el.classList.contains('hidden')) return;
    dlg.el.classList.add('hidden');
    if (notify) post('close');
}

function renderTab() {
    for (const b of document.querySelectorAll('.nav-item[data-tab]')) {
        b.classList.toggle('active', b.dataset.tab === dlg.tab);
    }
    const total = fishList().reduce((a, f) => a + (f.count || 0), 0);
    $('nav-count').textContent = total ? fmt(total) : '';
    const foot = $('c-foot');
    foot.classList.add('hidden');
    $('c-meta').textContent = '';
    ({ sell: renderSell, tools: renderTools, market: renderMarket, ranking: renderRanking, record: renderRecord })[dlg.tab]();
}

function byGradeThenPrice(a, b) {
    const r = gradeRank(b.grade) - gradeRank(a.grade);
    return r !== 0 ? r : b.price - a.price;
}

function renderSell() {
    $('c-title').textContent = '魚を売る';
    $('c-meta').textContent = 'まとめて売ると少しずつ安くなる';
    const have = fishList().filter((f) => f.count > 0).sort(byGradeThenPrice);
    const body = $('c-body');
    if (!have.length) {
        body.innerHTML = '<div class="empty"><div class="empty-main">売れる魚を持っていません</div><div class="empty-sub">水辺で釣った魚を、ここで今の相場で売れる</div></div>';
        renderSellFoot(0, 0);
        return;
    }
    body.innerHTML = `<div class="rows">${have.map((f) => {
        const q = Math.min(dlg.qty[f.item] || f.count, f.count);
        dlg.qty[f.item] = q;
        const d = diffText(f.diff);
        return `<div class="row sell-row">
            <img class="row-img" src="${esc(img(f.item))}" alt="">
            <div><div class="row-name">${esc(f.label)}</div><div class="row-sub">${diamond(f.grade)}${esc(grade(f.grade).label)}</div></div>
            <div class="have num right">${fmt(f.count)}匹</div>
            <div class="right"><div class="price num">${fmt(f.price)}円</div><div class="diff num ${d.cls}">${d.text}</div></div>
            <div class="stepper">
                <button type="button" class="step" data-step="-1" data-item="${esc(f.item)}" aria-label="1匹減らす">${ICON.minus}</button>
                <span class="step-value num">${fmt(q)}</span>
                <button type="button" class="step" data-step="1" data-item="${esc(f.item)}" aria-label="1匹増やす">${ICON.plus}</button>
            </div>
            <button type="button" class="btn small" data-sell="${esc(f.item)}">売る</button>
        </div>`;
    }).join('')}</div>`;
    const count = have.reduce((a, f) => a + f.count, 0);
    const estimate = have.reduce((a, f) => a + f.count * f.price, 0);
    renderSellFoot(count, estimate);
}

function renderSellFoot(count, estimate) {
    const foot = $('c-foot');
    foot.classList.remove('hidden');
    const note = dlg.note ? `<div class="foot-sub ${dlg.note.cls}">${esc(dlg.note.text)}</div>` : '';
    if (!count) {
        foot.innerHTML = `<div class="foot-text"><div class="foot-main">手持ち 0匹</div>${note}</div>`;
        return;
    }
    if (dlg.confirmAll) {
        foot.innerHTML = `<div class="foot-text"><div class="foot-main">${fmt(count)}匹を約${fmt(estimate)}円で売る</div><div class="foot-sub">売ったあとは戻せない</div></div>
            <button type="button" class="btn" data-all="cancel">やめる</button>
            <button type="button" class="btn primary" data-all="confirm">売る</button>`;
        foot.querySelector('[data-all="confirm"]').focus();
        return;
    }
    foot.innerHTML = `<div class="foot-text"><div class="foot-main">手持ち ${fmt(count)}匹・見込み 約${fmt(estimate)}円</div>${note}</div>
        <button type="button" class="btn primary" data-all="ask">全部売る</button>`;
}

function sell(item, count) {
    post('sell', item ? { item: item, count: count } : { all: true }).then((res) => {
        if (!res) return;
        if (res.data) dlg.data = res.data;
        if (res.ok) {
            const f = fishList().find((x) => x.item === item);
            const what = f ? `${f.label} ${fmt(res.sold)}匹` : `${fmt(res.sold)}匹`;
            dlg.note = { text: `${what}を ${fmt(res.total)}円で売った`, cls: 'ok' };
            if (item) delete dlg.qty[item];
        } else {
            dlg.note = { text: res.reason || '売れなかった', cls: 'ng' };
        }
        dlg.confirmAll = false;
        $('speech').textContent = speech();
        renderTab();
    });
}

const BUY_STEP = 10; // 餌を買う数の刻み

// 道具の効き目。グレードのひし形と倍率で並べる
function bonusHtml(bonus) {
    const parts = dlg.data.gradeOrder
        .filter((g) => bonus && bonus[g] > 1)
        .map((g) => `<span class="num">${diamond(g)}${Number(bonus[g]).toFixed(2)}</span>`);
    return parts.length ? `<div class="row-sub bonus">${parts.join('')}</div>` : '<div class="row-sub">効き目は基本のまま</div>';
}

function toolRow(t, isBait) {
    const locked = dlg.data.stats.level < t.level;
    const unit = isBait ? '個' : '本';
    const own = t.count ? `<span class="tool-own num">所持 ${fmt(t.count)}${unit}</span>` : '';
    const max = dlg.data.shop.maxBait;
    const q = isBait ? Math.min(dlg.buyQty[t.item] || BUY_STEP, max) : 1;
    let action = '';
    if (locked) {
        action = `<div class="tool-lock right">Lv.${fmt(t.level)} から使える</div>`;
    } else if (dlg.canTrade) {
        const stepper = isBait ? `<div class="stepper">
                <button type="button" class="step" data-buy-step="-${BUY_STEP}" data-item="${esc(t.item)}" aria-label="${BUY_STEP}個減らす">${ICON.minus}</button>
                <span class="step-value num">${fmt(q)}</span>
                <button type="button" class="step" data-buy-step="${BUY_STEP}" data-item="${esc(t.item)}" aria-label="${BUY_STEP}個増やす">${ICON.plus}</button>
            </div>` : '<div></div>';
        action = `${stepper}<button type="button" class="btn small" data-buy="${esc(t.item)}" data-count="${q}">買う</button>`;
    }
    return `<div class="row tool-row ${locked ? 'locked' : ''}">
        <img class="row-img" src="${esc(img(t.item))}" alt="">
        <div><div class="row-name">${esc(t.label)}${own}</div>${bonusHtml(t.bonus)}</div>
        <div class="price num right">${fmt(t.price * q)}円</div>
        ${action}
    </div>`;
}

function renderTools() {
    const d = dlg.data;
    $('c-title').textContent = dlg.canTrade ? '道具を買う' : '道具';
    $('c-meta').textContent = `釣りレベル Lv.${fmt(d.stats.level)}`;
    const legend = d.gradeOrder.slice(1).map((g) => `<span>${diamond(g)}${esc(grade(g).label)}</span>`).join('');
    $('c-body').innerHTML = `<div class="legend"><span>釣れやすさ（倍）</span>${legend}</div>
        <section class="group">
            <div class="group-head">竿・使った竿の効き目が出る</div>
            <div class="rows">${d.rods.map((t) => toolRow(t, false)).join('')}</div>
        </section>
        <section class="group">
            <div class="group-head">餌・持っている中で一番いいものから使う</div>
            <div class="rows">${d.baits.map((t) => toolRow(t, true)).join('')}</div>
        </section>`;
    if (!dlg.canTrade) return;
    const foot = $('c-foot');
    foot.classList.remove('hidden');
    const note = dlg.note ? `<div class="foot-sub ${dlg.note.cls}">${esc(dlg.note.text)}</div>` : '';
    foot.innerHTML = `<div class="foot-text"><div class="foot-main">代金は${d.shop.account === 'bank' ? '銀行' : '現金'}から払う</div>${note}</div>`;
}

function buy(item, count) {
    post('buy', { item: item, count: count }).then((res) => {
        if (!res) {
            renderTab(); // 押せなくしたボタンを戻す
            return;
        }
        if (res.data) dlg.data = res.data;
        dlg.note = res.ok
            ? { text: `${res.label}${res.count > 1 ? ` ${fmt(res.count)}個` : ''}を ${fmt(res.total)}円で買った`, cls: 'ok' }
            : { text: res.reason || '買えなかった', cls: 'ng' };
        const top = $('c-body').scrollTop;
        renderTab();
        $('c-body').scrollTop = top;
    });
}

function renderMarket() {
    const d = dlg.data;
    $('c-title').textContent = '今の相場';
    const mins = Math.max(1, Math.ceil((d.nextIn || 0) / 60));
    $('c-meta').textContent = `${d.interval}分ごとに更新・次の更新まで ${mins}分`;
    const groups = d.gradeOrder.slice().reverse().map((g) => {
        const rows = fishList().filter((f) => f.grade === g).sort((a, b) => b.price - a.price);
        if (!rows.length) return '';
        return `<section class="group">
            <div class="group-head">${diamond(g)}${esc(grade(g).label)}</div>
            <div class="rows">${rows.map((f) => {
                const dd = diffText(f.diff);
                const pos = f.max > f.min ? Math.max(0, Math.min(100, (f.price - f.min) / (f.max - f.min) * 100)) : 50;
                return `<div class="row market-row">
                    <img class="row-img" src="${esc(img(f.item))}" alt="">
                    <div><div class="row-name">${esc(f.label)}</div><div class="row-sub">${habitatText(f.habitat)}</div></div>
                    <div class="range" aria-label="範囲 ${fmt(f.min)}〜${fmt(f.max)}円">
                        <div class="range-track"><span class="range-dot" style="left:${pos.toFixed(1)}%"></span></div>
                        <div class="range-ends num"><span>${fmt(f.min)}</span><span>${fmt(f.max)}</span></div>
                    </div>
                    <div class="price num right">${fmt(f.price)}円</div>
                    <div class="diff num right ${dd.cls}">${dd.text.replace('前回比 ', '')}</div>
                </div>`;
            }).join('')}</div>
        </section>`;
    });
    $('c-body').innerHTML = groups.join('');
}

function renderRanking() {
    const d = dlg.data;
    $('c-title').textContent = 'ランキング';
    $('c-meta').textContent = `上位${d.rankingSize}人`;
    const rows = (dlg.rankKind === 'caught' ? d.ranking.byCaught : d.ranking.byExp) || [];
    const me = d.stats && d.stats.name;
    const seg = `<div class="seg" role="tablist">
        <button type="button" role="tab" data-rank="exp" class="${dlg.rankKind === 'exp' ? 'active' : ''}">経験値</button>
        <button type="button" role="tab" data-rank="caught" class="${dlg.rankKind === 'caught' ? 'active' : ''}">釣った数</button>
    </div>`;
    if (!rows.length) {
        $('c-body').innerHTML = `${seg}<div class="empty"><div class="empty-main">まだ記録がありません</div></div>`;
        return;
    }
    $('c-body').innerHTML = seg + `<div class="rows">${rows.map((r, i) => {
        const value = dlg.rankKind === 'caught' ? `${fmt(r.caught)}匹` : `${fmt(r.exp)} 経験値`;
        const mine = me && r.name === me;
        return `<div class="row rank-row ${mine ? 'me' : ''}">
            <div class="rank-no num ${i === 0 ? 'first' : ''}">${i + 1}</div>
            <div class="row-name">${esc(r.name)}${mine ? '<span class="me-tag">あなた</span>' : ''}</div>
            <div class="lv num">Lv.${fmt(r.level)}</div>
            <div class="price num right">${value}</div>
        </div>`;
    }).join('')}</div>`;
}

function renderRecord() {
    const d = dlg.data;
    const s = d.stats;
    $('c-title').textContent = `${s.name}の釣り記録`;
    const ratio = s.need > 0 ? s.into / s.need : 1;
    const next = s.need > 0 ? `次のレベルまで あと${fmt(s.need - s.into)}` : '最大レベル';
    const caughtKinds = fishList().filter((f) => (s.species[f.item] || 0) > 0).length;
    $('c-body').innerHTML = `<div class="record-top">
            <div class="record-level"><span class="lv-label">釣りレベル</span><span class="lv-num num">Lv.${fmt(s.level)}</span><span class="lv-next num">${next}</span></div>
            <div class="bar"><div class="bar-fill" style="transform:scaleX(${Math.max(0, Math.min(1, ratio))})"></div></div>
            <div class="figures">
                <div><div class="figure-label">釣った数</div><div class="figure-value num">${fmt(s.caught)}匹</div></div>
                <div><div class="figure-label">累計経験値</div><div class="figure-value num">${fmt(s.exp)}</div></div>
                <div><div class="figure-label">レジェンド</div><div class="figure-value num">${fmt(s.legendary)}匹</div></div>
            </div>
        </div>
        <div class="section-head"><span>図鑑</span><span class="num">${caughtKinds} / ${fishList().length}</span></div>
        <div class="dex">${fishList().map((f) => {
            const n = s.species[f.item] || 0;
            return `<div class="dex-cell ${n ? '' : 'unknown'}">
                <img src="${esc(img(f.item))}" alt="">
                <div class="dex-name">${n ? esc(f.label) : '？？？'}</div>
                <div class="dex-count num">${n ? `${fmt(n)}匹` : `${esc(grade(f.grade).label)}・${habitatText(f.habitat)}`}</div>
            </div>`;
        }).join('')}</div>`;
}

// ---- 画面の操作 ----

$('nav').addEventListener('click', (e) => {
    const b = e.target.closest('.nav-item');
    if (!b) return;
    dlg.tab = b.dataset.tab;
    dlg.confirmAll = false;
    dlg.note = null;
    renderTab();
    $('c-body').scrollTop = 0;
});

$('c-body').addEventListener('click', (e) => {
    const step = e.target.closest('[data-step]');
    if (step) {
        const f = fishList().find((x) => x.item === step.dataset.item);
        if (!f) return;
        const q = (dlg.qty[f.item] || f.count) + Number(step.dataset.step);
        dlg.qty[f.item] = Math.max(1, Math.min(f.count, q));
        renderTab();
        return;
    }
    const buyStep = e.target.closest('[data-buy-step]');
    if (buyStep) {
        const item = buyStep.dataset.item;
        const q = (dlg.buyQty[item] || BUY_STEP) + Number(buyStep.dataset.buyStep);
        dlg.buyQty[item] = Math.max(BUY_STEP, Math.min(dlg.data.shop.maxBait, q));
        const top = $('c-body').scrollTop;
        renderTab();
        $('c-body').scrollTop = top;
        return;
    }
    const buyBtn = e.target.closest('[data-buy]');
    if (buyBtn) {
        buyBtn.disabled = true;
        buy(buyBtn.dataset.buy, Number(buyBtn.dataset.count));
        return;
    }
    const sellBtn = e.target.closest('[data-sell]');
    if (sellBtn) {
        sellBtn.disabled = true;
        sell(sellBtn.dataset.sell, dlg.qty[sellBtn.dataset.sell]);
        return;
    }
    const rank = e.target.closest('[data-rank]');
    if (rank) {
        dlg.rankKind = rank.dataset.rank;
        renderTab();
    }
});

$('c-foot').addEventListener('click', (e) => {
    const b = e.target.closest('[data-all]');
    if (!b) return;
    if (b.dataset.all === 'ask') {
        dlg.confirmAll = true;
        dlg.note = null;
        renderTab();
    } else if (b.dataset.all === 'cancel') {
        dlg.confirmAll = false;
        renderTab();
    } else {
        b.disabled = true;
        sell(null);
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.repeat || dlg.el.classList.contains('hidden')) return;
    if (dlg.confirmAll) {
        dlg.confirmAll = false;
        renderTab();
        return;
    }
    closeDialog(true);
});

// ---- 大きさ ----
// 縦1080pxの画面を基準に、画面の高さに合わせて拡大・縮小する。config の UiScale を掛ける
let uiScale = { guide: 1.3, dialog: 1.0 };
let screenHeight = null; // 見本の表示で、ゲームの画面の高さを指定するときだけ使う

function applyScale() {
    const base = Math.max(0.6, Math.min(3, (screenHeight || window.innerHeight) / 1080));
    const root = document.documentElement.style;
    root.setProperty('--guide-scale', (base * (Number(uiScale.guide) || 1)).toFixed(3));
    root.setProperty('--dialog-scale', (base * (Number(uiScale.dialog) || 1)).toFixed(3));
}

window.addEventListener('resize', applyScale);
applyScale();

// ---- Lua からの命令 ----

window.addEventListener('message', (e) => {
    const m = e.data || {};
    // 大きさは毎回届くので、変わったときだけ計算し直す
    if (m.scale && (m.scale.guide !== uiScale.guide || m.scale.dialog !== uiScale.dialog)) {
        uiScale = m.scale;
        applyScale();
    }
    switch (m.action) {
        case 'guide': showWait(m); break;
        case 'reel': startReel(m); break;
        case 'reelInput': reelDown = !!m.down; break;
        case 'reelStop': stopReel(); break;
        case 'result': showResult(m); break;
        case 'hideGuide': hideGuide(); break;
        case 'open': openDialog(m); break;
        case 'close': closeDialog(false); break;
    }
});

// ================== ブラウザで開いたときの見本 ==================
// FiveM の外（ブラウザで index.html を直接開く）で、見た目を確かめるためのデータ
const Preview = {
    post(name, data) {
        if (name === 'sell') return { ok: true, sold: data.count || 12, total: 8400, data: Preview.data() };
        if (name === 'buy') return { ok: true, label: '釣り餌', count: data.count, total: 400, data: Preview.data() };
        return {};
    },
    data() {
        const grades = {
            common: { label: 'コモン', color: '#a7b0ba' }, uncommon: { label: 'アンコモン', color: '#52b878' },
            rare: { label: 'レア', color: '#3f8cff' }, epic: { label: 'エピック', color: '#a86bf5' }, legendary: { label: 'レジェンド', color: '#f4b52e' },
        };
        const F = (item, label, g, habitat, min, max, price, diff, count) => ({ item, label, grade: g, habitat, min, max, price, diff, count });
        const T = (item, label, level, price, bonus, count) => ({ item, label, level, price, bonus, count });
        return {
            imageBase: '../install/images/',
            npc: { name: '漁師', place: 'デル・ペロ桟橋' },
            grades: grades,
            gradeOrder: ['common', 'uncommon', 'rare', 'epic', 'legendary'],
            interval: 20, nextIn: 734, rankingSize: 10,
            fish: [
                F('fish_aji', 'アジ', 'common', 'sea', 210, 290, 242, 12, 5),
                F('fish_iwashi', 'イワシ', 'common', 'sea', 180, 240, 192, -9, 3),
                F('fish_katakuchi', 'カタクチイワシ', 'common', 'sea', 160, 220, 199, 0, 0),
                F('fish_funa', 'フナ', 'common', 'fresh', 180, 240, 228, 31, 0),
                F('fish_bluegill', 'ブルーギル', 'common', 'fresh', 160, 220, 181, -18, 0),
                F('fish_ugui', 'ウグイ', 'common', 'fresh', 180, 250, 215, 7, 0),
                F('fish_zarigani', 'ザリガニ', 'common', 'fresh', 220, 300, 292, 0, 0),
                F('fish_saba', 'サバ', 'uncommon', 'sea', 230, 310, 262, 12, 2),
                F('fish_kasago', 'カサゴ', 'uncommon', 'sea', 290, 390, 310, -9, 0),
                F('fish_tara', 'タラ', 'uncommon', 'sea', 270, 370, 335, 0, 0),
                F('fish_ika', 'スルメイカ', 'uncommon', 'sea', 260, 340, 324, 31, 0),
                F('fish_kani', 'カニ', 'uncommon', 'sea', 320, 440, 362, -18, 0),
                F('fish_bass', 'ブラックバス', 'uncommon', 'fresh', 260, 360, 310, 7, 0),
                F('fish_ayu', 'アユ', 'uncommon', 'fresh', 290, 390, 380, 0, 0),
                F('fish_koi', 'コイ', 'uncommon', 'fresh', 250, 330, 282, 12, 0),
                F('fish_namazu', 'ナマズ', 'uncommon', 'fresh', 290, 390, 310, -9, 0),
                F('fish_kurodai', 'クロダイ', 'rare', 'sea', 430, 570, 521, 0, 1),
                F('fish_madai', 'マダイ', 'rare', 'sea', 530, 710, 674, 31, 0),
                F('fish_fugu', 'トラフグ', 'rare', 'sea', 570, 770, 640, -18, 0),
                F('fish_shiira', 'シイラ', 'rare', 'sea', 420, 560, 490, 7, 0),
                F('fish_lobster', 'ロブスター', 'rare', 'sea', 520, 700, 682, 0, 0),
                F('fish_suzuki', 'スズキ', 'rare', 'any', 420, 560, 476, 12, 0),
                F('fish_sake', 'サケ', 'rare', 'any', 440, 600, 472, -9, 0),
                F('fish_nijimasu', 'ニジマス', 'rare', 'fresh', 410, 550, 501, 0, 0),
                F('fish_unagi', 'ウナギ', 'rare', 'fresh', 590, 790, 750, 31, 0),
                F('fish_nishikigoi', 'ニシキゴイ', 'rare', 'fresh', 560, 760, 630, -18, 0),
                F('fish_pike', 'カワカマス', 'rare', 'fresh', 450, 610, 530, 7, 0),
                F('fish_benizake', 'ベニザケ', 'rare', 'fresh', 460, 620, 604, 0, 0),
                F('fish_hirame', 'ヒラメ', 'epic', 'sea', 850, 1130, 962, 12, 1),
                F('fish_blobfish', 'ニュウドウカジカ', 'epic', 'sea', 770, 1030, 822, -9, 0),
                F('fish_mekajiki', 'メカジキ', 'epic', 'sea', 1030, 1410, 1277, 0, 0),
                F('fish_itou', 'イトウ', 'epic', 'fresh', 890, 1190, 1130, 31, 0),
                F('fish_sturgeon', 'チョウザメ', 'epic', 'fresh', 940, 1280, 1059, -18, 0),
                F('fish_redtail', 'レッドテールキャット', 'epic', 'fresh', 810, 1090, 950, 7, 0),
                F('fish_maguro', 'クロマグロ', 'legendary', 'sea', 4200, 5700, 5550, 0, 0),
                F('fish_kajiki', 'クロカジキ', 'legendary', 'sea', 3300, 4400, 3740, 12, 0),
                F('fish_shark', 'ホホジロザメ', 'legendary', 'sea', 3300, 4400, 3520, -9, 0),
                F('fish_kingoi', '黄金ゴイ', 'legendary', 'fresh', 4200, 5700, 5175, 0, 0),
                F('fish_goldentrout', 'ゴールデントラウト', 'legendary', 'fresh', 3000, 3900, 3720, 31, 0),
            ],
            rods: [
                T('fishing_rod', '釣り竿', 1, 15000, {}, 1),
                T('fishing_rod_glass', 'グラスロッド', 5, 25000, { uncommon: 1.15, rare: 1.25, epic: 1.2, legendary: 1.1 }, 0),
                T('fishing_rod_carbon', 'カーボンロッド', 10, 45000, { uncommon: 1.25, rare: 1.5, epic: 1.5, legendary: 1.3 }, 0),
                T('fishing_rod_pro', '競技用ロッド', 18, 70000, { uncommon: 1.35, rare: 1.8, epic: 1.9, legendary: 1.5 }, 1),
                T('fishing_rod_master', 'マスターロッド', 25, 100000, { uncommon: 1.4, rare: 2.0, epic: 2.1, legendary: 1.6 }, 0),
            ],
            baits: [
                T('fishing_bait', '釣り餌', 1, 40, {}, 24),
                T('fishing_bait_shrimp', 'エビ', 5, 42, { uncommon: 1.1, rare: 1.2, epic: 1.15, legendary: 1.1 }, 0),
                T('fishing_bait_squid', 'イカの短冊', 10, 46, { uncommon: 1.15, rare: 1.35, epic: 1.35, legendary: 1.2 }, 0),
                T('fishing_bait_minnow', 'ミノー', 18, 50, { uncommon: 1.2, rare: 1.5, epic: 1.6, legendary: 1.35 }, 60),
                T('fishing_bait_jig', 'メタルジグ', 25, 55, { uncommon: 1.25, rare: 1.65, epic: 1.8, legendary: 1.45 }, 0),
            ],
            shop: { account: 'bank', maxBait: 100 },
            stats: { name: '太郎 釣田', level: 24, into: 312, need: 780, exp: 18240, caught: 1622, legendary: 4,
                species: { fish_aji: 512, fish_iwashi: 388, fish_funa: 140, fish_saba: 201, fish_kasago: 96, fish_bass: 77, fish_kurodai: 61, fish_suzuki: 88, fish_hirame: 31, fish_maguro: 4 } },
            ranking: {
                byExp: [['花子 浜野', 21110, 26, 1880], ['太郎 釣田', 18240, 24, 1622], ['健 岸辺', 9870, 18, 1012], ['美咲 川口', 6420, 14, 733], ['翔 港', 3010, 9, 388]]
                    .map(([name, exp, level, caught]) => ({ name, exp, level, caught })),
                byCaught: [['花子 浜野', 21110, 26, 1880], ['太郎 釣田', 18240, 24, 1622], ['健 岸辺', 9870, 18, 1012]]
                    .map(([name, exp, level, caught]) => ({ name, exp, level, caught })),
            },
        };
    },
    start() {
        const q = new URLSearchParams(location.search);
        const view = q.get('view');
        if (!view) return;
        // bg=画像のパス でゲーム画面のスクリーンショットを背景にできる。h=画面の高さ（省略時は 1080 として扱う）
        document.body.style.background = q.get('bg') ? `#4b545c url("${q.get('bg')}") center / cover no-repeat` : '#4b545c';
        screenHeight = Number(q.get('h')) || 1080;
        applyScale();
        const reelParams = { pull: 74, speed: 13, every: [2.2, 3.6], runFor: [1.2, 2.0], timeLimitMs: 25000, minMs: 2500, startProgress: 20,
            holdTension: 62, restTension: 18, response: 1.6, dangerFrom: 85, warnMs: 600, slipCalm: 4, slipRun: 3, runReel: 0.25 };
        if (view === 'wait') showWait({ state: 'wait', habitat: 'sea', bait: 12, baitLabel: 'イカの短冊' });
        if (view === 'reel' || view === 'run') {
            startReel({ params: reelParams, strong: true, distance: 12 });
            stopReel();
            // 見本の状態まで進めて止める（run は魚が暴れている瞬間）
            reel = { s: window.TaReel.create(reelParams, () => 0.5), dist: 12, title: '大物がかかった', started: 0 };
            const s = reel.s;
            for (let i = 0; i < 400 && !(view === 'run' ? s.phase === 'run' && s.left < 0.8 : s.t > 1.6); i++) {
                window.TaReel.step(s, 1 / 60, s.phase === 'calm' || view === 'run');
            }
            renderReel();
        }
        if (view === 'caught') showResult({ caught: true, fish: { label: 'クロダイ', gradeLabel: 'レア', color: '#3f8cff', image: '../install/images/fish_kurodai.png' }, exp: 30, level: 13, into: 22, need: 450, leveledUp: true });
        if (view === 'fail') showResult({ caught: false, reason: '糸が切れて、クロマグロに逃げられた' });
        if (['sell', 'tools', 'market', 'ranking', 'record', 'confirm'].includes(view)) {
            openDialog({ tab: view === 'confirm' ? 'sell' : view, canTrade: true, data: Preview.data() });
            if (view === 'confirm') { dlg.confirmAll = true; renderTab(); }
        }
    },
};

if (!RES) Preview.start();
