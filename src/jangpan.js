/* 장판 계산기
   - 장판 폭 1500mm 또는 1800mm(SHEET.widths, 계산기 위에서 고름), 길이는 10cm(SHEET.unit) 단위로 잘라 판매
   - 공간마다 가로 × 세로(cm) → 롤을 어느 방향으로 풀지(세로 방향/가로 방향) 정해서 줄 수와 줄 길이 계산
       줄 수 = 깔 폭 ÷ 1500 올림, 마지막 줄은 남는 폭만큼만 쓰고 나머지 폭은 "남는 조각"
       줄 길이 = 깔 길이 + 끝 여유분, 10cm 단위 올림
   - 남는 조각(폭 × 길이)은 다른 공간 마지막 줄(폭이 같거나 좁은 줄)에 이어 쓸 수 있음
       조각을 쓰면 그 줄은 새로 안 잘라도 되고, 조각에서 또 남는 부분은 다시 남는 조각이 됨
   - 자동 배치: 공간별 방향 조합 × 마지막 줄 처리 순서를 다 해보고 총 길이가 가장 짧은 것(같으면 이음매 적은 것)
   - 화면: 롤 재단 그림, 깔리는 모습(남는 조각을 끌어다 놓기), 재단 요청 목록 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const panel = $("calcPanel");
  if (!panel || !$("jBoard")) return;

  const SH = window.SHEET || { rollW: 1500, unit: 100 };
  let RW = SH.rollW; /* 지금 고른 장판 폭. 폭을 바꾸면 전부 다시 계산 */
  const UN = SH.unit;
  const MINW = 100, MINL = 200; /* 이보다 좁거나 짧은 조각은 재활용 못 하는 자투리로 봄 */
  const SCRW = 50, SCRL = 100;  /* 남는 조각 목록에 보여주는 최소 크기 (5cm × 10cm 미만은 칼질 부스러기) */
  /* 지금 고른 장판 종류 (우드, 대리석 450, 대리석 600). 바꾸면 무늬 그림과 무늬 맞춤 길이가 바뀜 */
  const PRODS = (window.PRODUCTS || []).filter((p) => p.pattern === "sheet");
  let PROD = PRODS.find((p) => p.code === window.DEFAULT_ITEM) || PRODS[0] || {};
  let TEX = "", TEXW = RW, TEXH = RW, REP = 0;
  function useProd(p) { PROD = p || {}; TEX = PROD.board || PROD.image || ""; TEXW = +PROD.width || RW; TEXH = +PROD.height || RW; REP = +PROD.repeat || 0; }
  useProd(PROD);
  const COLORS = ["#1a1a1a", "#2a8c82", "#d9772b", "#7a4fb5", "#3d8b37", "#c2456b", "#4a6fd1", "#8f6b2f", "#5d6b7a", "#b0413e"];
  const NS = "http://www.w3.org/2000/svg";
  const ROOM_MAX = 10;
  const RM = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  const up = (v) => Math.ceil(v / UN - 1e-9) * UN;
  const fm = (mm) => (Math.round(mm / 100) / 10).toFixed(1);
  const fcm = (mm) => Math.round(mm / 10) + "cm";
  const num = (v) => { const x = parseFloat(String(v).replace(/,/g, ".").replace(/[^0-9.]/g, "")); return isFinite(x) && x > 0 ? x : 0; };
  const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };

  /* ---------- 계산 ---------- */
  /* 공간 하나를 줄(slot)로 나눔. o: "v" 세로 방향(롤을 세로 길이로 풂), "h" 가로 방향 */
  function roomSlots(r, o, opt) {
    const W = r.w + opt.turn, H = r.h + opt.turn;
    const across = o === "v" ? W : H, along = o === "v" ? H : W;
    const n = Math.max(1, Math.ceil(across / RW - 1e-9));
    const L = up(along + opt.margin);
    /* 대리석처럼 무늬를 맞춰야 하면 2번째 줄부터 무늬 반복 길이만큼 더 자름 (옆 줄과 무늬 위치를 맞추려고 밀어서 자르는 몫) */
    const Lm = REP > 0 ? up(along + opt.margin + REP) : L;
    const out = [];
    for (let i = 0; i < n; i++) out.push({ id: r.id + ":" + i, room: r, i, n, o, w: i < n - 1 ? RW : across - (n - 1) * RW, L: i > 0 ? Lm : L, rep: i > 0 && REP > 0 ? REP : 0, along, across, W, H });
    return out;
  }
  /* moves(조각 → 줄) 를 순서대로 적용해서 지금 상태를 만듦
     조각 id: "F"+줄id = 그 줄을 새로 자르고 남는 폭
     재활용 조각은 한 번만 잘라 씀: 다른 줄 하나를 통째로(끝까지) 덮을 때만 쓰고, 쓰고 남은 부분은 버림 (잔 조각, 이음매 방지)
     ox, oy 는 그 조각이 원래 잘린 롤 안 위치(mm) → 무늬가 이어져 보이고 롤 그림에도 씀 */
  function evaluate(slots, moves) {
    const S = new Map(), P = new Map(), applied = [];
    for (const s of slots) S.set(s.id, Object.assign({}, s, { segs: [], unc: s.L, frozen: false }));
    const fresh = (sid) => {
      const s = S.get(sid); if (!s) return null;
      s.frozen = true; /* 이 줄 남는 폭을 꺼내 쓴 뒤로는 이 줄에 다른 조각을 못 넣음 (길이가 바뀌면 안 되니까) */
      const id = "F" + sid;
      if (P.has(id)) return P.get(id);
      if (s.unc > 0 && RW - s.w >= MINW && s.unc >= MINL) { const p = { id, w: RW - s.w, len: s.unc, ox: s.w, oy: 0, root: sid, used: null }; P.set(id, p); return p; }
      /* 너무 좁거나 짧아서 못 쓰는 남는 폭도 실제로 남는 건 보여줌 */
      if (s.unc > 0 && RW - s.w >= SCRW && s.unc >= SCRL) P.set(id, { id, w: RW - s.w, len: s.unc, ox: s.w, oy: 0, root: sid, used: null, scrap: true });
      return null;
    };
    for (const m of moves) {
      let p = P.get(m.p);
      if (!p && m.p[0] === "F" && m.p.indexOf(".") < 0) p = fresh(m.p.slice(1));
      const s = S.get(m.s);
      if (!p || p.used || p.scrap || !s || s.frozen || s.segs.length || s.unc <= 0 || p.w < s.w || p.len < s.unc || p.root === s.id) continue;
      const u = s.unc;
      s.segs.push({ pid: p.id, u, w: s.w, ox: p.ox, oy: p.oy, root: p.root });
      s.unc = 0; p.used = s.id; p.useU = u;
      /* 조각을 길이 방향으로 한 번 잘라 쓰고 남는 실제 조각 (다시 재활용은 안 함, 보여주기만)
         옆: (조각 폭 - 줄 폭) × 조각 길이 전체, 끝: 줄 폭 × (조각 길이 - 줄 길이) */
      if (p.w - s.w >= SCRW) P.set(p.id + ".s", { id: p.id + ".s", w: p.w - s.w, len: p.len, ox: p.ox + s.w, oy: p.oy, root: p.root, used: null, scrap: true });
      if (p.len - u >= SCRL && s.w >= SCRW) P.set(p.id + ".e", { id: p.id + ".e", w: s.w, len: p.len - u, ox: p.ox, oy: p.oy + u, root: p.root, used: null, scrap: true });
      applied.push(m);
    }
    for (const s of S.values()) fresh(s.id);
    const cuts = [];
    let total = 0, seams = 0;
    const roomsSeen = new Set();
    for (const s of S.values()) {
      if (s.unc > 0) { cuts.push(s); total += s.unc; }
      const parts = s.segs.length + (s.unc > 0 ? 1 : 0);
      seams += Math.max(0, parts - 1);
      if (!roomsSeen.has(s.room.id)) { roomsSeen.add(s.room.id); seams += s.n - 1; }
    }
    cuts.forEach((c, k) => (c.no = k + 1));
    const avail = [...P.values()].filter((p) => !p.used);
    return { S, P, applied, cuts, total, seams, avail };
  }
  /* 마지막 줄들을 정해진 순서로 돌면서, 이미 잘린 줄의 남는 조각 중 그 줄을 통째로 덮는 것(버리는 면적이 가장 적은 것)을 씀 */
  function greedy(slots, order) {
    const moves = [], done = new Set(slots.filter((s) => s.w >= RW).map((s) => s.id));
    for (const s of order) {
      const ev = evaluate(slots, moves), ss = ev.S.get(s.id);
      let best = null, bs = Infinity;
      for (const p of ev.avail) {
        if (p.scrap || !done.has(p.root) || p.w < s.w || p.len < ss.unc || p.root === s.id) continue;
        const waste = (p.w * p.len - s.w * ss.unc); /* 버려지는 면적이 가장 적은 조각 */
        if (waste < bs) { bs = waste; best = p; }
      }
      if (best) moves.push({ p: best.id, s: s.id });
      done.add(s.id);
    }
    return moves;
  }
  /* 폭이 딱 맞아 떨어지는 방향인지 (장판 폭 배수에서 남는 여유가 TIGHT 미만이면 벽 쪽 다듬을 여유가 없음)
     예) 1500폭에 300cm, 1800폭에 180cm, 360cm → 자동일 때는 다른 방향으로 깔기 */
  const TIGHT = 50;
  function spare(r, o) {
    const across = (o === "v" ? r.w : r.h) + opt.turn;
    return Math.max(1, Math.ceil(across / RW - 1e-9)) * RW - across;
  }
  const isTight = (r, o) => spare(r, o) < TIGHT;
  function autoDirs(r) {
    if (r.dir !== "auto") return [r.dir];
    const ok = ["v", "h"].filter((o) => !isTight(r, o));
    return ok.length ? ok : ["v", "h"];
  }
  function perms(a) {
    if (a.length <= 1) return [a.slice()];
    const out = [];
    a.forEach((x, i) => { for (const r of perms(a.slice(0, i).concat(a.slice(i + 1)))) out.push([x].concat(r)); });
    return out;
  }
  function better(a, b) { return !b || a.total < b.total || (a.total === b.total && (a.seams < b.seams || (a.seams === b.seams && a.cuts.length < b.cuts.length))); }
  /* 방향 조합 × 순서를 다 해보고 가장 좋은 배치 */
  function optimize(rooms, opt) {
    const choices = rooms.map(autoDirs);
    let combos = [[]];
    for (const c of choices) { const nx = []; for (const a of combos) for (const o of c) nx.push(a.concat(o)); combos = nx; if (combos.length > 256) break; }
    if (combos.length > 256) {
      /* 공간이 아주 많으면 공간마다 따로 짧은 쪽 방향 */
      combos = [rooms.map((r, i) => (choices[i].length === 1 ? choices[i][0] : soloBest(r, opt).o))];
    }
    let best = null;
    for (const cb of combos) {
      const slots = [];
      rooms.forEach((r, i) => slots.push(...roomSlots(r, cb[i], opt)));
      const part = slots.filter((s) => s.w < RW);
      let orders;
      if (part.length <= 5 && combos.length * (part.length <= 1 ? 1 : perms(part).length) <= 3000) orders = perms(part);
      else orders = [
        part.slice().sort((a, b) => b.w - a.w || b.L - a.L),
        part.slice().sort((a, b) => b.L - a.L || b.w - a.w),
        part.slice().sort((a, b) => a.w - b.w || b.L - a.L),
        part.slice().sort((a, b) => b.w * b.L - a.w * a.L)
      ];
      for (const od of orders) {
        const moves = greedy(slots, od);
        const ev = evaluate(slots, moves);
        if (better(ev, best)) best = Object.assign(ev, { slots, moves: ev.applied.slice(), orient: cb });
      }
    }
    return best;
  }
  /* 공간 하나만 따로 살 때 (재활용 없이) 짧은 쪽 */
  function soloBest(r, opt) {
    let b = null;
    for (const o of autoDirs(r)) {
      const ev = evaluate(roomSlots(r, o, opt), []);
      if (!b || ev.total < b.total || (ev.total === b.total && ev.seams < b.seams)) b = { o, total: ev.total, seams: ev.seams };
    }
    return b;
  }

  /* ---------- 공간 입력 ---------- */
  const box = $("cRooms"), addBtn = $("cAdd");
  let uid = 0;
  function roomCard() {
    const d = document.createElement("div");
    d.className = "room";
    d.dataset.id = "r" + ++uid;
    d.dataset.dir = "auto";
    d.innerHTML = '<div class="room-h"><b></b><span class="ra">0.00 m² · 0.00평</span><button type="button" class="room-x"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
      '<div class="calc-in"><label><span class="t">가로</span><span class="f"><input class="rw" type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" placeholder="가로 예) 330"><span class="u">cm</span></span></label>' +
      '<span class="calc-x" aria-hidden="true">×</span>' +
      '<label><span class="t">세로</span><span class="f"><input class="rh" type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" placeholder="세로 예) 400"><span class="u">cm</span></span></label></div>' +
      '<div class="jp-dir"><span>깔 방향</span><div class="jp-seg" role="group" aria-label="장판 까는 방향"><button type="button" data-dir="auto" aria-pressed="true">자동</button><button type="button" data-dir="v" aria-pressed="false">세로 방향</button><button type="button" data-dir="h" aria-pressed="false">가로 방향</button></div></div>' +
      '<p class="jp-rinfo"></p>';
    return d;
  }
  function renum() {
    const rs = [...box.children];
    rs.forEach((r, i) => {
      const nm = "공간 " + (i + 1);
      r.querySelector(".room-h b").textContent = nm;
      r.style.setProperty("--rc", COLORS[i % COLORS.length]);
      r.querySelector(".rw").setAttribute("aria-label", nm + " 가로 cm");
      r.querySelector(".rh").setAttribute("aria-label", nm + " 세로 cm");
      const x = r.querySelector(".room-x"); x.setAttribute("aria-label", nm + " 지우기"); x.hidden = rs.length < 2;
    });
    const ins = [...box.querySelectorAll("input")];
    ins.forEach((e, i) => e.setAttribute("enterkeyhint", i === ins.length - 1 ? "done" : "next"));
    addBtn.hidden = rs.length >= ROOM_MAX;
  }
  function addRoom(focus) {
    const r = roomCard(); box.append(r); renum(); schedule(0);
    if (focus) { const e = r.querySelector(".rw"); try { e.focus({ preventScroll: true }); } catch (x) { e.focus(); } try { r.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (x) {} }
  }
  box.addEventListener("input", (e) => {
    const t = e.target; if (t.tagName !== "INPUT") return;
    const v = t.value.replace(/,/g, ".").replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
    if (v !== t.value) t.value = v;
    schedule(450);
  });
  box.addEventListener("keydown", (e) => {
    const t = e.target; if (t.tagName !== "INPUT" || e.key !== "Enter") return; e.preventDefault();
    const ins = [...box.querySelectorAll("input")], i = ins.indexOf(t);
    if (i >= 0 && i < ins.length - 1) ins[i + 1].focus(); else t.blur();
  });
  /* 키보드가 내려가면 아이폰이 밀어 올린 화면을 제자리로 */
  box.addEventListener("focusout", () => setTimeout(() => { const ae = document.activeElement; if (ae && ae.closest && ae.closest("#calcPanel") && ae.tagName === "INPUT") return; try { window.scrollTo(0, 0); } catch (x) {} schedule(0); }, 250));
  box.addEventListener("click", (e) => {
    const x = e.target.closest(".room-x");
    if (x) { const r = x.closest(".room"); if (box.children.length > 1) { r.remove(); renum(); schedule(0); } return; }
    const b = e.target.closest(".jp-seg button[data-dir]");
    if (b) {
      const r = b.closest(".room"); r.dataset.dir = b.dataset.dir;
      for (const q of r.querySelectorAll(".jp-seg button")) q.setAttribute("aria-pressed", String(q === b));
      schedule(0);
    }
  });
  addBtn.onclick = () => addRoom(true);
  $("cReset").onclick = () => { box.textContent = ""; addRoom(false); };

  const opt = { margin: 100, turn: 0 };
  $("jMargin").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-v]"); if (!b) return;
    opt.margin = +b.dataset.v;
    for (const q of $("jMargin").children) q.setAttribute("aria-pressed", String(q === b));
    schedule(0);
  });
  $("jTurn").addEventListener("change", (e) => { opt.turn = e.target.checked ? 100 : 0; schedule(0); });
  /* 장판 폭 고르기 (1500폭, 1800폭) */
  function nameHero() { $("jRollName").textContent = RW + "폭 " + (PROD.name || "장판"); }
  /* 장판 종류 고르기: 위 사진 미리보기도 같은 장판으로 바꿈 */
  function setProd(code) {
    const p = PRODS.find((q) => q.code === code); if (!p) return;
    useProd(p);
    for (const q of $("jKind").children) q.setAttribute("aria-pressed", String(q.dataset.code === code));
    buildWidths();
    $("jKindNote").textContent = REP ? "여러 줄을 이어 붙일 때 무늬를 맞추려고 2번째 줄부터 " + fcm(REP) + "씩 더 잘라요" : "무늬 맞춤 없이 이어 붙여요";
    try { const i = (window.PRODUCTS || []).indexOf(p); if (i >= 0 && window.jpSelectProduct) window.jpSelectProduct(i); } catch (x) {}
    schedule(0);
  }
  $("jKind").textContent = "";
  for (const p of PRODS) {
    const b = document.createElement("button"); b.type = "button"; b.dataset.code = p.code; b.textContent = p.short || p.name;
    b.setAttribute("aria-pressed", String(p === PROD)); $("jKind").append(b);
  }
  nameHero();
  $("jKind").addEventListener("click", (e) => { const b = e.target.closest("button[data-code]"); if (b && b.dataset.code !== PROD.code) setProd(b.dataset.code); });
  function setWidth(v) {
    RW = v;
    for (const q of $("jWidth").children) q.setAttribute("aria-pressed", String(+q.dataset.v === v));
    nameHero();
    $("jHelpW").textContent = Math.round(v / 10) + "cm";
    schedule(0);
  }
  /* 고를 수 있는 폭은 장판 종류마다 다름 (products.js 의 widths, 없으면 SHEET.widths). 대리석은 1800폭만 */
  function buildWidths() {
    const ws = (PROD.widths && PROD.widths.length ? PROD.widths : SH.widths || [RW]).map(Number);
    if (ws.indexOf(RW) < 0) RW = ws[0];
    $("jWidth").textContent = "";
    for (const v of ws) {
      const b = document.createElement("button"); b.type = "button"; b.dataset.v = v; b.textContent = v + "폭";
      b.setAttribute("aria-pressed", String(v === RW)); $("jWidth").append(b);
    }
    $("jWidthNote").textContent = ws.length > 1 ? "고른 폭으로 다시 계산해요" : (PROD.short || PROD.name || "이 장판") + "은 " + ws[0] + "폭만 있어요";
    $("jHelpW").textContent = Math.round(RW / 10) + "cm";
    nameHero();
  }
  buildWidths();
  $("jWidth").addEventListener("click", (e) => { const b = e.target.closest("button[data-v]"); if (b && +b.dataset.v !== RW) setWidth(+b.dataset.v); });

  function readRooms() {
    return [...box.children].map((r, i) => ({
      id: r.dataset.id, idx: i, name: "공간 " + (i + 1), color: COLORS[i % COLORS.length], el: r,
      w: Math.min(num(r.querySelector(".rw").value), 10000) * 10, h: Math.min(num(r.querySelector(".rh").value), 10000) * 10, dir: r.dataset.dir || "auto"
    }));
  }

  /* ---------- 상태 ---------- */
  const st = { rooms: [], slots: [], moves: [], best: null, base: 0, ev: null, sel: null, busy: false, intro: true };
  let tmr = 0;
  function schedule(ms) { clearTimeout(tmr); tmr = setTimeout(recompute, ms); }
  function recompute() {
    const all = readRooms();
    let area = 0;
    for (const r of all) {
      const a = (r.w * r.h) / 1e6; area += a;
      r.el.querySelector(".ra").textContent = a.toFixed(2) + " m² · " + (a / 3.3).toFixed(2) + "평";
    }
    $("jArea").textContent = area.toFixed(2); $("jPy").textContent = (area / 3.3).toFixed(2) + "평";
    const rooms = all.filter((r) => r.w > 0 && r.h > 0);
    for (const r of all) if (!(r.w > 0 && r.h > 0)) r.el.querySelector(".jp-rinfo").textContent = "";
    const key = JSON.stringify([rooms.map((r) => [r.id, r.w, r.h, r.dir, r.idx]), opt, RW, PROD.code]);
    if (key === st.key) return;
    st.key = key; st.rooms = rooms; st.sel = null;
    if (!rooms.length) { st.slots = []; st.moves = []; st.best = null; st.base = 0; update(true); return; }
    st.best = optimize(rooms, opt);
    st.base = rooms.reduce((t, r) => t + soloBest(r, opt).total, 0);
    st.slots = st.best.slots; st.moves = st.best.moves.slice();
    st.intro = true;
    update(true);
  }

  /* ---------- 화면 ---------- */
  let shownTotal = 0;
  function tweenNum(elm, from, to, ms) {
    if (RM || from === to) { elm.textContent = fm(to); return; }
    const t0 = performance.now();
    const f = (now) => { const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3); elm.textContent = fm(from + (to - from) * e); if (k < 1) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }
  function update(intro) {
    const ev = (st.ev = evaluate(st.slots, st.moves));
    st.moves = ev.applied.slice();
    /* 결과 숫자 */
    const tot = st.rooms.length ? ev.total : 0;
    tweenNum($("jTotal"), shownTotal, tot, 600);
    if (tot !== shownTotal && !RM) { const r = panel.querySelector(".jp-res"); r.classList.remove("bump"); void r.offsetWidth; r.classList.add("bump"); }
    shownTotal = tot;
    $("jCuts").textContent = ev.cuts.length;
    $("jSeams").textContent = "이음매 " + ev.seams + "곳";
    const save = Math.max(0, st.base - tot);
    $("jSave").textContent = fm(save);
    $("jBase").textContent = "따로 사면 " + fm(st.base) + "m";
    panel.querySelector(".jp-stats .sv").classList.toggle("zero", save <= 0);
    $("jSub").textContent = st.rooms.length ? RW + "폭 장판 " + fm(tot) + "m · 10cm 단위로 잘라 드려요" : "가로 세로를 넣으면 바로 계산해요";
    /* 공간별 한 줄 설명 */
    for (const r of st.rooms) {
      const ss = st.slots.filter((s) => s.room.id === r.id);
      if (!ss.length) continue;
      const s0 = ss[0], last = ss[ss.length - 1];
      const dirT = (s0.o === "v" ? "세로 방향" : "가로 방향") + (r.dir === "auto" ? "(자동)" : "");
      const tightNote = isTight(r, s0.o) ? ' · <span class="jp-warn">폭이 딱 맞아 벽 쪽 여유가 없어요</span>' : "";
      const lenT = ss.length > 1 && last.L !== s0.L ? "1줄 " + fm(s0.L) + "m + " + (s0.n - 1) + "줄 " + fm(last.L) + "m" : s0.n + "줄 × " + fm(s0.L) + "m";
      const repNote = last.rep ? " · 무늬 맞춤 +" + fcm(last.rep) + "(2번째 줄부터)" : "";
      r.el.querySelector(".jp-rinfo").innerHTML = "<b>" + dirT + "</b> · " + lenT + (last.w < RW ? " · 마지막 줄 폭 " + fcm(last.w) : "") + repNote + tightNote;
    }
    drawRoll(ev, intro);
    drawBoard(ev, intro);
    draw3D(ev, intro);
    drawCuts(ev);
    st.intro = false;
  }

  /* 롤 재단 그림: 롤을 옆으로 눕혀서 자르는 순서대로 (위아래 = 장판 폭 1500) */
  function drawRoll(ev, intro) {
    const host = $("jRoll"); host.textContent = "";
    if (!ev.cuts.length) { const p = document.createElement("p"); p.className = "jp-empty"; p.textContent = "공간 크기를 넣으면 롤에서 자르는 모습이 나와요"; host.append(p); return; }
    const cw = Math.max(240, host.clientWidth || 320), gap = 6, H = 64, top = 4;
    const sx = (cw - gap * (ev.cuts.length - 1)) / ev.total, ky = H / RW;
    const svg = el("svg", { viewBox: "0 0 " + cw + " " + (H + top + 22), role: "img", "aria-label": "롤 재단 그림" }, host);
    const defs = el("defs", null, svg);
    const hat = el("pattern", { id: "jpHat", width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, defs);
    el("rect", { width: 6, height: 6, fill: "#ececec" }, hat); el("rect", { width: 2, height: 6, fill: "#c9c9c9" }, hat);
    let x = 0;
    ev.cuts.forEach((c, k) => {
      const w = c.unc * sx, g = el("g", { class: intro && !RM ? "jp-grow" : "", style: "animation-delay:" + k * 0.12 + "s" }, svg);
      el("rect", { x, y: top, width: w, height: H, fill: "url(#jpHat)", rx: 3 }, g);
      el("rect", { x, y: top, width: w, height: c.w * ky, fill: c.room.color, rx: 3 }, g);
      /* 이 줄 남는 폭을 다른 공간이 가져다 쓴 곳 */
      for (const s of ev.S.values()) for (const sg of s.segs) if (sg.root === c.id) {
        el("rect", { x: x + sg.oy * sx, y: top + sg.ox * ky, width: sg.u * sx, height: sg.w * ky, fill: s.room.color, opacity: 0.5, stroke: "#fff", "stroke-width": 1 }, g);
        if (sg.u * sx > 34 && sg.w * ky > 11) { const t = el("text", { x: x + sg.oy * sx + 4, y: top + sg.ox * ky + Math.min(sg.w * ky, 24) / 2 + 4, "font-size": 10, fill: "#fff", "font-weight": 700 }, g); t.textContent = "→" + s.room.name.replace("공간 ", "공간"); }
      }
      if (w > 18) { const t = el("text", { x: x + 5, y: top + 14, "font-size": 11, fill: "#fff", "font-weight": 700 }, g); t.textContent = "#" + c.no; }
      const lt = el("text", { x: x + w / 2, y: top + H + 15, "font-size": 11, fill: "currentColor", "text-anchor": "middle", opacity: 0.75 }, g);
      lt.textContent = w > 30 ? fm(c.unc) + "m" : "";
      x += w + gap;
    });
    svg.style.color = "var(--ink)";
  }

  /* 깔리는 모습 + 남는 조각 */
  let geo = null;
  function drawBoard(ev, intro) {
    const host = $("jBoard");
    host.textContent = "";
    geo = { slots: [], pieces: [], labels: [] };
    if (!st.rooms.length) { const p = document.createElement("p"); p.className = "jp-empty"; p.textContent = "공간 크기를 넣으면 장판이 깔리는 모습이 나와요"; host.append(p); $("jHelp").hidden = true; return; }
    $("jHelp").hidden = false;
    const cw = Math.max(240, (host.clientWidth || 340) - 16);
    const maxW = Math.max(...st.rooms.map((r) => r.w + opt.turn)), maxH = Math.max(...st.rooms.map((r) => r.h + opt.turn));
    /* 공간 둘레 여백: 왼쪽 세로 치수, 위 이름과 가로 치수, 오른쪽 아래 장판 폭 눈금 */
    const ML = 24, MR = 38, MT = 44, MB = 34;
    const s = Math.min((cw - ML - MR) / maxW, 230 / maxH, 0.12);
    const svg = el("svg", { role: "img", "aria-label": "장판이 깔리는 모습" }, host);
    geo.svg = svg; geo.s = s;
    const defs = el("defs", null, svg);
    const pat = el("pattern", { id: "jpTex", patternUnits: "userSpaceOnUse", width: TEXW * s, height: TEXH * s }, defs);
    el("image", { href: TEX, width: TEXW * s, height: TEXH * s, preserveAspectRatio: "none" }, pat);
    const layer = el("g", null, svg);
    const DIM = "#5b6472", WOOD = "#b8783f";
    /* 글씨 뒤 바탕 (선 위에 글씨가 읽히게) */
    const tagText = (g, x0, y0, txt, opt2) => {
      const o2 = opt2 || {};
      const w2 = [...txt].reduce((a2, c) => a2 + (c.charCodeAt(0) > 255 ? 10.4 : 6.1), 0) + 8;
      const tg2 = el("g", { transform: "translate(" + x0 + "," + y0 + ")" + (o2.rot ? " rotate(" + o2.rot + ")" : "") }, g);
      el("rect", { x: -w2 / 2, y: -8, width: w2, height: 15, rx: 4, style: "fill:var(--accent-soft)" }, tg2);
      const t = el("text", { x: 0, y: 3.8, "font-size": 10.5, "font-weight": o2.bold ? 700 : 500, fill: o2.color || DIM, "text-anchor": "middle" }, tg2);
      t.textContent = txt;
      return w2;
    };
    const textW = (txt) => [...txt].reduce((a2, c) => a2 + (c.charCodeAt(0) > 255 ? 10.4 : 6.1), 0) + 8;
    /* 칸이 짧으면 앞 글자 빼고 숫자만 */
    const fit = (full, short, span) => (textW(full) + 12 <= span ? full : short);
    const dimLine = (g, x1, y1, x2, y2, col, tk) => {
      el("line", { x1, y1, x2, y2, stroke: col, "stroke-width": 1.2 }, g);
      const vx = x1 === x2;
      for (const [px, py] of [[x1, y1], [x2, y2]]) el("line", vx ? { x1: px - tk, y1: py, x2: px + tk, y2: py } : { x1: px, y1: py - tk, x2: px, y2: py + tk }, g).setAttribute("stroke", col);
    };
    /* 공간 배치: 줄 바꿈 흐름 */
    let x = 0, y = 0, rowH = 0, delay = 0;
    const GAP = 10;
    for (const r of st.rooms) {
      const W = (r.w + opt.turn) * s, H = (r.h + opt.turn) * s;
      const ss0 = st.slots.filter((q) => q.room.id === r.id), o = ss0.length ? ss0[0].o : "v";
      /* 공간 이름이 옆 공간 이름과 겹치지 않게, 이름 길이만큼 자리를 잡음 */
      const lbTxt = r.name + " · " + (o === "v" ? "세로 방향으로 깔기" : "가로 방향으로 깔기");
      const lbW = [...lbTxt].reduce((a2, c) => a2 + (c.charCodeAt(0) > 255 ? 12 : 6.8), 0) + 4;
      const foot = Math.max(ML + W + MR, lbW + 6);
      if (x > 0 && x + foot > cw) { x = 0; y += rowH + GAP; rowH = 0; }
      const gx = x + ML, gy = y + MT;
      const g = el("g", { transform: "translate(" + gx + "," + gy + ")" }, layer);
      const lb = el("text", { x: -ML + 2, y: -31, "font-size": 12, "font-weight": 700, fill: r.color }, g);
      lb.textContent = lbTxt;
      /* 가로 치수 (위) */
      dimLine(g, 0, -12, W, -12, DIM, 4);
      tagText(g, W / 2, -12, fit("가로 " + Math.round(r.w / 10) + "cm", Math.round(r.w / 10) + "cm", W));
      /* 세로 치수 (왼쪽) */
      dimLine(g, -12, 0, -12, H, DIM, 4);
      tagText(g, -12, H / 2, fit("세로 " + Math.round(r.h / 10) + "cm", Math.round(r.h / 10) + "cm", H), { rot: -90 });
      el("rect", { width: W, height: H, fill: "#fff", stroke: "none" }, g);
      const cid = "jpc" + r.id;
      el("rect", { width: W, height: H }, el("clipPath", { id: cid }, defs));
      const body = el("g", { "clip-path": "url(#" + cid + ")" }, g);
      for (const sl of ss0) delay = drawSlot(body, sl, ev.S.get(sl.id), s, H, intro, delay, ev);
      el("rect", { width: W, height: H, fill: "none", stroke: r.color, "stroke-width": 2, rx: 1 }, g);
      /* 장판 폭 눈금: 줄마다 폭 (세로 방향이면 아래, 가로 방향이면 오른쪽) */
      for (const sl of ss0) {
        const a0 = sl.i * RW * s, a1 = a0 + sl.w * s, mid2 = (a0 + a1) / 2, len2 = a1 - a0;
        const txt = fit("장판 폭 " + fcm(sl.w), fit("폭 " + fcm(sl.w), String(Math.round(sl.w / 10)), len2), len2);
        if (o === "v") { dimLine(g, a0 + 0.5, H + 10, a1 - 0.5, H + 10, WOOD, 4); tagText(g, mid2, H + 23, txt, { color: WOOD, bold: true }); }
        else { const b0 = H - a1, b1 = H - a0; dimLine(g, W + 10, b0 + 0.5, W + 10, b1 - 0.5, WOOD, 4); if (len2 >= 40) tagText(g, W + 23, (b0 + b1) / 2, txt, { color: WOOD, bold: true, rot: -90 }); else tagText(g, W + 23, (b0 + b1) / 2, txt, { color: WOOD, bold: true }); }
      }
      for (const lb2 of geo.labels) if (lb2.rid === r.id && lb2.ax == null) { lb2.ax = gx + Math.min(Math.max(lb2.cx, 0), W); lb2.ay = gy + Math.min(Math.max(lb2.cy, 10), H - 10); }
      x += foot + GAP; rowH = Math.max(rowH, MT + H + MB);
    }
    /* 재활용 이름표: 줄이 좁아도 글씨 전체가 보이게 흰 테두리 알약 모양으로 위에 얹음 */
    const tw = (t) => [...t].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 10.8 : 6.4), 0);
    for (const lb2 of geo.labels) {
      const w2 = tw(lb2.text) + 12, h2 = 18;
      const cx2 = Math.min(Math.max(lb2.ax, w2 / 2 + 1), cw - w2 / 2 - 1);
      const lg = el("g", { class: intro && !RM ? "jp-pop" : "", style: "pointer-events:none;animation-delay:" + lb2.delay + "s" }, layer);
      el("rect", { x: cx2 - w2 / 2, y: lb2.ay - h2 / 2, width: w2, height: h2, rx: 9, fill: "#1f8a5b", stroke: "#fff", "stroke-width": 1.5 }, lg);
      const t2 = el("text", { x: cx2, y: lb2.ay + 4, "font-size": 11, "font-weight": 700, fill: "#fff", "text-anchor": "middle" }, lg);
      t2.textContent = lb2.text;
    }
    y += rowH + 12;
    /* 남는 조각 */
    const nUse = ev.avail.filter((p) => !p.scrap).length;
    const area = ev.avail.reduce((a, p) => a + p.w * p.len, 0) / 1e6;
    const tt = el("text", { x: 0, y: y, "font-size": 12.5, "font-weight": 700, fill: "currentColor" }, layer);
    tt.textContent = ev.avail.length ? "실제로 남는 조각 " + ev.avail.length + "개 · 합계 " + area.toFixed(2) + "m²" : "남는 조각 없음";
    const sub = el("text", { x: cw, y: y, "font-size": 11, fill: "currentColor", "text-anchor": "end", opacity: 0.6 }, layer);
    sub.textContent = "";
    if (ev.avail.length) {
      y += 17;
      const t3 = el("text", { x: 0, y: y, "font-size": 11, fill: "currentColor", opacity: 0.65 }, layer);
      t3.textContent = nUse ? "점선 테두리 조각은 끌어서 다른 줄에 쓸 수 있어요 · 회색은 한 번 잘라 쓰고 남은 조각" : "한 번 잘라 쓰고 남은 조각이에요 (다시 재활용은 안 해요)";
    }
    y += 10;
    x = 0; rowH = 0;
    const tray = el("g", null, layer);
    const list = ev.avail.slice().sort((a, b) => b.w * b.len - a.w * a.len);
    list.forEach((p, k) => {
      const w = Math.max(p.w * s, 6), h = p.len * s;
      if (x > 0 && x + w > cw) { x = 0; y += rowH + 22; rowH = 0; }
      const g = el("g", { class: p.scrap ? "pc-scrap" : "pc", "data-pid": p.id, transform: "translate(" + x + "," + y + ")", opacity: p.scrap ? 0.6 : 1 }, tray);
      el("rect", { x: -8, y: -6, width: w + 16, height: h + 12, fill: "transparent" }, g);
      const inner = el("g", { class: intro && !RM ? "jp-pop" : "", style: "animation-delay:" + (delay + k * 0.06) + "s" }, g);
      const tg = el("g", { transform: "translate(" + -p.ox * s + "," + -p.oy * s + ")" }, inner);
      el("rect", { x: p.ox * s, y: p.oy * s, width: p.w * s, height: h, fill: "url(#jpTex)" }, tg);
      if (p.scrap) el("rect", { width: w, height: h, fill: "rgba(120,120,120,.45)", stroke: "rgba(0,0,0,.45)", "stroke-width": 1 }, inner);
      else el("rect", { width: w, height: h, fill: "none", stroke: st.sel === p.id ? "#1f8a5b" : "rgba(0,0,0,.45)", "stroke-width": st.sel === p.id ? 3 : 1, "stroke-dasharray": st.sel === p.id ? "" : "4 3" }, inner);
      const t = el("text", { x: Math.max(w / 2, 32), y: h + 13, "font-size": 10.5, fill: "currentColor", "text-anchor": "middle" }, inner);
      t.textContent = fcm(p.w) + "×" + fm(p.len) + "m";
      geo.pieces.push({ p, g, x, y, w, h });
      x += Math.max(w, 64) + 14; rowH = Math.max(rowH, h);
    });
    y += rowH + 22;
    svg.setAttribute("viewBox", "-2 -2 " + (cw + 4) + " " + (y + 4));
    svg.style.color = "var(--ink)";
  }
  /* 줄 하나: 줄 안쪽 좌표(가로 = 폭, 세로 = 길이)로 그린 뒤 방향에 맞게 돌림 */
  function drawSlot(body, sl, ss, s, roomH, intro, delay, ev) {
    const off = -((sl.L - sl.along) / 2) * s;
    const tf = sl.o === "v" ? "translate(" + sl.i * RW * s + "," + off + ")" : "translate(" + off + "," + (roomH - sl.i * RW * s) + ") rotate(-90)";
    const g = el("g", { transform: tf, "data-sid": sl.id }, body);
    const W = sl.w * s;
    let yy = 0;
    /* 다른 공간에서 가져온 조각 */
    ss.segs.forEach((sg, k) => {
      const h = sg.u * s;
      const sgG = el("g", { class: "seg-re", "data-sid": sl.id, "data-pid": sg.pid, transform: "translate(0," + yy + ")" }, g);
      const a = el("g", { class: intro && !RM ? "jp-un" : "", style: "animation-delay:" + (delay + 0.45 + k * 0.15) + "s" }, sgG);
      const tg = el("g", { transform: "translate(" + -sg.ox * s + "," + -sg.oy * s + ")" }, a);
      el("rect", { x: sg.ox * s, y: sg.oy * s, width: W, height: h, fill: "url(#jpTex)" }, tg);
      el("rect", { x: 1, y: 1, width: Math.max(0, W - 2), height: Math.max(0, h - 2), fill: "rgba(31,138,91,.08)", stroke: "#1f8a5b", "stroke-width": 2 }, a);
      /* 글씨는 좁은 줄에서 잘리지 않게 공간 그림 위 따로 그림 (labels) */
      const from = ev.S.get(sg.root);
      const mid = yy + h / 2;
      let cx, cy;
      if (sl.o === "v") { cx = sl.i * RW * s + W / 2; cy = off + mid; }
      else { cx = off + mid; cy = roomH - sl.i * RW * s - W / 2; }
      geo.labels.push({ rid: sl.room.id, cx, cy, text: "재활용" + (from && from.no ? " #" + from.no : ""), delay: delay + 0.9 + k * 0.15 });
      yy += h;
    });
    /* 새로 자르는 부분 */
    if (ss.unc > 0) {
      const h = ss.unc * s;
      const fg = el("g", { transform: "translate(0," + yy + ")" }, g);
      const a = el("g", { class: intro && !RM ? "jp-un" : "", style: "animation-delay:" + delay + "s" }, fg);
      el("rect", { width: W, height: h, fill: "url(#jpTex)" }, a);
      if (sl.w < RW) el("rect", { x: 1.5, y: 1.5, width: Math.max(0, W - 3), height: Math.max(0, h - 3), fill: "none", stroke: "#fff", "stroke-width": 1.6, "stroke-dasharray": "5 4", class: "jp-pulse" }, a);
      if (W > 6 && h > 20) {
        const r = Math.min(10, Math.max(6, W / 2)), cx = W / 2, cy = Math.min(h / 2, 40);
        const bg = el("g", { transform: sl.o === "h" ? "rotate(90 " + cx + " " + cy + ")" : "" }, a);
        el("circle", { cx, cy, r, fill: sl.room.color, stroke: "#fff", "stroke-width": 1.5 }, bg);
        const t = el("text", { x: cx, y: cy + r * 0.38, "font-size": r * 1.1, "font-weight": 700, fill: "#fff", "text-anchor": "middle" }, bg);
        t.textContent = ss.no || "";
      }
      geo.slots.push({ sl, ss, g: fg, w: W, h });
    }
    /* 줄 사이 이음매 선 */
    if (sl.i > 0) el("line", { x1: 0, y1: 0, x2: 0, y2: sl.L * s, stroke: "rgba(0,0,0,.55)", "stroke-width": 1.2 }, g);
    if (!geo.slots.some((q) => q.sl === sl)) geo.slots.push({ sl, ss, g: null, w: W, h: 0 });
    return delay + 0.12;
  }

  /* 재단 요청 목록 */
  function cutText(ev) {
    const lines = ["[장판 재단 요청] " + RW + "폭 장판" + (PROD.name ? " (" + PROD.name + ")" : "")];
    ev.cuts.forEach((c) => lines.push("#" + c.no + " " + RW + "폭 × " + fm(c.unc) + "m  " + c.room.name + " " + (c.i + 1) + "번째 줄" + (c.rep && c.unc === c.L ? " (무늬 맞춤 " + fcm(c.rep) + " 포함)" : "")));
    lines.push("총 " + fm(ev.total) + "m");
    return lines.join("\n");
  }
  function drawCuts(ev) {
    const ol = $("jCutList"); ol.textContent = "";
    if (!ev.cuts.length) { const li = document.createElement("li"); li.className = "jp-empty"; li.style.display = "block"; li.textContent = "아직 계산할 공간이 없어요"; ol.append(li); return; }
    for (const c of ev.cuts) {
      const li = document.createElement("li");
      li.style.setProperty("--rc", c.room.color);
      const uses = [];
      for (const s of ev.S.values()) for (const sg of s.segs) if (sg.root === c.id) uses.push(s.room.name + " " + (s.i + 1) + "번째 줄(" + fcm(sg.w) + "×" + fm(sg.u) + "m)");
      const lo = RW - c.w;
      li.innerHTML = '<span class="no"></span><span class="d"><b></b><span class="x"></span></span><span class="len"></span>';
      li.querySelector(".no").textContent = c.no;
      li.querySelector(".d b").textContent = c.room.name + " " + (c.i + 1) + "번째 줄" + (c.w < RW ? " · 폭 " + fcm(c.w) + "만 사용" : "") + (c.rep && c.unc === c.L ? " · 무늬 맞춤 " + fcm(c.rep) + " 포함" : "");
      const x = li.querySelector(".x");
      const left = ev.avail.filter((p) => p.root === c.id).map((p) => fcm(p.w) + "×" + fm(p.len) + "m");
      if (uses.length) { x.className = "re"; x.textContent = "남는 폭 " + fcm(lo) + " → " + uses.join(", ") + (left.length ? " · 실제로 남는 조각 " + left.join(", ") : ""); }
      else x.textContent = left.length ? "남는 조각 " + left.join(", ") + " (안 씀)" : lo > 0 ? "남는 폭 " + fcm(lo) + " (자투리)" : RW + "폭 그대로";
      li.querySelector(".len").textContent = fm(c.unc) + "m";
      ol.append(li);
    }
    const li = document.createElement("li"); li.className = "sum";
    li.innerHTML = '<span class="no">합</span><span class="d"><b>한 번에 주문하면</b>' + RW + "폭 장판 " + ev.cuts.length + "장으로 잘라서</span><span class=\"len\">" + fm(ev.total) + "m</span>";
    ol.append(li);
  }
  /* ---------- 공간별 입체로 보기 (CSS 3D) ----------
     바닥 = 깔리는 모습과 같은 줄, 같은 무늬 위치. 뒤 벽과 왼쪽 벽을 세우고 문(예시)을 붙임. 옆으로 밀면 돌아감 */
  const WALL = 2300, DOOR_W = 900, DOOR_H = 2100;
  const rz3 = {};
  function draw3D(ev, intro) {
    const host = $("j3d"); if (!host) return;
    host.textContent = "";
    if (!st.rooms.length) { const p = document.createElement("p"); p.className = "jp-empty"; p.textContent = "공간 크기를 넣으면 방 모양으로 깔린 모습이 나와요"; host.append(p); return; }
    const cw = Math.max(240, host.clientWidth || 340);
    const px = (v) => v.toFixed(2) + "px";
    st.rooms.forEach((r, ri) => {
      const Wm = r.w + opt.turn, Hm = r.h + opt.turn;
      const ss0 = st.slots.filter((q) => q.room.id === r.id);
      if (!ss0.length) return;
      const o = ss0[0].o;
      /* 방 크기에 맞춰 화면에 들어오는 배율 */
      const s = Math.min((cw * 0.5) / Math.max(Wm, Hm), 150 / Math.max(Wm, Hm), 140 / WALL);
      const W = Wm * s, H = Hm * s, WH = WALL * s;
      const box = document.createElement("div"); box.className = "r3"; box.style.setProperty("--rc", r.color);
      const cap = document.createElement("div"); cap.className = "r3-cap";
      const nCut = ss0.filter((q) => ev.S.get(q.id).unc > 0).length, nRe = ss0.reduce((a, q) => a + ev.S.get(q.id).segs.length, 0);
      cap.innerHTML = "<b></b><span></span>";
      cap.querySelector("b").textContent = r.name + " · " + Math.round(r.w / 10) + "×" + Math.round(r.h / 10) + "cm";
      cap.querySelector("span").textContent = (o === "v" ? "세로 방향 " : "가로 방향 ") + ss0[0].n + "줄" + (nRe ? " · 재활용 조각 " + nRe + "장" : "") + " · 새로 자르는 " + nCut + "장";
      box.append(cap);
      const sc = document.createElement("div"); sc.className = "r3-scene";
      sc.style.width = px(W); sc.style.height = px(H); sc.style.marginLeft = px(-W / 2); sc.style.marginTop = px(-H / 2 + WH * 0.18);
      if (rz3[r.id] == null) rz3[r.id] = 35;
      const setRot = () => { sc.style.transform = "rotateX(60deg) rotateZ(" + rz3[r.id] + "deg)"; };
      setRot();
      /* 바닥 */
      const fl = document.createElement("div"); fl.className = "r3-floor"; fl.style.width = px(W); fl.style.height = px(H);
      let d = ri * 0.1;
      for (const sl of ss0) {
        const S1 = ev.S.get(sl.id);
        const off = -((sl.L - sl.along) / 2) * s, sw = sl.w * s;
        const st1 = document.createElement("div"); st1.className = "r3-strip";
        st1.style.width = px(sw); st1.style.height = px(sl.L * s);
        st1.style.transform = sl.o === "v" ? "translate(" + px(sl.i * RW * s) + "," + px(off) + ")" : "translate(" + px(off) + "," + px(H - sl.i * RW * s) + ") rotate(-90deg)";
        let yy = 0;
        const segs = S1.segs.map((g2) => ({ u: g2.u, ox: g2.ox, oy: g2.oy, re: true })).concat(S1.unc > 0 ? [{ u: S1.unc, ox: 0, oy: 0, re: false }] : []);
        for (const g2 of segs) {
          const e = document.createElement("div"); e.className = "r3-seg" + (g2.re ? " re" : "") + (intro && !RM ? " r3-un" : "");
          e.style.top = px(yy); e.style.width = px(sw); e.style.height = px(g2.u * s);
          e.style.backgroundImage = "url(" + TEX + ")";
          e.style.backgroundSize = px(TEXW * s) + " " + px(TEXH * s);
          e.style.backgroundPosition = px(-g2.ox * s) + " " + px(-g2.oy * s);
          if (intro && !RM) e.style.animationDelay = (d += 0.12).toFixed(2) + "s";
          st1.append(e); yy += g2.u * s;
        }
        if (sl.i > 0) { const sm = document.createElement("div"); sm.className = "r3-seam"; sm.style.height = px(sl.L * s); st1.append(sm); }
        fl.append(st1);
      }
      sc.append(fl);
      /* 뒤 벽 (위쪽 가장자리) */
      const wb = document.createElement("div"); wb.className = "r3-wall b";
      wb.style.left = "0px"; wb.style.top = px(-WH); wb.style.width = px(W); wb.style.height = px(WH);
      /* 왼쪽 벽 */
      const wl = document.createElement("div"); wl.className = "r3-wall l";
      wl.style.left = px(-WH); wl.style.top = "0px"; wl.style.width = px(WH); wl.style.height = px(H);
      const face = document.createElement("div"); face.className = "r3-face";
      face.style.width = px(H); face.style.height = px(WH); face.style.transform = "translate(0," + px(H) + ") rotate(-90deg)";
      wl.append(face);
      /* 문: 뒤 벽이 넉넉하면 뒤 벽 오른쪽, 아니면 왼쪽 벽 */
      const door = document.createElement("div"); door.className = "r3-door"; door.innerHTML = "<i></i>";
      door.style.width = px(DOOR_W * s); door.style.height = px(DOOR_H * s);
      const win = document.createElement("div"); win.className = "r3-win";
      if (Wm >= DOOR_W + 400) {
        door.style.left = px(W - (DOOR_W + 200) * s); wb.append(door);
        if (Hm >= 1600) { win.style.width = px(Math.min(1400, Hm - 600) * s); win.style.height = px(1000 * s); win.style.top = px(500 * s); win.style.left = px((Hm - Math.min(1400, Hm - 600)) / 2 * s); face.append(win); }
      } else {
        door.style.left = px(Math.max(0, (Hm - DOOR_W) / 2) * s); face.append(door);
      }
      sc.append(wb, wl);
      box.append(sc);
      /* 옆으로 밀어서 돌리기 */
      let sx = null, r0 = 0;
      box.addEventListener("pointerdown", (e) => { sx = e.clientX; r0 = rz3[r.id]; });
      box.addEventListener("pointermove", (e) => { if (sx == null) return; rz3[r.id] = Math.max(4, Math.min(86, r0 - (e.clientX - sx) * 0.45)); setRot(); });
      const end = () => { sx = null; };
      box.addEventListener("pointerup", end); box.addEventListener("pointercancel", end); box.addEventListener("pointerleave", end);
      host.append(box);
    });
  }

  $("jCopy").onclick = async () => {
    if (!st.ev || !st.ev.cuts.length) { toast("먼저 공간 크기를 넣어 주세요"); return; }
    const t = cutText(st.ev);
    try { await navigator.clipboard.writeText(t); toast("재단 요청을 복사했어요"); }
    catch (e) { const ta = document.createElement("textarea"); ta.value = t; ta.style.cssText = "position:fixed;opacity:0"; document.body.append(ta); ta.select(); try { document.execCommand("copy"); toast("재단 요청을 복사했어요"); } catch (x) { toast("복사가 안 돼요. 길게 눌러 직접 복사해 주세요"); } ta.remove(); }
  };

  let toastT = 0;
  function toast(msg) {
    const t = $("jToast"); t.textContent = msg; t.hidden = false;
    t.style.animation = "none"; void t.offsetWidth; t.style.animation = "";
    clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2400);
  }

  /* ---------- 끌어다 놓기 ---------- */
  function svgPt(e) {
    const m = geo.svg.getScreenCTM(); if (!m) return { x: 0, y: 0 };
    const p = geo.svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(m.inverse());
  }
  function slotAt(e) {
    let hit = null;
    for (const q of geo.slots) {
      const node = q.g || geo.svg.querySelector('[data-sid="' + q.sl.id + '"]');
      if (!node) continue;
      const b = node.getBoundingClientRect();
      if (e.clientX >= b.left - 4 && e.clientX <= b.right + 4 && e.clientY >= b.top - 4 && e.clientY <= b.bottom + 4) {
        if (!hit || q.g) hit = q;
      }
    }
    return hit;
  }
  /* 이 조각을 이 줄에 놓을 수 있는지 (안 되면 이유) */
  function canPlace(p, q) {
    if (!q || !q.ss) return "칸 위에 놓아 주세요";
    if (q.sl.w >= RW) return "꽉 찬 줄(" + RW + "폭)에는 조각을 못 넣어요";
    if (q.ss.unc <= 0) return "이 줄은 이미 다 채워졌어요";
    if (p.root === q.sl.id) return "자기 줄에서 나온 조각이에요";
    if (p.w < q.sl.w) return "조각 폭 " + fcm(p.w) + "이 줄 폭 " + fcm(q.sl.w) + "보다 좁아요";
    if (p.len < q.ss.unc) return "조각 길이 " + fm(p.len) + "m가 줄 길이 " + fm(q.ss.unc) + "m보다 짧아요 (재활용은 한 번에 통째로만 써요)";
    return "";
  }
  let mark = null;
  function showMark(q, ok) {
    if (mark) { mark.remove(); mark = null; }
    if (!q || !q.g) return;
    mark = el("rect", { width: q.w, height: q.h, fill: ok ? "rgba(31,138,91,.35)" : "rgba(194,65,45,.35)", stroke: ok ? "#1f8a5b" : "#c2412d", "stroke-width": 3 }, q.g);
  }
  function place(pid, sid, viaFly) {
    const ev = st.ev, s = ev.S.get(sid);
    let moves = st.moves.slice();
    let note = "";
    if (s && s.frozen) {
      /* 이 줄의 남는 폭이 다른 곳에 쓰이고 있으면 그 배치는 되돌림 */
      const before = moves.length;
      moves = moves.filter((m) => { const pp = ev.P.get(m.p); return !(pp && pp.root === sid) && !(m.p[0] === "F" && m.p.indexOf(sid) === 1); });
      if (moves.length !== before) note = s.room.name + " " + (s.i + 1) + "번째 줄에서 나온 조각 배치는 되돌렸어요";
    }
    moves.push({ p: pid, s: sid });
    const old = ev.total;
    st.moves = moves; st.sel = null;
    update(false);
    const d = old - st.ev.total;
    toast(note || (d > 0 ? fm(d) + "m 아꼈어요" : "이어 붙였어요"));
    popSeg(sid, pid);
  }
  function popSeg(sid, pid) {
    const n = geo.svg && geo.svg.querySelector('.seg-re[data-sid="' + sid + '"][data-pid="' + pid + '"] > g');
    if (n && !RM) { n.classList.remove("jp-un"); void n.getBoundingClientRect(); n.style.animationDelay = "0s"; n.classList.add("jp-un"); }
  }
  /* 끄는 조각을 맨 위로 (다시 붙이면 등장 애니메이션이 처음부터 다시 돌아 안 보이므로 먼저 뺌) */
  function liftUp(g) {
    for (const n of g.querySelectorAll(".jp-pop")) n.classList.remove("jp-pop");
    g.parentNode.appendChild(g);
  }
  let drag = null;
  $("jBoard").addEventListener("pointerdown", (e) => {
    if (st.busy || !geo || !geo.svg) return;
    if (e.target.closest(".pc-scrap")) { toast("한 번 잘라 쓰고 남은 조각이라 다시 재활용하지 않아요"); return; }
    const pc = e.target.closest(".pc");
    if (pc) {
      const it = geo.pieces.find((q) => q.g === pc); if (!it) return;
      e.preventDefault();
      const pt = svgPt(e);
      drag = { it, sx: e.clientX, sy: e.clientY, dx: pt.x - it.x, dy: pt.y - it.y, moved: false, id: e.pointerId };
      try { geo.svg.setPointerCapture(e.pointerId); } catch (x) {}
      return;
    }
    const re = e.target.closest(".seg-re");
    if (re) { drag = { undo: re, sx: e.clientX, sy: e.clientY }; return; }
    if (st.sel) { drag = { tapSlot: true, sx: e.clientX, sy: e.clientY }; }
  });
  $("jBoard").addEventListener("pointermove", (e) => {
    if (!drag || !drag.it) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      liftUp(drag.it.g);
      drag.it.g.style.filter = "drop-shadow(0 6px 10px rgba(0,0,0,.35))";
    }
    const pt = svgPt(e), q = slotAt(e);
    const rot = q && q.sl.o === "h" ? " rotate(-90 " + drag.it.w / 2 + " " + drag.it.h / 2 + ")" : "";
    drag.it.g.setAttribute("transform", "translate(" + (pt.x - drag.dx) + "," + (pt.y - drag.dy) + ")" + rot);
    const why = q ? canPlace(drag.it.p, q) : "x";
    showMark(q, !why);
  });
  function endDrag(e) {
    if (!drag) return;
    const d = drag; drag = null;
    showMark(null);
    if (d.undo) {
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 8) {
        const sid = d.undo.dataset.sid, pid = d.undo.dataset.pid;
        st.moves = st.moves.filter((m) => !(m.s === sid && m.p === pid));
        const old = st.ev.total; update(false);
        toast("조각을 뺐어요 · " + fm(st.ev.total - old) + "m 더 필요해요");
      }
      return;
    }
    if (d.tapSlot) {
      const q = slotAt(e), p = st.ev.P.get(st.sel);
      if (q && p) { const why = canPlace(p, q); if (why) toast(why); else place(p.id, q.sl.id); }
      return;
    }
    const it = d.it;
    if (!d.moved) {
      st.sel = st.sel === it.p.id ? null : it.p.id;
      update(false);
      if (st.sel) toast("이 조각을 놓을 점선 칸을 눌러 주세요");
      return;
    }
    const q = slotAt(e), why = q ? canPlace(it.p, q) : "칸 위에 놓아 주세요";
    if (!why) { it.g.style.filter = ""; place(it.p.id, q.sl.id); return; }
    toast(why);
    /* 제자리로 */
    const m = /translate\(([-\d.e]+),([-\d.e]+)\)/.exec(it.g.getAttribute("transform") || "");
    const x0 = m ? +m[1] : it.x, y0 = m ? +m[2] : it.y;
    if (RM) { update(false); return; }
    const t0 = performance.now();
    const f = (now) => { const k = Math.min(1, (now - t0) / 260), ee = 1 - Math.pow(1 - k, 3); it.g.setAttribute("transform", "translate(" + (x0 + (it.x - x0) * ee) + "," + (y0 + (it.y - y0) * ee) + ")"); if (k < 1) requestAnimationFrame(f); else { it.g.style.filter = ""; } };
    requestAnimationFrame(f);
  }
  $("jBoard").addEventListener("pointerup", endDrag);
  $("jBoard").addEventListener("pointercancel", (e) => { if (drag && drag.it) { drag.moved = false; } drag = null; showMark(null); update(false); });

  /* ---------- 자동 이어붙이기 (조각이 날아가서 붙는 모습) ---------- */
  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
  function fly(pid, sid) {
    return new Promise((res) => {
      const it = geo.pieces.find((q) => q.p.id === pid);
      const tgt = geo.slots.find((q) => q.sl.id === sid);
      if (!it || !tgt || !tgt.g || RM) { place(pid, sid); return res(); }
      liftUp(it.g);
      it.g.style.filter = "drop-shadow(0 8px 12px rgba(0,0,0,.35))";
      const b = tgt.g.getBoundingClientRect(), m = geo.svg.getScreenCTM();
      const inv = m.inverse(), P = geo.svg.createSVGPoint();
      P.x = b.left; P.y = b.top; const a = P.matrixTransform(inv);
      const rot = tgt.sl.o === "h" ? -90 : 0;
      const tx = a.x, ty = rot ? a.y + it.w : a.y;
      const x0 = it.x, y0 = it.y, t0 = performance.now(), D = 650;
      const f = (now) => {
        const k = Math.min(1, (now - t0) / D), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        const lift = Math.sin(k * Math.PI) * -30;
        it.g.setAttribute("transform", "translate(" + (x0 + (tx - x0) * e) + "," + (y0 + (ty - y0) * e + lift) + ") rotate(" + rot * e + ")");
        if (k < 1) requestAnimationFrame(f); else { place(pid, sid); res(); }
      };
      requestAnimationFrame(f);
    });
  }
  $("jPlay").onclick = async () => {
    if (st.busy || !st.best) return;
    const plan = st.best.moves.slice();
    if (!plan.length) { toast("이 크기에서는 이어 붙일 조각이 없어요"); return; }
    st.busy = true; $("jPlay").disabled = true; $("jClear").disabled = true;
    st.slots = st.best.slots; st.moves = []; st.sel = null;
    st.intro = true; update(true);
    try { $("jBoard").scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (x) {}
    await sleep(RM ? 0 : 1100);
    for (const mv of plan) {
      if (!st.ev.P.get(mv.p) && !(mv.p[0] === "F" && mv.p.indexOf(".") < 0)) continue;
      await fly(mv.p, mv.s);
      await sleep(RM ? 0 : 350);
    }
    const save = Math.max(0, st.base - st.ev.total);
    toast(save > 0 ? "남는 조각을 이어 써서 " + fm(save) + "m 아꼈어요" : "다 이어 붙였어요");
    st.busy = false; $("jPlay").disabled = false; $("jClear").disabled = false;
  };
  $("jClear").onclick = () => {
    if (st.busy || !st.rooms.length) return;
    st.moves = []; st.sel = null; update(true);
    toast("재활용 전 모습이에요. 남는 조각을 끌어서 붙여 보세요");
  };

  /* 폰에서는 계산기 창이 열릴 때 폭이 생기므로, 폭이 바뀌면 다시 그림 */
  let lastW = 0;
  const ro = window.ResizeObserver ? new ResizeObserver(() => { const w = $("jBoard").clientWidth; if (w && Math.abs(w - lastW) > 2) { lastW = w; if (st.ev && !st.busy && !drag) { drawRoll(st.ev, false); drawBoard(st.ev, false); draw3D(st.ev, false); } } }) : null;
  if (ro) ro.observe($("jBoard"));

  addRoom(false);
  window.__jp = { optimize, evaluate, roomSlots, soloBest, st, recompute };
})();
