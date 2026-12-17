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
  if (!panel || !$("cRooms")) return;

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
    let total = 0, seams = 0, strips = 0;
    const roomsSeen = new Set();
    for (const s of S.values()) {
      if (s.unc > 0) { cuts.push(s); total += s.unc; }
      const parts = s.segs.length + (s.unc > 0 ? 1 : 0);
      seams += Math.max(0, parts - 1);
      if (!roomsSeen.has(s.room.id)) { roomsSeen.add(s.room.id); seams += s.n - 1; strips += s.n; }
    }
    cuts.forEach((c, k) => (c.no = k + 1));
    const avail = [...P.values()].filter((p) => !p.used);
    return { S, P, applied, cuts, total, seams, strips, avail };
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
  /* 고르는 순서: 1 폭수(깔리는 줄 수)가 적은 쪽 → 2 총 길이가 짧은 쪽 → 3 이음매가 적은 쪽 → 4 자르는 장수가 적은 쪽
     단, 줄 하나 줄이는 대가로 길이가 STRIP_CAP(1m) 넘게 늘면 짧은 쪽을 고름 (줄 1개 = 길이 1m 값으로 쳐서 비교) */
  const STRIP_CAP = 1000;
  const score = (e) => e.total + STRIP_CAP * e.strips;
  function better(a, b) {
    if (!b) return true;
    if (score(a) !== score(b)) return score(a) < score(b);
    if (a.strips !== b.strips) return a.strips < b.strips;
    if (a.total !== b.total) return a.total < b.total;
    if (a.seams !== b.seams) return a.seams < b.seams;
    return a.cuts.length < b.cuts.length;
  }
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
      const sc = ev.total + STRIP_CAP * ev.strips;
      if (!b || sc < b.sc || (sc === b.sc && (ev.strips < b.strips || (ev.strips === b.strips && (ev.total < b.total || (ev.total === b.total && ev.seams < b.seams)))))) b = { o, total: ev.total, seams: ev.seams, strips: ev.strips, sc };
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
    /* 한 화면에 보이게: 깔 방향 고르기를 공간 이름 줄에 같이 */
    d.innerHTML = '<div class="room-h"><b></b><span class="ra">0.00 m² · 0.00평</span><div class="jp-seg jp-dseg" role="group" aria-label="장판 까는 방향"><button type="button" data-dir="auto" aria-pressed="true">자동</button><button type="button" data-dir="h" aria-pressed="false">가로</button><button type="button" data-dir="v" aria-pressed="false">세로</button></div><button type="button" class="room-x"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
      '<div class="calc-in"><label><span class="t">가로</span><span class="f"><input class="rw" type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" placeholder="예) 330"><span class="u">cm</span></span></label>' +
      '<span class="calc-x" aria-hidden="true">×</span>' +
      '<label><span class="t">세로</span><span class="f"><input class="rh" type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" placeholder="예) 400"><span class="u">cm</span></span></label></div>' +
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
  /* 벽 꺾어올림 시공 옵션은 뺌 (opt.turn 은 늘 0) */
  /* 장판 폭 고르기 (1500폭, 1800폭) */
  function nameHero() { if ($("jRollName")) $("jRollName").textContent = RW + "폭 " + (PROD.name || "장판"); }
  /* 장판 종류 고르기: 위 사진 미리보기도 같은 장판으로 바꿈 */
  function setProd(code) {
    const p = PRODS.find((q) => q.code === code); if (!p) return;
    useProd(p);
    for (const q of $("jKind").children) q.setAttribute("aria-pressed", String(q.dataset.code === code));
    buildWidths();
    if ($("jKindNote")) $("jKindNote").textContent = REP ? "여러 줄을 이어 붙일 때 무늬를 맞추려고 2번째 줄부터 " + fcm(REP) + "씩 더 잘라요" : "무늬 맞춤 없이 이어 붙여요";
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
    if ($("jWidthNote")) $("jWidthNote").textContent = ws.length > 1 ? "고른 폭으로 다시 계산해요" : (PROD.short || PROD.name || "이 장판") + "은 " + ws[0] + "폭만 있어요";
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
    draw3D(ev, intro);
    st.intro = false;
  }

  /* ---------- 공간별 입체로 보기 (CSS 3D) ----------
     계산 결과를 이것 하나로 보여줌: 바닥 줄과 무늬 위치, 이음매, 재활용 조각, 방 가로 세로 치수, 줄마다 장판 폭
     치수선은 바닥 높이(3D)에 그리고, 글씨는 늘 똑바로 읽히게 화면 위에 따로 얹음(돌릴 때마다 자리 다시 계산)
     뒤 벽과 왼쪽 벽, 문과 창은 방처럼 보이게 넣은 예시. 옆으로 밀면 돌아감 */
  const WALL = 2300, DOOR_W = 900, DOOR_H = 2100;
  const rz3 = {}, zm3 = {};
  const DIMC = "#5b6472", WOODC = "#b8783f";
  function draw3D(ev, intro) {
    /* 공간 카드마다 사이즈 입력 바로 밑에 그 공간 깔리는 모습을 붙임 */
    for (const old of $("cRooms").querySelectorAll(".r3")) old.remove();
    const px = (v) => v.toFixed(2) + "px";
    const mk = (cls, css, parent) => { const e = document.createElement("div"); if (cls) e.className = cls; if (css) Object.assign(e.style, css); if (parent) parent.append(e); return e; };
    let d = 0;
    st.rooms.forEach((r) => {
      const Wm = r.w + opt.turn, Hm = r.h + opt.turn;
      const cw = Math.max(240, (r.el.clientWidth || 340) - 24);
      const ss0 = st.slots.filter((q) => q.room.id === r.id);
      if (!ss0.length) return;
      const o = ss0[0].o, last = ss0[ss0.length - 1];
      const s = Math.min((cw * 0.56) / Math.max(Wm, Hm), 110 / Math.max(Wm, Hm), 80 / WALL);
      const W = Wm * s, H = Hm * s, WH = WALL * s;
      const box = mk("r3"); box.style.setProperty("--rc", r.color);
      /* 맨 아래: 이 공간에서 새로 잘라야 하는 길이 (같은 길이끼리 묶어서) */
      const cutsR = ss0.map((q) => ev.S.get(q.id).unc).filter((u) => u > 0);
      const grp = {}; for (const u of cutsR) grp[u] = (grp[u] || 0) + 1;
      const foot = mk("r3-foot", null, box);
      foot.innerHTML = "<span></span>";
      if (isTight(r, o)) { const wn = document.createElement("small"); wn.textContent = "폭이 딱 맞아 여유 없음"; foot.append(wn); }
      foot.querySelector("span").textContent = cutsR.length ? Object.keys(grp).sort((a, b) => b - a).map((u) => fm(+u) + "m × " + grp[u] + "장").join(" + ") : "새로 자를 장판 없음 (전부 재활용)";
      /* 확대 층: 두 손가락 벌리기, 두 번 톡, +- 버튼으로 크게 보기 (방 그림만 커지고 글씨 크기는 그대로) */
      const zl = mk("r3-zoom", null, box);
      const sc = mk("r3-scene", { width: px(W), height: px(H), marginLeft: px(-W / 2), marginTop: px(-H / 2 + WH * 0.16) }, zl);
      if (rz3[r.id] == null) rz3[r.id] = 35;
      /* 바닥 */
      const fl = mk("r3-floor", { width: px(W), height: px(H) }, sc);
      const marks = [];
      /* 글씨 자리: 첫 자리가 막히면 다음 자리(alts)에 */
      const mark = (x, y, text, kind, pri, short, alts) => {
        const ms = [[x, y]].concat(alts || []).map(([ax, ay]) => mk("r3-mk", { left: px(ax), top: px(ay) }, sc));
        marks.push({ ms, text, kind, pri, short });
      };
      for (const sl of ss0) {
        const S1 = ev.S.get(sl.id);
        const off = -((sl.L - sl.along) / 2) * s, sw = sl.w * s;
        const st1 = mk("r3-strip", { width: px(sw), height: px(sl.L * s) }, fl);
        st1.style.transform = sl.o === "v" ? "translate(" + px(sl.i * RW * s) + "," + px(off) + ")" : "translate(" + px(off) + "," + px(H - sl.i * RW * s) + ") rotate(-90deg)";
        let yy = 0;
        const segs = S1.segs.map((g2) => ({ u: g2.u, ox: g2.ox, oy: g2.oy, re: true, root: g2.root })).concat(S1.unc > 0 ? [{ u: S1.unc, ox: 0, oy: 0, re: false }] : []);
        for (const g2 of segs) {
          const e = mk("r3-seg" + (g2.re ? " re" : "") + (intro && !RM ? " r3-un" : ""), { top: px(yy), width: px(sw), height: px(g2.u * s), backgroundImage: "url(" + TEX + ")", backgroundSize: px(TEXW * s) + " " + px(TEXH * s), backgroundPosition: px(-g2.ox * s) + " " + px(-g2.oy * s) }, st1);
          if (intro && !RM) e.style.animationDelay = (d += 0.12).toFixed(2) + "s";
          if (g2.re) {
            /* 재활용 이름표: 이 줄 가운데 (바닥 좌표로 바꿔서 표시) */
            const from = ev.S.get(g2.root);
            const mid = off + (yy + g2.u * s / 2);
            const cx = sl.o === "v" ? sl.i * RW * s + sw / 2 : Math.min(Math.max(mid, 8), W - 8);
            const cy = sl.o === "v" ? Math.min(Math.max(mid, 8), H - 8) : H - sl.i * RW * s - sw / 2;
            mark(cx, cy, "폭 " + fcm(sl.w) + " · 재활용" + (from ? "(" + from.room.name + " 남은 폭)" : ""), "re", 4, "재활용 " + Math.round(sl.w / 10));
          }
          yy += g2.u * s;
        }
        if (sl.i > 0) mk("r3-seam", { height: px(sl.L * s) }, st1);
        /* 장판 폭 눈금 (바닥 바깥 앞쪽 또는 오른쪽) */
        const a0 = sl.i * RW * s, a1 = a0 + sw;
        /* 폭 글씨는 줄 한가운데 (바깥 회색 치수 글씨와 안 겹치게). 재활용 줄은 위 초록 이름표에 폭까지 같이 */
        const wt = "폭 " + fcm(sl.w), ws = String(Math.round(sl.w / 10));
        if (o === "v") { mk("r3-dim", { left: px(a0 + 1), top: px(H + 8), width: px(sw - 2), height: "0px", borderColor: WOODC }, sc); if (!S1.segs.length) mark((a0 + a1) / 2, H / 2, wt, "w", 4, ws, [[(a0 + a1) / 2, H * 0.28], [(a0 + a1) / 2, H * 0.72]]); }
        else { mk("r3-dim v", { left: px(W + 8), top: px(H - a1 + 1), width: "0px", height: px(sw - 2), borderColor: WOODC }, sc); if (!S1.segs.length) mark(W / 2, H - (a0 + a1) / 2, wt, "w", 4, ws, [[W * 0.28, H - (a0 + a1) / 2], [W * 0.72, H - (a0 + a1) / 2]]); }
      }
      /* 방 가로 세로 치수 (회색): 가로는 앞쪽, 세로는 오른쪽. 장판 폭 눈금보다 한 칸 바깥 */
      const gF = o === "v" ? 22 : 10, gR = o === "h" ? 22 : 10;
      mk("r3-dim", { left: "0px", top: px(H + gF), width: px(W), height: "0px", borderColor: DIMC }, sc);
      mark(W / 2, H + gF, "가로 " + Math.round(r.w / 10) + "cm", "d", 3, Math.round(r.w / 10) + "cm", [[W * 0.25, H + gF], [W * 0.75, H + gF], [W / 2, H - 12]]);
      mk("r3-dim v", { left: px(W + gR), top: "0px", width: "0px", height: px(H), borderColor: DIMC }, sc);
      mark(W + gR, H / 2, "세로 " + Math.round(r.h / 10) + "cm", "d", 3, Math.round(r.h / 10) + "cm", [[W + gR, H * 0.25], [W + gR, H * 0.75], [W + gR, H * 0.9], [W + gR, H * 0.1], [W - 12, H / 2]]);
      /* 뒤 벽, 왼쪽 벽, 문, 창 */
      const wb = mk("r3-wall b", { left: "0px", top: px(-WH), width: px(W), height: px(WH) }, sc);
      const wl = mk("r3-wall l", { left: px(-WH), top: "0px", width: px(WH), height: px(H) }, sc);
      const face = mk("r3-face", { width: px(H), height: px(WH), transform: "translate(0," + px(H) + ") rotate(-90deg)" }, wl);
      const door = mk("r3-door", { width: px(DOOR_W * s), height: px(DOOR_H * s) }); door.innerHTML = "<i></i>";
      if (Wm >= DOOR_W + 400) {
        door.style.left = px(W - (DOOR_W + 200) * s); wb.append(door);
        if (Hm >= 1600) { const ww = Math.min(1400, Hm - 600); mk("r3-win", { width: px(ww * s), height: px(1000 * s), top: px(500 * s), left: px((Hm - ww) / 2 * s) }, face); }
      } else { door.style.left = px(Math.max(0, (Hm - DOOR_W) / 2) * s); face.append(door); }
      /* 글씨 (화면 위, 똑바로) */
      const lay = mk("r3-lay", null, box);
      for (const k of marks) { k.t = mk("r3-tag " + k.kind, null, lay); k.t.textContent = k.text; }
      const place = () => {
        const bb = box.getBoundingClientRect();
        const used = [];
        /* 중요한 글씨부터 놓고, 겹치면 짧은 글씨(숫자만)로, 그래도 겹치면 숨김 */
        for (const k of marks.slice().sort((a2, b2) => b2.pri - a2.pri)) {
          let ok = false;
          for (const txt of k.short ? [k.text, k.short] : [k.text]) for (const mm of k.ms) {
            if (ok) break;
            const m = mm.getBoundingClientRect();
            const x0 = m.left - bb.left, y0 = m.top - bb.top;
            if (x0 < -2 || y0 < -2 || x0 > bb.width + 2 || y0 > bb.height - 34) continue; /* 확대해서 화면 밖으로 나간 자리는 글씨 안 띄움 */
            k.t.textContent = txt; k.t.style.display = ""; k.t.style.visibility = "hidden";
            const tw = k.t.offsetWidth, th = k.t.offsetHeight;
            const x = Math.min(Math.max(x0, tw / 2 + 4), bb.width - tw / 2 - 4), y = Math.min(Math.max(y0, th / 2 + 6), bb.height - th / 2 - 46);
            const rc = { l: x - tw / 2 - 2, r: x + tw / 2 + 2, t: y - th / 2 - 1, b: y + th / 2 + 1 };
            if (used.some((u) => u.l < rc.r && rc.l < u.r && u.t < rc.b && rc.t < u.b)) continue;
            k.t.style.left = px(x); k.t.style.top = px(y); k.t.style.visibility = ""; used.push(rc); ok = true;
          }
          if (!ok) k.t.style.display = "none";
        }
      };
      const setRot = () => { sc.style.transform = "rotateX(60deg) rotateZ(" + rz3[r.id] + "deg)"; requestAnimationFrame(place); };
      setRot();
      /* 확대 상태 (공간마다 기억) */
      const zs = zm3[r.id] || (zm3[r.id] = { z: 1, x: 0, y: 0 });
      const ZMAX = 3.5;
      const zbt = mk("r3-zbtn", null, box);
      zbt.innerHTML = '<button type="button" data-z="in" aria-label="크게 보기">+</button><button type="button" data-z="out" aria-label="작게 보기">−</button>';
      const clampZ = () => {
        const bw = box.clientWidth, bh = box.clientHeight;
        zs.z = Math.max(1, Math.min(ZMAX, zs.z));
        zs.x = Math.min(0, Math.max(bw - bw * zs.z, zs.x)); zs.y = Math.min(0, Math.max(bh - bh * zs.z, zs.y));
        if (zs.z <= 1.001) { zs.z = 1; zs.x = 0; zs.y = 0; }
      };
      const applyZ = () => {
        clampZ();
        zl.style.transform = "translate(" + px(zs.x) + "," + px(zs.y) + ") scale(" + zs.z.toFixed(3) + ")";
        box.classList.toggle("zoomed", zs.z > 1);
        box.style.touchAction = zs.z > 1 ? "none" : "pan-y"; /* 확대했을 땐 한 손가락으로 그림 이동 */
        requestAnimationFrame(place);
      };
      /* 화면 점(cx, cy) 자리를 그대로 두고 배율만 바꿈 */
      const zoomAt = (nz, cx, cy) => { const k = Math.max(1, Math.min(ZMAX, nz)) / zs.z; zs.x = cx - (cx - zs.x) * k; zs.y = cy - (cy - zs.y) * k; zs.z *= k; applyZ(); };
      const local = (e) => { const b = box.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
      zbt.addEventListener("pointerdown", (e) => e.stopPropagation());
      zbt.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; zoomAt(zs.z * (b.dataset.z === "in" ? 1.5 : 1 / 1.5), box.clientWidth / 2, (box.clientHeight - 30) / 2); });
      /* 손가락: 하나면 (확대 전) 옆으로 밀어 돌리기, (확대 후) 그림 이동. 둘이면 벌리고 오므려 확대 */
      const pts = new Map();
      let g = null, lastTap = { t: 0, x: 0, y: 0 };
      const startGesture = () => {
        const a = [...pts.values()];
        if (a.length >= 2) {
          const [p1, p2] = a; const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
          g = { kind: "pinch", d0: Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) || 1, z0: zs.z, x0: zs.x, y0: zs.y, mx0: mx, my0: my };
        } else if (a.length === 1) {
          g = { kind: zs.z > 1 ? "pan" : "rot", sx: a[0][0], sy: a[0][1], x0: zs.x, y0: zs.y, r0: rz3[r.id], moved: false };
        } else g = null;
      };
      box.addEventListener("pointerdown", (e) => { pts.set(e.pointerId, local(e)); try { box.setPointerCapture(e.pointerId); } catch (x) {} startGesture(); });
      box.addEventListener("pointermove", (e) => {
        if (!pts.has(e.pointerId) || !g) return;
        pts.set(e.pointerId, local(e));
        const a = [...pts.values()];
        if (g.kind === "pinch" && a.length >= 2) {
          const [p1, p2] = a; const d = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]); const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
          const nz = Math.max(1, Math.min(ZMAX, g.z0 * d / g.d0));
          /* 처음 두 손가락 가운데 있던 그림 자리가 지금 가운데로 오게 */
          const cxp = (g.mx0 - g.x0) / g.z0, cyp = (g.my0 - g.y0) / g.z0;
          zs.z = nz; zs.x = mx - cxp * nz; zs.y = my - cyp * nz; applyZ();
        } else if (a.length === 1) {
          const dx = a[0][0] - g.sx, dy = a[0][1] - g.sy;
          if (Math.hypot(dx, dy) > 6) g.moved = true;
          if (g.kind === "pan") { zs.x = g.x0 + dx; zs.y = g.y0 + dy; applyZ(); }
          else if (g.kind === "rot") { rz3[r.id] = Math.max(4, Math.min(86, g.r0 - dx * 0.45)); setRot(); }
        }
      });
      const end = (e) => {
        const p = pts.get(e.pointerId); pts.delete(e.pointerId);
        /* 두 번 톡: 크게(2.2배) 또는 원래대로 */
        if (e.type === "pointerup" && p && g && g.kind !== "pinch" && !g.moved && pts.size === 0) {
          const now = Date.now();
          if (now - lastTap.t < 320 && Math.hypot(p[0] - lastTap.x, p[1] - lastTap.y) < 30) { if (zs.z > 1) { zs.z = 1; applyZ(); } else zoomAt(2.2, p[0], p[1]); lastTap.t = 0; }
          else lastTap = { t: now, x: p[0], y: p[1] };
        }
        startGesture();
      };
      box.addEventListener("pointerup", end); box.addEventListener("pointercancel", end);
      box.addEventListener("wheel", (e) => { if (!e.ctrlKey && zs.z <= 1) return; e.preventDefault(); const [cx, cy] = local(e); zoomAt(zs.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), cx, cy); }, { passive: false });
      requestAnimationFrame(applyZ);
      r.el.append(box);
      requestAnimationFrame(place);
    });
  }

  /* 폰에서는 계산기 창이 열릴 때 폭이 생기므로, 폭이 바뀌면 다시 그림 */
  let lastW = 0;
  const ro = window.ResizeObserver ? new ResizeObserver(() => { const w = $("cRooms").clientWidth; if (w && Math.abs(w - lastW) > 2) { lastW = w; if (st.ev) draw3D(st.ev, false); } }) : null;
  if (ro) ro.observe($("cRooms"));

  addRoom(false);
  window.__jp = { optimize, evaluate, roomSlots, soloBest, st, recompute };
})();
