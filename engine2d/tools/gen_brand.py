"""Generuje src/editor/brand_data.cpp: logo Predatora (ikona "P" i napis) w kilku rozmiarach, jako tablice PNG.
Źródło: client/public/icon-512.png i client/public/logo.png w repozytorium Predatora.
Uruchom z katalogu głównego repozytorium: python engine2d/tools/gen_brand.py (wymaga Pillow)."""
import io
import pathlib
from PIL import Image

root = pathlib.Path(__file__).resolve().parents[2]
icon = Image.open(root / "client/public/icon-512.png").convert("RGBA")
word = Image.open(root / "client/public/logo.png").convert("RGBA")
# ikona ma duże przezroczyste pole: przycinamy do zawartości
icon = icon.crop(icon.getbbox())
side = max(icon.size)
square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
square.paste(icon, ((side - icon.width) // 2, (side - icon.height) // 2))
icon = square
word = word.crop(word.getbbox())

def png(im):
    b = io.BytesIO()
    im.save(b, "PNG", optimize=True)
    return b.getvalue()

icon_sizes = [20, 24, 28, 32, 36, 40, 44, 48, 56, 64, 72, 84, 96, 128]
word_heights = [24, 36, 52, 72]
out = ['// WYGENEROWANE przez engine2d/tools/gen_brand.py - nie edytuj ręcznie.', '#include "brand.h"', '', 'namespace wn::editor', '{']
def emit(name, items):
    out.append(f'    namespace {{')
    for key, data in items:
        out.append(f'        const unsigned char {name}{key}[] = {{{",".join(str(x) for x in data)}}};')
    out.append('    }')
emit("icon", [(s, png(icon.resize((s, s), Image.LANCZOS))) for s in icon_sizes])
words = []
for h in word_heights:
    w = round(word.width * h / word.height)
    words.append((h, png(word.resize((w, h), Image.LANCZOS))))
emit("word", words)
out.append('    const std::vector<BrandImage>& brandIcons()')
out.append('    {')
out.append('        static const std::vector<BrandImage> list = {')
for s in icon_sizes: out.append(f'            {{ {s}, {s}, icon{s}, sizeof(icon{s}) }},')
out.append('        };')
out.append('        return list;')
out.append('    }')
out.append('    const std::vector<BrandImage>& brandWordmarks()')
out.append('    {')
out.append('        static const std::vector<BrandImage> list = {')
for h, d in words:
    w = round(word.width * h / word.height)
    out.append(f'            {{ {w}, {h}, word{h}, sizeof(word{h}) }},')
out.append('        };')
out.append('        return list;')
out.append('    }')
out.append('}')
(root / "engine2d/src/editor/brand_data.cpp").write_text("\n".join(out) + "\n", encoding="utf-8")
print("ok", sum(len(d) for _, d in words))
