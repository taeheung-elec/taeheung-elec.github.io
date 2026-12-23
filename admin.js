/* ============================================================
   태흥전기(주) 홈페이지 — 관리자 편집 모드 (admin.js)
   · 푸터의 [관리자] 를 누르거나 주소 끝에 ?edit=1 을 붙였을 때만 index.html 이 이 파일을 불러옵니다.
     (일반 방문자 화면에는 편집 버튼이 하나도 나타나지 않습니다.)
   · 편집 내용은 이 브라우저 안의 홈페이지에 즉시 반영되고,
     [실제 홈페이지에 저장] 을 누르면 GitHub Contents API 로
     taeheung-elec/taeheung-elec.github.io 저장소에 커밋됩니다.
   · GitHub 저장 키(Personal Access Token)는 이 브라우저의 localStorage('th_gh_token')에만
     저장되며, 홈페이지 파일에는 절대 기록되지 않습니다.
   ============================================================ */
(function () {
  'use strict';
  if (window.TH_ADMIN) return;

  const REPO = 'taeheung-elec/taeheung-elec.github.io';
  const API = 'https://api.github.com/repos/' + REPO;
  const TOKEN_KEY = 'th_gh_token';
  const MAX_IMG_W = 800;                 // 업로드 사진 최대 가로 폭(px)
  const IMG_QUALITY = 0.82;

  /* [회사 정보·문구 수정] 모달에 표시할 SITE_CONFIG 항목 (키, 이름, 입력 종류) */
  const CFG_FIELDS = [
    ['companyName', '회사 이름', 'input'],
    ['subtitle', '한 줄 소개', 'input'],
    ['bizNo', '사업자등록번호', 'input'],
    ['ceo', '대표자', 'input'],
    ['bizType', '업태 / 종목', 'input'],
    ['tel', '대표전화', 'input'],
    ['fax', '팩스', 'input'],
    ['email', '이메일 (비우면 숨김)', 'input'],
    ['address', '주소', 'input'],
    ['heroTitle', '홈 배너 큰 제목', 'input'],
    ['heroDescription', '홈 배너 설명', 'textarea'],
    ['aboutGreeting', '회사소개 첫인사', 'textarea'],
    ['inquiryNotice', '견적·문의안내 문구', 'textarea'],
    ['defaultPriceLabel', '가격 표시 문구 (단가가 비었을 때)', 'input']
  ];

  let on = false;                 // 관리자 모드 켜짐 여부
  let wired = false;              // 문서 이벤트 연결 여부
  let orig = null;                // 관리자 모드를 켤 때(또는 마지막 저장 직후)의 기준 상태
  let editing = null;             // 제품 편집 모달의 작업 초안
  let confirmCb = null;           // 확인 대화상자의 확인 콜백
  let uploadQueue = {};           // images/<파일> -> base64 (아직 GitHub에 올리지 않은 사진)
  let busy = false;               // 저장 작업 중 여부
  let replacingIdx = -1;          // [변경] 버튼으로 교체하려는 사진의 순번 (0부터)
  let visitSeq = 0;               // 방문 횟수 조회 순번 (늦게 도착한 이전 응답 무시)

  /* ---------- 작은 도구 ---------- */
  function deepClone(x) { return JSON.parse(JSON.stringify(x)); }
  function replaceArray(target, src) { target.length = 0; for (let i = 0; i < src.length; i++) target.push(src[i]); }
  function $(sel) { return document.querySelector(sel); }
  function byId(id) { return document.getElementById(id); }
  function parsePrice(s) {
    const t = String(s == null ? '' : s).replace(/[^\d]/g, '');
    if (!t) return null;
    const n = Number(t);
    return isFinite(n) ? n : null;
  }

  /* ---------- 기준 상태(원본) 스냅숏 · 변경 사항 계산 ---------- */
  function takeSnapshot() {
    orig = {
      cats: deepClone(CATS), prods: deepClone(PRODS), specs: deepClone(SPECS),
      gnames: deepClone(GN), config: deepClone(SITE_CONFIG)
    };
  }
  function prodSig(p, specs) {
    const o = { n: p.n, ci: p.ci, si: p.si, vat: p.vat || '', ns: p.ns, images: p.images || [] };
    if (p.d) o.d = p.d;
    const rows = specs.slice(p.rng[0], p.rng[0] + p.rng[1]).map(function (r) { return r.slice(1); });
    return JSON.stringify([o, rows]);
  }
  function currentPending() {
    if (!orig) return { total: 0, catalog: false, config: false, count: 0 };
    const cm = {}, om = {};
    PRODS.forEach(function (p) { const k = prodSig(p, SPECS); cm[k] = (cm[k] || 0) + 1; });
    orig.prods.forEach(function (p) { const k = prodSig(p, orig.specs); om[k] = (om[k] || 0) + 1; });
    let sym = 0;
    Object.keys(cm).forEach(function (k) { const d = cm[k] - (om[k] || 0); if (d > 0) sym += d; });
    Object.keys(om).forEach(function (k) { const d = om[k] - (cm[k] || 0); if (d > 0) sym += d; });
    let prodCount = Math.ceil(sym / 2);
    const metaDirty = JSON.stringify(CATS) !== JSON.stringify(orig.cats) || JSON.stringify(GN) !== JSON.stringify(orig.gnames);
    const catalog = prodCount > 0 || metaDirty;
    if (catalog && prodCount === 0) prodCount = 1;
    let config = false;
    for (let i = 0; i < CFG_FIELDS.length; i++) {
      const k = CFG_FIELDS[i][0];
      if (String(SITE_CONFIG[k] == null ? '' : SITE_CONFIG[k]) !== String(orig.config[k] == null ? '' : orig.config[k])) { config = true; break; }
    }
    return { total: prodCount + (config ? 1 : 0), catalog: catalog, config: config, count: prodCount };
  }
  function restoreFromSnapshot() {
    if (!orig) return;
    replaceArray(CATS, deepClone(orig.cats));
    replaceArray(PRODS, deepClone(orig.prods));
    replaceArray(SPECS, deepClone(orig.specs));
    replaceArray(GN, deepClone(orig.gnames));
    CFG_FIELDS.forEach(function (f) { SITE_CONFIG[f[0]] = orig.config[f[0]]; });
    uploadQueue = {};
    window.TH_ADMIN_IMG = {};
  }
  function clampViewState() {
    try {
      if (typeof S === 'undefined') return;
      if (S.cat >= 0 && !CATS[S.cat]) { S.cat = -1; S.sub = -1; }
      if (S.sub >= 0 && !(CATS[S.cat] && CATS[S.cat].subs[S.sub])) S.sub = -1;
      if (S.openProd >= PRODS.length) S.openProd = -1;
      if (S.page < 1) S.page = 1;
    } catch (e) {}
  }
  function afterDataChange() {
    clampViewState();
    if (typeof buildIndex === 'function') buildIndex();
    paintStatic();
    render();
    updateDirtyUI();
  }

  /* ---------- 카탈로그 데이터 편집 (순수 데이터 조작) ---------- */
  function recalcCounts() {
    CATS.forEach(function (c, i) {
      let n = 0;
      c.subs.forEach(function (s) { s.c = 0; });
      for (let k = 0; k < PRODS.length; k++) { const p = PRODS[k]; if (p.ci === i) { n++; if (c.subs[p.si]) c.subs[p.si].c++; } }
      c.c = n;
    });
  }
  function reindexCatalog() {
    let pos = 0;
    PRODS.forEach(function (p, i) {
      p.rng[0] = pos; p.rng[1] = p.ns;
      for (let k = pos; k < pos + p.rng[1]; k++) SPECS[k][0] = i;
      pos += p.rng[1];
    });
    recalcCounts();
  }
  function remapQuoteKeys(fn) {
    if (typeof LS === 'undefined') return;
    LS.keys().forEach(function (k) {
      if (!k || k.indexOf('q:') !== 0) return;
      const v = LS.get(k); const parts = k.slice(2).split(':'); const p0 = +parts[0], s0 = +parts[1];
      const r = fn(p0, s0);
      LS.del(k);
      if (r) LS.set('q:' + r[0] + ':' + r[1], v);
    });
    if (typeof paintQuoteCount === 'function') paintQuoteCount();
  }
  function pruneUnusedUploads() {
    const used = {};
    PRODS.forEach(function (p) { (p.images || []).forEach(function (u) { used[u] = true; }); });
    Object.keys(uploadQueue).forEach(function (k) { if (!used[k]) delete uploadQueue[k]; });
    if (window.TH_ADMIN_IMG) Object.keys(window.TH_ADMIN_IMG).forEach(function (k) { if (!used[k]) delete window.TH_ADMIN_IMG[k]; });
  }
  /* 편집 도중 사진을 빼거나 바꿨을 때: 그 사진이 이번 편집에서 새로 고른 사진(uploadQueue)이고
     다른 제품·편집 중인 초안 어디에도 남지 않았을 때만 업로드 대기열에서 지운다.
     이미 GitHub에 있는 기존 사진 파일은 지우지 않는다(다른 품목이 함께 쓰고 있을 수 있음). */
  function dropUploadIfUnused(path) {
    if (!path || !uploadQueue[path]) return;
    for (let i = 0; i < PRODS.length; i++) { if ((PRODS[i].images || []).indexOf(path) >= 0) return; }
    if (editing && editing.draft && editing.draft.images.indexOf(path) >= 0) return;
    delete uploadQueue[path];
    if (window.TH_ADMIN_IMG) delete window.TH_ADMIN_IMG[path];
  }
  /* 사진 초안(images 배열)을 다루는 순수 함수들 — 개별 변경·삭제·대표(첫 번째)로 올리기 */
  function draftImageReplace(draft, i, path) {
    if (!draft || !draft.images || i == null || i < 0 || i >= draft.images.length) return null;
    const old = draft.images[i]; draft.images[i] = path; return old;
  }
  function draftImageRemove(draft, i) {
    if (!draft || !draft.images || i == null || i < 0 || i >= draft.images.length) return null;
    return draft.images.splice(i, 1)[0];
  }
  function draftImageToFront(draft, i) {
    if (!draft || !draft.images || i == null || i <= 0 || i >= draft.images.length) return false;
    const x = draft.images.splice(i, 1)[0]; draft.images.unshift(x); return true;
  }
  function draftSpecsToRows(pi, specs) {
    return specs.map(function (r) { return [pi, r.gidx | 0, r.spec, r.unit, hasPrice(r.price) ? r.price : null, r.note]; });
  }
  function applyProductEditData(pi, draft) {
    const p = PRODS[pi];
    p.n = draft.n; p.ci = draft.ci; p.si = draft.si;
    if (draft.d) p.d = draft.d; else delete p.d;
    p.images = draft.images.slice();
    const start = p.rng[0], oldCnt = p.rng[1], newCnt = draft.specs.length, delta = newCnt - oldCnt;
    const rows = draftSpecsToRows(pi, draft.specs);
    SPECS.splice.apply(SPECS, [start, oldCnt].concat(rows));
    p.rng = [start, newCnt]; p.ns = newCnt;
    for (let k = pi + 1; k < PRODS.length; k++) PRODS[k].rng[0] += delta;
    remapQuoteKeys(function (p0, s0) {
      if (s0 >= start + oldCnt) return [p0, s0 + delta];
      if (s0 >= start) return (delta === 0) ? [p0, s0] : null;
      return [p0, s0];
    });
    recalcCounts();
  }
  function addNewProductData(draft) {
    const pi = PRODS.length;
    const rows = draftSpecsToRows(pi, draft.specs);
    const np = { n: draft.n, ci: draft.ci, si: draft.si, vat: '', ns: rows.length, pmin: 0, pmax: 0, rng: [SPECS.length, rows.length], images: draft.images.slice() };
    if (draft.d) np.d = draft.d;
    PRODS.push(np);
    for (let i = 0; i < rows.length; i++) SPECS.push(rows[i]);
    recalcCounts();
    return pi;
  }
  function deleteProductData(pi) {
    const p = PRODS[pi];
    const start = p.rng[0], cnt = p.rng[1];
    remapQuoteKeys(function (p0, s0) {
      if (p0 === pi) return null;
      const np = p0 > pi ? p0 - 1 : p0;
      return [np, s0 >= start + cnt ? s0 - cnt : s0];
    });
    SPECS.splice(start, cnt);
    PRODS.splice(pi, 1);
    reindexCatalog();
    pruneUnusedUploads();
    return p;
  }
  function productDraftOf(pi) {
    if (pi == null || pi < 0 || !PRODS[pi]) return { n: '', ci: 0, si: 0, d: '', images: [], specs: [] };
    const p = PRODS[pi], rows = [];
    for (let k = p.rng[0]; k < p.rng[0] + p.rng[1]; k++) {
      const r = SPECS[k];
      rows.push({ gidx: r[1], spec: r[2], unit: r[3], price: hasPrice(r[4]) ? r[4] : null, note: r[5] || '' });
    }
    return { n: p.n, ci: p.ci, si: p.si, d: p.d || '', images: (p.images || []).slice(), specs: rows };
  }
  function cleanDraft(d) {
    d.n = String(d.n == null ? '' : d.n).trim();
    d.d = String(d.d == null ? '' : d.d).trim();
    d.specs = (d.specs || []).filter(function (r) {
      return String(r.spec || '').trim() || String(r.unit || '').trim() || hasPrice(r.price) || String(r.note || '').trim();
    }).map(function (r) {
      return { gidx: r.gidx == null ? 0 : (r.gidx | 0), spec: String(r.spec || '').trim() || '-', unit: String(r.unit || '').trim(), price: hasPrice(r.price) ? r.price : null, note: String(r.note || '').trim() };
    });
    d.images = (d.images || []).slice();
    return d;
  }

  /* ---------- 카테고리(대분류·소분류) 편집 ----------
     모든 조작은 작업 초안(dr) 위에서 하고, [적용] 때 applyCategoryDraft 로 한 번에 반영한다.
     · dr.cats   : 초안 CATS (대분류 { n, c, subs:[{n,c}, ...] })
     · dr.assign : 품목별 [대분류 번호, 소분류 번호] 초안 (PRODS 와 같은 순서)
     · dr.delProds : 함께 삭제하기로 한 품목 번호 목록 (적용 때 삭제) */
  function catDraftFromState() {
    return { cats: deepClone(CATS), assign: PRODS.map(function (p) { return [p.ci, p.si]; }), delProds: [] };
  }
  function catDraftRecalc(dr) {
    const del = {}; dr.delProds.forEach(function (i) { del[i] = 1; });
    dr.cats.forEach(function (c) { c.c = 0; c.subs.forEach(function (s) { s.c = 0; }); });
    for (let pi = 0; pi < dr.assign.length; pi++) {
      if (del[pi]) continue;
      const a = dr.assign[pi]; if (!a) continue;
      const c = dr.cats[a[0]]; if (!c) continue;
      c.c++;
      if (c.subs[a[1]]) c.subs[a[1]].c++;
    }
  }
  function catDraftAddCat(dr, name) {
    dr.cats.push({ n: String(name == null ? '' : name).trim(), c: 0, subs: [] });
    return dr.cats.length - 1;
  }
  function catDraftRenameCat(dr, ci, name) {
    if (!dr.cats[ci]) return false;
    dr.cats[ci].n = String(name == null ? '' : name).trim(); return true;
  }
  function catDraftAddSub(dr, ci, name) {
    if (!dr.cats[ci]) return -1;
    dr.cats[ci].subs.push({ n: String(name == null ? '' : name).trim(), c: 0 });
    catDraftRecalc(dr);
    return dr.cats[ci].subs.length - 1;
  }
  function catDraftRenameSub(dr, ci, si, name) {
    if (!dr.cats[ci] || !dr.cats[ci].subs[si]) return false;
    dr.cats[ci].subs[si].n = String(name == null ? '' : name).trim(); return true;
  }
  /* 소분류를 다른 대분류의 끝으로 이동 (소속 품목의 대분류·소분류 번호도 함께 변경) */
  function catDraftMoveSub(dr, fromCi, si, toCi) {
    const fc = dr.cats[fromCi], tc = dr.cats[toCi];
    if (!fc || !tc || !fc.subs[si] || fromCi === toCi) return false;
    const sub = fc.subs.splice(si, 1)[0];
    const newSi = tc.subs.length; tc.subs.push(sub);
    for (let pi = 0; pi < dr.assign.length; pi++) {
      const a = dr.assign[pi]; if (!a || a[0] !== fromCi) continue;
      if (a[1] === si) dr.assign[pi] = [toCi, newSi];
      else if (a[1] > si) dr.assign[pi] = [fromCi, a[1] - 1];
    }
    catDraftRecalc(dr); return true;
  }
  /* 소분류 삭제 — 소속 품목은 같은 대분류의 다른 소분류(toSi)로 옮긴 뒤 삭제 */
  function catDraftDeleteSubMove(dr, ci, si, toSi) {
    const c = dr.cats[ci];
    if (!c || !c.subs[si] || si === toSi || !c.subs[toSi]) return false;
    const target = toSi > si ? toSi - 1 : toSi;
    for (let pi = 0; pi < dr.assign.length; pi++) {
      const a = dr.assign[pi]; if (!a || a[0] !== ci) continue;
      if (a[1] === si) dr.assign[pi] = [ci, target];
      else if (a[1] > si) dr.assign[pi] = [ci, a[1] - 1];
    }
    c.subs.splice(si, 1); catDraftRecalc(dr); return true;
  }
  /* 소분류 삭제 — 소속 품목도 함께 삭제 (빈 소분류면 품목 삭제 없이 소분류만 삭제) */
  function catDraftDeleteSubAll(dr, ci, si) {
    const c = dr.cats[ci];
    if (!c || !c.subs[si]) return false;
    const del = {}; dr.delProds.forEach(function (i) { del[i] = 1; });
    for (let pi = 0; pi < dr.assign.length; pi++) {
      const a = dr.assign[pi]; if (!a || a[0] !== ci) continue;
      if (a[1] === si) { if (!del[pi]) { dr.delProds.push(pi); del[pi] = 1; } }
      else if (a[1] > si) dr.assign[pi] = [ci, a[1] - 1];
    }
    c.subs.splice(si, 1); catDraftRecalc(dr); return true;
  }
  /* 대분류 삭제 — 소분류(과 품목)는 다른 대분류(toCi) 끝으로 옮기고 이 대분류만 삭제 */
  function catDraftDeleteCatMove(dr, ci, toCi) {
    const c = dr.cats[ci], tc = dr.cats[toCi];
    if (!c || !tc || ci === toCi) return false;
    const base = tc.subs.length;
    const toCiNew = toCi > ci ? toCi - 1 : toCi;   // ci 삭제 후 번호가 하나씩 당겨진다
    c.subs.forEach(function (s) { tc.subs.push(s); });
    for (let pi = 0; pi < dr.assign.length; pi++) {
      const a = dr.assign[pi]; if (!a) continue;
      if (a[0] === ci) dr.assign[pi] = [toCiNew, base + a[1]];
      else if (a[0] > ci) dr.assign[pi] = [a[0] - 1, a[1]];
    }
    dr.cats.splice(ci, 1); catDraftRecalc(dr); return true;
  }
  /* 대분류 삭제 — 소분류와 소속 품목도 함께 삭제 */
  function catDraftDeleteCatAll(dr, ci) {
    const c = dr.cats[ci]; if (!c) return false;
    const del = {}; dr.delProds.forEach(function (i) { del[i] = 1; });
    for (let pi = 0; pi < dr.assign.length; pi++) {
      const a = dr.assign[pi]; if (!a) continue;
      if (a[0] === ci) { if (!del[pi]) { dr.delProds.push(pi); del[pi] = 1; } }
      else if (a[0] > ci) dr.assign[pi] = [a[0] - 1, a[1]];
    }
    dr.cats.splice(ci, 1); catDraftRecalc(dr); return true;
  }
  function catDraftIsDirty(dr) {
    if (dr.delProds.length) return true;
    if (JSON.stringify(dr.cats) !== JSON.stringify(CATS)) return true;
    for (let pi = 0; pi < PRODS.length; pi++) {
      const a = dr.assign[pi]; if (!a) continue;
      if (a[0] !== PRODS[pi].ci || a[1] !== PRODS[pi].si) return true;
    }
    return false;
  }
  /* 초안을 실제 데이터(CATS·PRODS·SPECS)에 반영한다. */
  function applyCategoryDraft(dr) {
    const del = {}; dr.delProds.forEach(function (i) { del[i] = 1; });
    for (let pi = 0; pi < PRODS.length; pi++) {
      if (del[pi]) continue;
      const a = dr.assign[pi]; if (!a) continue;
      if (dr.cats[a[0]] && dr.cats[a[0]].subs[a[1]]) { PRODS[pi].ci = a[0]; PRODS[pi].si = a[1]; }
    }
    replaceArray(CATS, deepClone(dr.cats));
    dr.delProds.slice().sort(function (a, b) { return b - a; }).forEach(function (pi) {
      if (PRODS[pi]) deleteProductData(pi);
    });
    reindexCatalog();
    return true;
  }

  /* ---------- data/catalog.js 만들기 (build_site.py 와 같은 보기 좋은 형식) ---------- */
  function jd(v) { return JSON.stringify(v); }
  function jdList(arr) { return '[' + (arr || []).map(jd).join(', ') + ']'; }
  function buildCatalogJs(header, data) {
    const L = [];
    if (header && String(header).trim()) L.push(String(header).replace(/\s+$/, ''));
    L.push('window.CATALOG_DATA = {');
    L.push('  /* 대분류(cats)와 세부 분류 목록 — 품목의 ci·si 번호가 이 순서를 가리킵니다. */');
    L.push('  "cats": [');
    data.cats.forEach(function (c, ci) {
      L.push('    { "n": ' + jd(c.n) + ', "c": ' + c.c + ', "subs": [');
      c.subs.forEach(function (s, si) { L.push('      { "n": ' + jd(s.n) + ', "c": ' + s.c + ' }' + (si < c.subs.length - 1 ? ',' : '')); });
      L.push('    ] }' + (ci < data.cats.length - 1 ? ',' : ''));
    });
    L.push('  ],');
    L.push('');
    L.push('  /* 품목 목록 — "n": 품목명, "ci": 대분류 번호, "si": 세부 분류 번호, "vat": VAT 구분,');
    L.push('     "ns": 규격 개수, "rng": specs 목록의 [시작 위치, 개수], "images": 제품 사진 경로들');
    L.push('     "d": 제품 설명(선택, 없으면 생략) */');
    L.push('  "prods": [');
    data.prods.forEach(function (p, i) {
      const dpart = p.d ? ', "d": ' + jd(p.d) : '';
      L.push('    { "n": ' + jd(p.n) + ', "ci": ' + p.ci + ', "si": ' + p.si + ', "vat": ' + jd(p.vat || '') + ', "ns": ' + p.ns + ', "pmin": ' + (p.pmin || 0) + ', "pmax": ' + (p.pmax || 0) + ', "rng": [' + p.rng[0] + ', ' + p.rng[1] + '], "images": ' + jdList(p.images || []) + dpart + ' }' + (i < data.prods.length - 1 ? ',' : ''));
    });
    L.push('  ],');
    L.push('');
    L.push('  /* 규격표 이름 목록 — specs 한 줄의 두 번째 숫자가 이 번호를 가리킵니다. */');
    L.push('  "gnames": [');
    data.gnames.forEach(function (g, i) { L.push('    ' + jd(g) + (i < data.gnames.length - 1 ? ',' : '')); });
    L.push('  ],');
    L.push('');
    L.push('  /* 규격 목록 — 한 줄 = 규격 1개: [품목번호, 규격표번호, "규격", "단위", 단가, "비고"]');
    L.push('     단가 null = "별도문의" 표시 / 단가 숫자(예: 1500) = 그 금액 표시');
    L.push('     "── [품목 N] ..." 주석 아래에 그 품목의 규격이 모여 있습니다. */');
    L.push('  "specs": [');
    let first = true;
    data.prods.forEach(function (p, pi) {
      if (!first) L.push('');
      first = false;
      const start = p.rng[0], cnt = p.rng[1];
      const catObj = data.cats[p.ci] || { n: '', subs: [] };
      const subObj = catObj.subs[p.si] || { n: '' };
      L.push('    /* ── [품목 ' + pi + '] ' + catObj.n + ' › ' + subObj.n + ' · ' + p.n + ' (규격 ' + cnt + '개) ── */');
      for (let k = start; k < start + cnt; k++) {
        const s = data.specs[k];
        const price = (typeof s[4] === 'number' && isFinite(s[4])) ? String(Math.trunc(s[4])) : 'null';
        L.push('    [' + pi + ', ' + s[1] + ', ' + jd(s[2]) + ', ' + jd(s[3]) + ', ' + price + ', ' + jd(s[5]) + '],');
      }
    });
    if (L.length && L[L.length - 1].slice(0, 5) === '    [' && L[L.length - 1].charAt(L[L.length - 1].length - 1) === ',') {
      L[L.length - 1] = L[L.length - 1].slice(0, -1);
    }
    L.push('  ]');
    L.push('};');
    L.push('');
    return L.join('\n');
  }

  /* ---------- index.html 안의 SITE_CONFIG 값만 바꾸기 ---------- */
  function jsStr(s) {
    return "'" + String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') + "'";
  }
  function replaceSiteConfig(htmlText, cfg) {
    const m = /<script id="site-config">([\s\S]*?)<\/script>/.exec(htmlText);
    if (!m) throw new Error('index.html에서 site-config 설정 블록을 찾지 못했습니다');
    const block = m[1];
    const om = /(const|let|var|window\.)\s*SITE_CONFIG\s*=\s*\{/.exec(block);
    if (!om) throw new Error('SITE_CONFIG 설정을 찾지 못했습니다');
    const litStart = om.index;
    const rest = block.slice(litStart);
    const cm = /\n[ \t]*\};/.exec(rest);
    if (!cm) throw new Error('SITE_CONFIG 설정의 끝을 찾지 못했습니다');
    const litEnd = litStart + cm.index + cm[0].length;
    const literal = block.slice(litStart, litEnd);
    const lines = literal.split('\n');
    const fieldRe = /^(\s*)([A-Za-z_$][\w$]*)(\s*:\s*)('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")(\s*,?)(.*)$/;
    const seen = {};
    for (let i = 1; i < lines.length; i++) {
      const fm = fieldRe.exec(lines[i]);
      if (!fm) continue;
      const key = fm[2];
      if (Object.prototype.hasOwnProperty.call(cfg, key)) {
        seen[key] = true;
        lines[i] = fm[1] + fm[2] + fm[3] + jsStr(cfg[key]) + fm[5] + fm[6];
      }
    }
    const extra = [];
    Object.keys(cfg).forEach(function (k) { if (!seen[k]) extra.push('    ' + k + ': ' + jsStr(cfg[k]) + ','); });
    if (extra.length) {
      let lastField = -1;
      for (let i = lines.length - 2; i >= 1; i--) { if (fieldRe.test(lines[i])) { lastField = i; break; } }
      if (lastField >= 0 && !/,\s*(\/\/.*)?$/.test(lines[lastField])) {
        lines[lastField] = lines[lastField].replace(/(\s*\/\/.*)?$/, function (t) { return ',' + (t || ''); });
      }
      Array.prototype.splice.apply(lines, [lines.length - 1, 0].concat(extra));
    }
    const newBlock = block.slice(0, litStart) + lines.join('\n') + block.slice(litEnd);
    return htmlText.slice(0, m.index) + '<script id="site-config">' + newBlock + '</script>' + htmlText.slice(m.index + m[0].length);
  }

  /* ---------- GitHub Contents API ---------- */
  function getToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function setToken(t) { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) {} updateKeyStatus(); }
  function ghHeaders(token) { return { 'Authorization': 'Bearer ' + token, 'Accept': 'application/vnd.github+json', 'Content-Type': 'application/json' }; }
  function ghErr(status, bodyText) {
    let m = ''; try { m = JSON.parse(bodyText).message || ''; } catch (e) { m = String(bodyText || '').slice(0, 120); }
    let hint = '';
    if (status === 401) hint = '저장 키가 올바르지 않거나 만료되었습니다.';
    else if (status === 403) hint = '저장 키에 쓰기 권한이 없습니다. Contents: Read and write 권한을 확인하세요.';
    else if (status === 404) hint = '저장소나 파일을 찾을 수 없습니다. 저장소 접근 권한을 확인하세요.';
    else if (status === 409) hint = '다른 곳에서 먼저 수정되었습니다. 잠시 뒤 다시 시도해 주세요.';
    else if (status === 422) hint = '요청 내용을 처리할 수 없습니다.';
    const e = new Error((hint || ('GitHub 오류 ' + status)) + (m ? ' (' + m + ')' : ''));
    e.status = status;
    return e;
  }
  function b64encodeUtf8(str) {
    const bytes = new TextEncoder().encode(String(str));
    let bin = ''; const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(bin);
  }
  function b64decodeUtf8(b64) {
    const bin = atob(String(b64 || '').replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }
  async function testConnection(token) {
    const r = await fetch(API, { headers: ghHeaders(token), cache: 'no-store' });
    const data = await r.json().catch(function () { return {}; });
    if (r.status === 401) throw new Error('토큰이 올바르지 않거나 만료되었습니다.');
    if (r.status === 404) throw new Error('저장소를 찾을 수 없습니다. 토큰의 Repository access 에서 ' + REPO + ' 를 선택했는지 확인하세요.');
    if (!r.ok) throw new Error('GitHub 오류 ' + r.status + (data && data.message ? ' — ' + data.message : ''));
    const pm = data.permissions || {};
    if (pm.push === false && pm.admin !== true && pm.maintain !== true) {
      throw new Error('이 저장소에 쓰기 권한이 없습니다. Fine-grained token 의 Permissions → Contents 를 Read and write 로 설정하세요.');
    }
    if (data.full_name && data.full_name.toLowerCase() !== REPO.toLowerCase()) throw new Error('다른 저장소에 연결되었습니다: ' + data.full_name);
    return data;
  }
  async function ghGetFile(path, token) {
    const r = await fetch(API + '/contents/' + path, { headers: ghHeaders(token), cache: 'no-store' });
    if (!r.ok) throw ghErr(r.status, await r.text());
    return await r.json();
  }
  async function ghPutContent(path, contentB64, message, sha, token, isImage) {
    function put(s) {
      const body = { message: message, content: contentB64 };
      if (s) body.sha = s;
      return fetch(API + '/contents/' + path, { method: 'PUT', headers: ghHeaders(token), body: JSON.stringify(body) });
    }
    let r = await put(sha);
    if (!r.ok && isImage && (r.status === 422 || r.status === 409)) {
      // 같은 이름의 파일이 이미 올라가 있으면 최신 sha 를 받아 덮어쓴다
      const txt = await r.text();
      const g = await fetch(API + '/contents/' + path, { headers: ghHeaders(token), cache: 'no-store' });
      if (g.ok) {
        const j = await g.json();
        r = await put(j.sha);
        if (r.ok) return await r.json();
        throw ghErr(r.status, await r.text());
      }
      throw ghErr(r.status, txt);
    }
    if (!r.ok) throw ghErr(r.status, await r.text());
    return await r.json();
  }

  /* ---------- 화면: 관리자 도구막대 ---------- */
  const CSS = [
    '.adm-bar{position:sticky;top:0;z-index:110;background:#0F2540;color:#F3F6FA;font-family:var(--sans);box-shadow:0 2px 10px rgba(0,0,0,.25)}',
    '.adm-bar-in{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 10px;max-width:1500px;margin:0 auto;font-size:.78rem}',
    '.adm-mode{font-weight:700;letter-spacing:.2px;white-space:nowrap;margin-right:2px}',
    '.adm-key{font-size:.72rem;padding:2px 8px;border-radius:10px;white-space:nowrap;font-weight:600}',
    '.adm-key.ok{background:rgba(58,210,159,.2);color:#7CF0C6}',
    '.adm-key.bad{background:rgba(255,197,49,.2);color:#FFD970}',
    '.adm-sep{width:1px;height:20px;background:rgba(255,255,255,.22)}',
    '.adm-sp{flex:1 1 auto}',
    '.adm-pend{font-size:.72rem;padding:2px 8px;border-radius:10px;white-space:nowrap;background:rgba(255,255,255,.08);color:#B7C6D8}',
    '.adm-pend.on{background:rgba(227,155,0,.28);color:#FFE0A0;font-weight:700}',
    '.adm-visitwrap{display:flex;align-items:center;margin-left:2px}',
    '.adm-visit{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:28px;padding:0 11px;border-radius:999px;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.1);color:#F3F6FA;font-family:var(--sans);font-size:.76rem;font-weight:700;white-space:nowrap;cursor:pointer;line-height:1;font-variant-numeric:tabular-nums}',
    '.adm-visit:hover{background:rgba(255,255,255,.2)}',
    '.adm-visit:active{transform:translateY(1px)}',
    '.adm-visit:disabled,.adm-visit.loading{opacity:.75;cursor:progress}',
    '.adm-visit.err{color:#FFD970;border-color:rgba(255,217,112,.45)}',
    '@media (max-width:640px){.adm-bar-in .adm-visitwrap{order:-1;flex:1 0 100%;justify-content:flex-end;margin:0 0 2px}}',
    '.adm-msg{padding:5px 12px;font-size:.76rem;color:#FFE9A8;background:rgba(0,0,0,.22);text-align:center}',
    '.adm-msg:empty{display:none}',
    '.adm-b{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:30px;padding:0 11px;border-radius:7px;border:1px solid var(--line);background:var(--surface);color:var(--ink);font-size:.78rem;font-weight:600;white-space:nowrap;cursor:pointer}',
    '.adm-b:hover{background:var(--surface2)}',
    '.adm-b:disabled{opacity:.45;cursor:default}',
    '.adm-b.adm-primary{background:var(--accent);border-color:var(--accent);color:#20180A}',
    '.adm-b.adm-primary:hover{filter:brightness(1.06)}',
    '.adm-b.adm-danger{color:#B3261E;border-color:#E0B4AE;background:#FDECEA}',
    '.adm-b.sm{height:24px;padding:0 7px;font-size:.7rem}',
    '@media (prefers-color-scheme: dark){.adm-b.adm-danger{color:#FFB4AB;border-color:#6B302B;background:#3A1D1B}}',
    '.adm-bar .adm-b{height:28px;padding:0 10px;font-size:.76rem;border-color:rgba(255,255,255,.25);background:rgba(255,255,255,.08);color:#F3F6FA}',
    '.adm-bar .adm-b:hover{background:rgba(255,255,255,.16)}',
    '.adm-bar .adm-b.adm-primary{background:var(--accent);border-color:var(--accent);color:#20180A}',
    '.adm-bar .adm-b.adm-primary:hover{filter:brightness(1.06)}',
    'body.th-adm-on .hdr{top:var(--adm-h,46px)}',
    'body.th-adm-on .side{top:var(--adm-h,46px)}',
    '@media (min-width:900px){body.th-adm-on .side{top:calc(var(--hdr) + var(--adm-h,46px));max-height:calc(100dvh - var(--hdr) - var(--adm-h,46px))}}',
    '.adm-cardbar{display:flex;align-items:center;gap:5px;margin:-2px 0 2px}',
    '.adm-cardtag{font-size:.66rem;font-weight:700;color:var(--inq);background:#FBF3E1;border:1px solid #E7D3A8;border-radius:4px;padding:1px 5px}',
    '@media (prefers-color-scheme: dark){.adm-cardtag{background:#2A2415;border-color:#3D3520}}',
    '.adm-cardbtn{flex:1 1 auto;height:28px;border-radius:7px;border:1px solid var(--line);background:var(--surface2);font-size:.76rem;font-weight:600;color:var(--ink)}',
    '.adm-cardbtn:hover{border-color:var(--brand)}',
    '.adm-cardbtn.del{color:#B3261E;border-color:#E0B4AE;background:#FDECEA}',
    '@media (prefers-color-scheme: dark){.adm-cardbtn.del{color:#FFB4AB;border-color:#6B302B;background:#3A1D1B}}',
    '.adm-ov{position:fixed;inset:0;z-index:130;background:rgba(9,14,22,.55);display:none;align-items:flex-start;justify-content:center;padding:22px 12px;overflow:auto;backdrop-filter:blur(1px)}',
    '.adm-ov.on{display:flex}',
    '.adm-modal{width:100%;max-width:780px;background:var(--surface);color:var(--ink);border-radius:14px;box-shadow:var(--sh2);border:1px solid var(--line);display:flex;flex-direction:column;overflow:hidden;font-family:var(--sans)}',
    '.adm-modal.adm-narrow{max-width:560px}',
    '.adm-mhd{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--line2);background:var(--surface2)}',
    '.adm-mhd h3{margin:0;font-size:.98rem;flex:1 1 auto;font-weight:700}',
    '.adm-x{width:30px;height:30px;border-radius:50%;background:var(--surface);border:1px solid var(--line);display:grid;place-items:center;font-size:.85rem;color:var(--ink2);cursor:pointer}',
    '.adm-mbd{padding:12px 14px 8px;display:flex;flex-direction:column;gap:10px}',
    '.adm-mft{display:flex;align-items:center;gap:6px;padding:10px 14px;border-top:1px solid var(--line2);background:var(--surface2);flex-wrap:wrap}',
    '.adm-note{margin:0;font-size:.78rem;color:var(--ink2);line-height:1.55}',
    '.adm-steps{margin:0;padding-left:18px;font-size:.78rem;color:var(--ink2);line-height:1.65}',
    '.adm-steps b{color:var(--ink)}',
    '.adm-lb{display:block;font-size:.74rem;font-weight:600;color:var(--ink2);margin-bottom:3px}',
    '.adm-hint{font-weight:400;color:var(--ink3);font-size:.7rem}',
    '.adm-in{width:100%;min-height:32px;border:1px solid var(--line);border-radius:7px;background:var(--surface);color:var(--ink);padding:5px 8px;font:inherit;font-size:.82rem;outline:none}',
    '.adm-in:focus{border-color:var(--accent);box-shadow:0 0 0 2px rgba(227,155,0,.18)}',
    'textarea.adm-in{resize:vertical;line-height:1.5}',
    '.adm-in.sm{min-height:28px;padding:3px 6px;font-size:.78rem}',
    '.adm-grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px 10px}',
    '@media (max-width:560px){.adm-grid2{grid-template-columns:1fr}}',
    '.adm-row{display:flex;flex-direction:column;min-width:0}',
    '.adm-row.full{grid-column:1/-1}',
    '.adm-sec-h{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;font-size:.82rem}',
    '.adm-sec-h b{font-size:.86rem}',
    '.adm-sec-h .adm-b{margin-left:auto}',
    '.adm-tbl-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:9px}',
    '.adm-tbl{width:100%;border-collapse:collapse;min-width:560px}',
    '.adm-tbl th{font-size:.68rem;color:var(--ink3);text-align:left;padding:6px 6px;background:var(--surface2);border-bottom:1px solid var(--line);font-weight:600}',
    '.adm-tbl td{padding:5px 5px;border-bottom:1px solid var(--line2);vertical-align:top}',
    '.adm-tbl tr:last-child td{border-bottom:0}',
    '.adm-tbl td:nth-child(1){width:30%}',
    '.adm-tbl td:nth-child(2){width:11%}',
    '.adm-tbl td:nth-child(3){width:20%}',
    '.adm-tbl td:nth-child(4){width:29%}',
    '.adm-tbl td:nth-child(5){width:52px}',
    '.adm-pv{font-size:.68rem;color:var(--inq);margin-top:2px;min-height:1em;font-family:var(--mono)}',
    '.adm-empty{color:var(--ink3);font-size:.78rem;text-align:center;padding:12px 6px;margin:0}',
    '.adm-ths{display:grid;grid-template-columns:repeat(auto-fill,minmax(124px,1fr));gap:8px}',
    '.adm-th{position:relative;border:1px solid var(--line);border-radius:9px;background:#fff;padding:5px;display:flex;flex-direction:column;gap:5px;min-width:0}',
    '.adm-thimg{position:relative;display:flex;align-items:center;justify-content:center;height:88px;border-radius:6px;background:#fff;overflow:hidden}',
    '.adm-thimg img{display:block;max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain}',
    '.adm-thno{position:absolute;left:4px;top:4px;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:rgba(15,37,64,.82);color:#fff;font-size:.66rem;font-weight:700;display:inline-flex;align-items:center;justify-content:center;line-height:1}',
    '.adm-thlead{position:absolute;right:4px;top:4px;padding:2px 6px;border-radius:4px;background:var(--accent);color:#20180A;font-size:.62rem;font-weight:800;line-height:1.2}',
    '.adm-thbtns{display:flex;gap:4px}',
    '.adm-thb{flex:1 1 0;min-width:0;min-height:32px;padding:0 4px;border-radius:6px;border:1px solid var(--line);background:var(--surface2);color:var(--ink);font-size:.72rem;font-weight:700;cursor:pointer;touch-action:manipulation;white-space:nowrap}',
    '.adm-thb:hover{border-color:var(--brand)}',
    '.adm-thb:active{transform:translateY(1px)}',
    '.adm-thb.rep{color:#1F5F9E;border-color:#B9D5EE;background:#EAF4FD}',
    '.adm-thb.del{color:#B3261E;border-color:#E0B4AE;background:#FDECEA}',
    '.adm-thb.first{min-height:30px;font-size:.7rem;font-weight:600}',
    '@media (prefers-color-scheme: dark){.adm-thb.rep{color:#9CCBFF;border-color:#2B4A6B;background:#152A3E}.adm-thb.del{color:#FFB4AB;border-color:#6B302B;background:#3A1D1B}}',
    '.adm-imgmsg{font-size:.74rem;color:var(--ok);min-height:1em;line-height:1.45;margin:0}',
    '.adm-imgmsg.err{color:#B3261E}',
    '@media (prefers-color-scheme: dark){.adm-imgmsg.err{color:#FFB4AB}}',
    '@media (max-width:560px){.adm-ths{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.adm-thimg{height:108px}.adm-thb{min-height:36px;font-size:.78rem}.adm-thb.first{min-height:34px}}',
    '.adm-err{font-size:.76rem;color:#B3261E;min-height:1em;line-height:1.45}',
    '.adm-err.ok{color:var(--ok)}',
    '@media (prefers-color-scheme: dark){.adm-err{color:#FFB4AB} .adm-err.ok{color:var(--ok)}}',
    '.adm-confirm{font-size:.88rem;line-height:1.55;margin:4px 0}',
    '.adm-empty.sm{padding:4px 6px;text-align:left}',
    '.adm-catmsg{font-size:.76rem;color:var(--ok);min-height:1em;line-height:1.45;margin:0}',
    '.adm-catmsg:empty{display:none}',
    '.adm-addcat{display:flex;gap:6px;align-items:center;background:var(--surface2);border:1px dashed var(--line);border-radius:9px;padding:7px}',
    '.adm-addcat .adm-in{flex:1 1 auto;min-width:0}',
    '.adm-catcard{border:1px solid var(--line);border-radius:9px;padding:8px;display:flex;flex-direction:column;gap:6px;background:var(--surface)}',
    '.adm-catrow{display:flex;flex-wrap:wrap;align-items:center;gap:5px}',
    '.adm-catnum{font-family:var(--mono);font-size:.7rem;color:var(--accent);min-width:20px;font-weight:700}',
    '.adm-catnm{font-size:.86rem;flex:1 1 120px;min-width:0;word-break:keep-all;overflow-wrap:anywhere}',
    '.adm-catct{font-size:.7rem;color:var(--ink3);white-space:nowrap;font-family:var(--mono)}',
    '.adm-catbtns{display:inline-flex;gap:4px;flex-wrap:wrap;margin-left:auto}',
    '.adm-subwrap{display:flex;flex-direction:column;gap:4px;padding-left:6px;border-left:2px solid var(--line2);margin-left:4px}',
    '.adm-subrow{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:3px 0}',
    '.adm-subnm{flex:1 1 130px;min-width:0;font-size:.78rem;overflow-wrap:anywhere}',
    '.adm-subtag{display:inline-block;font-size:.6rem;font-weight:700;color:var(--ink3);border:1px solid var(--line);border-radius:4px;padding:0 4px;margin-right:4px;vertical-align:1px}',
    '.adm-subct{font-family:var(--mono);font-size:.68rem;color:var(--ink3);min-width:22px;text-align:right}',
    '.adm-movsel{flex:0 1 148px;min-width:100px;max-width:190px;font-size:.72rem}',
    '.adm-addsub{display:flex;gap:4px;align-items:center;margin-top:2px}',
    '.adm-addsub .adm-in{flex:1 1 auto;min-width:0}',
    '.adm-dlg{border:1px solid var(--accent);border-radius:10px;padding:10px;background:var(--surface2);display:flex;flex-direction:column;gap:8px}',
    '.adm-dlg h4{margin:0;font-size:.88rem}',
    '.adm-dlgbox{border:1px solid var(--line);border-radius:8px;padding:8px;display:flex;flex-direction:column;gap:5px;background:var(--surface)}',
    '.adm-dlgt{font-size:.76rem;color:var(--ink)}',
    '.adm-dlgrow{display:flex;flex-wrap:wrap;gap:4px;align-items:center}',
    '.adm-dlgrow .adm-in{flex:1 1 140px;min-width:0}',
    '.adm-chk{display:flex;align-items:flex-start;gap:6px;font-size:.76rem;color:var(--ink);line-height:1.5;cursor:pointer}',
    '.adm-chk input{margin-top:3px;flex:0 0 auto;width:16px;height:16px}',
    '@media (max-width:560px){.adm-movsel{flex:1 1 100%;max-width:none}.adm-subrow .adm-b,.adm-catbtns .adm-b,.adm-addsub .adm-b,.adm-addcat .adm-b{min-height:32px}.adm-catbtns{width:100%;margin-left:0}.adm-catbtns .adm-b{flex:1 1 auto}}',
    'body.th-adm-lock{overflow:hidden}'
  ].join('\n');

  function injectStyles() {
    if (byId('admStyle')) return;
    const st = document.createElement('style'); st.id = 'admStyle'; st.textContent = CSS;
    (document.head || document.body).appendChild(st);
  }

  function buildBar() {
    if (byId('admBar')) return;
    const bar = document.createElement('div');
    bar.id = 'admBar'; bar.className = 'adm-bar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', '관리자 편집 도구');
    bar.innerHTML =
      '<div class="adm-bar-in">' +
        '<span class="adm-mode">🛠️ 관리자 편집 모드</span>' +
        '<span class="adm-key bad" id="admKeyStat">저장 키 설정 필요</span>' +
        '<button type="button" class="adm-b" data-adm-key="1">저장 키 설정</button>' +
        '<span class="adm-sep"></span>' +
        '<button type="button" class="adm-b" data-adm-add="1">＋ 새 제품 추가</button>' +
        '<button type="button" class="adm-b" data-adm-cats="1">🗂️ 카테고리 관리</button>' +
        '<button type="button" class="adm-b" data-adm-cfg="1">회사 정보·문구 수정</button>' +
        '<span class="adm-sp"></span>' +
        '<span class="adm-pend" id="admPend">변경 없음</span>' +
        '<button type="button" class="adm-b" data-adm-undo="1">되돌리기</button>' +
        '<button type="button" class="adm-b adm-primary" data-adm-save="1">실제 홈페이지에 저장</button>' +
        '<button type="button" class="adm-b" data-adm-exit="1">편집 끝내기</button>' +
        '<span class="adm-visitwrap"><button type="button" class="adm-visit" id="admVisit" data-adm-visit="1" title="방문 횟수 — 클릭하면 최신 숫자로 새로고침" aria-label="방문 횟수 새로고침">👁 방문 …</button></span>' +
      '</div>' +
      '<div class="adm-msg" id="admMsg" role="status"></div>';
    document.body.insertBefore(bar, document.body.firstChild);
  }

  function buildOverlay() {
    if (byId('admOv')) return;
    const ov = document.createElement('div');
    ov.id = 'admOv'; ov.className = 'adm-ov'; ov.setAttribute('aria-hidden', 'true');
    ov.innerHTML = '<div class="adm-modal" id="admBox" role="dialog" aria-modal="true"></div>';
    document.body.appendChild(ov);
  }

  function updateBarHeight() {
    const bar = byId('admBar'); if (!bar) return;
    document.body.style.setProperty('--adm-h', bar.offsetHeight + 'px');
  }
  /* ---------- 방문 횟수 배지 (관리자 모드에서는 조회만, 숫자를 올리지 않음) ---------- */
  function fmtVisit(n) { return String(Math.max(0, Math.floor(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function setVisitBadge(text, state) {
    const el = byId('admVisit'); if (!el) return;
    el.textContent = text;
    el.classList.remove('loading', 'err');
    if (state) el.classList.add(state);
    el.disabled = state === 'loading';
    updateBarHeight();
  }
  function refreshVisit() {
    const el = byId('admVisit'); if (!el) return;
    const seq = ++visitSeq;
    if (el.dataset.loaded === '1') { el.classList.add('loading'); el.disabled = true; }
    else setVisitBadge('👁 방문 …', 'loading');
    function fail() {
      if (seq !== visitSeq || !on) return;
      el.dataset.loaded = '1';
      setVisitBadge('방문수 확인 불가', 'err');
    }
    const getter = window.TH_VISIT && window.TH_VISIT.getCount;
    if (typeof getter !== 'function') { fail(); return; }
    let p;
    try { p = getter(); } catch (e) { fail(); return; }
    Promise.resolve(p).then(function (n) {
      if (seq !== visitSeq || !on) return;
      el.dataset.loaded = '1';
      setVisitBadge('👁 방문 ' + fmtVisit(n) + '회', '');
    }).catch(fail);
  }
  function setMsg(text) { const el = byId('admMsg'); if (el) el.textContent = text || ''; updateBarHeight(); }
  function updateKeyStatus() {
    const el = byId('admKeyStat'); if (!el) return;
    const has = !!getToken();
    el.textContent = has ? '저장 연결됨' : '저장 키 설정 필요';
    el.className = 'adm-key ' + (has ? 'ok' : 'bad');
  }
  function updateDirtyUI() {
    const el = byId('admPend'); if (!el) return;
    const info = currentPending();
    if (busy) { el.textContent = '저장 중…'; el.className = 'adm-pend on'; }
    else if (info.total) { el.textContent = '● 저장 대기 ' + info.total + '건'; el.className = 'adm-pend on'; }
    else { el.textContent = '변경 없음'; el.className = 'adm-pend'; }
    const ub = $('[data-adm-undo]'); if (ub) ub.disabled = busy || !info.total;
    const sb = $('[data-adm-save]'); if (sb) sb.disabled = busy;
  }

  /* ---------- 모달 공통 ---------- */
  function openOverlay(narrow) {
    const ov = byId('admOv'), b = byId('admBox'); if (!ov) return;
    if (b) b.classList.toggle('adm-narrow', !!narrow);
    ov.classList.add('on'); ov.setAttribute('aria-hidden', 'false');
    try { ov.scrollTop = 0; } catch (e) {}
    document.body.classList.add('th-adm-lock');
  }
  function closeOverlay() {
    const ov = byId('admOv'); if (ov) { ov.classList.remove('on'); ov.setAttribute('aria-hidden', 'true'); }
    document.body.classList.remove('th-adm-lock');
    editing = null; confirmCb = null; replacingIdx = -1;
  }
  function openConfirm(html, cb) {
    confirmCb = cb || null;
    const b = byId('admBox'); if (!b) return;
    b.innerHTML = '<div class="adm-mhd"><h3>확인</h3></div>' +
      '<div class="adm-mbd"><p class="adm-confirm">' + html + '</p></div>' +
      '<div class="adm-mft"><button type="button" class="adm-b" data-adm-cfno="1">취소</button><span class="adm-sp"></span><button type="button" class="adm-b adm-primary" data-adm-cfyes="1">확인</button></div>';
    openOverlay(true);
  }

  /* ---------- 회사 정보·문구 모달 ---------- */
  function openConfigModal() {
    const b = byId('admBox'); if (!b) return;
    const rows = CFG_FIELDS.map(function (f) {
      const k = f[0], label = f[1], kind = f[2];
      const v = SITE_CONFIG[k] == null ? '' : String(SITE_CONFIG[k]);
      const inp = kind === 'textarea'
        ? '<textarea class="adm-in" id="admCfg_' + k + '" rows="' + (k === 'heroDescription' ? 2 : 3) + '">' + esc(v) + '</textarea>'
        : '<input type="text" class="adm-in" id="admCfg_' + k + '" value="' + esc(v) + '">';
      return '<div class="adm-row"><label class="adm-lb" for="admCfg_' + k + '">' + esc(label) + ' <span class="adm-hint">' + k + '</span></label>' + inp + '</div>';
    }).join('');
    b.innerHTML = '<div class="adm-mhd"><h3>🏢 회사 정보·문구 수정</h3><button type="button" class="adm-x" data-adm-mclose="1" aria-label="닫기">✕</button></div>' +
      '<div class="adm-mbd"><p class="adm-note">여기서 고친 값은 [적용]을 누르면 홈페이지 전체(헤더·홈 배너·회사소개·견적·문의안내·푸터)에 바로 반영됩니다. [실제 홈페이지에 저장]을 눌러야 방문자에게 보이는 홈페이지에 저장됩니다.</p>' + rows + '</div>' +
      '<div class="adm-mft"><button type="button" class="adm-b" data-adm-mclose="1">취소</button><span class="adm-sp"></span><button type="button" class="adm-b adm-primary" data-adm-applycfg="1">적용</button></div>';
    openOverlay();
  }
  function onApplyConfig() {
    CFG_FIELDS.forEach(function (f) {
      const el = byId('admCfg_' + f[0]); if (el) SITE_CONFIG[f[0]] = String(el.value == null ? '' : el.value).trim();
    });
    closeOverlay();
    paintStatic(); render(); updateDirtyUI();
    toast('회사 정보·문구를 적용했습니다 — 아직 저장 전입니다');
  }

  /* ---------- 저장 키 모달 ---------- */
  function openKeyModal() {
    const b = byId('admBox'); if (!b) return;
    b.innerHTML = '<div class="adm-mhd"><h3>🔑 GitHub 저장 키 설정</h3><button type="button" class="adm-x" data-adm-mclose="1" aria-label="닫기">✕</button></div>' +
      '<div class="adm-mbd">' +
        '<p class="adm-note">홈페이지에 직접 저장하려면 <b>' + esc(REPO) + '</b> 저장소에 쓰기 권한이 있는 GitHub 토큰이 필요합니다. 토큰은 <b>이 브라우저에만</b> 저장되며 홈페이지 파일에는 기록되지 않습니다.</p>' +
        '<ol class="adm-steps">' +
          '<li>GitHub 로그인 → 오른쪽 위 프로필 사진 → <b>Settings</b></li>' +
          '<li><b>Developer settings</b> → <b>Personal access tokens</b> → <b>Fine-grained tokens</b> → <b>Generate new token</b></li>' +
          '<li><b>Repository access</b>: Only select repositories → <b>' + esc(REPO) + '</b> 선택</li>' +
          '<li><b>Permissions</b> → Repository permissions → <b>Contents: Read and write</b> 선택</li>' +
          '<li>만든 토큰(github_pat_… 또는 ghp_…)을 복사해 아래에 붙여넣고 <b>[연결 테스트 &amp; 저장]</b></li>' +
        '</ol>' +
        '<div class="adm-row"><label class="adm-lb" for="admTok">GitHub 토큰 (Personal Access Token)</label>' +
        '<input type="password" id="admTok" class="adm-in" autocomplete="off" spellcheck="false" placeholder="github_pat_… 또는 ghp_…" value="' + esc(getToken()) + '"></div>' +
        '<div class="adm-err" id="admTokMsg" role="status"></div>' +
      '</div>' +
      '<div class="adm-mft"><button type="button" class="adm-b adm-danger" data-adm-keydel="1">키 삭제</button><span class="adm-sp"></span><button type="button" class="adm-b" data-adm-mclose="1">닫기</button><button type="button" class="adm-b adm-primary" data-adm-keytest="1">연결 테스트 &amp; 저장</button></div>';
    openOverlay(true);
  }
  async function onKeyTest() {
    const b = byId('admBox'); if (!b) return;
    const inp = b.querySelector('#admTok'), msg = b.querySelector('#admTokMsg');
    const tok = String(inp ? inp.value : '').trim();
    if (msg) { msg.className = 'adm-err'; msg.textContent = ''; }
    if (!tok) { if (msg) msg.textContent = '토큰을 붙여넣어 주세요.'; return; }
    if (msg) msg.textContent = '연결을 확인하는 중…';
    const btn = b.querySelector('[data-adm-keytest]'); if (btn) btn.disabled = true;
    try {
      await testConnection(tok);
      setToken(tok);
      if (msg) { msg.className = 'adm-err ok'; msg.textContent = '연결되었습니다. 저장 키를 이 브라우저에 저장했습니다.'; }
      toast('GitHub 저장 연결이 확인되었습니다');
    } catch (err) {
      if (msg) { msg.className = 'adm-err'; msg.textContent = (err && err.message) ? err.message : String(err); }
    } finally { if (btn) btn.disabled = false; }
  }
  function onKeyDelete() {
    setToken('');
    const b = byId('admBox'); if (b) {
      const inp = b.querySelector('#admTok'); if (inp) inp.value = '';
      const msg = b.querySelector('#admTokMsg'); if (msg) { msg.className = 'adm-err'; msg.textContent = '저장 키를 삭제했습니다.'; }
    }
    toast('저장 키를 삭제했습니다');
  }

  /* ---------- 제품 편집 모달 ---------- */
  function productModalHTML() {
    const d = editing.draft, isNew = editing.pi < 0;
    const catOpts = CATS.map(function (c, i) { return '<option value="' + i + '"' + (i === d.ci ? ' selected' : '') + '>' + esc(c.n) + '</option>'; }).join('');
    const catObj = CATS[d.ci] || CATS[0] || { subs: [] };
    const subOpts = catObj.subs.length
      ? catObj.subs.map(function (s, j) { return '<option value="' + j + '"' + (j === d.si ? ' selected' : '') + '>' + esc(s.n) + '</option>'; }).join('')
      : '<option value="">(소분류 없음 — 카테고리 관리에서 추가)</option>';
    const specRows = d.specs.map(function (r, i) {
      const pv = hasPrice(r.price) ? num(r.price) + '원' : (SITE_CONFIG.defaultPriceLabel || '별도문의');
      return '<tr>' +
        '<td><input type="text" class="adm-in sm" data-sf="spec" data-i="' + i + '" value="' + esc(r.spec) + '" placeholder="예) SF 10"></td>' +
        '<td><input type="text" class="adm-in sm" data-sf="unit" data-i="' + i + '" value="' + esc(r.unit) + '" placeholder="m"></td>' +
        '<td><input type="text" class="adm-in sm" data-sf="price" data-i="' + i + '" value="' + (hasPrice(r.price) ? num(r.price) : '') + '" placeholder="' + esc(SITE_CONFIG.defaultPriceLabel || '별도문의') + '" inputmode="numeric">' +
          '<div class="adm-pv" data-pv="' + i + '">' + esc(pv) + '</div></td>' +
        '<td><input type="text" class="adm-in sm" data-sf="note" data-i="' + i + '" value="' + esc(r.note) + '" placeholder="비고"></td>' +
        '<td><button type="button" class="adm-b adm-danger sm" data-adm-delspec="' + i + '">삭제</button></td>' +
      '</tr>';
    }).join('');
    const imgCells = d.images.map(function (src, i) {
      return '<div class="adm-th" data-imgcard="' + i + '">' +
        '<div class="adm-thimg">' +
          '<img src="' + esc(imgSrc(src)) + '" alt="사진 ' + (i + 1) + '">' +
          '<span class="adm-thno">' + (i + 1) + '</span>' +
          (i === 0 ? '<span class="adm-thlead">대표</span>' : '') +
        '</div>' +
        '<div class="adm-thbtns">' +
          '<button type="button" class="adm-thb rep" data-adm-imgrep="' + i + '">변경</button>' +
          '<button type="button" class="adm-thb del" data-adm-imgdel="' + i + '">삭제</button>' +
        '</div>' +
        (i > 0 ? '<button type="button" class="adm-thb first" data-adm-imgfirst="' + i + '">▲ 대표로</button>' : '') +
      '</div>';
    }).join('');
    const imgMsg = editing.msg ? '<p class="adm-imgmsg' + (editing.msgErr ? ' err' : '') + '" id="admImgMsg" role="status">' + esc(editing.msg) + '</p>' : '';
    return '<div class="adm-mhd"><h3>' + (isNew ? '＋ 새 제품 추가' : '✏️ 제품 편집') + '</h3><button type="button" class="adm-x" data-adm-mclose="1" aria-label="닫기">✕</button></div>' +
      '<div class="adm-mbd">' +
        '<div class="adm-grid2">' +
          '<div class="adm-row full"><label class="adm-lb" for="admPN">제품명</label><input type="text" id="admPN" class="adm-in" value="' + esc(d.n) + '" placeholder="예) GW,SF,SW 후렉시블"></div>' +
          '<div class="adm-row"><label class="adm-lb" for="admCI">대분류 <span class="adm-hint">상단 [카테고리 관리]에서 추가·수정·이동</span></label><select id="admCI" class="adm-in">' + catOpts + '</select></div>' +
          '<div class="adm-row"><label class="adm-lb" for="admSI">소분류</label><select id="admSI" class="adm-in">' + subOpts + '</select></div>' +
          '<div class="adm-row full"><label class="adm-lb" for="admPD">설명 / 비고 <span class="adm-hint">(선택 — 카드와 상세 화면에 표시)</span></label><textarea id="admPD" class="adm-in" rows="2" placeholder="예) 방수·방폭용, 재고 문의">' + esc(d.d || '') + '</textarea></div>' +
        '</div>' +
        '<div class="adm-sec-h"><b>규격 목록</b><span class="adm-hint">단가를 비우면 ' + esc(SITE_CONFIG.defaultPriceLabel) + ', 숫자를 넣으면 원화 금액으로 표시됩니다.</span><button type="button" class="adm-b" data-adm-addspec="1">＋ 규격 추가</button></div>' +
        '<div class="adm-tbl-wrap"><table class="adm-tbl"><thead><tr><th>규격명</th><th>단위</th><th>단가 (원)</th><th>비고</th><th></th></tr></thead><tbody>' +
          (specRows || '<tr><td colspan="5"><p class="adm-empty">규격이 없습니다. “＋ 규격 추가”를 눌러 주세요.</p></td></tr>') +
        '</tbody></table></div>' +
        '<div class="adm-sec-h"><b>사진 <span class="adm-hint">' + d.images.length + '장</span></b><span class="adm-hint">사진마다 [변경]으로 바꾸거나 [삭제]로 뺄 수 있습니다. 고른 사진은 최대 폭 ' + MAX_IMG_W + 'px WebP/JPEG로 자동 압축됩니다.</span><button type="button" class="adm-b" data-adm-imgadd="1">＋ 사진 추가</button></div>' +
        '<input type="file" id="admFile" accept="image/*" multiple hidden>' +
        '<input type="file" id="admFileRep" accept="image/*" hidden>' +
        '<div class="adm-ths">' + (imgCells || '<p class="adm-empty">사진이 없습니다. “＋ 사진 추가”를 눌러 주세요.</p>') + '</div>' +
        imgMsg +
      '</div>' +
      '<div class="adm-mft"><button type="button" class="adm-b" data-adm-mclose="1">취소</button><span class="adm-sp"></span><button type="button" class="adm-b adm-primary" data-adm-applyprod="1">적용</button></div>';
  }

  function syncProductDraftFromDOM() {
    if (!editing) return;
    const b = byId('admBox'); if (!b) return;
    const pn = b.querySelector('#admPN'); if (pn) editing.draft.n = pn.value;
    const ci = b.querySelector('#admCI'); if (ci) editing.draft.ci = +ci.value;
    const si = b.querySelector('#admSI'); if (si) editing.draft.si = si.value === '' ? -1 : +si.value;
    const pd = b.querySelector('#admPD'); if (pd) editing.draft.d = pd.value;
    const ins = b.querySelectorAll('input[data-sf]');
    for (let i = 0; i < ins.length; i++) {
      const el = ins[i]; const row = editing.draft.specs[+el.dataset.i]; if (!row) continue;
      const f = el.dataset.sf;
      if (f === 'price') row.price = parsePrice(el.value);
      else if (f === 'unit') row.unit = el.value;
      else if (f === 'note') row.note = el.value;
      else row.spec = el.value;
    }
  }
  function onPriceInput(e) {
    const inp = e.target;
    const digits = String(inp.value || '').replace(/[^\d]/g, '');
    const v = digits === '' ? null : Number(digits);
    inp.value = v === null ? '' : num(v);
    const i = +inp.dataset.i;
    if (editing && editing.draft.specs[i]) editing.draft.specs[i].price = v;
    const b = byId('admBox');
    const pv = b && b.querySelector('[data-pv="' + i + '"]');
    if (pv) pv.textContent = v === null ? (SITE_CONFIG.defaultPriceLabel || '별도문의') : num(v) + '원';
  }
  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        try {
          const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
          if (!w0 || !h0) throw new Error('이미지 크기를 읽지 못했습니다');
          const scale = Math.min(1, MAX_IMG_W / w0);
          const w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
          const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          let dataUrl = cv.toDataURL('image/webp', IMG_QUALITY), ext = 'webp';
          if (!/^data:image\/webp/.test(dataUrl)) { dataUrl = cv.toDataURL('image/jpeg', IMG_QUALITY); ext = 'jpg'; }
          URL.revokeObjectURL(url);
          resolve({ dataUrl: dataUrl, base64: dataUrl.slice(dataUrl.indexOf(',') + 1), ext: ext, width: w, height: h });
        } catch (err) { URL.revokeObjectURL(url); reject(err); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('이미지를 읽지 못했습니다')); };
      img.src = url;
    });
  }
  async function onImageFiles(e) {
    const inp = e.target;
    const files = Array.prototype.slice.call(inp.files || []);
    inp.value = '';
    if (!files.length || !editing) return;
    syncProductDraftFromDOM();
    setMsg('사진 준비 중…');
    let added = 0;
    for (let i = 0; i < files.length; i++) {
      try {
        const out = await compressImage(files[i]);
        if (!editing) return;
        const name = 'up_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6) + '.' + out.ext;
        const path = 'images/' + name;
        uploadQueue[path] = out.base64;
        window.TH_ADMIN_IMG = window.TH_ADMIN_IMG || {};
        window.TH_ADMIN_IMG[path] = out.dataUrl;
        editing.draft.images.push(path);
        added++;
      } catch (err) {
        toast('사진을 처리하지 못했습니다: ' + (err && err.message ? err.message : err));
      }
    }
    setMsg('');
    if (editing) {
      if (added) { editing.msg = '사진 ' + added + '장을 추가했습니다 — [적용]을 누르면 반영됩니다.'; editing.msgErr = false; }
      mountProductModal(false);
    }
  }
  /* [변경] 버튼으로 고른 사진 1장을 해당 순번 자리에 그대로 교체한다. */
  async function onReplaceFile(e) {
    const inp = e.target;
    const file = inp.files && inp.files[0];
    inp.value = '';
    const idx = replacingIdx; replacingIdx = -1;
    if (!file || !editing || idx < 0 || idx >= editing.draft.images.length) return;
    syncProductDraftFromDOM();
    setMsg('사진 준비 중…');
    try {
      const out = await compressImage(file);
      if (!editing || idx >= editing.draft.images.length) return;
      const name = 'up_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6) + '.' + out.ext;
      const path = 'images/' + name;
      uploadQueue[path] = out.base64;
      window.TH_ADMIN_IMG = window.TH_ADMIN_IMG || {};
      window.TH_ADMIN_IMG[path] = out.dataUrl;
      const oldPath = draftImageReplace(editing.draft, idx, path);
      dropUploadIfUnused(oldPath);
      editing.msg = (idx + 1) + '번 사진을 바꿨습니다 — [적용]을 누르면 반영됩니다.';
      editing.msgErr = false;
    } catch (err) {
      if (editing) {
        editing.msg = '사진을 처리하지 못했습니다: ' + (err && err.message ? err.message : err);
        editing.msgErr = true;
      } else toast('사진을 처리하지 못했습니다: ' + (err && err.message ? err.message : err));
    } finally {
      setMsg('');
    }
    if (editing) mountProductModal(false);
  }
  function mountProductModal(focusName) {
    const b = byId('admBox'); if (!b || !editing) return;
    const ov = byId('admOv'); const sc = ov ? ov.scrollTop : 0;
    b.className = 'adm-modal';
    b.innerHTML = productModalHTML();
    if (ov && !focusName) { try { ov.scrollTop = sc; } catch (e) {} }
    const ciSel = b.querySelector('#admCI');
    if (ciSel) ciSel.addEventListener('change', function () { syncProductDraftFromDOM(); editing.draft.ci = +ciSel.value; editing.draft.si = (CATS[editing.draft.ci] && CATS[editing.draft.ci].subs.length) ? 0 : -1; mountProductModal(false); });
    const priceIns = b.querySelectorAll('input[data-sf="price"]');
    for (let i = 0; i < priceIns.length; i++) priceIns[i].addEventListener('input', onPriceInput);
    const fi = b.querySelector('#admFile');
    if (fi) fi.addEventListener('change', onImageFiles);
    const fr = b.querySelector('#admFileRep');
    if (fr) fr.addEventListener('change', onReplaceFile);
    const pn = b.querySelector('#admPN');
    if (pn && focusName) setTimeout(function () { try { pn.focus(); } catch (e) {} }, 30);
  }
  function onAddSpecRow() {
    if (!editing) return;
    syncProductDraftFromDOM();
    const last = editing.draft.specs[editing.draft.specs.length - 1];
    editing.draft.specs.push({ gidx: last ? last.gidx : 0, spec: '', unit: '', price: null, note: '' });
    mountProductModal(false);
  }
  function onApplyProduct() {
    if (!editing) return;
    syncProductDraftFromDOM();
    if (!String(editing.draft.n || '').trim()) {
      toast('제품명을 입력해 주세요');
      const el = byId('admBox').querySelector('#admPN'); if (el) el.focus();
      return;
    }
    const d = cleanDraft(editing.draft);
    if (!CATS[d.ci]) { toast('대분류를 선택해 주세요'); return; }
    if (!CATS[d.ci].subs[d.si]) { toast(CATS[d.ci].subs.length ? '소분류를 선택해 주세요' : '이 대분류에는 소분류가 없습니다 — [카테고리 관리]에서 먼저 추가해 주세요'); return; }
    const pi = editing.pi, wasNew = pi < 0;
    closeOverlay();
    let newPi = -1;
    if (wasNew) newPi = addNewProductData(d); else applyProductEditData(pi, d);
    if (wasNew) { S.view = 'all'; S.cat = -1; S.sub = -1; S.q = ''; S.sort = 'default'; S.page = Math.ceil(PRODS.length / PAGE); const qi = byId('q'); if (qi) qi.value = ''; }
    afterDataChange();
    toast(wasNew ? '새 제품을 추가했습니다 — 아직 저장 전입니다' : '제품을 수정했습니다 — 아직 저장 전입니다');
    if (wasNew) {
      const card = document.querySelector('.card[data-pi="' + newPi + '"]');
      if (card && card.scrollIntoView) { try { card.scrollIntoView({ block: 'center' }); } catch (e) {} }
    }
  }
  function onDeleteProduct(pi) {
    if (!PRODS[pi]) return;
    const name = esc(PRODS[pi].n);
    openConfirm('이 제품을 삭제할까요?<br><span class="adm-hint">' + name + '</span>', function () {
      const p = deleteProductData(pi);
      afterDataChange();
      toast('“' + p.n + '” 제품을 삭제했습니다 — 아직 저장 전입니다');
    });
  }

  /* ---------- 카테고리 관리 모달 (대분류 추가·이름 변경·삭제 / 소분류 추가·이름 변경·삭제·다른 대분류로 이동) ---------- */
  function catModalShell(bodyHtml, footHtml) {
    return '<div class="adm-mhd"><h3>🗂️ 카테고리 관리</h3><button type="button" class="adm-x" data-adm-mclose="1" aria-label="닫기">✕</button></div>' +
      '<div class="adm-mbd">' + bodyHtml + '</div>' +
      '<div class="adm-mft">' + footHtml + '</div>';
  }
  function catListHTML(dr, msg) {
    let liveCount = 0;
    for (let i = 0; i < dr.assign.length; i++) { if (dr.delProds.indexOf(i) < 0) liveCount++; }
    const addCat = '<div class="adm-addcat"><input type="text" class="adm-in sm" id="admNewCat" placeholder="새 대분류 이름" aria-label="새 대분류 이름" maxlength="60"><button type="button" class="adm-b adm-primary sm" data-catop="addcat">＋ 대분류 추가</button></div>';
    const cards = dr.cats.map(function (c, ci) {
      const others = dr.cats.map(function (x, i) { return i === ci ? '' : '<option value="' + i + '">' + esc(x.n) + '</option>'; }).join('');
      const subs = c.subs.map(function (s, si) {
        const moveSel = dr.cats.length > 1
          ? '<select class="adm-in sm adm-movsel" data-movesel="' + ci + ':' + si + '" aria-label="' + esc(s.n) + '을 옮길 대분류"><option value="">다른 대분류로 이동…</option>' + others + '</select>' +
            '<button type="button" class="adm-b sm adm-moveb" data-catop="move" data-ci="' + ci + '" data-si="' + si + '">이동</button>'
          : '';
        return '<div class="adm-subrow" data-subrow="' + ci + ':' + si + '">' +
          '<span class="adm-subnm"><span class="adm-subtag">소분류</span>' + esc(s.n) + '</span>' +
          '<span class="adm-subct">' + s.c + '</span>' +
          '<button type="button" class="adm-b sm" data-catop="renamesub" data-ci="' + ci + '" data-si="' + si + '">✏️ 이름 변경</button>' +
          moveSel +
          '<button type="button" class="adm-b adm-danger sm" data-catop="delsub" data-ci="' + ci + '" data-si="' + si + '">삭제</button>' +
        '</div>';
      }).join('');
      return '<div class="adm-catcard" data-catcard="' + ci + '">' +
        '<div class="adm-catrow">' +
          '<span class="adm-catnum">' + String(ci + 1).padStart(2, '0') + '</span>' +
          '<b class="adm-catnm">' + esc(c.n) + '</b>' +
          '<span class="adm-catct">' + c.c + ' 품목</span>' +
          '<span class="adm-catbtns"><button type="button" class="adm-b sm" data-catop="renamecat" data-ci="' + ci + '">✏️ 이름 변경</button>' +
          '<button type="button" class="adm-b adm-danger sm" data-catop="delcat" data-ci="' + ci + '">🗑️ 대분류 삭제</button></span>' +
        '</div>' +
        '<div class="adm-subwrap">' + (subs || '<p class="adm-empty sm">소분류가 없습니다. 아래에서 추가해 주세요.</p>') +
          '<div class="adm-addsub"><input type="text" class="adm-in sm" data-newsub="' + ci + '" placeholder="새 소분류 이름" aria-label="' + esc(c.n) + ' 새 소분류 이름" maxlength="60"><button type="button" class="adm-b sm" data-catop="addsub" data-ci="' + ci + '">＋ 소분류 추가</button></div>' +
        '</div>' +
      '</div>';
    }).join('');
    return catModalShell(
      '<p class="adm-note">대분류·소분류를 <b>추가·이름 변경·삭제</b>할 수 있고, 소분류는 <b>다른 대분류로 이동</b>할 수 있습니다. 바꾼 내용은 <b>[적용]</b>을 눌러야 홈페이지와 저장 대기에 반영됩니다.</p>' +
      '<div class="adm-catmsg" id="admCatMsg" role="status">' + (msg ? esc(msg) : '') + '</div>' +
      addCat + cards,
      '<button type="button" class="adm-b" data-adm-mclose="1">취소</button><span class="adm-sp"></span>' +
      '<span class="adm-hint">대분류 ' + dr.cats.length + '개 · 품목 ' + liveCount + '개</span>' +
      '<button type="button" class="adm-b adm-primary" data-catop="apply">적용</button>'
    );
  }
  function catDialogHTML(dr, dlg, msg) {
    const err = '<div class="adm-err" id="admDlgMsg" role="status">' + (msg ? esc(msg) : '') + '</div>';
    if (dlg.type === 'renamecat') {
      const c = dr.cats[dlg.ci]; if (!c) return '';
      return catModalShell(
        '<div class="adm-dlg"><h4>✏️ 대분류 이름 변경</h4>' +
        '<label class="adm-lb" for="admCatRename">대분류 이름</label>' +
        '<input type="text" class="adm-in" id="admCatRename" value="' + esc(c.n) + '" maxlength="60">' + err +
        '</div>',
        '<button type="button" class="adm-b" data-catop="dlgcancel">취소</button><span class="adm-sp"></span>' +
        '<button type="button" class="adm-b adm-primary" data-catop="renamecat-ok" data-ci="' + dlg.ci + '">이름 변경</button>'
      );
    }
    if (dlg.type === 'renamesub') {
      const c = dr.cats[dlg.ci], s = c && c.subs[dlg.si]; if (!s) return '';
      return catModalShell(
        '<div class="adm-dlg"><h4>✏️ 소분류 이름 변경</h4>' +
        '<p class="adm-note">대분류: <b>' + esc(c.n) + '</b> · 소속 품목 ' + s.c + '개</p>' +
        '<label class="adm-lb" for="admSubRename">소분류 이름</label>' +
        '<input type="text" class="adm-in" id="admSubRename" value="' + esc(s.n) + '" maxlength="60">' + err +
        '</div>',
        '<button type="button" class="adm-b" data-catop="dlgcancel">취소</button><span class="adm-sp"></span>' +
        '<button type="button" class="adm-b adm-primary" data-catop="renamesub-ok" data-ci="' + dlg.ci + '" data-si="' + dlg.si + '">이름 변경</button>'
      );
    }
    if (dlg.type === 'cat') {
      const c = dr.cats[dlg.ci]; if (!c) return '';
      if (!c.subs.length && c.c === 0) {
        return catModalShell(
          '<p class="adm-confirm">대분류 “<b>' + esc(c.n) + '</b>”을(를) 삭제할까요?<br><span class="adm-hint">이 대분류에는 소분류·품목이 없습니다.</span></p>' + err,
          '<button type="button" class="adm-b" data-catop="dlgcancel">취소</button><span class="adm-sp"></span>' +
          '<button type="button" class="adm-b adm-danger" data-catop="delfree" data-ci="' + dlg.ci + '">대분류 삭제</button>'
        );
      }
      const otherOpts = dr.cats.map(function (x, i) { return i === dlg.ci ? '' : '<option value="' + i + '">' + esc(x.n) + '</option>'; }).join('');
      const canMove = c.subs.length > 0 && dr.cats.length > 1;
      const delLabel = c.subs.length ? ('소분류 ' + c.subs.length + '개' + (c.c ? '와 품목 ' + c.c + '개' : '') + '를') : ('품목 ' + c.c + '개를');
      return catModalShell(
        '<div class="adm-dlg"><h4>🗑️ 대분류 “' + esc(c.n) + '” 삭제</h4>' +
        '<p class="adm-note">이 대분류에 <b>소분류 ' + c.subs.length + '개 · 품목 ' + c.c + '개</b>가 있습니다. 실수로 지우지 않도록 아래에서 처리 방법을 선택해 주세요.</p>' +
        (canMove
          ? '<div class="adm-dlgbox"><b class="adm-dlgt">방법 1 · 다른 대분류로 옮기고 삭제</b>' +
            '<div class="adm-dlgrow"><select class="adm-in sm" id="admCatMoveTo" aria-label="옮길 대분류">' + otherOpts + '</select>' +
            '<button type="button" class="adm-b sm" data-catop="delmove" data-ci="' + dlg.ci + '">옮기고 삭제</button></div>' +
            '<p class="adm-hint">소분류 ' + c.subs.length + '개' + (c.c ? '와 품목 ' + c.c + '개' : '') + '가 선택한 대분류 끝으로 옮겨진 뒤 이 대분류만 삭제됩니다.</p></div>'
          : (c.subs.length ? '<p class="adm-hint">다른 대분류가 없어 옮길 수 없습니다. 먼저 새 대분류를 추가하거나 아래에서 함께 삭제해 주세요.</p>' : '')) +
        '<div class="adm-dlgbox"><b class="adm-dlgt">방법 2 · 함께 삭제</b>' +
        '<label class="adm-chk"><input type="checkbox" data-cat-ack="cat"><span>' + delLabel + ' <b>함께 삭제</b>하는 것을 확인합니다.<br><span class="adm-hint">[적용] 전에는 [되돌리기]로 원복할 수 있습니다.</span></span></label>' +
        '<button type="button" class="adm-b adm-danger sm" id="admDelAllBtn" data-catop="delall" data-ci="' + dlg.ci + '" disabled>🗑️ 대분류와 함께 삭제</button></div>' +
        err + '</div>',
        '<button type="button" class="adm-b" data-catop="dlgcancel">← 돌아가기</button>'
      );
    }
    if (dlg.type === 'sub') {
      const c = dr.cats[dlg.ci], s = c && c.subs[dlg.si]; if (!s) return '';
      if (!s.c) {
        return catModalShell(
          '<p class="adm-confirm">소분류 “<b>' + esc(s.n) + '</b>”을(를) 삭제할까요?<br><span class="adm-hint">이 소분류에는 품목이 없습니다.</span></p>' + err,
          '<button type="button" class="adm-b" data-catop="dlgcancel">취소</button><span class="adm-sp"></span>' +
          '<button type="button" class="adm-b adm-danger" data-catop="delfree" data-ci="' + dlg.ci + '" data-si="' + dlg.si + '">소분류 삭제</button>'
        );
      }
      const otherSubOpts = c.subs.map(function (x, j) { return j === dlg.si ? '' : '<option value="' + j + '">' + esc(x.n) + '</option>'; }).join('');
      const canMove = c.subs.length > 1;
      return catModalShell(
        '<div class="adm-dlg"><h4>🗑️ 소분류 “' + esc(s.n) + '” 삭제</h4>' +
        '<p class="adm-note">이 소분류에 <b>품목 ' + s.c + '개</b>가 있습니다. 실수로 지우지 않도록 아래에서 처리 방법을 선택해 주세요.</p>' +
        (canMove
          ? '<div class="adm-dlgbox"><b class="adm-dlgt">방법 1 · 같은 대분류의 다른 소분류로 옮기고 삭제</b>' +
            '<div class="adm-dlgrow"><select class="adm-in sm" id="admSubMoveTo" aria-label="옮길 소분류">' + otherSubOpts + '</select>' +
            '<button type="button" class="adm-b sm" data-catop="delmove" data-ci="' + dlg.ci + '" data-si="' + dlg.si + '">옮기고 삭제</button></div>' +
            '<p class="adm-hint">품목 ' + s.c + '개가 선택한 소분류로 옮겨진 뒤 이 소분류만 삭제됩니다.</p></div>'
          : '<p class="adm-hint">같은 대분류에 다른 소분류가 없어 옮길 수 없습니다. 먼저 소분류를 추가하거나 아래에서 함께 삭제해 주세요.</p>') +
        '<div class="adm-dlgbox"><b class="adm-dlgt">방법 2 · 함께 삭제</b>' +
        '<label class="adm-chk"><input type="checkbox" data-cat-ack="sub"><span>품목 ' + s.c + '개를 <b>함께 삭제</b>하는 것을 확인합니다.<br><span class="adm-hint">[적용] 전에는 [되돌리기]로 원복할 수 있습니다.</span></span></label>' +
        '<button type="button" class="adm-b adm-danger sm" id="admDelAllBtn" data-catop="delall" data-ci="' + dlg.ci + '" data-si="' + dlg.si + '" disabled>🗑️ 소분류와 품목 함께 삭제</button></div>' +
        err + '</div>',
        '<button type="button" class="adm-b" data-catop="dlgcancel">← 돌아가기</button>'
      );
    }
    return '';
  }
  function catModalHTML(dr, dlg, msg) {
    return dlg ? catDialogHTML(dr, dlg, msg) : catListHTML(dr, msg);
  }
  function mountCatModal() {
    const b = byId('admBox'); if (!b || !editing || editing.kind !== 'cats') return;
    const ov = byId('admOv'); const sc = ov ? ov.scrollTop : 0;
    b.className = 'adm-modal';
    b.innerHTML = catModalHTML(editing.draft, editing.dlg, editing.msg);
    if (ov) { try { ov.scrollTop = sc; } catch (e) {} }
  }
  function setCatModalMsg(text) {
    if (!editing) return;
    editing.msg = text || '';
    const el = byId('admCatMsg') || byId('admDlgMsg');
    if (el) el.textContent = text || '';
  }
  function openCatModal() {
    editing = { kind: 'cats', draft: catDraftFromState(), dlg: null, msg: '' };
    mountCatModal();
    openOverlay();
    const inp = byId('admNewCat'); if (inp && inp.focus) { try { inp.focus({ preventScroll: true }); } catch (e) {} }
  }
  function onApplyCategories() {
    if (!editing || editing.kind !== 'cats') return;
    const dr = editing.draft;
    for (let i = 0; i < dr.cats.length; i++) {
      const nm = String(dr.cats[i].n == null ? '' : dr.cats[i].n).trim();
      if (!nm) { setCatModalMsg('대분류 이름을 비울 수 없습니다. (' + (i + 1) + '번째)'); return; }
      dr.cats[i].n = nm;
      for (let j = 0; j < dr.cats[i].subs.length; j++) {
        const sn = String(dr.cats[i].subs[j].n == null ? '' : dr.cats[i].subs[j].n).trim();
        if (!sn) { setCatModalMsg('소분류 이름을 비울 수 없습니다. (' + nm + ' ' + (j + 1) + '번째)'); return; }
        dr.cats[i].subs[j].n = sn;
      }
    }
    if (!catDraftIsDirty(dr)) { closeOverlay(); toast('변경된 카테고리가 없습니다'); return; }
    closeOverlay();
    applyCategoryDraft(dr);
    afterDataChange();
    toast('카테고리 변경을 적용했습니다 — 아직 저장 전입니다');
  }
  function onCatOp(d, el) {
    if (!editing || editing.kind !== 'cats') return;
    const dr = editing.draft;
    const b = byId('admBox');
    const op = d.catop;
    const ci = d.ci != null ? +d.ci : -1;
    const si = d.si != null ? +d.si : -1;
    if (op === 'addcat') {
      const inp = byId('admNewCat');
      const nm = String(inp && inp.value || '').trim();
      if (!nm) { setCatModalMsg('새 대분류 이름을 입력해 주세요.'); if (inp && inp.focus) inp.focus(); return; }
      catDraftAddCat(dr, nm);
      editing.msg = '새 대분류 “' + nm + '”을(를) 추가했습니다 — [적용]을 누르면 반영됩니다.';
      mountCatModal(); return;
    }
    if (op === 'addsub') {
      if (!dr.cats[ci]) return;
      const inp = b && b.querySelector('[data-newsub="' + ci + '"]');
      const nm = String(inp && inp.value || '').trim();
      if (!nm) { setCatModalMsg('새 소분류 이름을 입력해 주세요.'); if (inp && inp.focus) inp.focus(); return; }
      catDraftAddSub(dr, ci, nm);
      editing.msg = '“' + dr.cats[ci].n + '”에 소분류 “' + nm + '”을(를) 추가했습니다 — [적용]을 누르면 반영됩니다.';
      mountCatModal(); return;
    }
    if (op === 'renamecat') {
      editing.dlg = { type: 'renamecat', ci: ci }; editing.msg = ''; mountCatModal();
      const inp = byId('admCatRename'); if (inp) { try { inp.focus({ preventScroll: true }); if (inp.select) inp.select(); } catch (e) {} }
      return;
    }
    if (op === 'renamesub') {
      editing.dlg = { type: 'renamesub', ci: ci, si: si }; editing.msg = ''; mountCatModal();
      const inp = byId('admSubRename'); if (inp) { try { inp.focus({ preventScroll: true }); if (inp.select) inp.select(); } catch (e) {} }
      return;
    }
    if (op === 'renamecat-ok') {
      const inp = byId('admCatRename'); const nm = String(inp && inp.value || '').trim();
      if (!nm) { setCatModalMsg('대분류 이름을 입력해 주세요.'); return; }
      const old = dr.cats[ci] ? dr.cats[ci].n : '';
      if (old === nm) { editing.dlg = null; editing.msg = '이름이 바뀌지 않았습니다.'; mountCatModal(); return; }
      catDraftRenameCat(dr, ci, nm);
      editing.dlg = null; editing.msg = '대분류 이름을 “' + old + '”에서 “' + nm + '”(으)로 바꿨습니다 — [적용]을 누르면 반영됩니다.';
      mountCatModal(); return;
    }
    if (op === 'renamesub-ok') {
      const inp = byId('admSubRename'); const nm = String(inp && inp.value || '').trim();
      if (!nm) { setCatModalMsg('소분류 이름을 입력해 주세요.'); return; }
      const old = dr.cats[ci] && dr.cats[ci].subs[si] ? dr.cats[ci].subs[si].n : '';
      if (old === nm) { editing.dlg = null; editing.msg = '이름이 바뀌지 않았습니다.'; mountCatModal(); return; }
      catDraftRenameSub(dr, ci, si, nm);
      editing.dlg = null; editing.msg = '소분류 이름을 “' + old + '”에서 “' + nm + '”(으)로 바꿨습니다 — 소속 품목에도 함께 반영됩니다 — [적용]을 누르면 반영됩니다.';
      mountCatModal(); return;
    }
    if (op === 'delsub') { editing.dlg = { type: 'sub', ci: ci, si: si }; editing.msg = ''; mountCatModal(); return; }
    if (op === 'delcat') { editing.dlg = { type: 'cat', ci: ci }; editing.msg = ''; mountCatModal(); return; }
    if (op === 'move') {
      const sel = b && b.querySelector('[data-movesel="' + ci + ':' + si + '"]');
      const toCi = sel && sel.value !== '' ? +sel.value : -1;
      if (!(toCi >= 0) || toCi === ci || !dr.cats[toCi]) { setCatModalMsg('이동할 대분류를 선택해 주세요.'); return; }
      if (!dr.cats[ci] || !dr.cats[ci].subs[si]) return;
      const sn = dr.cats[ci].subs[si].n, tn = dr.cats[toCi].n;
      catDraftMoveSub(dr, ci, si, toCi);
      editing.msg = '소분류 “' + sn + '”을(를) “' + tn + '”(으)로 옮겼습니다 — 소속 품목도 함께 이동합니다 — [적용]을 누르면 반영됩니다.';
      mountCatModal(); return;
    }
    if (op === 'dlgcancel') { editing.dlg = null; editing.msg = ''; mountCatModal(); return; }
    if (op === 'delfree') {
      const g = editing.dlg; if (!g) return;
      if (g.type === 'cat') catDraftDeleteCatAll(dr, g.ci); else catDraftDeleteSubAll(dr, g.ci, g.si);
      editing.dlg = null; editing.msg = '삭제했습니다 — [적용]을 누르면 반영됩니다.'; mountCatModal(); return;
    }
    if (op === 'delmove') {
      const g = editing.dlg; if (!g) return;
      if (g.type === 'cat') {
        const sel = byId('admCatMoveTo'); const toCi = sel && sel.value !== '' ? +sel.value : -1;
        if (!(toCi >= 0) || toCi === g.ci || !dr.cats[toCi]) { setCatModalMsg('옮길 대분류를 선택해 주세요.'); return; }
        const nm = dr.cats[g.ci].n, tn = dr.cats[toCi].n;
        catDraftDeleteCatMove(dr, g.ci, toCi);
        editing.dlg = null; editing.msg = '대분류 “' + nm + '”의 소분류·품목을 “' + tn + '”(으)로 옮기고 대분류를 삭제했습니다 — [적용]을 누르면 반영됩니다.';
      } else {
        const sel = byId('admSubMoveTo'); const toSi = sel && sel.value !== '' ? +sel.value : -1;
        const c = dr.cats[g.ci];
        if (!c || !(toSi >= 0) || toSi === g.si || !c.subs[toSi]) { setCatModalMsg('옮길 소분류를 선택해 주세요.'); return; }
        const sn = c.subs[g.si].n, tn = c.subs[toSi].n;
        catDraftDeleteSubMove(dr, g.ci, g.si, toSi);
        editing.dlg = null; editing.msg = '소분류 “' + sn + '”의 품목을 “' + tn + '”(으)로 옮기고 소분류를 삭제했습니다 — [적용]을 누르면 반영됩니다.';
      }
      mountCatModal(); return;
    }
    if (op === 'delall') {
      const g = editing.dlg; if (!g) return;
      const ack = b && b.querySelector('[data-cat-ack]');
      if (!ack || !ack.checked) { setCatModalMsg('“함께 삭제” 확인 체크박스를 먼저 선택해 주세요.'); return; }
      if (g.type === 'cat') catDraftDeleteCatAll(dr, g.ci); else catDraftDeleteSubAll(dr, g.ci, g.si);
      editing.dlg = null; editing.msg = '소분류·품목을 함께 삭제했습니다 — [적용]을 누르면 반영됩니다.'; mountCatModal(); return;
    }
    if (op === 'apply') { onApplyCategories(); return; }
  }
  function onDocChange(e) {
    if (!on) return;
    const t = e.target;
    if (t && t.dataset && t.dataset.catAck != null) {
      const btn = byId('admDelAllBtn');
      if (btn) btn.disabled = !t.checked;
      const msgEl = byId('admDlgMsg'); if (msgEl && t.checked) msgEl.textContent = '';
    }
  }

  /* ---------- 되돌리기 · 저장 ---------- */
  function onUndo() {
    const info = currentPending();
    if (!info.total) { toast('되돌릴 변경 사항이 없습니다'); return; }
    openConfirm('저장하지 않은 변경을 모두 되돌릴까요?', function () {
      restoreFromSnapshot();
      afterDataChange();
      toast('변경 사항을 되돌렸습니다');
    });
  }
  function isImageUsed(path) {
    for (let i = 0; i < PRODS.length; i++) { const im = PRODS[i].images || []; if (im.indexOf(path) >= 0) return true; }
    return false;
  }
  async function onSave() {
    if (busy) return;
    const token = getToken();
    if (!token) { toast('먼저 저장 키를 설정해 주세요'); openKeyModal(); return; }
    const info = currentPending();
    if (!info.total) { toast('저장할 변경 사항이 없습니다'); return; }
    busy = true; updateDirtyUI();
    try {
      // 1) 새 사진 업로드
      const qkeys = Object.keys(uploadQueue).filter(isImageUsed);
      for (let i = 0; i < qkeys.length; i++) {
        const path = qkeys[i]; if (!uploadQueue[path]) continue;
        setMsg('사진 업로드 중… (' + (i + 1) + '/' + qkeys.length + ')');
        const filename = path.indexOf('images/') === 0 ? path.slice(7) : path;
        await ghPutContent('images/' + filename, uploadQueue[path], '관리자 편집: 사진 추가 — ' + filename, null, token, true);
        delete uploadQueue[path];
      }
      // 2) 제품·규격·사진 데이터
      if (info.catalog) {
        setMsg('제품 데이터 저장 중…');
        const cur = await ghGetFile('data/catalog.js', token);
        const text = b64decodeUtf8(cur.content);
        const i0 = text.indexOf('window.CATALOG_DATA');
        const header = i0 >= 0 ? text.slice(0, i0) : '';
        const out = buildCatalogJs(header, { cats: CATS, prods: PRODS, gnames: GN, specs: SPECS });
        await ghPutContent('data/catalog.js', b64encodeUtf8(out), '관리자 편집: 제품·규격·사진 데이터 업데이트', cur.sha, token);
      }
      // 3) 회사 정보·문구 (index.html 의 SITE_CONFIG 값만 교체)
      if (info.config) {
        setMsg('회사 정보·문구 저장 중…');
        const cur = await ghGetFile('index.html', token);
        const text = b64decodeUtf8(cur.content);
        const out = replaceSiteConfig(text, SITE_CONFIG);
        await ghPutContent('index.html', b64encodeUtf8(out), '관리자 편집: 회사 정보·문구 업데이트', cur.sha, token);
      }
      takeSnapshot();
      updateDirtyUI();
      const done = '저장 완료! 약 30초~1분 뒤 홈페이지에 반영됩니다.';
      setMsg(done); toast(done);
    } catch (err) {
      const msg = '저장 실패: ' + (err && err.message ? err.message : err);
      setMsg(msg); toast(msg);
    } finally { busy = false; updateDirtyUI(); }
  }

  /* ---------- 시작 · 종료 ---------- */
  function onBeforeUnload(e) {
    if (!on || !orig) return;
    if (currentPending().total) { e.preventDefault(); e.returnValue = ''; return ''; }
  }
  function onKeydown(e) {
    if (!on) return;
    if (e.key !== 'Escape') return;
    const ov = byId('admOv');
    if (ov && ov.classList.contains('on')) {
      if (editing && editing.kind === 'cats' && editing.dlg) { editing.dlg = null; editing.msg = ''; mountCatModal(); return; }
      closeOverlay();
    }
  }
  function onDocClick(e) {
    if (!on) return;
    const tgt = e.target; if (!tgt || !tgt.closest) return;
    const ov = byId('admOv');
    if (ov && ov.classList.contains('on') && tgt === ov) { closeOverlay(); return; }
    const el = tgt.closest('[data-adm-edit],[data-adm-del],[data-adm-key],[data-adm-add],[data-adm-cats],[data-adm-cfg],[data-adm-undo],[data-adm-save],[data-adm-exit],[data-adm-visit],[data-adm-mclose],[data-adm-keytest],[data-adm-keydel],[data-adm-applyprod],[data-adm-applycfg],[data-adm-addspec],[data-adm-delspec],[data-adm-imgadd],[data-adm-imgrep],[data-adm-imgdel],[data-adm-imgfirst],[data-adm-cfyes],[data-adm-cfno],[data-catop]');
    if (!el || !el.dataset) return;
    const d = el.dataset;
    if (d.admEdit != null) { const pi = +d.admEdit; editing = { pi: pi, draft: productDraftOf(pi) }; mountProductModal(true); openOverlay(); return; }
    if (d.admCats != null) { openCatModal(); return; }
    if (d.catop != null) { onCatOp(d, el); return; }
    if (d.admDel != null) { onDeleteProduct(+d.admDel); return; }
    if (d.admKey != null) { openKeyModal(); return; }
    if (d.admAdd != null) { editing = { pi: -1, draft: productDraftOf(-1) }; mountProductModal(true); openOverlay(); return; }
    if (d.admCfg != null) { openConfigModal(); return; }
    if (d.admUndo != null) { onUndo(); return; }
    if (d.admSave != null) { onSave(); return; }
    if (d.admExit != null) { stop(); return; }
    if (d.admVisit != null) { refreshVisit(); return; }
    if (d.admMclose != null) { closeOverlay(); return; }
    if (d.admKeytest != null) { onKeyTest(); return; }
    if (d.admKeydel != null) { onKeyDelete(); return; }
    if (d.admApplyprod != null) { onApplyProduct(); return; }
    if (d.admApplycfg != null) { onApplyConfig(); return; }
    if (d.admAddspec != null) { onAddSpecRow(); return; }
    if (d.admDelspec != null) { const i = +d.admDelspec; if (editing) { syncProductDraftFromDOM(); editing.draft.specs.splice(i, 1); mountProductModal(false); } return; }
    if (d.admImgadd != null) { const b = byId('admBox'); const fi = b && b.querySelector('#admFile'); if (fi) { syncProductDraftFromDOM(); fi.value = ''; fi.click(); } return; }
    if (d.admImgrep != null) {
      const i = +d.admImgrep;
      if (editing && i >= 0 && i < editing.draft.images.length) {
        syncProductDraftFromDOM(); replacingIdx = i;
        const b = byId('admBox'); const fr = b && b.querySelector('#admFileRep');
        if (fr) { fr.value = ''; fr.click(); }
      }
      return;
    }
    if (d.admImgdel != null) {
      const i = +d.admImgdel;
      if (editing) {
        syncProductDraftFromDOM();
        const old = draftImageRemove(editing.draft, i);
        if (old != null) {
          dropUploadIfUnused(old);
          editing.msg = (i + 1) + '번 사진을 삭제했습니다 — [적용]을 누르면 반영됩니다.';
          editing.msgErr = false;
          mountProductModal(false);
        }
      }
      return;
    }
    if (d.admImgfirst != null) {
      const i = +d.admImgfirst;
      if (editing) {
        syncProductDraftFromDOM();
        if (draftImageToFront(editing.draft, i)) {
          editing.msg = (i + 1) + '번 사진을 대표(1번) 사진으로 올렸습니다 — [적용]을 누르면 반영됩니다.';
          editing.msgErr = false;
          mountProductModal(false);
        }
      }
      return;
    }
    if (d.admCfyes != null) { const cb = confirmCb; confirmCb = null; closeOverlay(); if (cb) cb(); return; }
    if (d.admCfno != null) { confirmCb = null; closeOverlay(); return; }
  }

  function start() {
    if (on) return;
    on = true; window.TH_ADMIN_ON = true;
    window.TH_ADMIN_IMG = window.TH_ADMIN_IMG || {};
    uploadQueue = {};
    takeSnapshot();
    injectStyles();
    buildBar();
    buildOverlay();
    document.body.classList.add('th-adm-on');
    if (!wired) {
      wired = true;
      document.addEventListener('click', onDocClick);
      document.addEventListener('keydown', onKeydown);
      document.addEventListener('change', onDocChange);
      window.addEventListener('resize', updateBarHeight);
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    updateKeyStatus(); updateDirtyUI(); updateBarHeight();
    refreshVisit();
    try {
      const u = new URL(location.href);
      if (u.searchParams.get('edit') !== '1') { u.searchParams.set('edit', '1'); history.replaceState(null, '', u.pathname + u.search + u.hash); }
    } catch (e) {}
    render();
    toast('관리자 편집 모드가 켜졌습니다');
  }
  function doStop() {
    on = false; window.TH_ADMIN_ON = false; visitSeq++;
    closeOverlay();
    const bar = byId('admBar'); if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
    const ov = byId('admOv'); if (ov && ov.parentNode) { ov.parentNode.removeChild(ov); }
    const st = byId('admStyle'); if (st && st.parentNode) st.parentNode.removeChild(st);
    document.body.classList.remove('th-adm-on', 'th-adm-lock');
    try { document.body.style.removeProperty('--adm-h'); } catch (e) {}
    window.removeEventListener('beforeunload', onBeforeUnload);
    try {
      const u = new URL(location.href);
      if (u.searchParams.get('edit') === '1') { u.searchParams.delete('edit'); history.replaceState(null, '', u.pathname + (u.search || '') + u.hash); }
    } catch (e) {}
    restoreFromSnapshot();
    afterDataChange();
    toast('관리자 편집 모드를 끝냈습니다');
  }
  function stop() {
    if (!on) return;
    if (currentPending().total) {
      openConfirm('저장하지 않은 변경이 있습니다. 편집을 끝낼까요?<br><span class="adm-hint">저장하지 않은 변경은 사라집니다.</span>', doStop);
      return;
    }
    doStop();
  }

  window.TH_ADMIN = {
    start: start, stop: stop, isOn: function () { return on; },
    /* 테스트에서만 쓰는 내부 함수 */
    _test: {
      buildCatalogJs: buildCatalogJs, replaceSiteConfig: replaceSiteConfig, jsStr: jsStr,
      productDraftOf: productDraftOf, cleanDraft: cleanDraft,
      applyProductEditData: applyProductEditData, addNewProductData: addNewProductData, deleteProductData: deleteProductData,
      currentPending: currentPending, takeSnapshot: takeSnapshot, restoreFromSnapshot: restoreFromSnapshot,
      parsePrice: parsePrice, recalcCounts: recalcCounts, reindexCatalog: reindexCatalog,
      draftImageReplace: draftImageReplace, draftImageRemove: draftImageRemove, draftImageToFront: draftImageToFront,
      dropUploadIfUnused: dropUploadIfUnused,
      catDraftFromState: catDraftFromState, catDraftRecalc: catDraftRecalc, catDraftAddCat: catDraftAddCat,
      catDraftRenameCat: catDraftRenameCat, catDraftAddSub: catDraftAddSub, catDraftRenameSub: catDraftRenameSub,
      catDraftMoveSub: catDraftMoveSub, catDraftDeleteSubMove: catDraftDeleteSubMove, catDraftDeleteSubAll: catDraftDeleteSubAll,
      catDraftDeleteCatMove: catDraftDeleteCatMove, catDraftDeleteCatAll: catDraftDeleteCatAll,
      catDraftIsDirty: catDraftIsDirty, applyCategoryDraft: applyCategoryDraft, afterDataChange: afterDataChange,
      catModalHTMLFor: function (dr, dlg, msg) { return catModalHTML(dr, dlg, msg); },
      uploadQueue: function () { return uploadQueue; },
      queueUpload: function (p, b64) { uploadQueue[p] = b64; }
    }
  };
})();
