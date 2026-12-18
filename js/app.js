{
  const CATS = (window.CATEGORIES || []).filter((c) => {
    const n = c.items.length;
    const ok = n >= 2 && (n & (n - 1)) === 0;
    if (!ok) console.error(`${c.id}: öğe sayısı 2'nin kuvveti olmalı (şu an ${n}).`);
    return ok;
  });
  const CAT_BY_ID = Object.fromEntries(CATS.map((c) => [c.id, c]));
  const IMAGES = window.IMAGES || {};
  const ROUND_NAMES = {
    128: "Son 128", 64: "Son 64", 32: "Son 32", 16: "Son 16",
    8: "Çeyrek Final", 4: "Yarı Final", 2: "Final",
  };
  const roundName = (size) => ROUND_NAMES[size] || `Son ${size}`;

  const $ = (sel, root = document) => root.querySelector(sel);
  const screens = {
    picker: $("#screen-picker"), home: $("#screen-home"),
    game: $("#screen-game"), result: $("#screen-result"),
  };
  const cards = [...document.querySelectorAll("#duel .card")];
  const duel = $("#duel");
  let current = "picker";

  function show(name) {
    current = name;
    for (const [key, el] of Object.entries(screens)) el.classList.toggle("is-active", key === name);
    window.scrollTo(0, 0);
  }

  // ---------- Aktif kategori ----------
  let cat = null;      // seçili kategori
  let ITEMS = [];      // kategorinin öğeleri (sıra = kolaydan zora)
  let N = 0;
  let TOTAL = 0;
  let byId = {};

  function useCategory(id) {
    cat = CAT_BY_ID[id];
    ITEMS = cat.items;
    N = ITEMS.length;
    TOTAL = N - 1;
    byId = Object.fromEntries(ITEMS.map((a) => [a.id, a]));
    state = null;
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
  let state = null;
  let busy = false;

  const freshState = () => ({ round: seedOrder(N).map((s) => ITEMS[s - 1].id), next: [], i: 0, log: [] });
  const roundSize = () => state.round.length;
  const currentPair = () => [state.round[state.i * 2], state.round[state.i * 2 + 1]];
  const finished = () => state.log.length === TOTAL;
  const picks = () => state.log.map((m) => m.w);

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

  function replay(list) {
    state = freshState();
    for (const w of list) {
      if (finished() || !currentPair().includes(w)) break; // bozuk kayıt: geçerli kısmı al
      applyPick(w);
    }
  }

  // ---------- Kayıt (kategori başına) ----------
  const saveKey = (id) => `omubumu:v2:${id}`;
  const sigOf = (c) => c.items.map((a) => a.id).join(",");

  function save() {
    try { localStorage.setItem(saveKey(cat.id), JSON.stringify({ sig: sigOf(cat), picks: picks() })); } catch { /* depolama kapalı */ }
  }
  function loadSaved(c) {
    try {
      const d = JSON.parse(localStorage.getItem(saveKey(c.id)) || "null");
      if (d && d.sig === sigOf(c) && Array.isArray(d.picks)) return d.picks;
    } catch { /* yok say */ }
    return null;
  }
  function clearSaved() {
    try { localStorage.removeItem(saveKey(cat.id)); } catch { /* yok say */ }
  }
  // İlk sürümün kaydını sanatçılar kategorisine taşı
  try {
    const old = localStorage.getItem("omubumu:v1");
    if (old && !localStorage.getItem(saveKey("sanatcilar"))) localStorage.setItem(saveKey("sanatcilar"), old);
    localStorage.removeItem("omubumu:v1");
  } catch { /* yok say */ }

  // Yarım kalmış oyunun özeti ("Son 32, 45/127") ya da null
  function savedSummary(c) {
    const list = loadSaved(c);
    const total = c.items.length - 1;
    if (!list || list.length === 0 || list.length >= total) return null;
    const keep = { cat, ITEMS, N, TOTAL, byId, state };
    useCategory(c.id);
    replay(list);
    const text = `${roundName(roundSize())}, ${state.log.length}/${TOTAL}`;
    ({ cat, ITEMS, N, TOTAL, byId, state } = keep);
    return text;
  }

  // ---------- Fotoğraflar ----------
  const initials = (name) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toLocaleUpperCase("tr");
  function hue(id) {
    let h = 0;
    for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
    return h;
  }
  const photoUrl = (catId, item) => IMAGES[catId]?.[item.id]?.src;

  // Afiş kategorilerinde (dizi/film) fotoğraf yerine adın yazdığı renkli bir kart çıkar
  function setPhoto(box, item, catId = cat.id) {
    const img = $("img", box);
    const url = photoUrl(catId, item);
    const poster = !!CAT_BY_ID[catId]?.poster && !url; // fotoğrafı olmayan dizi/film: yazılı kart
    box.classList.toggle("is-poster", poster);
    box.style.setProperty("--h", hue(item.id));
    $(".initials", box).textContent = poster ? item.name : initials(item.name);
    img.style.objectPosition = item.pos || "";
    box.classList.remove("has-img");
    img.onload = () => box.classList.add("has-img");
    img.onerror = () => box.classList.remove("has-img");
    if (url) {
      img.alt = item.name;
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
        const url = id && photoUrl(cat.id, byId[id]);
        if (url) new Image().src = url;
      }
    }
  }

  // ---------- Kategori seçimi ----------
  function renderPicker() {
    const grid = $("#cat-grid");
    grid.innerHTML = "";
    for (const c of CATS) {
      const btn = document.createElement("a");
      btn.className = "cat-card";
      btn.href = `#${c.id}`;
      btn.innerHTML = `
        <div class="photo"><img alt=""><span class="initials"></span></div>
        <div class="cat-info">
          <span class="cat-title"></span>
          <span class="cat-meta"></span>
        </div>`;
      const cover = c.items.find((it) => it.id === c.cover) || c.items[0];
      setPhoto($(".photo", btn), cover, c.id);
      if (c.poster && !photoUrl(c.id, cover)) {
        $(".photo", btn).classList.replace("is-poster", "is-icon");
        $(".initials", btn).textContent = c.icon || "🎬";
      }
      $(".cat-title", btn).textContent = c.title;
      const resume = savedSummary(c);
      $(".cat-meta", btn).textContent = resume ? `Devam et · ${resume}` : `${c.items.length} ${c.noun}`;
      if (resume) btn.classList.add("has-save");
      grid.append(btn);
    }
  }

  // ---------- Kategori giriş ekranı ----------
  function renderHome() {
    $("#home-badge").textContent = `${N} ${cat.noun}`;
    $("#home-title").textContent = cat.title;
    $("#home-lead").textContent = `${cat.intro} Turlar ilerledikçe seçimler zorlaşır.`;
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

    const resume = savedSummary(cat);
    const resumeBtn = $("#btn-resume");
    const startBtn = $("#btn-start");
    resumeBtn.hidden = !resume;
    resumeBtn.textContent = resume ? `Devam et · ${resume}` : "";
    startBtn.textContent = resume ? "Baştan başla" : "Başla";
    startBtn.className = resume ? "btn btn-ghost" : "btn btn-primary";
  }

  // ---------- Çizim ----------
  function renderMatch() {
    const size = roundSize();
    $("#game-cat").textContent = cat.title;
    $("#round-name").textContent = roundName(size);
    $("#match-count").textContent = `Eşleşme ${state.i + 1} / ${size / 2} · Toplam ${state.log.length + 1} / ${TOTAL}`;
    $("#question").textContent = cat.question;
    $("#progress-bar").style.width = `${(state.log.length / TOTAL) * 100}%`;
    $("#btn-undo").disabled = state.log.length === 0;
    duel.classList.remove("is-picking");
    currentPair().forEach((id, side) => {
      const card = cards[side];
      const item = byId[id];
      setPhoto($(".photo", card), item);
      $(".card-name", card).textContent = item.name;
      $(".card-tag", card).textContent = item.tag || "";
      card.setAttribute("aria-label", item.name);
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

  function resume() {
    replay(loadSaved(cat) || []);
    if (finished()) { finish(false); return; }
    show("game");
    renderMatch();
  }

  // ---------- Sonuç ----------
  const champion = () => byId[state.log[state.log.length - 1].w];

  function finish(celebrate = true) {
    const champ = champion();
    $("#result-cat").textContent = `🏆 ${cat.title} · Şampiyonun`;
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

    // Tüm eşleşmeler
    const bracket = $("#bracket");
    bracket.innerHTML = "";
    for (const size of [...new Set(state.log.map((m) => m.size))]) {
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
      x: W / 2 + (Math.random() - 0.5) * W * 0.3, y: H * 0.35,
      vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 13 - 4,
      s: Math.random() * 7 + 4, r: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 0.3,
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
    // Claude içinde açıldığında sayfa adresi paylaşılabilir değil
    const url = /claude/.test(location.hostname) ? "" : `\n${location.origin}${location.pathname}#${cat.id}`;
    const text =
      `O mu, Bu mu? · ${cat.title}\n` +
      `🏆 Şampiyonum: ${champ.name}\n` +
      `🥈 Final: ${runnerUp.name}\n` +
      (semis.length ? `Yarı final: ${semis.join(", ")}` : "") + url;
    const btn = $("#btn-share");
    try {
      if (navigator.share) { await navigator.share({ title: "O mu, Bu mu?", text }); return; }
    } catch { /* paylaşım yok ya da iptal: panoya kopyala */ }
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = "Kopyalandı ✓";
    } catch {
      btn.textContent = "Kopyalanamadı";
    }
  }

  function renderCredits() {
    const box = $("#credits-list");
    box.innerHTML = "";
    for (const c of CATS) {
      const h = document.createElement("h4");
      h.textContent = c.title;
      const ul = document.createElement("ul");
      for (const it of c.items) {
        const meta = IMAGES[c.id]?.[it.id];
        if (!meta) continue;
        const li = document.createElement("li");
        const link = document.createElement("a");
        link.href = meta.page;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = it.name;
        li.append(link, document.createTextNode(` · ${meta.author} · ${meta.license}`));
        ul.append(li);
      }
      box.append(h, ul);
    }
  }

  // ---------- Yönlendirme ----------
  // Adres: #kategori-id -> o kategorinin giriş ekranı; boş -> kategori seçimi
  function route() {
    const id = decodeURIComponent(location.hash.slice(1));
    if (CAT_BY_ID[id]) {
      if (!cat || cat.id !== id || current === "picker") {
        useCategory(id);
        renderHome();
        show("home");
      }
    } else {
      cat = null;
      state = null;
      renderPicker();
      show("picker");
    }
  }
  const goPicker = () => {
    if (location.hash) location.hash = "";
    else route();
  };

  // ---------- Olaylar ----------
  window.addEventListener("hashchange", route);
  $("#btn-start").addEventListener("click", startNew);
  $("#btn-resume").addEventListener("click", resume);
  $("#btn-replay").addEventListener("click", startNew);
  $("#btn-cats").addEventListener("click", goPicker);
  $("#btn-home-cats").addEventListener("click", goPicker);
  $("#btn-undo").addEventListener("click", undo);
  $("#btn-result-undo").addEventListener("click", undo);
  $("#btn-share").addEventListener("click", share);
  cards.forEach((card, side) => card.addEventListener("click", () => pick(side)));

  document.addEventListener("keydown", (e) => {
    if (current !== "game" || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "1") { e.preventDefault(); pick(0); }
    else if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "2") { e.preventDefault(); pick(1); }
    else if (e.key === "Backspace" || e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
  });

  // ---------- Başlat ----------
  // Sayfa yeni sürümle yeniden yüklenirse (Claude yayını) oyun kaldığı yerden sürsün
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => (state && cat && current !== "picker" && current !== "home" ? { cat: cat.id, picks: picks() } : {}));

  function boot(data) {
    renderCredits();
    if (data && CAT_BY_ID[data.cat] && Array.isArray(data.picks)) {
      useCategory(data.cat);
      replay(data.picks);
      if (finished()) finish(false);
      else { show("game"); renderMatch(); }
      return;
    }
    route();
  }
  if (hot?.ready) hot.ready(boot);
  else boot(hot?.data ?? {});
}
