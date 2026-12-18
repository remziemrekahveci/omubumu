# Basit metin dosyasından kategori dosyası üretir:  python tools/new-category.py liste.txt
#
# Satır: Ad | etiket | Vikipedi sayfası | Commons fotoğrafı (son ikisi isteğe bağlı)
# Dosya biçimi: önce "anahtar: değer" satırları (id, title, noun, question, intro, cover, poster, icon, lang),
# sonra "---", sonra her satıra bir öğe:  Ad | etiket | Vikipedi sayfası (isteğe bağlı)
# lang: en  -> Vikipedi sayfası İngilizce aranır (yoksa Türkçe). Sıra = kolaydan zora.
import json, re, sys, unicodedata

def slug(s):
    s = s.replace("İ", "i").replace("I", "ı").lower()
    for a, b in zip("ışğüöçâîû", "isguocaiu"):
        s = s.replace(a, b)
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")

text = open(sys.argv[1], encoding="utf-8").read()
head, body = text.split("\n---\n", 1)
meta = dict(re.match(r"\s*(\w+)\s*:\s*(.*)", l).groups() for l in head.strip().splitlines())
lang = meta.pop("lang", "tr")
items, seen = [], set()
for line in body.strip().splitlines():
    if not line.strip() or line.startswith("#"):
        continue
    parts = [p.strip() for p in line.split("|")]
    name, tag = parts[0], parts[1] if len(parts) > 1 else ""
    it = {"id": slug(name), "name": name, "tag": tag}
    if it["id"] in seen:
        sys.exit("Tekrar eden öğe: " + name)
    seen.add(it["id"])
    # Afiş (dizi/film) kategorilerinde 3. sütun isteğe bağlı: fotoğrafı kullanılacak sayfa (örn. başrol oyuncusu)
    if meta.get("poster") != "true" or (len(parts) > 2 and parts[2]):
        wiki = parts[2] if len(parts) > 2 and parts[2] else name
        it["wiki"] = wiki if re.match(r"^(en|tr):", wiki) or lang == "tr" else "en:" + wiki
        if len(parts) > 3 and parts[3] == "-":
            it["noPhoto"] = True  # uygun fotoğraf yok: baş harfler görünür
        elif len(parts) > 3 and parts[3]:
            it["photo"] = parts[3]  # Commons dosya adı (sayfadaki fotoğraf uygun değilse)
    items.append(it)

cat = {k: meta[k] for k in ("id", "title", "noun", "question", "intro") if k in meta}
if "cover" in meta: cat["cover"] = slug(meta["cover"])
if meta.get("poster") == "true": cat["poster"] = True
if "icon" in meta: cat["icon"] = meta["icon"]
lines = [f"    {json.dumps(it, ensure_ascii=False)}," for it in items]
out = (f"// Kategori: {cat['title']} (tools/new-category.py ile üretildi)\n"
       "// Sıra = kolaydan zora. Alanlar için js/data/sanatcilar.js başındaki açıklamaya bakın.\n"
       "window.CATEGORIES = window.CATEGORIES || [];\n"
       "window.CATEGORIES.push({\n"
       + "".join(f"  {k}: {json.dumps(v, ensure_ascii=False)},\n" for k, v in cat.items())
       + "  items: [\n" + "\n".join(lines) + "\n  ],\n});\n")
open(f"js/data/{cat['id']}.js", "w", encoding="utf-8").write(out)
print(f"js/data/{cat['id']}.js: {len(items)} öğe")
