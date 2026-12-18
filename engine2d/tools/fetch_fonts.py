"""Pobiera czcionki i licencje z repozytorium google/fonts do assets/fonts/<id>/.
Uzycie: python -I tools/fetch_fonts.py   (pobrane pliki to tylko dane)."""
import os, re, sys, urllib.request, urllib.parse, urllib.error

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from fontlist import FONTS

BASE = "https://raw.githubusercontent.com/google/fonts/main/"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "fonts")

def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "font-fetch"}), timeout=60) as r:
        return r.read()

for fid, title, category, family in FONTS:
    d = os.path.join(OUT, fid)
    if os.path.isfile(os.path.join(d, "font.ttf")):
        continue
    for lic, licfile in (("ofl", "OFL.txt"), ("apache", "LICENSE.txt"), ("ufl", None)):
        if licfile is None:
            print("BRAK", fid)
            break
        root = BASE + lic + "/" + family + "/"
        try:
            meta = get(root + "METADATA.pb").decode("utf-8")
        except urllib.error.HTTPError:
            continue
        # pierwszy plik w stylu normalnym o wadze najblizszej 400
        entries = re.findall(r'fonts\s*\{(.*?)\n\}', meta, re.S)
        best = None
        for e in entries:
            style = re.search(r'style:\s*"(\w+)"', e).group(1)
            weight = int(re.search(r'weight:\s*(\d+)', e).group(1))
            name = re.search(r'filename:\s*"([^"]+)"', e).group(1)
            key = (style != "normal", abs(weight - 400))
            if best is None or key < best[0]:
                best = (key, name)
        data = get(root + urllib.parse.quote(best[1]))
        text = get(root + licfile)
        os.makedirs(d, exist_ok=True)
        for fname, blob in ((licfile, text), ("SOURCE.txt", (root + best[1] + "\n").encode()), ("font.ttf", data)):
            with open(os.path.join(d, fname), "wb") as f:
                f.write(blob)
        print(fid, best[1], len(data))
        break
