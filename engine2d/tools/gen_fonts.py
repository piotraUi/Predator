"""Generuje src/gfx/fontdata*.cpp z plikow w assets/fonts (wymaga fontTools).
Uzycie: python -I -B tools/gen_fonts.py
Czcionki z zastrzezona nazwa (Reserved Font Name) sa wkompilowane bez zmian. Pozostale (OFL) sa
sprowadzane do statycznej odmiany (waga 400) i przycinane do lacinki oraz typowych znakow."""
import glob, io, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
from fontlist import FONTS
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.varLib import instancer

ROOT = os.path.join(HERE, "..")
ASSETS = os.path.join(ROOT, "assets", "fonts")
OUT = os.path.join(ROOT, "src", "gfx")

def ranges(*items):
    out = []
    for r in items:
        a, b = r if isinstance(r, tuple) else (r, r)
        out.extend(range(a, b + 1))
    return out

UNICODES = ranges((0x20, 0x7E), (0xA0, 0x17F), (0x218, 0x21B), 0x2C6, 0x2C7, (0x2D8, 0x2DD),
                  (0x2010, 0x2027), 0x2030, 0x2032, 0x2033, 0x2039, 0x203A, 0x20AC, 0x2122, 0x2212)
# symbole interfejsu: tylko w czcionkach do GUI i kodu
SYMBOLS = ranges((0x2190, 0x2195), 0x23F8, 0x25A0, 0x25A1, 0x25B2, 0x25B6, 0x25B8, 0x25BC, 0x25BE,
                 0x25C0, 0x25CB, 0x25CF, 0x2605, 0x2606, 0x2713, 0x2715)

def header_of(text):
    return text.split("This Font Software")[0].strip()

def process(fid, category):
    d = os.path.join(ASSETS, fid)
    with open(os.path.join(d, "font.ttf"), "rb") as f:
        raw = f.read()
    with open(os.path.join(d, "OFL.txt"), encoding="utf-8") as f:
        lic = f.read().replace("\r\n", "\n")
    if re.search(r"reserved font name", header_of(lic), re.I):
        return raw, lic, False
    font = TTFont(io.BytesIO(raw), recalcTimestamp=False)
    if "fvar" in font:
        pins = {}
        for a in font["fvar"].axes:
            want = 400 if a.axisTag == "wght" else a.defaultValue
            pins[a.axisTag] = min(max(want, a.minValue), a.maxValue)
        font = instancer.instantiateVariableFont(font, pins)
        buf = io.BytesIO()
        font.save(buf)
        font = TTFont(io.BytesIO(buf.getvalue()), recalcTimestamp=False)
    o = subset.Options()
    o.hinting = False
    o.glyph_names = False
    o.notdef_outline = True
    o.name_IDs = [0, 1, 2, 13, 14]
    o.layout_features = [] if category == "mono" else ["kern"]
    o.drop_tables += ["GSUB", "GDEF", "STAT", "DSIG", "meta", "gasp", "FFTM", "prep", "cvt ", "fpgm"]
    if category == "mono":
        o.drop_tables += ["GPOS", "kern"]
    s = subset.Subsetter(o)
    s.populate(unicodes=UNICODES + (SYMBOLS if fid in ("inter", "jetbrains-mono") else []))
    s.subset(font)
    buf = io.BytesIO()
    font.save(buf)
    return buf.getvalue(), lic, True

def write(name, text):
    with open(os.path.join(OUT, name), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)

NOTE = "// Plik wygenerowany przez tools/gen_fonts.py - nie edytowac recznie.\n"

def main():
    for old in glob.glob(os.path.join(OUT, "fontdata*.cpp")):
        os.remove(old)
    table, notices, body, total = [], [], None, 0
    for fid, title, category, _ in FONTS:
        data, lic, modified = process(fid, category)
        total += len(data)
        sym = "kFont_" + fid.replace("-", "_")
        rows = "\n".join(",".join(map(str, data[i:i + 32])) + "," for i in range(0, len(data), 32))
        write("fontdata_%s.cpp" % fid.replace("-", "_"),
              NOTE + "// %s, licencja SIL OFL 1.1 (assets/fonts/%s/OFL.txt)\n" % (title, fid) +
              '#include "fontdata.h"\n\nnamespace wn::gfx\n{\n    const unsigned char %s[] = {\n%s\n    };\n'
              "    const unsigned %sSize = sizeof(%s);\n}\n" % (sym, rows, sym, sym))
        table.append((fid, title, category, sym))
        notices.append("%s (id: %s%s)\n%s" % (title, fid, ", przyciete do lacinki" if modified else "", header_of(lic)))
        if fid == "inter":
            body = lic[lic.index("This Font Software"):].strip()
        print("%-16s %7d%s" % (fid, len(data), "" if modified else "  (bez zmian)"))
    print("razem", total, "bajtow,", len(table), "czcionek")

    decl = "".join("    extern const unsigned char %s[];\n    extern const unsigned %sSize;\n" % (t[3], t[3]) for t in table)
    write("fontdata.h", NOTE + """#pragma once

namespace wn::gfx
{
    struct EmbeddedFont
    {
        const char* id;
        const char* title;
        const char* category;
        const unsigned char* data;
        unsigned size;
    };

    const EmbeddedFont* embeddedFonts(unsigned& count);
    extern const char* const kFontLicenseParts[]; // zakonczone nullptr

""" + decl + "}\n")

    licence = ("Wbudowane czcionki Waternelo. Czcionka \"pixel\" jest wlasna czescia Waternelo.\n"
               "Pozostale czcionki sa udostepniane na licencji SIL Open Font License 1.1.\n\n"
               + "\n\n".join(notices) + "\n\n" + "-" * 60 + "\n\n" + body + "\n")
    parts, chunk = [], ""
    for line in licence.splitlines(True):
        if len(chunk.encode()) + len(line.encode()) > 8000:
            parts.append(chunk)
            chunk = ""
        chunk += line
    parts.append(chunk)
    code = [NOTE + '#include "fontdata.h"', "", "namespace wn::gfx", "{",
            "    const EmbeddedFont* embeddedFonts(unsigned& count)", "    {",
            "        static const EmbeddedFont table[] = {"]
    code += ['            { "%s", "%s", "%s", %s, %sSize },' % (a, b, c, s, s) for a, b, c, s in table]
    code += ["        };", "        count = %d;" % len(table), "        return table;", "    }", "",
             "    const char* const kFontLicenseParts[] = {"]
    code += ['R"WNLIC(%s)WNLIC",' % p for p in parts]
    code += ["        nullptr", "    };", "}"]
    write("fontdata.cpp", "\n".join(code) + "\n")

main()
