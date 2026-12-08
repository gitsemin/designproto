(() => {
  const $app = document.getElementById("app");
  const TAG_KEYS = Object.keys(TAGS);


  // ---------- 단서 모으기 (저장소 없음) ----------
  // 각자 푼 답은 링크(#c=...)에 담겨요. 단톡방에 올라온 서로의 링크를 누르면 그 휴대폰에 단서가 모여요.
  // 링크에는 보낸 사람이 모은 단서가 전부 들어 있어서, 마지막 사람이 올린 링크 하나면 누구나 결과를 볼 수 있어요.
  const GROUP = CONFIG.group;
  const KEY = "trip-clues-" + CONFIG.room;
  const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const valid = (x) => Array.isArray(x) && typeof x[0] === "string" && x[0].trim() && typeof x[1] === "string" &&
    x[1].length === QUESTIONS.length && [...x[1]].every((c, i) => +c < QUESTIONS[i].options.length);

  function encode(list) {
    const bytes = new TextEncoder().encode(JSON.stringify(list));
    let bin = "";
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function decode(str) {
    try {
      const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
      const list = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
      return Array.isArray(list) ? list.filter(valid).map(([n, a]) => [n.trim().slice(0, 8), a]) : [];
    } catch (e) { return []; }
  }
  // 모은 단서: [[이름, 답], ...] 들어온 순서대로
  const clues = () => lsGet(KEY, []).filter(valid);
  function addClues(list) {
    const cur = clues();
    let added = [];
    for (const [n, a] of list) {
      if (cur.some(([cn, ca]) => cn === n && ca === a)) continue;
      const i = cur.findIndex(([cn]) => cn === n);
      if (i >= 0) cur[i] = [n, a]; else { cur.push([n, a]); added.push(n); }
    }
    lsSet(KEY, cur);
    return added;
  }
  const mine = () => lsGet(KEY + "-me", null);
  const setMine = (v) => lsSet(KEY + "-me", v);
  const baseUrl = () => location.origin + location.pathname + location.search;
  const clueUrl = () => baseUrl() + "#c=" + encode(clues());
  // 링크로 들어온 단서 받기
  let arrived = [];
  function takeHash() {
    const m = location.hash.match(/c=([A-Za-z0-9_-]+)/);
    if (!m) return false;
    arrived = addClues(decode(m[1]));
    history.replaceState(null, "", baseUrl());
    return true;
  }
  takeHash();
  // ---------- 분석 ----------
  function analyze(answers) {
    const vec = Object.fromEntries(TAG_KEYS.map((k) => [k, 0]));
    const picks = [...answers].map((c, qi) => {
      const opt = QUESTIONS[qi].options[+c];
      for (const [t, w] of Object.entries(opt.tags)) vec[t] += w;
      return { qi, opt };
    });
    const total = Object.values(vec).reduce((a, b) => a + b, 0) || 1;
    const norm = Object.fromEntries(TAG_KEYS.map((k) => [k, vec[k] / total]));
    const ranked = TAG_KEYS.slice().sort((a, b) => vec[b] - vec[a]);
    return { vec, norm, ranked, picks };
  }
  function fit(person, place) {
    // 코사인 유사도: 태그가 많은 여행지가 유리해지지 않게
    let s = 0;
    for (const [t, w] of Object.entries(place.tags)) s += person.norm[t] * w;
    const a = Math.hypot(...Object.values(person.norm));
    const b = Math.hypot(...Object.values(place.tags));
    return s / (a * b || 1);
  }
  function groupRank(people) {
    const best = people.map((p) => Math.max(...PLACES.map((pl) => fit(p, pl))));
    return PLACES.map((pl) => {
      const ratios = people.map((p, i) => fit(p, pl) / best[i]);
      const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;
      const min = Math.min(...ratios);
      return { place: pl, ratios, score: mean + 0.8 * min };
    }).sort((a, b) => b.score - a.score);
  }
  // 이 사람이 고른 답 중 이 여행지와 가장 강하게 겹치는 답
  function strongestLink(person, place) {
    let bestPick = null, bestVal = -1, bestTag = null;
    for (const pk of person.picks) {
      for (const [t, w] of Object.entries(pk.opt.tags)) {
        const v = w * (place.tags[t] || 0);
        if (v > bestVal) { bestVal = v; bestPick = pk; bestTag = t; }
      }
    }
    return { pick: bestPick, tag: bestTag };
  }
  function fitWord(r) {
    if (r >= 0.92) return "딱 맞음";
    if (r >= 0.75) return "잘 맞음";
    if (r >= 0.55) return "괜찮음";
    return "조금 양보";
  }

  // ---------- 공유 ----------
  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove("show"), 2200);
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (_) {}
      ta.remove();
      return ok;
    }
  }
  async function share(title, text, url) {
    if (navigator.share) {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    const ok = await copy(text + "\n" + url);
    toast(ok ? "복사했어요! 카톡 대화창에 붙여넣기 하세요" : "복사가 안 됐어요. 주소창 링크를 복사해 주세요");
  }

  // 받침에 따라 을/를
  const eulreul = (w) => {
    const c = w.trim().slice(-1).charCodeAt(0);
    if (c < 0xac00 || c > 0xd7a3) return "를";
    return (c - 0xac00) % 28 ? "을" : "를";
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const render = (html, cls = "enter") => {
    $app.innerHTML = `<div class="${cls}">${html}</div>`;
    setTrail(null);
    window.scrollTo(0, 0);
  };
  const rot = (i) => [-2.2, 1.6, -1, 2.4, -1.8, 1.2][i % 6] + "deg";
  // 손으로 그린 듯한 붉은 동그라미
  const CIRCLE = `<svg class="circle" viewBox="0 0 200 120" preserveAspectRatio="none" aria-hidden="true"><path d="M30 18 C 80 2, 170 4, 190 40 C 205 80, 150 116, 95 114 C 40 112, 4 92, 8 58 C 11 34, 40 16, 70 12"/></svg>`;

  // ---------- 왼쪽 사건 진행 기록 (모바일은 위쪽 띠) ----------
  const $trail = document.getElementById("trail");
  function setTrail(state) {
    if (!state) { $trail.hidden = true; document.body.classList.remove("with-trail"); return; }
    const { name, answers } = state;
    const qi = answers.length;
    $trail.hidden = false;
    document.body.classList.add("with-trail");
    $trail.innerHTML = `
      <div class="trail-head"><span class="kicker">수사 기록</span><span class="hand">${esc(name)}</span></div>
      <ol>${QUESTIONS.map((Q, i) => {
        const st = i < qi ? "done" : i === qi ? "now" : "";
        const pick = i < qi ? Q.options[+answers[i]].t : "";
        return `<li class="${st}"><span class="no">${ROMAN[i]}</span><span class="tt"><b>${Q.title}</b>${pick ? `<span class="hand">${esc(pick)}</span>` : i === qi ? `<span class="cur">지금 조사 중</span>` : ""}</span></li>`;
      }).join("")}</ol>`;
    const now = $trail.querySelector(".now");
    if (now && now.scrollIntoView) now.scrollIntoView({ block: "nearest", inline: "center" });
  }
  const ROMAN = ["Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ", "Ⅵ", "Ⅶ"];

  // ---------- 화면: 시작 ----------

  // ---------- 화면: 첫 페이지 (모두 같은 링크) ----------
  function startScreen() {
    render(`
      <div class="kicker">사건 파일 · 무의식 여행 추리</div>
      <h1>눈이 그치기 전에<br>나를 찾아오세요</h1>
      <div id="status"></div>
      <div class="letter paper">${esc(PROLOGUE)}<div class="seal">?</div></div>
      <p class="sub" style="margin-top:30px">이야기 속 7개의 장면에서 고른 쪽지가 단서가 됩니다. ${GROUP}명의 단서가 모두 모이면, 탐정이 다 같이 좋아할 1박 2일 여행지를 밝혀냅니다.</p>
      <div class="form">
        <label for="name">탐정 수첩에 적을 내 이름</label>
        <input id="name" type="text" maxlength="8" placeholder="예: 미경" autocomplete="off">
        <button class="primary" id="go" disabled>편지를 열어 본다</button>
      </div>
    `);
    const $name = document.getElementById("name");
    const $go = document.getElementById("go");
    $name.addEventListener("input", () => ($go.disabled = !$name.value.trim()));
    $name.addEventListener("keydown", (e) => { if (e.key === "Enter" && !$go.disabled) $go.click(); });
    $go.addEventListener("click", () => quiz($name.value.trim().slice(0, 8), []));
    const got = clues();
    const $s = document.getElementById("status");
    $s.innerHTML = (arrived.length ? `<div class="hand" style="color:var(--brass-soft);margin-bottom:6px">${arrived.map(esc).join(", ")}님의 단서가 도착했어요.</div>` : "") +
      (got.length ? got.map(([n]) => `<span class="who done">${esc(n)} ✓</span>`).join("") +
        Array.from({ length: Math.max(0, GROUP - got.length) }, () => `<span class="who">?</span>`).join("") +
        `<p class="small" style="color:#9d8f7c">이 휴대폰에 단서 ${got.length}/${GROUP}개가 모였어요. 나머지 단서 링크도 누르면 결과가 나와요. 직접 풀 분은 아래에 이름을 쓰세요.</p>` : "");
  }

  // ---------- 화면: 질문 ----------
  function quiz(name, answers) {
    const qi = answers.length;
    if (qi === QUESTIONS.length) return submit(name, answers.join(""));
    const Q = QUESTIONS[qi];
    const odd = Q.options.length % 2 === 1;
    render(`
      <div class="qtop"><span class="kicker">장면 ${qi + 1} / ${QUESTIONS.length}</span>${qi > 0 ? `<button id="back">← 이전 장면</button>` : ""}</div>
      <div class="dots">${QUESTIONS.map((_, i) => `<i class="${i < qi ? "done" : ""}"></i>`).join("")}</div>
      <div class="scene paper"><b>${ROMAN[qi]} · ${Q.title}</b>${esc(Q.scene)}</div>
      <div class="question">${esc(Q.q)}</div>
      <div class="board">
        ${Q.options.map((o, i) => `<button class="note ${i % 2 ? "pin" : "tape"}${odd && i === Q.options.length - 1 ? " wide" : ""}" style="--r:${rot(i + qi)}" data-i="${i}">
          ${o.sw ? `<span class="sw">${o.sw.map((c) => `<i style="background:${c}"></i>`).join("")}</span>` : ""}<span>${esc(o.t)}</span>${CIRCLE}</button>`).join("")}
      </div>
    `);
    let locked = false;
    $app.querySelectorAll(".note").forEach((b) =>
      b.addEventListener("click", () => {
        if (locked) return;
        locked = true;
        b.classList.add("on");
        setTimeout(() => $app.firstElementChild.classList.add("leave"), 520);
        setTimeout(() => quiz(name, answers.concat([b.dataset.i])), 820);
      })
    );
    setTrail({ name, answers });
    const back = document.getElementById("back");
    if (back) back.addEventListener("click", () => quiz(name, answers.slice(0, -1)));
  }

  function submit(name, ans) {
    const taken = new Set(clues().map(([n]) => n));
    if (taken.has(name)) { let i = 2; while (taken.has(name + i)) i++; name = name + i; }
    addClues([[name, ans]]);
    setMine({ name, ans });
    waitScreen(true);
  }

  function personalCard(name, person, i = 0) {
    const [t1, t2] = person.ranked;
    const ev = person.picks.filter((pk) => pk.opt.tags[t1]).sort((a, b) => b.opt.tags[t1] - a.opt.tags[t1]).slice(0, 2);
    return `
      <div class="sheet paper ${i % 2 ? "pin" : "tape"}">
        <div class="label">인물 프로필</div>
        <div class="hand">${esc(name)}</div>
        <h2>${TAGS[t1].type}</h2>
        <p>${TAGS[t1].desc}</p>
        <div><span class="pill">#${TAGS[t1].label}</span><span class="pill">#${TAGS[t2].label}</span></div>
        <div style="margin-top:12px">
          ${ev.map((pk) => `<div class="reason"><span class="cno">단서 ${pk.qi + 1}</span> <q>${esc(pk.opt.t)}</q>${eulreul(pk.opt.t)} 골랐다<div class="r">${esc(pk.opt.read)}</div></div>`).join("")}
        </div>
      </div>`;
  }

  function soloCard(name, person) {
    const pl = PLACES.map((p) => [p, fit(person, p)]).sort((a, b) => b[1] - a[1])[0][0];
    const { pick, tag } = strongestLink(person, pl);
    return `
      <div class="sheet paper pin">
        <div class="label">${esc(name)}님 혼자라면</div>
        <h2>${pl.name}</h2>
        <p class="sub" style="margin-top:-4px">${pl.sub}</p>
        <div class="reason"><span class="cno">단서 ${pick.qi + 1}</span> <q>${esc(pick.opt.t)}</q>${eulreul(pick.opt.t)} 골랐다
          <div class="r">${esc(pick.opt.read)} → ${esc(pl.name)}의 <b>${TAGS[tag].label}</b></div></div>
        <p class="verdict">${esc(pl.wow)}</p>
        <p class="small" style="margin:14px 0 0">다 같이 갈 곳은 모두의 단서를 합쳐서 밝혀요. 그래서 최종 결과는 여기와 다를 수 있어요.</p>
      </div>`;
  }

  // ---------- 화면: 내 결과 + 단서 모으기 ----------
  function waitScreen(fresh) {
    const me = mine();
    if (!me) return startScreen();
    const got = clues();
    if (got.length >= GROUP) return groupScreen(got.slice(0, GROUP));
    const person = analyze(me.ans);
    const left = GROUP - got.length;
    render(`
      <div class="kicker">단서 ${got.length} / ${GROUP}</div>
      <h1>${esc(me.name)}님의<br>추리 결과부터 보세요</h1>
      ${personalCard(me.name, person)}
      ${soloCard(me.name, person)}
      <div class="sheet paper tape">
        <div class="label">단서 모으기</div>
        <div>${got.map(([n]) => `<span class="who done">${esc(n)} ✓</span>`).join("")}${Array.from({ length: left }, () => `<span class="who">?</span>`).join("")}</div>
        <ol class="howto">
          <li>아래 버튼을 눌러 <b>내 단서 링크</b>를 카톡으로 보내요 (단톡방이나 결과를 모으는 사람에게)</li>
          <li>${GROUP}명의 단서 링크를 한 휴대폰에서 모두 누르면, 그 휴대폰에 추리 결과가 나와요</li>
          <li>결과 화면의 링크를 다시 카톡에 올리면 모두가 같은 결과를 봐요</li>
        </ol>
        <button class="primary" id="share" style="margin-top:14px">카톡으로 내 단서 보내기</button>
        <button class="ghost" id="other" style="color:var(--sub)">이 휴대폰으로 다른 사람도 하기</button>
      </div>
    `);
    document.getElementById("share").addEventListener("click", () =>
      share("무의식 여행 추리", `🔍 ${me.name} 단서 제출! 이 링크를 누르면 내 단서가 전달돼요`, clueUrl())
    );
    document.getElementById("other").addEventListener("click", () => { setMine(null); startScreen(); });
  }

  // 점수를 '단서로 본 가능성 %'로 바꾸기 (합계 100)
  function chances(ranked) {
    const T = 0.2;
    const ex = ranked.map((r) => Math.exp((r.score - ranked[0].score) / T));
    const sum = ex.reduce((a, b) => a + b, 0);
    const pct = ex.map((e) => Math.round((e / sum) * 100));
    return pct;
  }

  // ---------- 화면: 모두의 추리 결과 ----------
  function groupScreen(list) {
    const people = list.map(([name, ans]) => ({ name, ...analyze(ans) }));
    const ranked = groupRank(people);
    const pct = chances(ranked);
    const top = ranked[0];
    const P = top.place;
    const S = P.stay;

    const reasons = people.map((pe) => {
      const { pick, tag } = strongestLink(pe, P);
      return `<div class="reason"><span class="cno">단서 ${pick.qi + 1}</span> <b>${esc(pe.name)}</b>님은 <q>${esc(pick.opt.t)}</q>${eulreul(pick.opt.t)} 골랐다.
        <div class="r">${esc(pick.opt.read)}이다. → ${esc(P.name)}의 <b>${TAGS[tag].label}</b></div></div>`;
    }).join("");

    const bars = people.map((pe, i) => `
      <div class="bar"><span>${esc(pe.name)}</span><span class="track"><i style="width:${Math.round(top.ratios[i] * 100)}%"></i></span><span>${fitWord(top.ratios[i])}</span></div>`).join("");

    const shown = ranked.slice(0, 6);
    const rest = 100 - pct.slice(0, 6).reduce((a, b) => a + b, 0);
    const odds = shown.map((r, i) => `
      <div class="odds-row${i === 0 ? " win" : ""}">
        <span class="nm">${r.place.name}</span>
        <span class="track"><i style="width:${Math.max(3, Math.round(pct[i] / pct[0] * 100))}%"></i></span>
        <span class="pc">${pct[i]}%</span>
      </div>`).join("") + (rest > 0 ? `<div class="odds-row"><span class="nm">나머지 ${ranked.length - 6}곳</span><span class="track"><i style="width:${Math.max(3, Math.round(rest / pct[0] * 100))}%"></i></span><span class="pc">${rest}%</span></div>` : "");

    const alts = ranked.slice(1, 3).map((r, k) => {
      const fav = people.map((pe, i) => [pe.name, r.ratios[i]]).sort((a, b) => b[1] - a[1])[0];
      return `<div class="polaroid paper ${k ? "pin" : "tape"}" style="--r:${k ? "2deg" : "-2.5deg"}">
        <div class="ph">${pct[k + 1]}%</div><h3>${r.place.name}</h3><div class="small">${r.place.sub}</div>
        <div class="hand" style="margin-top:6px">${esc(fav[0])}님이 좋아할 곳</div></div>`;
    }).join("");

    render(`
      <div class="folder">
        <div class="stamp">사건 종결</div>
        <div class="who-line">의뢰인 · ${people.map((p) => esc(p.name)).join(", ")}</div>
        <p class="lead">모든 단서가 가리키는 곳은…</p>
        <h1>${P.name}</h1>
        <p class="sub">${P.sub} · 가능성 ${pct[0]}%</p>
      </div>

      <div class="sheet paper pin">
        <div class="label">추리 과정</div>
        <p class="small">각자 고른 쪽지 가운데 이곳과 가장 크게 겹친 단서만 짚었습니다.</p>
        ${reasons}
        <p class="verdict">${esc(P.wow)}</p>
      </div>

      <div class="sheet paper tape">
        <div class="label">증거 대조</div>
        ${bars}
        <p class="small" style="margin-top:10px">한 사람만 좋아하는 곳이 아니라, 모두가 만족하는 곳을 골랐습니다.</p>
      </div>

      <div class="sheet paper plan pin">
        <div class="label">1박 2일 동선 · 자동차</div>
        <div class="small">${P.move}</div>
        <dl>
          <dt>첫째 날</dt><dd>${P.day1}</dd>
          <dt>둘째 날</dt><dd>${P.day2}</dd>
          <dt>탐정의 메모</dt><dd>${P.tip}</dd>
        </dl>
      </div>

      <div class="ticket">
        <div class="label">숙소 보관증</div>
        <h3>${S.name}</h3>
        <div class="score">★ ${S.score} <span class="small">여기어때 리뷰 ${S.reviews}개</span></div>
        <p class="small" style="margin:0">청결 후기가 좋은 곳으로 골랐어요. 평점은 2026년 10월 기준이에요.</p>
        <a class="btn-link" href="${encodeURI(S.url)}" target="_blank" rel="noopener">숙소 보러 가기</a>
      </div>

      <div class="section-title">다른 후보지</div>
      <div class="suspects">${alts}</div>

      <div class="sheet paper odds tape">
        <div class="label">용의 선상의 여행지 · 가능성</div>
        ${odds}
        <p class="small" style="margin-top:12px">모두의 단서가 각 여행지와 얼마나 겹치는지 점수를 매기고, 합이 100%가 되게 바꾼 값이에요.</p>
      </div>

      <div class="section-title">인물 프로필</div>
      ${people.map((pe, i) => personalCard(pe.name, pe, i)).join("")}

      <button class="primary" id="share">카톡으로 추리 결과 보내기</button>
      <p class="small" style="color:#9d8f7c;text-align:center;margin-top:10px">이 링크를 받은 사람은 누구나 같은 결과 화면을 봐요. 화면 캡처해서 보내도 좋아요.</p>
      <button class="ghost" id="reset">이 휴대폰의 기록 지우고 새로 하기</button>
    `);
    const reset = document.getElementById("reset");
    if (reset) reset.addEventListener("click", () => { lsSet(KEY, null); setMine(null); arrived = []; startScreen(); });
    document.getElementById("share").addEventListener("click", () =>
      share("우리 여행지 추리 결과", `🔍 사건 종결! 우리 행선지는 ${P.name} (가능성 ${pct[0]}%). 이 링크 누르면 왜 여긴지 다 보여`, clueUrl())
    );
  }

  // ---------- 시작 ----------
  function route() {
    if (clues().length >= GROUP) groupScreen(clues().slice(0, GROUP));
    else if (mine()) waitScreen();
    else startScreen();
  }
  window.addEventListener("hashchange", () => { if (takeHash()) route(); });
  route();
})();
