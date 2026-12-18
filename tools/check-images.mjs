// Kategori listelerini Vikipedi'ye karşı kontrol eder, özgür lisanslı fotoğrafları bulur ve indirir.
//
//   node tools/check-images.mjs yemekler                 -> sadece rapor
//   node tools/check-images.mjs yemekler --write         -> rapor + img/yemekler/ indir + js/images.js güncelle
//   node tools/check-images.mjs --write                  -> bütün kategoriler
//   ... --force                                          -> var olan fotoğrafları yeniden indir
//
// Fotoğraf seçimi: öğedeki photo alanı > Vikipedi sayfa fotoğrafı > Wikidata (P18) fotoğrafı.
// noPhoto: true olan öğede fotoğraf kullanılmaz; oyunda baş harfler görünür.
// wiki alanı "en:Title" şeklindeyse İngilizce Vikipedi'ye bakılır, yoksa Türkçe.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = fileURLToPath(new URL("..", import.meta.url));
const ctx = { window: {} };
for (const f of readdirSync(root + "js/data").filter((f) => f.endsWith(".js")).sort()) {
  vm.runInNewContext(readFileSync(root + "js/data/" + f, "utf8"), ctx);
}
const CATEGORIES = ctx.window.CATEGORIES;
const args = process.argv.slice(2);
const WRITE = args.includes("--write");
const FORCE = args.includes("--force");
const wanted = args.filter((a) => !a.startsWith("--"));
const selected = CATEGORIES.filter((c) => !wanted.length || wanted.includes(c.id));
if (!selected.length) { console.error("Kategori bulunamadı: " + wanted.join(", ")); process.exit(1); }

const UA = { "User-Agent": "omubumu-artist-check/1.0 (hobby project; local tool)" };
const SUSPICIOUS = /imza|signature|logo|\.svg|album|albüm|kapak|cover|poster|afiş|grave|mezar|statue|heykel|wax|map|harita|flag|bayrak/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJSON(url) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(url, { headers: UA });
    const text = await res.text();
    try { return JSON.parse(text); } catch { /* hız sınırı: bekle ve tekrar dene */ }
    await sleep(3000 * (attempt + 1));
  }
  throw new Error("API yanıt vermiyor: " + url.slice(0, 80));
}
const api = (host, params) => getJSON(`https://${host}/w/api.php?` + new URLSearchParams({ format: "json", ...params }));
const chunks = (list, size = 50) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
const strip = (s) => (s || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
const wikiOf = (it) => {
  const m = /^(en|tr):(.*)$/.exec(it.wiki || "");
  return m ? { host: `${m[1]}.wikipedia.org`, title: m[2] } : { host: "tr.wikipedia.org", title: it.wiki };
};

// Daha önce üretilmiş images.js'i oku (diğer kategoriler korunsun)
const imagesPath = root + "js/images.js";
const prev = { window: {} };
if (existsSync(imagesPath)) vm.runInNewContext(readFileSync(imagesPath, "utf8"), prev);
const IMAGES = prev.window.IMAGES || {};

for (const cat of selected) {
  const items = cat.items.filter((it) => it.wiki || it.photo); // wiki/foto yoksa yazılı kart kalır
  console.log(`\n=== ${cat.title} (${cat.id}) — ${items.length} öğe ===`);

  // 1) Vikipedi sayfaları (dile göre grupla)
  const pages = new Map();
  const byHost = {};
  for (const it of items) {
    const w = wikiOf(it);
    (byHost[w.host] ||= []).push(w.title);
  }
  for (const [host, titles] of Object.entries(byHost)) {
    for (const chunk of chunks([...new Set(titles)])) {
      const q = (await api(host, {
        action: "query", redirects: "1", prop: "pageimages|description|pageprops",
        piprop: "name", ppprop: "disambiguation|wikibase_item", titles: chunk.join("|"),
      })).query || {};
      const norm = Object.fromEntries((q.normalized || []).map((x) => [x.from, x.to]));
      const redir = Object.fromEntries((q.redirects || []).map((x) => [x.from, x.to]));
      const byTitle = Object.fromEntries(Object.values(q.pages || {}).map((p) => [p.title, p]));
      for (const t of chunk) {
        let key = norm[t] || t;
        key = redir[key] || key;
        pages.set(host + "|" + t, byTitle[key] || { missing: true, title: key });
      }
      await sleep(800);
    }
  }

  // 2) Wikidata fotoğrafları (P18)
  const qids = [...new Set([...pages.values()].map((p) => p.pageprops?.wikibase_item).filter(Boolean))];
  const p18 = {};
  for (const chunk of chunks(qids)) {
    const r = await api("www.wikidata.org", { action: "wbgetentities", ids: chunk.join("|"), props: "claims" });
    for (const [id, ent] of Object.entries(r.entities || {})) {
      const files = (ent.claims?.P18 || []).map((c) => c.mainsnak?.datavalue?.value).filter(Boolean);
      p18[id] = files.find((f) => !SUSPICIOUS.test(f)) || files[0];
    }
    await sleep(800);
  }

  // 3) Dosya seçimi
  const choice = {};
  for (const it of items) {
    const w = wikiOf(it);
    const p = pages.get(w.host + "|" + w.title);
    const flags = [];
    if ("missing" in p) flags.push("SAYFA YOK");
    if (p.pageprops && "disambiguation" in p.pageprops) flags.push("ANLAM AYRIMI");
    const candidates = [
      it.photo && { file: it.photo, from: "elle" },
      p.pageimage && { file: p.pageimage, from: "vikipedi" },
      p18[p.pageprops?.wikibase_item] && { file: p18[p.pageprops.wikibase_item], from: "wikidata" },
    ].filter(Boolean);
    const pick = it.noPhoto ? null : candidates.find((c) => c.from === "elle") || candidates.find((c) => !SUSPICIOUS.test(c.file));
    if (pick) choice[it.id] = { ...pick, file: pick.file.replace(/^(File|Dosya):/, "").replace(/_/g, " ") };
    else if (!it.noPhoto) flags.push(candidates.length ? "SADECE ŞÜPHELİ FOTO" : "FOTO YOK");
    it._page = p;
    it._flags = flags;
  }

  // 4) Dosya bilgileri
  const info = {};
  for (const chunk of chunks([...new Set(Object.values(choice).map((c) => c.file))])) {
    const q = (await api("commons.wikimedia.org", {
      action: "query", prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: "480",
      iiextmetadatafilter: "Artist|LicenseShortName", titles: chunk.map((f) => "File:" + f).join("|"),
    })).query || {};
    const norm = Object.fromEntries((q.normalized || []).map((x) => [x.from, x.to]));
    const byTitle = Object.fromEntries(Object.values(q.pages || {}).map((p) => [p.title, p]));
    for (const f of chunk) {
      const ii = byTitle[norm["File:" + f] || "File:" + f]?.imageinfo?.[0];
      if (!ii) continue;
      info[f] = {
        url: ii.thumburl || ii.url,
        page: ii.descriptionurl,
        author: strip(ii.extmetadata?.Artist?.value).slice(0, 80) || "Bilinmiyor",
        license: strip(ii.extmetadata?.LicenseShortName?.value) || "?",
      };
    }
    await sleep(800);
  }

  // Rapor
  items.forEach((it, i) => {
    const c = choice[it.id];
    if (c && !info[c.file]) it._flags.push("DOSYA BULUNAMADI");
    const line = `${String(i + 1).padStart(3)}. ${it.name.padEnd(24)} ${String(it._page.title).padEnd(28)} | ${(it._page.description || "-").slice(0, 34).padEnd(34)} | ${c ? `[${c.from}] ${c.file.slice(0, 40)}` : "-"}`;
    console.log((it._flags.length ? "!! " : "   ") + line + (it._flags.length ? `  << ${it._flags.join(", ")}` : ""));
  });
  const ids = items.map((it) => it.id);
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  const bad = items.filter((it) => it._flags.length);
  const pow2 = (items.length & (items.length - 1)) === 0;
  console.log(`Toplam: ${items.length} öğe${pow2 ? "" : " (2'NİN KUVVETİ DEĞİL)"}, ${Object.keys(choice).length} fotoğraf, ${bad.length} sorun${dupes.length ? `, TEKRAR EDEN id: ${dupes.join(", ")}` : ""}`);
  bad.forEach((it) => console.log(`  - ${it.name}: ${it._flags.join(", ")}`));

  // 5) İndir
  if (WRITE) {
    mkdirSync(`${root}img/${cat.id}`, { recursive: true });
    const images = {};
    for (const it of items) {
      const c = choice[it.id];
      const meta = c && info[c.file];
      if (!meta) continue;
      const ext = (meta.url.split("?")[0].match(/\.(jpe?g|png|webp|gif)$/i)?.[1] || "jpg").toLowerCase().replace("jpeg", "jpg");
      const rel = `img/${cat.id}/${it.id}.${ext}`;
      if (FORCE || !existsSync(root + rel)) {
        let ok = false;
        for (let attempt = 0; attempt < 4 && !ok; attempt++) {
          const res = await fetch(meta.url, { headers: UA });
          if (res.ok) { writeFileSync(root + rel, Buffer.from(await res.arrayBuffer())); ok = true; }
          else await sleep(4000 * (attempt + 1));
        }
        if (!ok) { console.log(`  ! indirilemedi: ${it.name}`); continue; }
        await sleep(400);
      }
      images[it.id] = { src: rel, page: meta.page, author: meta.author, license: meta.license };
    }
    IMAGES[cat.id] = images;
    console.log(`${cat.id}: ${Object.keys(images).length} fotoğraf hazır.`);
  }
}

if (WRITE) {
  writeFileSync(
    imagesPath,
    "// Bu dosya tools/check-images.mjs --write ile üretilir, elle düzenlemeyin.\n" +
    `window.IMAGES = ${JSON.stringify(IMAGES, null, 1)};\n`,
  );
  console.log("\njs/images.js yazıldı.");
}
