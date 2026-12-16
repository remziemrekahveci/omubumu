{
  "use strict";

  const ARTISTS = window.ARTISTS || [];
  const IMAGES = window.ARTIST_IMAGES || {};
  const N = ARTISTS.length;
  if (N < 2 || (N & (N - 1)) !== 0) console.error(`Sanatçı sayısı 2'nin kuvveti olmalı (şu an ${N}).`);

  const byId = Object.fromEntries(ARTISTS.map((a) => [a.id, a]));
  const ROUND_NAMES = {
    128: "Son 128", 64: "Son 64", 32: "Son 32", 16: "Son 16",
    8: "Çeyrek Final", 4: "Yarı Final", 2: "Final",
  };
  const roundName = (size) => ROUND_NAMES[size] || `Son ${size}`;
  const TOTAL = N - 1;
  // Liste değişirse eski kayıt geçersiz sayılsın
  const SAVE_KEY = "omubumu:v1";
  const LIST_SIG = ARTISTS.map((a) => a.id).join(",");

  const $ = (sel, root = document) => root.querySelector(sel);
  const screens = { home: $("#screen-home"), game: $("#screen-game"), result: $("#screen-result") };
  const cards = [...document.querySelectorAll("#duel .card")];
  const duel = $("#duel");
  let current = "home";

  function show(name) {
    current = name;
    for (const [key, el] of Object.entries(screens)) el.classList.toggle("is-active", key === name);
    window.scrollTo(0, 0);
  }

  // ---------- Kolaydan zora eşleşme ----------
  // Klasik turnuva sıralaması: 1. sıradaki sonuncuyla, 2. sondan ikinciyle eşleşir.
  function seedOrder(n) {
    let order = [1];
    while (order.length < n) {
      const size = order.length * 2;
      order = order.flatMap((s) => [s, size + 1 - s]);
    }
    return order;
  }

  // ---------- Oyun durumu ----------
  // Bütün durum, yapılan seçimlerin (kazananların) listesinden yeniden kurulabilir.
  let state;
  let busy = false;

  function freshState() {
    return { round: seedOrder(N).map((s) => ARTISTS[s - 1].id), next: [], i: 0, log: [] };
  }
  const roundSize = () => state.round.length;
  const currentPair = () => [state.round[state.i * 2], state.round[state.i * 2 + 1]];
  const finished = () => state.log.length === TOTAL;

  // Bir seçimi uygular; tur bittiyse sonraki tura geçer. Yeni tur başladıysa true döner.
  function applyPick(winner) {
    const [a, b] = currentPair();
    state.log.push({ size: roundSize(), a, b, w: winner });
    state.next.push(winner);
    state.i++;
    if (state.i * 2 >= roundSize() && state.next.length > 1) {
      state.round = state.next;
      state.next = [];
      state.i = 0;
      return true;
    }
    return false;
  }

  function replay(picks) {
    state = freshState();
    for (const w of picks) {
      const pair = currentPair();
      if (finished() || !pair.includes(w)) break; // bozuk kayıt: geçerli kısmı al
      applyPick(w);
    }
  }
  const picks = () => state.log.map((m) => m.w);

  function save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ sig: LIST_SIG, picks: picks() }));
    } catch { /* depolama kapalı olabilir */ }
  }
  function loadSaved() {
    try {
      const d = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
      if (d && d.sig === LIST_SIG && Array.isArray(d.picks)) return d.picks;
    } catch { /* yok say */ }
    return null;
  }
  function clearSaved() {
    try { localStorage.removeItem(SAVE_KEY); } catch { /* yok say */ }
  }

  // ---------- Fotoğraflar ----------
  function initials(name) {
    return name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toLocaleUpperCase("tr");
  }
  function hue(id) {
    let h = 0;
    for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
    return h;
  }
  const photoUrl = (artist) => IMAGES[artist.id]?.src;

  function setPhoto(box, artist) {
    const img = $("img", box);
    const url = photoUrl(artist);
    box.style.setProperty("--h", hue(artist.id));
    $(".initials", box).textContent = initials(artist.name);
    img.style.objectPosition = artist.pos || "";
    box.classList.remove("has-img");
    img.onload = () => box.classList.add("has-img");
    img.onerror = () => box.classList.remove("has-img");
    if (url) {
      img.alt = artist.name;
      if (img.getAttribute("src") !== url) img.src = url;
      else if (img.complete && img.naturalWidth) box.classList.add("has-img");
    } else {
      img.removeAttribute("src");
      img.alt = "";
    }
  }

  // Sıradaki birkaç eşleşmenin fotoğraflarını önceden yükle
  function preloadAhead(count = 3) {
    for (let k = 1; k <= count; k++) {
      for (const id of [state.round[(state.i + k) * 2], state.round[(state.i + k) * 2 + 1]]) {
        const url = id && photoUrl(byId[id]);
        if (url) new Image().src = url;
      }
    }
  }

  // ---------- Çizim ----------
  function renderMatch() {
    const size = roundSize();
    $("#round-name").textContent = roundName(size);
    $("#match-count").textContent = `Eşleşme ${state.i + 1} / ${size / 2} · Toplam ${state.log.length + 1} / ${TOTAL}`;
    $("#progress-bar").style.width = `${(state.log.length / TOTAL) * 100}%`;
    $("#btn-undo").disabled = state.log.length === 0;
    duel.classList.remove("is-picking");
    currentPair().forEach((id, side) => {
      const card = cards[side];
      const artist = byId[id];
      setPhoto($(".photo", card), artist);
      $(".card-name", card).textContent = artist.name;
      $(".card-tag", card).textContent = artist.tag || "";
      card.setAttribute("aria-label", artist.name);
      card.classList.remove("enter", "is-winner", "is-loser");
      void card.offsetWidth; // giriş animasyonunu yeniden başlat
      card.classList.add("enter");
    });
    preloadAhead();
  }

  function splash(text, done) {
    const el = $("#round-splash");
    const span = $("span", el);
    span.textContent = text;
    span.style.animation = "none";
    void span.offsetWidth;
    span.style.animation = "";
    el.classList.add("is-active");
    setTimeout(() => { el.classList.remove("is-active"); done(); }, 1100);
  }

  // ---------- Hamleler ----------
  function pick(side) {
    if (busy || current !== "game") return;
    busy = true;
    const winner = currentPair()[side];
    duel.classList.add("is-picking");
    cards[side].classList.add("is-winner");
    cards[1 - side].classList.add("is-loser");

    setTimeout(() => {
      const newRound = applyPick(winner);
      save();
      if (finished()) {
        busy = false;
        finish();
      } else if (newRound) {
        splash(roundName(roundSize()), () => { renderMatch(); busy = false; });
      } else {
        renderMatch();
        busy = false;
      }
    }, 600);
  }

  function undo() {
    if (busy || !state || state.log.length === 0) return;
    replay(picks().slice(0, -1));
    save();
    show("game");
    renderMatch();
  }

  function startNew() {
    clearSaved();
    state = freshState();
    show("game");
    busy = true;
    splash(roundName(roundSize()), () => { renderMatch(); busy = false; });
  }

  function resume(savedPicks) {
    replay(savedPicks);
    if (finished()) { finish(false); return; }
    show("game");
    renderMatch();
  }

  // ---------- Sonuç ----------
  function champion() {
    return byId[state.log[state.log.length - 1].w];
  }

  function finish(celebrate = true) {
    const champ = champion();
    setPhoto($(".champion-photo"), champ);
    $("#champion-name").textContent = champ.name;
    $("#champion-tag").textContent = champ.tag || "";

    // Şampiyonluk yolu
    const journey = $("#journey");
    journey.innerHTML = "";
    for (const m of state.log.filter((x) => x.w === champ.id)) {
      const rival = byId[m.a === champ.id ? m.b : m.a];
      const li = document.createElement("li");
      li.innerHTML = `<span class="chip"></span><span class="vs-text">rakip</span><strong></strong>`;
      $(".chip", li).textContent = roundName(m.size);
      $("strong", li).textContent = rival.name;
      journey.append(li);
    }

    // Tüm eşleşmeler (tur tur, sondan başa: önce final)
    const bracket = $("#bracket");
    bracket.innerHTML = "";
    const sizes = [...new Set(state.log.map((m) => m.size))];
    for (const size of sizes) {
      const col = document.createElement("div");
      col.className = "bracket-col";
      col.innerHTML = `<h4></h4><div class="bracket-matches"></div>`;
      $("h4", col).textContent = roundName(size);
      for (const m of state.log.filter((x) => x.size === size)) {
        const box = document.createElement("div");
        box.className = "match";
        for (const id of [m.a, m.b]) {
          const row = document.createElement("div");
          row.textContent = byId[id].name;
          if (id === m.w) row.className = "win";
          box.append(row);
        }
        $(".bracket-matches", col).append(box);
      }
      bracket.append(col);
    }

    $("#btn-share").textContent = "Sonucu paylaş";
    show("result");
    if (celebrate) confetti();
  }

  function confetti() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = document.createElement("canvas");
    canvas.className = "confetti";
    document.body.append(canvas);
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const W = innerWidth, H = innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.scale(dpr, dpr);
    const colors = ["#ff3d5a", "#ff9a3c", "#ffcf4d", "#ffffff", "#b78cff"];
    const parts = Array.from({ length: 170 }, () => ({
      x: W / 2 + (Math.random() - 0.5) * W * 0.3,
      y: H * 0.35,
      vx: (Math.random() - 0.5) * 14,
      vy: -Math.random() * 13 - 4,
      s: Math.random() * 7 + 4,
      r: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.3,
      c: colors[(Math.random() * colors.length) | 0],
    }));
    const t0 = performance.now();
    const DURATION = 3200;
    const frame = (t) => {
      const elapsed = t - t0;
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = Math.max(0, 1 - elapsed / DURATION);
      for (const p of parts) {
        p.vy += 0.35; p.vx *= 0.99;
        p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        ctx.restore();
      }
      if (elapsed < DURATION) requestAnimationFrame(frame);
      else canvas.remove();
    };
    requestAnimationFrame(frame);
  }

  async function share() {
    const champ = champion();
    const final = state.log[state.log.length - 1];
    const runnerUp = byId[final.a === champ.id ? final.b : final.a];
    const semis = state.log.filter((m) => m.size === 4).map((m) => byId[m.a === m.w ? m.b : m.a].name);
    // Claude içinde açıldığında sayfa adresi paylaşılabilir değil, o yüzden sadece kendi sitesindeyken ekle
    const url = /claude/.test(location.hostname) ? "" : `\n${location.href}`;
    const text =
      `O mu, Bu mu? · ${N} Türk sanatçı turnuvası\n` +
      `🏆 Şampiyonum: ${champ.name}\n` +
      `🥈 Final: ${runnerUp.name}\n` +
      (semis.length ? `Yarı final: ${semis.join(", ")}` : "") + url;
    const btn = $("#btn-share");
    try {
      if (navigator.share) {
        await navigator.share({ title: "O mu, Bu mu?", text });
        return;
      }
    } catch { /* paylaşım yok ya da iptal edildi: panoya kopyala */ }
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = "Kopyalandı ✓";
    } catch {
      btn.textContent = "Kopyalanamadı";
    }
  }

  // ---------- Giriş ekranı ----------
  function renderHome() {
    $("#home-badge").textContent = `${N} Türk sanatçı`;
    const path = $("#home-path");
    path.innerHTML = "";
    for (let size = N; size >= 2; size /= 2) {
      const li = document.createElement("li");
      li.innerHTML = `<b>${size}</b><small></small>`;
      $("small", li).textContent = roundName(size);
      path.append(li);
    }
    const last = document.createElement("li");
    last.innerHTML = "<b>1</b><small>Şampiyon</small>";
    path.append(last);

    // Yarım kalan oyun varsa devam etme seçeneği
    const saved = loadSaved();
    const resumeBtn = $("#btn-resume");
    if (saved && saved.length > 0 && saved.length < TOTAL) {
      replay(saved);
      resumeBtn.textContent = `Devam et · ${roundName(roundSize())}, ${state.log.length}/${TOTAL}`;
      resumeBtn.hidden = false;
      $("#btn-start").textContent = "Baştan başla";
      $("#btn-start").className = "btn btn-ghost";
    } else {
      resumeBtn.hidden = true;
      $("#btn-start").textContent = "Başla";
      $("#btn-start").className = "btn btn-primary";
    }
  }

  function renderCredits() {
    const list = $("#credits-list");
    for (const a of ARTISTS) {
      const c = IMAGES[a.id];
      if (!c) continue;
      const li = document.createElement("li");
      const link = document.createElement("a");
      link.href = c.page;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = a.name;
      li.append(link, document.createTextNode(` · ${c.author} · ${c.license}`));
      list.append(li);
    }
  }

  // ---------- Olaylar ----------
  $("#btn-start").addEventListener("click", startNew);
  $("#btn-resume").addEventListener("click", () => resume(picks()));
  $("#btn-replay").addEventListener("click", startNew);
  $("#btn-home").addEventListener("click", () => { renderHome(); show("home"); });
  $("#btn-undo").addEventListener("click", undo);
  $("#btn-result-undo").addEventListener("click", undo);
  $("#btn-share").addEventListener("click", share);
  cards.forEach((card, side) => card.addEventListener("click", () => pick(side)));

  document.addEventListener("keydown", (e) => {
    if (current !== "game" || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowLeft" || e.key === "1") { e.preventDefault(); pick(0); }
    else if (e.key === "ArrowRight" || e.key === "2") { e.preventDefault(); pick(1); }
    else if (e.key === "Backspace" || e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
  });

  // ---------- Başlat ----------
  // Sayfa yeni sürümle yeniden yüklenirse (Claude yayını) oyun kaldığı yerden sürsün
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => (state && current !== "home" ? { picks: picks(), screen: current } : {}));

  function boot(data) {
    renderCredits();
    renderHome();
    if (data && Array.isArray(data.picks)) {
      replay(data.picks);
      if (finished()) finish(false);
      else { show("game"); renderMatch(); }
    }
  }
  if (hot?.ready) hot.ready(boot);
  else boot(hot?.data ?? {});
}
