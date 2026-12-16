# Kontrol raporundaki sorunlu öğeleri listeden çıkarır ve listeyi 2'nin kuvvetine (en çok 128) kırpar.
#   node tools/check-images.mjs <id> > rapor.txt ;  python tools/fit.py <id> rapor.txt [hedef]
import re, sys, subprocess
cid, report = sys.argv[1], open(sys.argv[2], encoding="utf-8").read()
target = int(sys.argv[3]) if len(sys.argv) > 3 else 128
bad = set(re.findall(r"^  - (.+?): ", report, re.M))
path = f"tools/lists/{cid}.txt"
head, body = open(path, encoding="utf-8").read().split("\n---\n", 1)
rows = [l for l in body.strip().splitlines() if l.strip()]
kept = [l for l in rows if l.split("|")[0].strip() not in bad]
print(f"{cid}: {len(rows)} satır, {len(rows) - len(kept)} sorunlu çıkarıldı, kalan {len(kept)}")
if len(kept) < target:
    print(f"  !! {target - len(kept)} öğe eksik")
else:
    kept = kept[:target]
open(path, "w", encoding="utf-8").write(head + "\n---\n" + "\n".join(kept) + "\n")
subprocess.run([sys.executable, "tools/new-category.py", path], check=True)
