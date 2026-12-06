#!/usr/bin/env node
// 看房追蹤：把一筆房屋資料寫進 GitHub 私人資料庫 ctselin/house-tracker-data/houses.json
//
// 用法：
//   node upsert.mjs list                 列出目前所有物件（id、名稱、連結），用來檢查是否已存在
//   node upsert.mjs get <id>             印出某一筆完整資料
//   node upsert.mjs put <file.json>      新增或更新一筆（檔案內容是一個物件，必須有 id）
//
// put 的規則：
//   - id 不存在 → 新增（status 預設 todo）
//   - id 已存在 → 只覆蓋檔案裡有給的欄位；家人自己的欄位（fav、status、date、who、rating）
//     如果檔案裡沒寫就保留，絕不刪掉留言與評分
//   - 自動加上 updated 時間與 by
//   - 有人同時在改（sha 衝突）會自動重抓再合併
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = 'repos/ctselin/house-tracker-data/contents/houses.json';
const GH = ['gh', 'C:\\Program Files\\GitHub CLI\\gh.exe', '/usr/local/bin/gh', '/opt/homebrew/bin/gh']
  .find((p) => p === 'gh' ? hasGh() : existsSync(p));
const FAMILY_FIELDS = ['fav', 'status', 'date', 'who', 'rating'];

function hasGh() {
  try { execFileSync('gh', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; }
}
function gh(args, input) {
  if (!GH) throw new Error('找不到 GitHub CLI (gh)，請先安裝並 gh auth login');
  return execFileSync(GH, args, { encoding: 'utf8', input, maxBuffer: 50 * 1024 * 1024 });
}
function fetchData() {
  const j = JSON.parse(gh(['api', REPO]));
  return { sha: j.sha, data: JSON.parse(Buffer.from(j.content, 'base64').toString('utf8') || '[]') };
}
const isHouse = (h) => h && h.id && !h.type;

const [cmd, arg] = process.argv.slice(2);

if (cmd === 'list') {
  const { data } = fetchData();
  for (const h of data.filter((h) => isHouse(h) && !h.deleted)) {
    console.log(`${h.id}\t${h.name}\t${h.price ?? ''}萬\t${h.link ?? ''}`);
  }
} else if (cmd === 'get') {
  const { data } = fetchData();
  const h = data.find((x) => x.id === arg);
  console.log(h ? JSON.stringify(h, null, 2) : `找不到 ${arg}`);
  if (h) {
    const extra = data.filter((x) => x.houseId === arg && !x.deleted);
    if (extra.length) console.log(`（另有 ${extra.length} 筆家人留言/評分，不會被動到）`);
  }
} else if (cmd === 'put') {
  const patch = JSON.parse(readFileSync(arg, 'utf8'));
  if (!patch.id || !patch.name) throw new Error('資料必須有 id 與 name');
  delete patch.type; delete patch.deleted; delete patch.created;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const { sha, data } = fetchData();
    const now = Date.now();
    let h = data.find((x) => x.id === patch.id);
    const isNew = !h;
    if (isNew) {
      h = { id: patch.id, created: now, status: 'todo', fav: false, rating: 0 };
      data.push(h);
    }
    for (const [k, v] of Object.entries(patch)) {
      if (!isNew && FAMILY_FIELDS.includes(k)) continue; // 家人設定的狀態不要蓋掉
      if (v === undefined) continue;
      h[k] = v;
    }
    h.deleted = false;
    h.updated = now;
    h.by = patch.by || 'AI 代填';
    const body = JSON.stringify({
      message: `${isNew ? '新增' : '更新'}：${h.name}（AI 代填）`,
      content: Buffer.from(JSON.stringify(data, null, 1)).toString('base64'),
      sha,
    });
    const tmp = join(tmpdir(), `ht-put-${now}.json`);
    writeFileSync(tmp, body);
    try {
      gh(['api', '-X', 'PUT', REPO, '--input', tmp, '--jq', '.commit.sha']);
      console.log(`${isNew ? '已新增' : '已更新'}：${h.id} ${h.name}`);
      process.exit(0);
    } catch (e) {
      const msg = String(e.stderr || e.message);
      if (!/409|422|does not match/.test(msg) || attempt === 4) throw e;
      console.log('有人同時在改，重新合併中…');
    } finally {
      unlinkSync(tmp);
    }
  }
} else {
  console.log('用法：node upsert.mjs list | get <id> | put <file.json>');
  process.exit(1);
}
