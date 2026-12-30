(() => {
  const KEY = 'house-tracker-v1';
  const REMOTE = 'https://api.github.com/repos/ctselin/house-tracker-data/contents/houses.json';
  const $ = (s) => document.querySelector(s);
  let all = load(); // includes deleted tombstones
  let houses = [];
  let photos = []; // 照片（type: 'photo'）
  let comments = []; // 家人留言：各自一筆，存在同一個陣列（type: 'comment'），同時留言不會互蓋
  let scores = []; // 家人評分：每人每間一筆（type: 'score'）
  const CATS = [
    ['traffic', '交通'], ['life', '生活機能'], ['layout', '格局'], ['view', '採光視野'],
    ['build', '施工品質'], ['deco', '裝潢'], ['env', '社區環境'],
  ];
  function scoreOf(hid) {
    const list = scores.filter((s) => s.houseId === hid);
    const cat = {};
    for (const [k] of CATS) {
      const v = list.map((s) => s.s && s.s[k]).filter((x) => x != null);
      cat[k] = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    }
    const filled = Object.values(cat).filter((x) => x != null);
    const overall = filled.length ? filled.reduce((a, b) => a + b, 0) / filled.length : null;
    return { n: list.length, cat, overall, list };
  }
  let filter = 'all';
  let editingId = null;
  let token = localStorage.getItem('ht-token') || '';
  let me = localStorage.getItem('ht-me') || '';

  // ---------- storage ----------
  function load() {
    try {
      const data = JSON.parse(localStorage.getItem(KEY));
      return Array.isArray(data) ? data : [];
    } catch { return []; }
  }
  function refreshData() {
    houses = all.filter((h) => !h.deleted && !h.type);
    comments = all.filter((c) => !c.deleted && c.type === 'comment').sort((a, b) => a.created - b.created);
    photos = all.filter((p) => !p.deleted && p.type === 'photo').sort((a, b) => a.created - b.created);
    scores = all.filter((s) => !s.deleted && s.type === 'score');
    render();
    if (map && !$('#mapView').classList.contains('hidden')) drawMarkers();
  }
  function saveLocal(json = JSON.stringify(all)) {
    localStorage.setItem(KEY, json);
    refreshData();
  }
  function save() { saveLocal(); queueSync(); }
  function touch(h) { h.updated = Date.now(); if (me) h.by = me; }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ---------- GitHub sync ----------
  const utf8ToB64 = (s) => {
    const bytes = new TextEncoder().encode(s);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  function b64ToUtf8(s) {
    if (Uint8Array.fromBase64) return new TextDecoder().decode(Uint8Array.fromBase64(s));
    const bin = atob(s);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  let sha = null, syncing = false, again = false, syncTimer = null, lastSync = 0;

  function setStatus(kind, text) {
    const p = $('#syncPill');
    p.className = 'sync-pill' + (kind === 'err' ? ' err' : '');
    p.textContent = text;
  }

  async function api(method, body) {
    const r = await fetch(REMOTE, {
      method,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 401) throw new Error('金鑰錯誤或過期');
    if (r.status === 403 || r.status === 404) throw new Error('金鑰沒有資料庫權限');
    return r;
  }

  function merge(a, b) {
    const ok = (h) => h && h.id && (h.name || h.type);
    const map = new Map(a.filter(ok).map((h) => [h.id, h]));
    for (const h of b.filter(ok)) {
      const cur = map.get(h.id);
      if (!cur || (h.updated || 0) > (cur.updated || 0)) map.set(h.id, h);
    }
    return [...map.values()];
  }

  function queueSync() { clearTimeout(syncTimer); syncTimer = setTimeout(sync, 400); }

  async function sync() {
    if (!token) { setStatus('off', '📴 未連線'); return; }
    if (syncing) { again = true; return; }
    const sessionToken = token;
    syncing = true;
    setStatus('busy', '🔄 同步中');
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const r = await api('GET');
        if (!r.ok) throw new Error('同步失敗 ' + r.status);
        const j = await r.json();
        if (token !== sessionToken) break;
        const remote = JSON.parse(b64ToUtf8(j.content));
        if (!Array.isArray(remote) || !j.sha) throw new Error('家庭資料格式錯誤');
        const firstSync = !sha;
        sha = j.sha;
        loadReference();
        const merged = merge(remote, all);
        const rmap = new Map(remote.map((h) => [h.id, h.updated || 0]));
        const needPush = merged.some((h) => rmap.get(h.id) !== (h.updated || 0));
        // Preserve expanded details, scroll position and drafts on a no-op sync.
        // Compare the full records, including edits made without a new timestamp.
        const json = JSON.stringify(merged);
        if (json !== JSON.stringify(all)) {
          all = merged;
          saveLocal(json);
        } else if (firstSync && map && !mapView.classList.contains('hidden')) {
          drawMarkers();
        }
        if (!needPush) break;
        const put = await api('PUT', {
          message: `更新看房資料${me ? '（' + me + '）' : ''}`,
          content: utf8ToB64(JSON.stringify(merged, null, 1)),
          sha,
        });
        if (token !== sessionToken) break;
        if (put.ok) { const stored = await put.json(); if (token === sessionToken) sha = stored.content.sha; break; }
        if (put.status !== 409 && put.status !== 422) throw new Error('上傳失敗 ' + put.status);
        // someone else saved at the same time: loop to re-fetch and merge
        if (attempt === 3) throw new Error('多人同時修改，請再同步');
      }
      if (token === sessionToken) {
        lastSync = Date.now();
        setStatus('ok', '☁️ 已同步');
      }
    } catch (e) {
      if (token === sessionToken) {
        if (sha && e.message.includes('金鑰')) clearHome();
        setStatus('err', '⚠️ ' + (e.message.includes('fetch') ? '離線' : e.message));
      }
    }
    syncing = false;
    if (!houses.length && $('#list [role="status"]')) render();
    if (again) { again = false; sync(); }
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  setInterval(() => { if (!document.hidden && Date.now() - lastSync > 45000) sync(); }, 15000);

  // ---------- helpers ----------
  const num = (v) => (v === '' || v == null || isNaN(+v) ? null : +v);
  // 價格計算：總價、坪數都先扣掉車位
  const netPrice = (h) => (h.price ? h.price - (h.parkPrice || 0) : null);
  const netSize = (h) => (h.size ? h.size - (h.parkSize || 0) : null);
  const ppp = (h) => (netPrice(h) && netSize(h) ? netPrice(h) / netSize(h) : null); // 單價（扣車位）
  const innerPpp = (h) => (netPrice(h) && h.inner ? netPrice(h) / h.inner : null); // 室內單價
  // 公設比＝公設（不含車位）÷ 權狀扣車位；沒填公設就用 1 −（室內＋附屬）÷ 權狀扣車位
  const sharePct = (h) => {
    const n = netSize(h);
    if (!n) return null;
    if (h.common) return (h.common / n) * 100;
    return h.inner ? (1 - (h.inner + (h.attach || 0)) / n) * 100 : null;
  };
  // 坪數檢查：車位＋室內＋附屬＋公設 應該等於權狀
  const AREA_PARTS = [['inner', '室內'], ['attach', '附屬'], ['common', '公設'], ['parkSize', '車位']];
  function areaCheck(h) {
    const got = AREA_PARTS.filter(([k]) => h[k]);
    if (!h.size || !got.length) return null;
    const sum = got.reduce((t, [k]) => t + h[k], 0);
    const diff = h.size - sum;
    const missing = AREA_PARTS.filter(([k]) => !h[k] && !(k === 'parkSize' && !h.parkPrice) && !(k === 'attach')).map(([, l]) => l);
    return { sum, diff, ok: Math.abs(diff) < 0.015, missing };
  }
  // 每月總管理費：有分項就加總，沒有就用填的總額
  const feeParts = (h) => [['建物', h.feeBuilding], ['汽車', h.feeCar], ['機車', h.feeMoto]].filter(([, v]) => v != null && v !== '');
  const feeTotal = (h) => {
    const p = feeParts(h);
    if (p.length) return p.reduce((t, [, v]) => t + (+v || 0), 0);
    return h.fee != null && h.fee !== '' ? h.fee : null;
  };

  // ---------- 月付試算（只存在記憶體，不存檔；重新打開就回到預設） ----------
  const LOAN_DEFAULT = { disc: 90, downPct: 20, downAmt: null, rate: 2.2, years: 30, grace: 0 };
  let loanCfg = { ...LOAN_DEFAULT };
  const dealOverride = new Map(); // houseId → 成交價（萬），這次打開網頁才有效
  const loanPlayed = () => dealOverride.size > 0 || Object.keys(LOAN_DEFAULT).some((k) => loanCfg[k] !== LOAN_DEFAULT[k]);
  function loanCalc(h) {
    if (!h.price) return null;
    const deal = dealOverride.has(h.id) ? dealOverride.get(h.id) : h.price * loanCfg.disc / 100;
    const down = Math.min(deal, loanCfg.downAmt != null ? loanCfg.downAmt : deal * loanCfg.downPct / 100);
    const loan = Math.max(0, deal - down); // 萬
    const r = loanCfg.rate / 1200, n = loanCfg.years * 12, g = Math.min(loanCfg.grace * 12, n - 12);
    const P = loan * 10000;
    const pay = r ? (P * r) / (1 - Math.pow(1 + r, -(n - g))) : P / (n - g); // 寬限期後本息平均攤還
    const payGrace = g ? P * r : null; // 寬限期內只繳利息
    const fee = feeTotal(h) || 0;
    return { deal, disc: (deal / h.price) * 100, down, loan, loanPct: deal ? (loan / deal) * 100 : 0, pay, payGrace, fee, total: pay + fee, cash: down + deal * 0.03 };
  }
  const monthly = (h) => { const c = loanCalc(h); return c ? c.total : null; };
  const wan = (yuan) => fmt(yuan / 10000, 1) + ' 萬';
  const discText = (d) => { const x = Math.round(d * 10) / 10; return x >= 100 ? '原價' : (x % 10 === 0 ? x / 10 : x) + ' 折'; };
  function loanRowHTML(h) {
    const c = loanCalc(h);
    if (!c) return '';
    return `<button class="loan-row ${loanPlayed() ? 'played' : ''}" data-act="loan">
      <span class="tag">試算 ›</span>💳 每月約 <b>${wan(c.total)}</b>${c.fee ? '<small>（含管理費）</small>' : ''}
      <span>成交 ${fmt(c.deal)} 萬（${discText(c.disc)}）・自備 ${fmt(c.down)} 萬・貸 ${fmt(c.loanPct)}%・${loanCfg.rate}%・${loanCfg.years} 年${loanCfg.grace ? `・寬限 ${loanCfg.grace} 年` : ''}</span>
    </button>`;
  }
  const HOME = { lat: 25.1231709, lng: 121.5026531, label: '老家・崇仁路一段159巷' };
  const mrtKey = h => walks.get(walkKey(h))?.routes?.operating[0]?.distanceMeters ?? null;
  const FIRMS = [['builder', '建商'], ['contractor', '營造廠'], ['architect', '建築師']];
  function firmsHTML(h) {
    const have = FIRMS.filter(([k]) => h[k]);
    if (!have.length) {
      return `<div class="firms empty-firms">🏗️ 建案背景：尚未查詢<span>（把物件網址貼給 AI 就會補上建商／營造廠／建築師）</span></div>`;
    }
    const flag = (k) => (h[k + 'Flag'] === 'warn' ? '⚠️ ' : h[k + 'Flag'] === 'good' ? '👍 ' : '');
    const first = (s) => { const m = String(s).match(/^[^。]*。?/); return m ? m[0] : s; };
    const hasMore = have.some(([k]) => h[k + 'Info'] && first(h[k + 'Info']) !== h[k + 'Info']);
    return `<div class="firms">
      <div class="firms-title">🏗️ 建案背景</div>
      ${have.map(([k, l]) => `<div class="firm ${h[k + 'Flag'] || ''}">
        <div class="firm-name"><span class="firm-role">${l}</span>${flag(k)}${esc(h[k])}</div>
        ${h[k + 'Info'] ? `<p>${esc(first(h[k + 'Info']))}</p>` : ''}
      </div>`).join('')}
      ${hasMore ? `<details><summary>看 AI 查到的完整說明</summary>
        ${have.filter(([k]) => h[k + 'Info']).map(([k, l]) => `<p><b>${l}：</b>${esc(h[k + 'Info'])}</p>`).join('')}
      </details>` : ''}
      ${h.researched ? `<div class="by">AI 查詢日期：${esc(h.researched)}</div>` : ''}
    </div>`;
  }
  // All listings use the same reference. The detail callback only exposes exit and length.
  let qiyan, referenceRequest;
  function loadReference() {
    if (!hasHome() || referenceRequest || qiyan) return;
    const request = referenceRequest = lookupWalk(HOME);
    request.ready.then(() => {
      if (!hasHome() || request !== referenceRequest) return;
      referenceRequest = null;
      const station = request.routes?.operating.find(s => s.name === '奇岩');
      qiyan = station ? {exit:station.exit.replace(/號出口$/, ''), distanceMeters:station.distanceMeters} : null;
      // Cached cards were drawn before the first authenticated response.
      const html = referenceHTML();
      document.querySelectorAll('#list .walking').forEach(row => {
        row.querySelector('.home-walk, .walk-info')?.remove();
        row.insertAdjacentHTML('beforeend', html);
      });
      if (atlas) {
        atlas.refreshHome?.();
        map.eachLayer(layer => { if (layer instanceof atlas.L.Popup) layer.update(); });
      }
    });
  }
  function homeWalk() {
    if (!hasHome()) return null;
    return qiyan && {exit:qiyan.exit, distanceMeters:qiyan.distanceMeters};
  }
  function referenceHTML() {
    if (!hasHome()) return '';
    const route = homeWalk();
    const exit = route ? ` ${esc(route.exit)} 號出口` : '';
    const time = route ? walking.walkText(route.distanceMeters) : referenceRequest ? '查詢步行路線中…' : '未取得步行路線';
    return `<div class="home-walk"><span>老家到奇岩站${exit}</span><strong>${esc(time)}</strong><small>沿路網估算，每分鐘 60–80 公尺，不含等紅燈</small></div>`;
  }
  // In-memory only. Identical points share pending and completed lookups, even
  // when a popup opens before the corresponding list card has finished loading.
  const walks = new Map();
  const walkKey = h => h.lat + ',' + h.lng;
  let walking;
  async function routesFor(point) {
    if (!walking) walking = await import('./atlas/walk.js?v=23');
    return walking.walkRoutes(point);
  }
  function lookupWalk(h) {
    const key = walkKey(h);
    const existing = walks.get(key);
    if (existing) return existing;
    const point = { lat:+h.lat, lng:+h.lng };
    const entry = {};
    entry.ready = routesFor(point).then(routes => {
      entry.routes = routes;
    }).catch(() => {
      entry.routes = null;
      if (walks.get(key) === entry) walks.delete(key);
    });
    walks.set(key, entry);
    return entry;
  }
  function stationHTML(routes) {
    if (routes === undefined) return '<span class="walk-note">正在計算捷運步行路線…</span>';
    if (!routes) return '<span class="walk-note">未取得捷運步行路線</span>';
    return [['operating','營運中'],['building','興建中']].map(([key,title]) => {
      const rows = routes[key].slice(0,2).map(stop => {
        const name = [stop.code,stop.name].filter(Boolean).join(' ');
        const note = [!stop.exit && stop.approx && '概略站位',stop.forecast].filter(Boolean).join(' · ');
        return `<div class="walk-stop"><span>${esc(name)}${stop.exit?` <small>${esc(stop.exit)}</small>`:''}</span><strong>${esc(walking.walkText(stop.distanceMeters))}</strong>
          ${note ? `<small>${esc(note)}</small>` : ''}</div>`;
      }).join('');
      return `<div class="walk-group ${key}"><b>${title}</b><div>${rows || '<span class="walk-note">5 公里內未取得步行路線</span>'}</div></div>`;
    }).join('');
  }
  function walkingHTML(h) {
    const ref = referenceHTML();
    if (!hasPoint(h)) return `<div class="walking"><span class="walk-note">${h.mrtStation ? '登錄站名 · '+esc(h.mrtStation)+' · ' : ''}尚未定位，無法計算步行路線</span>${ref}</div>`;
    const routes = walks.get(walkKey(h))?.routes;
    return `<div class="walking"><div class="walk-routes">${stationHTML(routes)}</div>${ref || '<small class="walk-note walk-info">沿路網估算步行時間，不含等紅燈。</small>'}</div>`;
  }
  async function fillWalk(row, h, popup) {
    const entry = lookupWalk(h);
    if (entry.routes === undefined) await entry.ready;
    // Leaflet may have replaced the popup contents after the home route arrived.
    if (popup) row = popup.getElement()?.querySelector('.walk-routes');
    if (!row?.isConnected || entry !== (walks.get(walkKey(h)) ?? entry)) return;
    row.innerHTML = stationHTML(entry.routes);
    if (popup && entry.routes) popup.update();
  }
  const walkTargets = new WeakMap();
  const walkObserver = 'IntersectionObserver' in window
    ? new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || !target.isConnected) continue;
        walkObserver.unobserve(target);
        fillWalk(target.querySelector('.walk-routes'), walkTargets.get(target));
      }
    }, { rootMargin: '750px 0px' })
    : null;
  function hydrateWalks(main, list) {
    const sortByWalk = $('#sort').value === 'mrt';
    const first = main.firstElementChild;
    const pending = [];
    list.forEach((h,i) => {
      if (!hasPoint(h) || walks.get(walkKey(h))?.routes) return;
      const card = main.children[i];
      if (i > 0 && walkObserver && !sortByWalk) {
        walkTargets.set(card, h);
        walkObserver.observe(card);
      } else {
        pending.push(fillWalk(card.querySelector('.walk-routes'), h));
      }
    });
    if (!sortByWalk || !pending.length) return;
    Promise.all(pending).then(() => {
      if (first !== main.firstElementChild || $('#sort').value !== 'mrt') return;
      const cards = new Map([...main.children].map(card => [card.dataset.id, card]));
      for (const h of visible()) {
        const card = cards.get(String(h.id));
        if (card) main.append(card);
      }
    });
  }
  const numberFormats = [0, 1, 2].map(maximumFractionDigits => new Intl.NumberFormat('zh-TW', { maximumFractionDigits }));
  const fmt = (n, d = 0) => (n == null ? '—' : numberFormats[d].format(n));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STATUS = { todo: '待看', visited: '已看', pass: '不考慮' };
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2000);
  }

  // ---------- render list ----------
  function visible() {
    const q = $('#search').value.trim().toLowerCase();
    let list = houses.filter((h) => {
      if (filter === 'pass') { if (h.status !== 'pass') return false; }
      else if (h.status === 'pass') return false; // 不考慮的只在「封存」看得到
      if (filter === 'fav' && !h.fav) return false;
      if (['visited', 'todo'].includes(filter) && h.status !== filter) return false;
      if (q) {
        const cm = comments.filter((c) => c.houseId === h.id).map((c) => c.by + ' ' + c.text);
        const hay = [h.name, h.address, h.notes, h.pros, h.cons, h.who, h.layout, h.mrtStation, h.builder, h.contractor, h.architect, ...cm].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const nullLast = (a, b, f, dir = 1) => {
      const x = f(a), y = f(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (x - y) * dir;
    };
    const s = $('#sort').value;
    if (s === 'price') list.sort((a, b) => nullLast(a, b, (h) => h.price));
    else if (s === 'ppp') list.sort((a, b) => nullLast(a, b, ppp));
    else if (s === 'inner') list.sort((a, b) => nullLast(a, b, innerPpp));
    else if (s === 'share') list.sort((a, b) => nullLast(a, b, sharePct));
    else if (s === 'mrt') list.sort((a, b) => nullLast(a, b, mrtKey));
    else if (s === 'size') list.sort((a, b) => nullLast(a, b, (h) => h.size, -1));
    else if (s === 'monthly') list.sort((a, b) => nullLast(a, b, monthly));
    else if (s === 'rating') list.sort((a, b) => nullLast(a, b, (h) => scoreOf(h.id).overall, -1));
    else list.sort((a, b) => (b.created || 0) - (a.created || 0));
    return list;
  }

  let pendingRender = false;
  function render() {
    // 有人正在打留言時先不要重畫，免得打到一半的字被洗掉
    const ae = document.activeElement;
    if (ae && ae.closest && ae.closest('.cmt-form') && ae.value) { pendingRender = true; return; }
    pendingRender = false;
    // tab counts
    const counts = {
      all: houses.filter((h) => h.status !== 'pass').length,
      fav: houses.filter((h) => h.fav && h.status !== 'pass').length,
      visited: houses.filter((h) => h.status === 'visited').length,
      todo: houses.filter((h) => h.status === 'todo').length,
      pass: houses.filter((h) => h.status === 'pass').length,
    };
    document.querySelectorAll('#tabs button').forEach((b) => {
      const f = b.dataset.filter;
      b.classList.toggle('active', f === filter);
      if (!b.dataset.label) b.dataset.label = b.textContent;
      b.innerHTML = `${b.dataset.label}<span class="count"> ${counts[f]}</span>`;
    });

    const list = visible();
    const priced = list.filter((h) => h.price);
    if (priced.length) {
      const avg = priced.reduce((s, h) => s + h.price, 0) / priced.length;
      const pp = list.map(ppp).filter((x) => x != null);
      const avgP = pp.length ? pp.reduce((a, b) => a + b, 0) / pp.length : null;
      $('#summary').textContent = `${list.length} 間 · 平均總價 ${fmt(avg)} 萬` + (avgP ? ` · 平均單價 ${fmt(avgP, 1)} 萬/坪` : '');
    } else {
      $('#summary').textContent = list.length ? `${list.length} 間` : '';
    }

    const main = $('#list');
    walkObserver?.disconnect();
    io?.disconnect();
    if (!houses.length) {
      if (token && !sha && syncing) {
        main.innerHTML = '<div class="empty" role="status">正在同步家庭清單…</div>';
        return;
      }
      if (token && !sha && $('#syncPill').classList.contains('err')) {
        main.innerHTML = '<div class="empty" role="status">尚未取得家庭清單，請點上方同步狀態重試。</div>';
        return;
      }
      main.innerHTML = token
        ? `<div class="empty">還沒有任何物件<br>按下方「＋ 新增」開始記錄</div>`
        : `<div class="empty">還沒連上家庭資料<br><button class="wide primary" id="emptySetup">輸入家庭金鑰</button></div>`;
      if (!token) $('#emptySetup').onclick = openMenu;
      return;
    }
    if (!list.length) { main.innerHTML = `<div class="empty">沒有符合的物件</div>`; return; }

    main.innerHTML = list.map(cardHTML).join('');
    hydrateWalks(main, list);
    hydratePhotos(main);
  }

  // 3/2/2 → 大字「3房」＋小字「2廳2衛」
  function layoutCell(l) {
    const m = String(l || '').match(/^(\d+)\D+(\d+)\D+(\d+)/);
    if (m) return [`${m[2]}廳${m[3]}衛`, `${m[1]}房`, ''];
    return ['格局', l ? esc(l) : null, ''];
  }
  function statsHTML(h) {
    const sp = sharePct(h), ns = netSize(h), ft = feeTotal(h);
    const cells = [
      ['權狀', h.size ? fmt(h.size, 2) : null, ''],
      ['扣車位', h.parkSize && ns ? fmt(ns, 2) : null, 'hl'],
      ['室內', h.inner ? fmt(h.inner, 2) : null, 'hl'],
      ['公設比', sp != null ? fmt(sp, 1) + '%' : null, sp == null ? '' : sp > 35 ? 'bad' : sp < 30 ? 'good' : 'hl'],
      layoutCell(h.layout),
      ['樓層', h.floor ? esc(h.floor) : null, ''],
      ['屋齡', h.age != null && h.age !== '' ? esc(h.age) + '年' : null, ''],
      ['車位', h.parking ? esc(h.parking) : null, ''],
    ];
    return `<div class="stats">${cells.map(([k, v, c]) => `<div class="stat ${v == null ? 'na' : c}"><b class="${v && String(v).replace(/<[^>]+>/g, '').length > 4 ? 'sm' : ''}">${v ?? '—'}</b><span>${k}</span></div>`).join('')}</div>`
      + areaHTML(h)
      + (ft != null ? `<div class="fee-row">💰 管理費 <b>${ft ? fmt(ft) + ' 元/月' : '無'}</b>${feeParts(h).length ? `<span>${feeParts(h).map(([k, v]) => `${k} ${fmt(+v || 0)}`).join('＋')}</span>` : ''}</div>` : '');
  }

  // 坪數組成條：室內／附屬／公設／車位，加總對不上權狀就警告
  function areaHTML(h) {
    const c = areaCheck(h);
    if (!c) return '';
    const segs = AREA_PARTS.filter(([k]) => h[k]);
    return `<div class="area">
      <div class="area-bar">${segs.map(([k]) => `<i class="a-${k}" style="flex:${h[k]}"></i>`).join('')}</div>
      <div class="area-legend">${AREA_PARTS.filter(([k]) => h[k] || k !== 'parkSize').map(([k, l]) => `<span><i class="a-${k}"></i>${l} <b>${h[k] ? fmt(h[k], 2) : '—'}</b></span>`).join('')}</div>
      <div class="area-sum ${c.ok ? 'ok' : 'warn'}">${c.ok
        ? `✓ 加總 ${fmt(c.sum, 2)} ＝ 權狀`
        : `⚠️ 加總 ${fmt(c.sum, 2)}，和權狀差 ${fmt(Math.abs(c.diff), 2)} 坪${c.missing.length ? `（${c.missing.join('、')}未填）` : ''}`}</div>
    </div>`;
  }

  const timeFormat = new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  function shortTime(t) {
    const date = new Date(t);
    return Number.isFinite(+date) ? timeFormat.format(date) : '—';
  }
  function commentsHTML(h) {
    const list = comments.filter((c) => c.houseId === h.id);
    return `<div class="comments">
      <div class="cmt-title">💬 家人留言${list.length ? ` (${list.length})` : ''}</div>
      ${list.map((c) => `<div class="cmt">
        <span class="cmt-who">${esc(c.by || '?')}</span>
        <span class="cmt-text">${esc(c.text)}</span>
        <span class="cmt-time">${shortTime(c.created)}</span>
        ${c.by === me ? `<button class="cmt-del" data-cdel="${c.id}" aria-label="刪除留言">✕</button>` : ''}
      </div>`).join('')}
      <form class="cmt-form" data-hid="${h.id}">
        <input name="text" placeholder="${me ? esc(me) + '，' : ''}寫下你的看法…" autocomplete="off" enterkeyhint="send">
        <button type="submit">送出</button>
      </form>
    </div>`;
  }

  const scoreCls = (v) => (v == null ? 'na' : v >= 8 ? 'good' : v < 6 ? 'bad' : '');
  function scoreHTML(h) {
    const sc = scoreOf(h.id);
    const mine = sc.list.some((s) => s.by === me);
    return `<div class="score-box">
      <div class="score-main ${scoreCls(sc.overall)}">
        <b>${sc.overall != null ? fmt(sc.overall, 1) : '—'}</b><span>/10<br>${sc.n ? sc.n + ' 人評' : '還沒人評'}</span>
      </div>
      <div class="score-cats">${CATS.map(([k, label]) => `<div class="${scoreCls(sc.cat[k])}"><span>${label}</span><b>${sc.cat[k] != null ? fmt(sc.cat[k], 1) : '—'}</b></div>`).join('')}</div>
      <button class="score-btn" data-act="score">${mine ? '✏️ 改我的評分' : '⭐ 我來評分'}</button>
    </div>`;
  }

  function directListingURL(url, houseId) {
    const listing = /^r591(\d+)$/.exec(houseId);
    if (listing && /^https?:\/\/(?:591\.to|line-liff\.591\.com\.tw)(?:[/:?#]|$)/i.test(url)) {
      return `https://sale.591.com.tw/home/house/detail/2/${listing[1]}.html`;
    }
    return url;
  }

  // 了解更多：細節文字＋資料來源連結（AI 查的行情、坪數細項等）
  function moreHTML(h) {
    const src = Array.isArray(h.sources) ? h.sources.filter((s) => s && s.url && /^https?:\/\//.test(s.url)) : [];
    if (!h.more && !src.length) return '';
    return `<details class="more">
      <summary>📖 了解更多${src.length ? `<span>${src.length} 個資料來源</span>` : ''}</summary>
      ${h.more ? `<div class="more-text">${esc(h.more)}</div>` : ''}
      ${src.length ? `<div class="more-src">${src.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">🔗 ${esc(s.name || s.url)}</a>`).join('')}</div>` : ''}
    </details>`;
  }

  function cardHTML(h) {
    const p = ppp(h), ip = innerPpp(h);
    const stars = h.rating ? `<span class="stars-view">${'★'.repeat(h.rating)}${'☆'.repeat(5 - h.rating)}</span>` : '';
    return `
    <article class="card st-${h.status}" data-id="${esc(h.id)}">
      <div class="card-head">
        <div class="card-title">${esc(h.name)}</div>
        <button class="fav-btn ${h.fav ? 'on' : ''}" data-act="fav" aria-label="喜歡">❤️</button>
      </div>
      <div class="meta meta-top">
        <span class="chip status-${h.status}">${STATUS[h.status]}</span>
        ${h.date ? `<span class="chip">📅 ${esc(h.date)}</span>` : ''}
        ${h.who ? `<span class="chip">👤 ${esc(h.who)}</span>` : ''}
      </div>
      ${h.address ? (h.status === 'pass' ? `<span class="addr">📍 ${esc(h.address)}</span>` : `<button type="button" class="addr" data-act="map">📍 ${esc(h.address)}</button>`) : ''}
      ${walkingHTML(h)}
      <div class="price-row">
        <span class="price">${h.price ? fmt(h.price) + ' 萬' : '未填價格'}</span>
        ${h.parkPrice ? `<span class="ppp">含車位 ${fmt(h.parkPrice)} 萬</span>` : ''}
      </div>
      ${statsHTML(h)}
      ${p || ip ? `<div class="unit-row">
        ${p ? `<div><b>${fmt(p, 1)}</b> 萬/坪<span>單價${h.parkPrice || h.parkSize ? '（不含車位）' : ''}</span></div>` : ''}
        ${ip ? `<div><b>${fmt(ip, 1)}</b> 萬/坪<span>室內實際單價</span></div>` : ''}
      </div>` : ''}
      ${loanRowHTML(h)}
      ${photosHTML(h)}
      ${commentsHTML(h)}
      ${h.pros ? `<div class="pc"><b>👍</b> ${esc(h.pros)}</div>` : ''}
      ${h.cons ? `<div class="pc"><b>👎</b> ${esc(h.cons)}</div>` : ''}
      ${h.notes ? (h.notes.length > 40
        ? `<details class="pc notes"><summary><b>📝</b> ${esc(h.notes.slice(0, 28))}…</summary>${esc(h.notes)}</details>`
        : `<div class="pc"><b>📝</b> ${esc(h.notes)}</div>`) : ''}
      ${moreHTML(h)}
      ${firmsHTML(h)}
      <div class="card-actions">
        <button data-act="edit">✏️ 編輯</button>
        ${h.status !== 'pass' ? `<button data-act="map">🗺️ 地圖</button>` : ''}
        ${h.status === 'pass' ? `<button data-act="restore" class="restore">↩️ 恢復追蹤</button>` : h.status !== 'visited' ? `<button data-act="visited">✅ 已看</button>` : ''}
        ${h.link ? `<a href="${esc(directListingURL(h.link, h.id))}" target="_blank" rel="noopener">🔗 物件頁</a>` : ''}
      </div>
      ${h.status !== 'pass' ? `<button class="archive-btn" data-act="archive">🗄️ 不考慮，移到封存</button>` : ''}
      ${h.updated ? `<div class="by">最後修改：${h.by ? esc(h.by) + ' · ' : ''}${shortTime(h.updated)}</div>` : ''}
    </article>`;
  }

  $('#list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ph]');
    if (b) openLightbox(b.dataset.ph, +b.dataset.i);
  });

  $('#list').addEventListener('focusout', () => {
    if (pendingRender) setTimeout(() => { if (pendingRender) render(); }, 300);
  });

  $('#list').addEventListener('submit', (e) => {
    const f = e.target.closest('.cmt-form');
    if (!f) return;
    e.preventDefault();
    const text = f.text.value.trim();
    if (!text) return;
    if (!me) {
      const n = prompt('你是誰？（例如：妹、媽）');
      if (!n || !n.trim()) return;
      me = n.trim(); localStorage.setItem('ht-me', me);
    }
    f.text.value = '';
    f.text.blur();
    const c = { id: uid(), type: 'comment', houseId: f.dataset.hid, text, created: Date.now() };
    touch(c);
    all.push(c);
    save();
    toast('已留言');
  });

  $('#list').addEventListener('click', (e) => {
    const del = e.target.closest('[data-cdel]');
    if (del) {
      const c = all.find((x) => x.id === del.dataset.cdel);
      if (c && confirm('刪除這則留言？')) { c.deleted = true; touch(c); save(); }
      return;
    }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('.card').dataset.id;
    const h = houses.find((x) => x.id === id);
    if (!h) return;
    const act = btn.dataset.act;
    if (act === 'fav') { h.fav = !h.fav; touch(h); save(); toast(h.fav ? '已加入喜歡 ❤️' : '已取消喜歡'); }
    if (act === 'archive') {
      if (!confirm(`「${h.name}」不考慮了？
會從清單和地圖移除，之後可在「🗄️ 封存」找到或恢復。`)) return;
      h.prevStatus = h.status; h.status = 'pass'; touch(h); save(); toast('已移到封存');
    }
    if (act === 'restore') { h.status = h.prevStatus && h.prevStatus !== 'pass' ? h.prevStatus : (h.date ? 'visited' : 'todo'); touch(h); save(); toast('已恢復追蹤'); }
    if (act === 'visited') { h.status = 'visited'; h.date = h.date || new Date().toISOString().slice(0, 10); touch(h); save(); toast('標記為已看'); }
    if (act === 'edit') openEdit(h);
    if (act === 'map') openMap(h.id);
    if (act === 'score') openScore(h);
    if (act === 'loan') openLoan(h);
  });

  document.querySelectorAll('#tabs button').forEach((b) =>
    b.addEventListener('click', () => { filter = b.dataset.filter; render(); })
  );
  $('#search').addEventListener('input', render);
  $('#sort').addEventListener('change', render);

  // ---------- edit dialog ----------
  const form = $('#editForm');
  const dlg = $('#editDlg');
  const starBox = $('#starInput');
  starBox.innerHTML = [1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}">★</button>`).join('');
  function setStars(n) {
    form.rating.value = n || '';
    starBox.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.n <= (n || 0)));
  }
  starBox.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const n = +b.dataset.n;
    setStars(+form.rating.value === n ? 0 : n);
  });

  function openEdit(h) {
    editingId = h ? h.id : null;
    form.reset();
    $('#dlgTitle').textContent = h ? '編輯物件' : '新增物件';
    $('#delBtn').style.visibility = h ? 'visible' : 'hidden';
    const d = h || { status: 'todo' };
    for (const el of form.elements) {
      if (!el.name || el.name === 'rating') continue;
      if (el.type === 'checkbox') el.checked = !!d[el.name];
      else el.value = d[el.name] ?? '';
    }
    setStars(d.rating || 0);
    formLive();
    dlg.showModal();
  }

  // 表單即時：權狀扣車位、坪數加總檢查、管理費自動加總
  function formLive() {
    const v = (n) => num(form[n].value);
    const d = { size: v('size'), parkSize: v('parkSize'), parkPrice: v('parkPrice'), inner: v('inner'), attach: v('attach'), common: v('common') };
    const ns = netSize(d);
    $('#netSizeOut').textContent = ns ? fmt(ns, 2) + ' 坪' : '—';
    const c = areaCheck(d), el = $('#areaCheck');
    el.className = 'area-check ' + (c ? (c.ok ? 'ok' : 'warn') : '');
    el.textContent = !c ? '' : c.ok ? `✓ ②＋③＋④＋⑤ ＝ ${fmt(c.sum, 2)}，和權狀相符`
      : `⚠️ ②＋③＋④＋⑤ ＝ ${fmt(c.sum, 2)}，和權狀${c.diff > 0 ? '還差' : '多了'} ${fmt(Math.abs(c.diff), 2)} 坪`;
    const f = { feeBuilding: v('feeBuilding'), feeCar: v('feeCar'), feeMoto: v('feeMoto') };
    if (feeParts(f).length) form.fee.value = feeTotal(f);
    form.fee.readOnly = feeParts(f).length > 0;
  }
  form.addEventListener('input', (e) => { if (e.target.name && e.target.type === 'number') formLive(); });

  // ---------- 月付試算視窗 ----------
  const loanDlg = $('#loanDlg'), lf = $('#loanForm');
  let loanHouse = null;
  const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
  function openLoan(h) {
    loanHouse = h;
    $('#loanName').textContent = h.name;
    $('#loanAsk').textContent = `開價 ${fmt(h.price)} 萬${h.parkPrice ? `（含車位 ${fmt(h.parkPrice)} 萬）` : ''}`;
    loanFill();
    loanDlg.showModal();
  }
  function loanFill(skip) {
    const h = loanHouse, c = loanCalc(h);
    const set = (n, v) => { if (n !== skip) lf[n].value = v; };
    const d = round(c.disc);
    set('disc', d % 10 === 0 ? d / 10 : d);
    set('deal', round(c.deal, 0));
    set('downPct', round((c.down / c.deal) * 100));
    set('downAmt', round(c.down, 0));
    set('rate', loanCfg.rate);
    set('years', loanCfg.years);
    set('grace', loanCfg.grace);
    $('#loanPctOut').textContent = fmt(c.loanPct, 1) + '%';
    $('#loanAmtOut').textContent = fmt(c.loan) + ' 萬';
    const yrsAfter = loanCfg.years - (c.payGrace != null ? loanCfg.grace : 0);
    $('#loanResult').innerHTML = `
      <div>每月總支出</div><div class="big">${wan(c.total)}</div>
      <table>
        ${c.payGrace != null ? `<tr><td>寬限期 ${loanCfg.grace} 年內房貸（只繳利息）</td><td>${wan(c.payGrace)}</td></tr>
        <tr class="sub"><td>寬限期內每月總支出（含管理費）</td><td>${wan(c.payGrace + c.fee)}</td></tr>` : ''}
        <tr><td>每月房貸${c.payGrace != null ? `（之後 ${yrsAfter} 年）` : ''}</td><td>${wan(c.pay)}</td></tr>
        <tr><td>管理費</td><td>${c.fee ? fmt(c.fee) + ' 元' : '未填'}</td></tr>
        <tr class="sub"><td>總利息（約）</td><td>${fmt(((c.payGrace || 0) * loanCfg.grace * 12 + c.pay * yrsAfter * 12 - c.loan * 10000) / 10000)} 萬</td></tr>
        <tr><td>要準備的現金（自備款＋約 3% 稅費仲介費）</td><td>${fmt(c.cash)} 萬</td></tr>
      </table>`;
  }
  lf.addEventListener('input', (e) => {
    const n = e.target.name, v = num(e.target.value), h = loanHouse;
    if (!n) return;
    if (n === 'disc' && v > 0) dealOverride.set(h.id, h.price * (v <= 10 ? v * 10 : v) / 100);
    if (n === 'deal' && v > 0) dealOverride.set(h.id, v);
    if (n === 'downPct' && v != null) { loanCfg.downPct = Math.min(100, v); loanCfg.downAmt = null; }
    if (n === 'downAmt' && v != null) loanCfg.downAmt = v;
    if (n === 'rate' && v != null) loanCfg.rate = v;
    if (n === 'years') loanCfg.years = +e.target.value;
    if (n === 'grace') loanCfg.grace = +e.target.value;
    loanFill(n);
  });
  $('#loanReset').onclick = () => { loanCfg = { ...LOAN_DEFAULT }; dealOverride.clear(); loanFill(); toast('已回到預設'); };
  loanDlg.addEventListener('close', () => { loanHouse = null; render(); if (!$('#compare').classList.contains('hidden')) renderCompare(); });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const data = {
      name: fd.get('name').trim(),
      address: fd.get('address').trim(),
      price: num(fd.get('price')),
      size: num(fd.get('size')),
      layout: fd.get('layout').trim(),
      floor: fd.get('floor').trim(),
      age: num(fd.get('age')),
      parking: fd.get('parking').trim(),
      fee: num(fd.get('fee')),
      date: fd.get('date'),
      status: fd.get('status'),
      fav: form.fav.checked,
      rating: num(fd.get('rating')) || 0,
      who: fd.get('who').trim(),
      link: fd.get('link').trim(),
      pros: fd.get('pros').trim(),
      cons: fd.get('cons').trim(),
      notes: fd.get('notes').trim(),
      parkPrice: num(fd.get('parkPrice')),
      parkSize: num(fd.get('parkSize')),
      inner: num(fd.get('inner')),
      attach: num(fd.get('attach')),
      common: num(fd.get('common')),
      feeBuilding: num(fd.get('feeBuilding')),
      feeCar: num(fd.get('feeCar')),
      feeMoto: num(fd.get('feeMoto')),
      mrtStation: fd.get('mrtStation').trim(),
      mrtWalk: num(fd.get('mrtWalk')),
      mrtMeters: num(fd.get('mrtMeters')),
      builder: fd.get('builder').trim(),
      contractor: fd.get('contractor').trim(),
      architect: fd.get('architect').trim(),
    };
    if (feeParts(data).length) data.fee = feeTotal(data);
    touch(data);
    let h;
    if (editingId) {
      h = all.find((x) => x.id === editingId);
      if (h.address !== data.address) { h.lat = null; h.lng = null; }
      Object.assign(h, data);
    } else {
      h = { id: uid(), created: Date.now(), ...data };
      all.push(h);
    }
    dlg.close();
    save();
    toast('已儲存');
    if (h.address && h.lat == null) geocode(h);
  });

  // ---------- photos ----------
  // 照片存在私人資料庫 photos/<房屋id>/<照片id>.jpg（大圖 1600px）與 _t.jpg（縮圖 400px）
  // 上傳前在手機上自動縮圖，不用手動處理
  const DATA_API = 'https://api.github.com/repos/ctselin/house-tracker-data/contents/';
  const photoURL = new Map(); // path -> blob URL（這次開網頁的記憶體快取）
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function ghFile(method, path, body, accept) {
    return fetch(DATA_API + path.split('/').map(encodeURIComponent).join('/'), {
      method,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, Accept: accept || 'application/vnd.github+json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  async function loadPhoto(path) {
    if (photoURL.has(path)) return photoURL.get(path);
    const cache = 'caches' in window ? await caches.open('ht-photos').catch(() => null) : null;
    const key = location.origin + '/__photo/' + path;
    let blob;
    const hit = cache && (await cache.match(key));
    if (hit) blob = await hit.blob();
    else {
      const r = await ghFile('GET', path, null, 'application/vnd.github.raw');
      if (!r.ok) throw new Error('photo ' + r.status);
      blob = await r.blob();
      if (cache) cache.put(key, new Response(blob, { headers: { 'Content-Type': 'image/jpeg' } })).catch(() => {});
    }
    const url = URL.createObjectURL(blob);
    photoURL.set(path, url);
    return url;
  }
  function fillImg(img) {
    loadPhoto(img.dataset.photo)
      .then((u) => { img.src = u; img.classList.add('ok'); })
      .catch(() => img.classList.add('err'));
  }
  const io = 'IntersectionObserver' in window
    ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); fillImg(e.target); } }), { rootMargin: '300px' })
    : null;
  function hydratePhotos(root) {
    root.querySelectorAll('img[data-photo]:not([src])').forEach((img) => {
      const u = photoURL.get(img.dataset.photo);
      if (u) { img.src = u; img.classList.add('ok'); }
      else if (io) io.observe(img);
      else fillImg(img);
    });
  }

  function photosHTML(h) {
    const list = photos.filter((p) => p.houseId === h.id);
    return `<div class="photos">
      <div class="photo-strip">
        ${list.map((p, i) => `<button type="button" class="ph" data-ph="${h.id}" data-i="${i}"><img data-photo="${esc(p.thumb || p.path)}" alt=""></button>`).join('')}
        <label class="ph-add">📷<span>${list.length ? '加照片' : '上傳照片'}</span><input type="file" accept="image/*" multiple data-upload="${h.id}" hidden></label>
      </div>
    </div>`;
  }

  // 自動縮圖：最長邊縮到 max px，轉成 JPEG
  async function shrink(file, max, quality) {
    let src;
    try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch {
      src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
    }
    const w0 = src.width, h0 = src.height, s = Math.min(1, max / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.round(w0 * s); c.height = Math.round(h0 * s);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('縮圖失敗'))), 'image/jpeg', quality));
  }
  const blobB64 = (b) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = rej;
    r.readAsDataURL(b);
  });
  async function putFile(path, blob, message) {
    const content = await blobB64(blob);
    for (let i = 0; i < 5; i++) {
      const r = await ghFile('PUT', path, { message, content });
      if (r.ok) return;
      if (r.status === 401) throw new Error('金鑰錯誤');
      if (r.status === 403 || r.status === 404) throw new Error('金鑰沒有權限');
      await sleep(700 * (i + 1)); // 家人同時上傳時 GitHub 會回 409，稍等重試
    }
    throw new Error('上傳失敗，請再試一次');
  }
  let uploading = false;
  async function uploadPhotos(hid, files) {
    if (!token) { toast('要先輸入家庭金鑰才能上傳照片'); return; }
    if (!askName()) return;
    const list = [...files].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name));
    if (!list.length) return;
    if (uploading) { toast('上一批照片還在上傳中'); return; }
    uploading = true;
    let done = 0;
    for (const f of list) {
      toast(`上傳照片 ${done + 1}/${list.length}…`);
      try {
        const id = uid();
        const big = await shrink(f, 1600, 0.82);
        const small = await shrink(f, 400, 0.7);
        const base = `photos/${hid}/${id}`;
        await putFile(base + '.jpg', big, `照片：${hid}`);
        await putFile(base + '_t.jpg', small, `縮圖：${hid}`);
        photoURL.set(base + '.jpg', URL.createObjectURL(big));
        photoURL.set(base + '_t.jpg', URL.createObjectURL(small));
        const p = { id: 'ph_' + id, type: 'photo', houseId: hid, path: base + '.jpg', thumb: base + '_t.jpg', created: Date.now(), kb: Math.round(big.size / 1024) };
        touch(p);
        all.push(p);
        save();
        done++;
      } catch (e) {
        toast(`第 ${done + 1} 張上傳失敗：${e.message}`);
        await sleep(1500);
      }
    }
    uploading = false;
    if (done) toast(`已上傳 ${done} 張照片 📷`);
  }
  $('#list').addEventListener('change', (e) => {
    const inp = e.target.closest('input[data-upload]');
    if (inp && inp.files.length) uploadPhotos(inp.dataset.upload, inp.files);
  });

  // ---------- photo viewer ----------
  let lbList = [], lbIdx = 0;
  function openLightbox(hid, i) {
    lbList = photos.filter((p) => p.houseId === hid);
    if (!lbList.length) return;
    lbIdx = i;
    $('#lightbox').classList.remove('hidden');
    showLb();
  }
  function showLb() {
    const p = lbList[lbIdx];
    if (!p) { closeLb(); return; }
    const img = $('#lbImg');
    img.src = photoURL.get(p.path) || photoURL.get(p.thumb) || '';
    if (!photoURL.has(p.path)) loadPhoto(p.path).then((u) => { if (lbList[lbIdx] === p) img.src = u; }).catch(() => {});
    $('#lbInfo').textContent = `${lbIdx + 1} / ${lbList.length}${p.by ? '・' + p.by : ''}・${shortTime(p.created)}`;
    $('#lbPrev').style.visibility = lbIdx > 0 ? 'visible' : 'hidden';
    $('#lbNext').style.visibility = lbIdx < lbList.length - 1 ? 'visible' : 'hidden';
  }
  function closeLb() { $('#lightbox').classList.add('hidden'); $('#lbImg').removeAttribute('src'); }
  $('#lbClose').onclick = closeLb;
  $('#lbPrev').onclick = () => { if (lbIdx > 0) { lbIdx--; showLb(); } };
  $('#lbNext').onclick = () => { if (lbIdx < lbList.length - 1) { lbIdx++; showLb(); } };
  let tx = null;
  $('#lightbox').addEventListener('touchstart', (e) => { tx = e.touches[0].clientX; }, { passive: true });
  $('#lightbox').addEventListener('touchend', (e) => {
    if (tx == null) return;
    const dx = e.changedTouches[0].clientX - tx; tx = null;
    if (dx > 50) $('#lbPrev').click(); else if (dx < -50) $('#lbNext').click();
  });
  $('#lbDel').onclick = async () => {
    const p = lbList[lbIdx];
    if (!p || !confirm('刪除這張照片？')) return;
    const rec = all.find((x) => x.id === p.id);
    if (rec) { rec.deleted = true; touch(rec); save(); }
    lbList.splice(lbIdx, 1);
    if (lbIdx >= lbList.length) lbIdx = lbList.length - 1;
    if (lbList.length) showLb(); else closeLb();
    toast('照片已刪除');
    // 順手把檔案也刪掉，省空間（失敗也沒關係）
    for (const path of [p.path, p.thumb]) {
      try {
        const r = await ghFile('GET', path);
        if (r.ok) { const j = await r.json(); await ghFile('DELETE', path, { message: '刪除照片', sha: j.sha }); }
      } catch {}
    }
  };

  // ---------- family scores ----------
  const scoreDlg = $('#scoreDlg');
  let scoringId = null, draft = {};
  function askName() {
    if (me) return true;
    const n = prompt('你是誰？（例如：妹、媽）');
    if (!n || !n.trim()) return false;
    me = n.trim(); localStorage.setItem('ht-me', me);
    return true;
  }
  function drawScoreRows() {
    $('#scoreRows').innerHTML = CATS.map(([k, label]) => `
      <div class="sc-row"><div class="sc-label">${label}<b>${draft[k] ?? ''}</b></div>
        <div class="sc-btns" data-cat="${k}">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) =>
          `<button type="button" data-n="${n}" class="${draft[k] === n ? 'on' : ''} ${draft[k] != null && n <= draft[k] ? 'fill' : ''}">${n}</button>`).join('')}</div>
      </div>`).join('');
  }
  function openScore(h) {
    if (!askName()) return;
    scoringId = h.id;
    const mine = scores.find((s) => s.houseId === h.id && s.by === me);
    draft = { ...(mine ? mine.s : {}) };
    $('#scoreHouse').textContent = h.name;
    $('#scoreWho').textContent = me;
    drawScoreRows();
    const others = scoreOf(h.id).list.filter((s) => s.by !== me);
    $('#scoreOthers').innerHTML = others.length
      ? '<div class="cmt-title">其他人的評分</div>' + others.map((s) => `<div class="sc-other"><b>${esc(s.by)}</b> ${CATS.filter(([k]) => s.s[k] != null).map(([k, l]) => `${l} ${s.s[k]}`).join('・')}</div>`).join('')
      : '';
    scoreDlg.showModal();
  }
  $('#scoreRows').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-n]'); if (!b) return;
    const k = b.parentElement.dataset.cat, n = +b.dataset.n;
    if (draft[k] === n) delete draft[k]; else draft[k] = n;
    drawScoreRows();
  });
  $('#scoreCancel').onclick = () => scoreDlg.close();
  $('#scoreForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = `score_${scoringId}_${me}`;
    let s = all.find((x) => x.id === id);
    if (!s) { s = { id, type: 'score', houseId: scoringId, created: Date.now() }; all.push(s); }
    s.s = { ...draft };
    s.deleted = !Object.keys(draft).length;
    touch(s);
    scoreDlg.close();
    save();
    toast('評分已儲存');
  });

  // 用地址找地圖座標（OpenStreetMap），找不到門牌就退到巷、路
  async function geocode(h) {
    const a = h.address;
    const tries = [a, a.replace(/\d+(-\d+)?號.*$/, ''), a.replace(/\d+(巷|弄).*$/, ''), a.replace(/[一二三四五六七八九十]段.*$/, '')]
      .map((s) => s.trim()).filter((s, i, arr) => s && arr.indexOf(s) === i);
    for (const q of tries) {
      try {
        const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=tw&q=' + encodeURIComponent(q));
        const j = await r.json();
        if (j[0]) {
          h.lat = +j[0].lat; h.lng = +j[0].lon; h.approx = q !== a;
          touch(h); save();
          toast(h.approx ? '已大約定位，可在地圖上調整' : '已在地圖上定位');
          return;
        }
      } catch { return; }
      await new Promise((r) => setTimeout(r, 1100));
    }
    toast('找不到地址位置，可在地圖上手動放');
  }
  $('#cancelBtn').onclick = () => dlg.close();
  $('#delBtn').onclick = () => {
    if (!editingId || !confirm('確定刪除這個物件？')) return;
    const h = all.find((x) => x.id === editingId);
    h.deleted = true; touch(h);
    dlg.close(); save(); toast('已刪除');
  };
  $('#addBtn').onclick = () => openEdit(null);

  // ---------- compare ----------
  function renderCompare() {
    let list = houses.filter((h) => h.status !== 'pass');
    const favs = list.filter((h) => h.fav);
    if (favs.length >= 2) list = favs;
    const title = favs.length >= 2 ? '只比較「喜歡」的物件' : '比較所有未排除物件（標 ❤️ 兩間以上就只比喜歡的）';

    const bars = (label, f, unit, d) => {
      const rows = list.filter((h) => f(h) != null).sort((a, b) => f(a) - f(b));
      if (!rows.length) return '';
      const max = Math.max(...rows.map(f));
      return `<div class="cmp-section"><h3>${label}</h3>` + rows.map((h) => `
        <div class="bar-row">
          <div class="bar-label"><span>${h.fav ? '❤️ ' : ''}${esc(h.name)}</span><span>${fmt(f(h), d)} ${unit}</span></div>
          <div class="bar ${h.fav ? 'fav' : ''}" style="width:${(f(h) / max) * 100}%"></div>
        </div>`).join('') + '</div>';
    };

    const cols = [
      ['總價(萬)', (h) => h.price, 0, 'min'],
      ['預估成交(萬)', (h) => loanCalc(h)?.deal ?? null, 0, 'min'],
      ['每月支出(萬)', (h) => (monthly(h) != null ? monthly(h) / 10000 : null), 1, 'min'],
      ['權狀', (h) => h.size, 2, 'max'],
      ['扣車位坪', netSize, 2, 'max'],
      ['室內坪', (h) => h.inner, 2, 'max'],
      ['附屬', (h) => h.attach, 2, 'max'],
      ['公設坪', (h) => h.common, 2, 'min'],
      ['公設%', sharePct, 1, 'min'],
      ['單價(扣車位)', ppp, 1, 'min'],
      ['室內單價', innerPpp, 1, 'min'],
      ['屋齡', (h) => h.age, 1, 'min'],
      ['最近營運站步行', mrtKey, 0, 'min'],
      ['管理費/月', feeTotal, 0, 'min'],
    ];
    const best = cols.map(([, f, , dir]) => {
      const v = list.map(f).filter((x) => x != null);
      return v.length ? (dir === 'min' ? Math.min(...v) : Math.max(...v)) : null;
    });
    const table = `<div class="cmp-section"><h3>總表（綠色＝該項最好）</h3><div class="table-wrap"><table>
      <thead><tr><th>物件</th>${cols.map((c) => `<th>${c[0]}</th>`).join('')}<th>格局</th><th>樓層</th></tr></thead>
      <tbody>${list.map((h) => `<tr><td>${h.fav ? '❤️ ' : ''}${esc(h.name)}</td>${cols.map(([, f, d], i) => {
        const v = f(h);
        const label = f === mrtKey && v != null ? walking.walkText(v) : fmt(v, d);
        return `<td class="${v != null && v === best[i] && list.length > 1 ? 'best' : ''}">${label}</td>`;
      }).join('')}<td>${esc(h.layout) || '—'}</td><td>${esc(h.floor) || '—'}</td></tr>`).join('')}</tbody>
    </table></div></div>`;

    $('#compareBody').innerHTML = list.length
      ? `<p class="hint" style="padding:10px 14px 0">${title}</p>` + bars('總價', (h) => h.price, '萬', 0) + bars('每月支出（試算）', (h) => (monthly(h) != null ? monthly(h) / 10000 : null), '萬', 1) + bars('單價（扣車位）', ppp, '萬/坪', 1) + bars('室內實際單價', innerPpp, '萬/坪', 1) + bars('公設比', sharePct, '%', 1) + table
      : '<div class="empty">還沒有可比較的物件</div>';
  }
  $('#compareBtn').onclick = async () => {
    renderCompare(); $('#compare').classList.remove('hidden'); window.scrollTo(0, 0);
    await Promise.all(houses.filter(h => h.status !== 'pass' && hasPoint(h)).map(h => lookupWalk(h).ready));
    if (!$('#compare').classList.contains('hidden')) renderCompare();
  };
  $('#closeCompare').onclick = () => $('#compare').classList.add('hidden');

  // ---------- 看房地圖 ----------
  const frame = $('#mapFrame');
  const mapView = $('#mapView');
  const markers = new Map();
  let atlas = null, map = null, layer = null, movingId = null, homeMarker = null;
  let mapRequest = null, loadTimer;
  const hasHome = () => Boolean(token && sha);
  const hasPoint = h => h.lat != null && h.lng != null && h.lat !== '' && h.lng !== '' && Number.isFinite(+h.lat) && Number.isFinite(+h.lng);
  function clearHome() {
    sha = null;
    qiyan = undefined;
    referenceRequest = null;
    walks.clear();
    document.querySelectorAll('.home-walk').forEach(row => row.remove());
    if (atlas) { map.closePopup(); drawMarkers(); }
  }
  const mapHouses = () => (filter === 'pass' ? houses : visible()).filter(h => h.status !== 'pass');

  // The same-origin frame hosts the only Leaflet instance. No house data is
  // appended to its URL, and the tracker keeps its sync credentials to itself.
  function loadMap() {
    $('#mapLoading span').textContent = '正在載入看房地圖…';
    $('#retryMap').hidden = true;
    $('#mapLoading').hidden = false;
    clearTimeout(loadTimer);
    loadTimer = setTimeout(() => {
      $('#mapLoading span').textContent = '地圖載入時間較久，請檢查連線或重試。';
      $('#retryMap').hidden = false;
    }, 20000);
    frame.src = 'atlas/index.html?embed=tracker&v=26';
  }
  frame.addEventListener('load', () => {
    if (!frame.hasAttribute('src') || !frame.contentDocument || frame.contentDocument.URL === 'about:blank') return;
    const doc = frame.contentDocument;
    const style = doc.createElement('link');
    style.rel = 'stylesheet';
    style.href = new URL('tracker-map.css?v=26', document.baseURI).href;
    doc.head.append(style);
    function ready() {
      if (doc !== frame.contentDocument) return;
      const api = frame.contentWindow.homeAtlas;
      if (!api || atlas === api) return;
      clearTimeout(loadTimer);
      atlas = api;
      map = api.map;
      layer = api.L.layerGroup().addTo(map);
      api.onPlace = placeHouse;
      api.qiyan = homeWalk;
      map.on('popupopen', () => { cancelMove(); atlas.clear(); });
      doc.addEventListener('click', mapAction, true);
      $('#mapLoading').hidden = true;
      if (mapRequest) showMap();
      else atlas.suspend();
    }
    if (frame.contentWindow.homeAtlas) ready();
    else frame.contentWindow.addEventListener('atlas-ready', ready, { once: true });
  });
  $('#retryMap').onclick = loadMap;

  function openMap(focusId, expand = false) {
    mapRequest = { focusId, expand };
    mapView.classList.remove('hidden');
    if (atlas) showMap();
    else if (!frame.hasAttribute('src')) loadMap();
  }
  function showMap() {
    const { focusId, expand } = mapRequest;
    atlas.resume();
    map.closePopup();
    atlas.clear();
    map.invalidateSize({ pan: false });
    drawMarkers();
    map.invalidateSize({ pan: false });
    const h = focusId && houses.find(x => x.id === focusId);
    if (h && hasPoint(h)) {
      atlas.focus(h.lat, h.lng, 16);
      markers.get(h.id)?.openPopup();
    } else if (h) {
      toast('這間還沒有位置，請點下方的物件名稱定位。');
    } else {
      fitAll();
    }
    if (expand) atlas.expand();
  }
  function closeMap() {
    cancelMove();
    mapRequest = null;
    atlas?.suspend();
    mapView.classList.add('hidden');
    map?.closePopup();
    if (['map', 'layers'].includes(new URLSearchParams(location.search).get('view'))) {
      const url = new URL(location.href);
      url.searchParams.delete('view');
      history.replaceState(null, '', url);
    }
  }
  function fitAll() {
    const pts = mapHouses().filter(hasPoint).map(h => [h.lat, h.lng]);
    if (hasHome()) pts.push([HOME.lat, HOME.lng]);
    if (pts.length === 1) atlas.focus(...pts[0], 15);
    else if (pts.length > 1) map.fitBounds(pts, atlas.padding());
  }

  function popupHTML(h) {
    const p = ppp(h), ip = innerPpp(h), sp = sharePct(h);
    const size = [h.size && `建 ${fmt(h.size, 2)} 坪`, h.inner && `室內 ${fmt(h.inner, 2)} 坪`, sp != null && `公設 ${fmt(sp, 1)}%`].filter(Boolean).join('・');
    const details = [h.floor && esc(h.floor), h.age != null && h.age !== '' && `屋齡 ${esc(h.age)}`, ip && `室內 ${fmt(ip, 1)} 萬/坪`].filter(Boolean).join('・');
    return `<div class="pop">
      <button type="button" class="pop-title" data-card="${esc(h.id)}">${h.fav ? '❤️ ' : ''}${esc(h.name)} ›</button>
      <span class="pop-price">${h.price ? fmt(h.price) + ' 萬' : '未填價格'}</span>
      ${p ? ` · ${fmt(p, 1)} 萬/坪` : ''}<br>
      ${size && size+'<br>'}${details && details+'<br>'}
      ${h.approx ? '<small>（地圖為大約位置）</small><br>' : ''}
      ${walkingHTML(h)}
      <button type="button" class="pop-go" data-card="${esc(h.id)}">📋 打開這間的卡片</button>
      <div class="pop-status">
        <button data-setstatus="todo" data-id="${esc(h.id)}" class="${h.status === 'todo' ? 'on todo' : ''}">⏳ 待看</button>
        <button data-setstatus="visited" data-id="${esc(h.id)}" class="${h.status === 'visited' ? 'on visited' : ''}">✅ 已看</button>
      </div>
      <div class="pop-actions">
        ${/^https?:\/\//i.test(h.link) ? `<a href="${esc(directListingURL(h.link, h.id))}" target="_blank" rel="noopener">🔗 物件頁</a>` : ''}
        <button data-move="${esc(h.id)}">📌 位置</button>
      </div>
    </div>`;
  }

  function drawMarkers() {
    if (!map) return;
    const { L } = atlas;
    const openId = [...markers].find(([, marker]) => marker.isPopupOpen())?.[0];
    const referenceOpen = homeMarker?.isPopupOpen();
    homeMarker = null;
    layer.clearLayers(); markers.clear();
    const list = mapHouses();
    const homeWasVisible = !$('#homeBtn').hidden;
    if (homeWasVisible !== hasHome()) atlas.refreshHome?.();
    $('#homeBtn').hidden = !hasHome();
    $('#fitBtn').hidden = !list.some(hasPoint);
    $('#mapLegend').hidden = !list.some(hasPoint);
    const pad = atlas.padding();
    const popupOptions = {
      maxWidth: Math.min(290, Math.max(190, map.getSize().x - 94)),
      maxHeight: Math.max(120, map.getSize().y - 250),
      autoPanPaddingTopLeft: pad.paddingTopLeft,
      autoPanPaddingBottomRight: pad.paddingBottomRight,
    };
    if (hasHome()) {
      homeMarker = L.marker([HOME.lat, HOME.lng], {
        icon: L.divIcon({ className: '', html: '<div class="home-pin">🏡 老家</div>', iconSize: null, iconAnchor: [36, 38] }),
        zIndexOffset: 1000, title: '老家',
      }).addTo(layer).bindPopup(() => referenceHTML(), popupOptions);
      if (referenceOpen) homeMarker.openPopup();
    }
    for (const h of list) {
      if (!hasPoint(h)) continue;
      const cls = `pin st-${esc(h.status)}${h.fav ? ' fav' : ''}${h.approx ? ' approx' : ''}`;
      const label = (h.fav ? '❤️ ' : '') + (h.price ? fmt(h.price) + '萬' : esc(String(h.name).slice(0, 6)));
      const marker = L.marker([h.lat, h.lng], {
        title: h.name,
        icon: L.divIcon({ className: '', html: `<div class="${cls}">${label}</div>`, iconSize: null, iconAnchor: [30, 34] }),
      }).bindPopup(() => popupHTML(h), popupOptions);
      marker.on('popupopen', ({popup}) => {
        const row = popup.getElement()?.querySelector('.walk-routes');
        if (row && !walks.get(walkKey(h))?.routes) fillWalk(row,h,popup);
      });
      marker.addTo(layer);
      markers.set(h.id, marker);
    }
    const missing = list.filter(h => !hasPoint(h));
    $('#mapMissing').innerHTML = missing.length
      ? `還沒定位：${missing.map(h => `<button data-place="${esc(h.id)}">${esc(h.name)}</button>`).join('')}`
      : '';
    $('#mapMissing').classList.toggle('hidden', !missing.length);
    if (openId) markers.get(openId)?.openPopup();
  }

  function startMove(id) {
    movingId = id;
    map.closePopup();
    atlas.clear();
    $('#mapHint').classList.remove('hidden');
  }
  function cancelMove() {
    movingId = null;
    $('#mapHint').classList.add('hidden');
  }
  function placeHouse({ lat, lng }) {
    if (!movingId) return false;
    const h = houses.find(x => x.id === movingId);
    cancelMove();
    if (!h || h.status === 'pass') return true;
    h.lat = +lat.toFixed(6); h.lng = +lng.toFixed(6); h.approx = false;
    touch(h); save(); toast('位置已更新');
    return true;
  }
  function mapAction(e) {
    const button = e.target.closest('button');
    if (!button) return;
    const { move, place, setstatus, id, card } = button.dataset;
    if (move || place) startMove(move || place);
    if (setstatus === 'todo' || setstatus === 'visited') {
      const h = houses.find(x => x.id === id);
      if (!h || h.status === setstatus) return;
      h.status = setstatus;
      if (h.status === 'visited' && !h.date) h.date = new Date().toISOString().slice(0, 10);
      touch(h); save();
      toast(h.status === 'visited' ? '標記為已看' : '改回待看');
    }
    if (card) goToCard(card);
  }
  $('#mapMissing').addEventListener('click', mapAction);
  $('#cancelMove').onclick = cancelMove;

  function goToCard(id) {
    closeMap();
    $('#search').value = '';
    if (!visible().some(x => x.id === id)) filter = 'all';
    render();
    const el = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
    if (!el) return;
    // A long animated scroll would change its own target as skipped cards lay out.
    const far = Math.abs(el.getBoundingClientRect().top) > innerHeight * 2;
    el.scrollIntoView({ behavior: far ? 'instant' : 'smooth', block: 'start' });
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  }
  $('#mapBtn').onclick = () => openMap();
  $('#closeMap').onclick = closeMap;
  $('#homeBtn').onclick = () => {
    if (!atlas || !hasHome()) return;
    map.closePopup(); atlas.clear(); atlas.focus(HOME.lat, HOME.lng, 16);
    homeMarker?.openPopup();
  };
  $('#fitBtn').onclick = () => {
    if (!atlas) return;
    map.closePopup(); atlas.clear(); fitAll();
  };

  const APP_VERSION = 'v26';
  // ---------- settings menu ----------
  const menu = $('#menuDlg');
  const setup = $('#setupForm');
  function openMenu() {
    const v = document.querySelector('#appVersion'); if (v) v.textContent = '網站版本 ' + APP_VERSION;
    setup.me.value = me;
    setup.token.value = token;
    menu.showModal();
  }
  $('#menuBtn').onclick = openMenu;
  $('#syncPill').onclick = () => (token ? sync() : openMenu());
  $('#closeMenu').onclick = () => menu.close();
  setup.addEventListener('submit', (e) => {
    e.preventDefault();
    me = setup.me.value.trim();
    if (token !== setup.token.value.trim()) clearHome();
    token = setup.token.value.trim();
    localStorage.setItem('ht-me', me);
    localStorage.setItem('ht-token', token);
    menu.close();
    sync();
    render();
  });
  $('#syncNowBtn').onclick = () => { menu.close(); sync(); };
  $('#logoutBtn').onclick = () => {
    if (!confirm('這支手機要登出家庭金鑰嗎？（GitHub 上的資料不會被刪）')) return;
    token = ''; clearHome();
    localStorage.removeItem('ht-token');
    menu.close(); render(); sync();
  };
  $('#exportBtn').onclick = () => {
    const blob = new Blob([JSON.stringify(houses, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `看房備份-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // drop sample data left over from the first version
  const cachedCount = all.length;
  all = all.filter((h) => h && h.id && (h.name || h.type) && !String(h.id).startsWith('demo'));
  sync();
  if (cachedCount !== all.length) saveLocal();
  else refreshData();
  const view = new URLSearchParams(location.search).get('view');
  if (view === 'map' || view === 'layers') openMap(null, view === 'layers');
  else if (!token) openMenu();
})();
