(() => {
  const KEY = 'house-tracker-v1';
  const REMOTE = 'https://api.github.com/repos/ctselin/house-tracker-data/contents/houses.json';
  const $ = (s) => document.querySelector(s);
  let all = load(); // includes deleted tombstones
  let houses = all.filter((h) => !h.deleted);
  let filter = 'all';
  let editingId = null;
  let token = localStorage.getItem('ht-token') || '';
  let me = localStorage.getItem('ht-me') || '';

  // ---------- storage ----------
  function load() {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
  }
  function saveLocal() {
    localStorage.setItem(KEY, JSON.stringify(all));
    houses = all.filter((h) => !h.deleted);
    render();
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
  const b64ToUtf8 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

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
    const ok = (h) => h && h.id && h.name;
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
    syncing = true;
    setStatus('busy', '🔄 同步中');
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const r = await api('GET');
        const j = await r.json();
        sha = j.sha;
        const remote = JSON.parse(b64ToUtf8(j.content) || '[]');
        const merged = merge(remote, all);
        const rmap = new Map(remote.map((h) => [h.id, h.updated || 0]));
        const needPush = merged.some((h) => rmap.get(h.id) !== (h.updated || 0));
        all = merged;
        saveLocal();
        if (!needPush) break;
        const put = await api('PUT', {
          message: `更新看房資料${me ? '（' + me + '）' : ''}`,
          content: utf8ToB64(JSON.stringify(merged, null, 1)),
          sha,
        });
        if (put.ok) { sha = (await put.json()).content.sha; break; }
        if (put.status !== 409 && put.status !== 422) throw new Error('上傳失敗 ' + put.status);
        // someone else saved at the same time: loop to re-fetch and merge
      }
      lastSync = Date.now();
      setStatus('ok', '☁️ 已同步');
    } catch (e) {
      setStatus('err', '⚠️ ' + (e.message.includes('fetch') ? '離線' : e.message));
    }
    syncing = false;
    if (again) { again = false; sync(); }
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  setInterval(() => { if (!document.hidden && Date.now() - lastSync > 45000) sync(); }, 15000);

  // ---------- helpers ----------
  const num = (v) => (v === '' || v == null || isNaN(+v) ? null : +v);
  const ppp = (h) => (h.price && h.size ? h.price / h.size : null);
  const fmt = (n, d = 0) => (n == null ? '—' : n.toLocaleString('zh-TW', { maximumFractionDigits: d }));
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
      if (filter === 'fav' && !h.fav) return false;
      if (['visited', 'todo', 'pass'].includes(filter) && h.status !== filter) return false;
      if (q) {
        const hay = [h.name, h.address, h.notes, h.pros, h.cons, h.who, h.layout].join(' ').toLowerCase();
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
    else if (s === 'size') list.sort((a, b) => nullLast(a, b, (h) => h.size, -1));
    else if (s === 'rating') list.sort((a, b) => nullLast(a, b, (h) => h.rating || null, -1));
    else list.sort((a, b) => (b.created || 0) - (a.created || 0));
    return list;
  }

  function render() {
    // tab counts
    const counts = {
      all: houses.length,
      fav: houses.filter((h) => h.fav).length,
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
    if (!houses.length) {
      main.innerHTML = token
        ? `<div class="empty">還沒有任何物件<br>按下方「＋ 新增」開始記錄</div>`
        : `<div class="empty">還沒連上家庭資料<br><button class="wide primary" id="emptySetup">輸入家庭金鑰</button></div>`;
      if (!token) $('#emptySetup').onclick = openMenu;
      return;
    }
    if (!list.length) { main.innerHTML = `<div class="empty">沒有符合的物件</div>`; return; }

    main.innerHTML = list.map(cardHTML).join('');
  }

  function cardHTML(h) {
    const p = ppp(h);
    const chips = [
      h.layout && `${esc(h.layout)} 房`,
      h.size && `${fmt(h.size, 2)} 坪`,
      h.floor && esc(h.floor),
      h.age != null && h.age !== '' && `屋齡 ${esc(h.age)} 年`,
      h.parking && `車位 ${esc(h.parking)}`,
      h.fee && `管理費 ${fmt(h.fee)}`,
    ].filter(Boolean).map((c) => `<span class="chip">${c}</span>`).join('');
    const stars = h.rating ? `<span class="stars-view">${'★'.repeat(h.rating)}${'☆'.repeat(5 - h.rating)}</span>` : '';
    const mapUrl = h.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(h.address)}` : '';
    return `
    <article class="card st-${h.status}" data-id="${h.id}">
      <div class="card-head">
        <div class="card-title">${esc(h.name)}</div>
        <button class="fav-btn ${h.fav ? 'on' : ''}" data-act="fav" aria-label="喜歡">❤️</button>
      </div>
      ${h.address ? `<a class="addr" href="${mapUrl}" target="_blank" rel="noopener">📍 ${esc(h.address)}</a>` : ''}
      <div class="price-row">
        <span class="price">${h.price ? fmt(h.price) + ' 萬' : '未填價格'}</span>
        ${p ? `<span class="ppp">${fmt(p, 1)} 萬/坪</span>` : ''}
        ${stars}
      </div>
      <div class="meta">
        <span class="chip status-${h.status}">${STATUS[h.status]}</span>
        ${h.date ? `<span class="chip">📅 ${esc(h.date)}</span>` : ''}
        ${h.who ? `<span class="chip">👤 ${esc(h.who)}</span>` : ''}
        ${chips}
      </div>
      ${h.pros ? `<div class="pc"><b>👍</b> ${esc(h.pros)}</div>` : ''}
      ${h.cons ? `<div class="pc"><b>👎</b> ${esc(h.cons)}</div>` : ''}
      ${h.notes ? `<div class="pc"><b>📝</b> ${esc(h.notes)}</div>` : ''}
      <div class="card-actions">
        <button data-act="edit">✏️ 編輯</button>
        ${h.status !== 'visited' ? `<button data-act="visited">✅ 已看</button>` : ''}
        ${h.link ? `<a href="${esc(h.link)}" target="_blank" rel="noopener">🔗 物件頁</a>` : ''}
      </div>
      ${h.updated ? `<div class="by">最後修改：${h.by ? esc(h.by) + ' · ' : ''}${new Date(h.updated).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>` : ''}
    </article>`;
  }

  $('#list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('.card').dataset.id;
    const h = houses.find((x) => x.id === id);
    if (!h) return;
    const act = btn.dataset.act;
    if (act === 'fav') { h.fav = !h.fav; touch(h); save(); toast(h.fav ? '已加入喜歡 ❤️' : '已取消喜歡'); }
    if (act === 'visited') { h.status = 'visited'; h.date = h.date || new Date().toISOString().slice(0, 10); touch(h); save(); toast('標記為已看'); }
    if (act === 'edit') openEdit(h);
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
    dlg.showModal();
  }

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
    };
    touch(data);
    if (editingId) {
      Object.assign(all.find((x) => x.id === editingId), data);
    } else {
      all.push({ id: uid(), created: Date.now(), ...data });
    }
    dlg.close();
    save();
    toast('已儲存');
  });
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
      ['坪數', (h) => h.size, 2, 'max'],
      ['單價(萬/坪)', ppp, 1, 'min'],
      ['屋齡', (h) => h.age, 0, 'min'],
      ['管理費', (h) => h.fee, 0, 'min'],
      ['評分', (h) => h.rating || null, 0, 'max'],
    ];
    const best = cols.map(([, f, , dir]) => {
      const v = list.map(f).filter((x) => x != null);
      return v.length ? (dir === 'min' ? Math.min(...v) : Math.max(...v)) : null;
    });
    const table = `<div class="cmp-section"><h3>總表（綠色＝該項最好）</h3><div class="table-wrap"><table>
      <thead><tr><th>物件</th>${cols.map((c) => `<th>${c[0]}</th>`).join('')}<th>格局</th><th>樓層</th></tr></thead>
      <tbody>${list.map((h) => `<tr><td>${h.fav ? '❤️ ' : ''}${esc(h.name)}</td>${cols.map(([, f, d], i) => {
        const v = f(h);
        return `<td class="${v != null && v === best[i] && list.length > 1 ? 'best' : ''}">${fmt(v, d)}</td>`;
      }).join('')}<td>${esc(h.layout) || '—'}</td><td>${esc(h.floor) || '—'}</td></tr>`).join('')}</tbody>
    </table></div></div>`;

    $('#compareBody').innerHTML = list.length
      ? `<p class="hint" style="padding:10px 14px 0">${title}</p>` + bars('總價', (h) => h.price, '萬', 0) + bars('單價', ppp, '萬/坪', 1) + table
      : '<div class="empty">還沒有可比較的物件</div>';
  }
  $('#compareBtn').onclick = () => { renderCompare(); $('#compare').classList.remove('hidden'); window.scrollTo(0, 0); };
  $('#closeCompare').onclick = () => $('#compare').classList.add('hidden');


  // ---------- settings menu ----------
  const menu = $('#menuDlg');
  const setup = $('#setupForm');
  function openMenu() {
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
    token = setup.token.value.trim();
    localStorage.setItem('ht-me', me);
    localStorage.setItem('ht-token', token);
    menu.close();
    render();
    sync();
  });
  $('#syncNowBtn').onclick = () => { menu.close(); sync(); };
  $('#logoutBtn').onclick = () => {
    if (!confirm('這支手機要登出家庭金鑰嗎？（GitHub 上的資料不會被刪）')) return;
    token = '';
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
  all = all.filter((h) => h && h.id && h.name && !String(h.id).startsWith('demo'));
  saveLocal();
  sync();
  if (!token) openMenu();
})();