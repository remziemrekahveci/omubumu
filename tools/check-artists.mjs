// Sanatçı listesini Türkçe Vikipedi'ye karşı kontrol eder, özgür lisanslı fotoğrafları bulur.
//
//   node tools/check-artists.mjs            -> sadece rapor
//   node tools/check-artists.mjs --write    -> rapor + fotoğrafları img/ klasörüne indirir + js/images.js yazar
//   node tools/check-artists.mjs --write --force   -> var olan fotoğrafları da yeniden indirir
//
// Fotoğraf seçimi: artists.js'teki photo alanı > Vikipedi sayfa fotoğrafı > Wikidata (P18) fotoğrafı.
// noPhoto: true olan sanatçıda fotoğraf kullanılmaz (özgür lisanslı uygun fotoğraf yoksa); oyunda baş harfleri görünür.
// Sadece özgür lisanslı (Wikimedia Commons) dosyalar kullanılır.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = fileURLToPath(new URL("..", import.meta.url));
const ctx = { window: {} };
vm.runInNewContext(readFileSync(root + "js/artists.js", "utf8"), ctx);
const ARTISTS = ctx.window.ARTISTS;
const WRITE = process.argv.includes("--write");
const FORCE = process.argv.includes("--force");

const UA = { "User-Agent": "omubumu-artist-check/1.0 (hobby project; local tool)" };
const SUSPICIOUS = /imza|signature|logo|\.svg|album|albüm|kapak|cover|poster|afiş|grave|mezar|statue|heykel|wax|evi\b|house/i;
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
const api = (host, params) =>
  getJSON(`https://${host}/w/api.php?` + new URLSearchParams({ format: "json", ...params }));

function chunks(list, size = 50) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// 1) Vikipedi sayfaları
const pages = {};
for (const chunk of chunks(ARTISTS.map((a) => a.wiki))) {
  const q = (await api("tr.wikipedia.org", {
    action: "query", redirects: "1", prop: "pageimages|description|pageprops",
    piprop: "name", ppprop: "disambiguation|wikibase_item", titles: chunk.join("|"),
  })).query || {};
  const norm = Object.fromEntries((q.normalized || []).map((x) => [x.from, x.to]));
  const redir = Object.fromEntries((q.redirects || []).map((x) => [x.from, x.to]));
  const byTitle = Object.fromEntries(Object.values(q.pages || {}).map((p) => [p.title, p]));
  for (const t of chunk) {
    let key = norm[t] || t;
    key = redir[key] || key;
    pages[t] = byTitle[key] || { missing: true, title: key };
  }
  await sleep(800);
}

// 2) Wikidata fotoğrafları (P18)
const qids = [...new Set(Object.values(pages).map((p) => p.pageprops?.wikibase_item).filter(Boolean))];
const p18 = {};
for (const chunk of chunks(qids)) {
  const r = await api("www.wikidata.org", { action: "wbgetentities", ids: chunk.join("|"), props: "claims" });
  for (const [id, ent] of Object.entries(r.entities || {})) {
    const files = (ent.claims?.P18 || []).map((c) => c.mainsnak?.datavalue?.value).filter(Boolean);
    p18[id] = files.find((f) => !SUSPICIOUS.test(f)) || files[0];
  }
  await sleep(800);
}

// 3) Her sanatçı için dosya seç
const choice = {};
const problems = [];
for (const a of ARTISTS) {
  const p = pages[a.wiki];
  const flags = [];
  if ("missing" in p) flags.push("SAYFA YOK");
  if (p.pageprops && "disambiguation" in p.pageprops) flags.push("ANLAM AYRIMI");
  const candidates = [
    a.photo && { file: a.photo, from: "elle" },
    p.pageimage && { file: p.pageimage, from: "vikipedi" },
    p18[p.pageprops?.wikibase_item] && { file: p18[p.pageprops.wikibase_item], from: "wikidata" },
  ].filter(Boolean);
  const pick = a.noPhoto ? null : candidates.find((c) => c.from === "elle") || candidates.find((c) => !SUSPICIOUS.test(c.file));
  if (a.noPhoto) { /* bilerek fotoğrafsız */ }
  else if (pick) choice[a.id] = { ...pick, file: pick.file.replace(/^(File|Dosya):/, "").replace(/_/g, " ") };
  else flags.push(candidates.length ? "SADECE ŞÜPHELİ FOTO" : "FOTO YOK");
  a._page = p;
  a._flags = flags;
  if (flags.length) problems.push(`${a.name}: ${flags.join(", ")}`);
}

// 4) Dosya bilgileri: küçük boy adres, yazar, lisans
const info = {};
for (const chunk of chunks([...new Set(Object.values(choice).map((c) => c.file))])) {
  const q = (await api("commons.wikimedia.org", {
    action: "query", prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: "480",
    iiextmetadatafilter: "Artist|LicenseShortName", titles: chunk.map((f) => "File:" + f).join("|"),
  })).query || {};
  const norm = Object.fromEntries((q.normalized || []).map((x) => [x.from, x.to]));
  const byTitle = Object.fromEntries(Object.values(q.pages || {}).map((p) => [p.title, p]));
  for (const f of chunk) {
    const p = byTitle[norm["File:" + f] || "File:" + f];
    const ii = p?.imageinfo?.[0];
    if (!ii) continue;
    const strip = (s) => (s || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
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
ARTISTS.forEach((a, i) => {
  const c = choice[a.id];
  if (c && !info[c.file]) a._flags.push("DOSYA BULUNAMADI");
  const line = `${String(i + 1).padStart(3)}. ${a.name.padEnd(20)} ${String(a._page.title).padEnd(26)} | ${(a._page.description || "-").slice(0, 38).padEnd(38)} | ${c ? `[${c.from}] ${c.file.slice(0, 45)}` : "-"}`;
  console.log((a._flags.length ? "!! " : "   ") + line + (a._flags.length ? `  << ${a._flags.join(", ")}` : ""));
});
const ids = ARTISTS.map((a) => a.id);
const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
const bad = ARTISTS.filter((a) => a._flags.length);
console.log(`\nToplam: ${ARTISTS.length} sanatçı, ${Object.keys(choice).length} fotoğraf, ${bad.length} sorun${dupes.length ? `, TEKRAR EDEN id: ${dupes.join(", ")}` : ""}`);
bad.forEach((a) => console.log(`  - ${a.name}: ${a._flags.join(", ")}`));

// 5) İndir ve images.js yaz
if (WRITE) {
  mkdirSync(root + "img", { recursive: true });
  const images = {};
  for (const a of ARTISTS) {
    const c = choice[a.id];
    const meta = c && info[c.file];
    if (!meta) continue;
    const ext = (meta.url.split("?")[0].match(/\.(jpe?g|png|webp|gif)$/i)?.[1] || "jpg").toLowerCase().replace("jpeg", "jpg");
    const rel = `img/${a.id}.${ext}`;
    if (FORCE || !existsSync(root + rel)) {
      let ok = false;
      for (let attempt = 0; attempt < 5 && !ok; attempt++) {
        const res = await fetch(meta.url, { headers: UA });
        if (res.ok) {
          writeFileSync(root + rel, Buffer.from(await res.arrayBuffer()));
          ok = true;
        } else {
          await sleep(4000 * (attempt + 1));
        }
      }
      if (!ok) { console.log(`  ! indirilemedi: ${a.name}`); continue; }
      await sleep(400);
    }
    images[a.id] = { src: rel, file: c.file, page: meta.page, author: meta.author, license: meta.license };
  }
  writeFileSync(
    root + "js/images.js",
    "// Bu dosya tools/check-artists.mjs --write ile üretilir, elle düzenlemeyin.\n" +
    "// Bir fotoğrafı değiştirmek için artists.js'te o sanatçıya photo: \"Commons dosya adı\" ekleyin.\n" +
    `window.ARTIST_IMAGES = ${JSON.stringify(images, null, 2)};\n`,
  );
  console.log(`\njs/images.js yazıldı (${Object.keys(images).length} fotoğraf).`);
}
