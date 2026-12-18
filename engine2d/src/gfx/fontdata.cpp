// Plik wygenerowany przez tools/gen_fonts.py - nie edytowac recznie.
#include "fontdata.h"

namespace wn::gfx
{
    const EmbeddedFont* embeddedFonts(unsigned& count)
    {
        static const EmbeddedFont table[] = {
            { "inter", "Inter", "ui", kFont_inter, kFont_interSize },
            { "roboto", "Roboto", "ui", kFont_roboto, kFont_robotoSize },
            { "nunito", "Nunito", "ui", kFont_nunito, kFont_nunitoSize },
            { "rubik", "Rubik", "ui", kFont_rubik, kFont_rubikSize },
            { "montserrat", "Montserrat", "ui", kFont_montserrat, kFont_montserratSize },
            { "open-sans", "Open Sans", "ui", kFont_open_sans, kFont_open_sansSize },
            { "work-sans", "Work Sans", "ui", kFont_work_sans, kFont_work_sansSize },
            { "jetbrains-mono", "JetBrains Mono", "mono", kFont_jetbrains_mono, kFont_jetbrains_monoSize },
            { "fira-code", "Fira Code", "mono", kFont_fira_code, kFont_fira_codeSize },
            { "space-mono", "Space Mono", "mono", kFont_space_mono, kFont_space_monoSize },
            { "roboto-mono", "Roboto Mono", "mono", kFont_roboto_mono, kFont_roboto_monoSize },
            { "press-start", "Press Start 2P", "pixel", kFont_press_start, kFont_press_startSize },
            { "vt323", "VT323", "pixel", kFont_vt323, kFont_vt323Size },
            { "pixelify", "Pixelify Sans", "pixel", kFont_pixelify, kFont_pixelifySize },
            { "tiny5", "Tiny5", "pixel", kFont_tiny5, kFont_tiny5Size },
            { "jersey", "Jersey 10", "pixel", kFont_jersey, kFont_jerseySize },
            { "bebas-neue", "Bebas Neue", "tytulowa", kFont_bebas_neue, kFont_bebas_neueSize },
            { "anton", "Anton", "tytulowa", kFont_anton, kFont_antonSize },
            { "righteous", "Righteous", "tytulowa", kFont_righteous, kFont_righteousSize },
            { "russo-one", "Russo One", "tytulowa", kFont_russo_one, kFont_russo_oneSize },
            { "bungee", "Bungee", "tytulowa", kFont_bungee, kFont_bungeeSize },
            { "oswald", "Oswald", "tytulowa", kFont_oswald, kFont_oswaldSize },
            { "audiowide", "Audiowide", "tytulowa", kFont_audiowide, kFont_audiowideSize },
            { "caveat", "Caveat", "pismo", kFont_caveat, kFont_caveatSize },
            { "pacifico", "Pacifico", "pismo", kFont_pacifico, kFont_pacificoSize },
            { "dancing-script", "Dancing Script", "pismo", kFont_dancing_script, kFont_dancing_scriptSize },
            { "patrick-hand", "Patrick Hand", "pismo", kFont_patrick_hand, kFont_patrick_handSize },
            { "kalam", "Kalam", "pismo", kFont_kalam, kFont_kalamSize },
            { "great-vibes", "Great Vibes", "pismo", kFont_great_vibes, kFont_great_vibesSize },
            { "baloo", "Baloo 2", "zabawna", kFont_baloo, kFont_balooSize },
            { "bangers", "Bangers", "zabawna", kFont_bangers, kFont_bangersSize },
            { "comic-neue", "Comic Neue", "zabawna", kFont_comic_neue, kFont_comic_neueSize },
            { "grandstander", "Grandstander", "zabawna", kFont_grandstander, kFont_grandstanderSize },
            { "itim", "Itim", "zabawna", kFont_itim, kFont_itimSize },
            { "rubik-bubbles", "Rubik Bubbles", "zabawna", kFont_rubik_bubbles, kFont_rubik_bubblesSize },
        };
        count = 35;
        return table;
    }

    const char* const kFontLicenseParts[] = {
R"WNLIC(Wbudowane czcionki Waternelo. Czcionka "pixel" jest wlasna czescia Waternelo.
Pozostale czcionki sa udostepniane na licencji SIL Open Font License 1.1.

Inter (id: inter, przyciete do lacinki)
Copyright 2020 The Inter Project Authors (https://github.com/rsms/inter)

Roboto (id: roboto, przyciete do lacinki)
Copyright 2011 The Roboto Project Authors (https://github.com/googlefonts/roboto-classic)

Nunito (id: nunito, przyciete do lacinki)
Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito)

Rubik (id: rubik, przyciete do lacinki)
Copyright 2015 The Rubik Project Authors (https://github.com/googlefonts/rubik)

Montserrat (id: montserrat, przyciete do lacinki)
Copyright 2024 The Montserrat.Git Project Authors (https://github.com/JulietaUla/Montserrat.git)

Open Sans (id: open-sans, przyciete do lacinki)
Copyright 2020 The Open Sans Project Authors (https://github.com/googlefonts/opensans)

Work Sans (id: work-sans, przyciete do lacinki)
Copyright 2019 The Work Sans Project Authors (https://github.com/weiweihuanghuang/Work-Sans)

JetBrains Mono (id: jetbrains-mono, przyciete do lacinki)
Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)

Fira Code (id: fira-code, przyciete do lacinki)
Copyright 2014-2020 The Fira Code Project Authors (https://github.com/tonsky/FiraCode)

Space Mono (id: space-mono, przyciete do lacinki)
Copyright 2016 The Space Mono Project Authors (https://github.com/googlefonts/spacemono)

Roboto Mono (id: roboto-mono, przyciete do lacinki)
Copyright 2015 The Roboto Mono Project Authors (https://github.com/googlefonts/robotomono)

Press Start 2P (id: press-start)
Copyright 2012 The Press Start 2P Project Authors (cody@zone38.net), with Reserved Font Name "Press Start 2P".

VT323 (id: vt323, przyciete do lacinki)
Copyright 2011, The VT323 Project Authors (peter.hull@oikoi.com)

Pixelify Sans (id: pixelify, przyciete do lacinki)
Copyright 2021 The Pixelify Sans Project Authors (https://github.com/eifetx/Pixelify-Sans)

Tiny5 (id: tiny5, przyciete do lacinki)
Copyright 2022-2024 The Tiny5 Project Authors (https://github.com/Gissio/font_tiny5)

Jersey 10 (id: jersey, przyciete do lacinki)
Copyright 2023 The Soft Type Project Authors (https://github.com/scfried/soft-type-jersey)

Bebas Neue (id: bebas-neue, przyciete do lacinki)
Copyright © 2010 by Dharma Type.

Anton (id: anton, przyciete do lacinki)
Copyright 2020 The Anton Project Authors (https://github.com/googlefonts/AntonFont.git)

Righteous (id: righteous)
Copyright (c) 2011 by Brian J. Bonislawsky DBA Astigmatic (AOETI)
(astigma@astigmatic.com), with Reserved Font Names "Righteous"

Russo One (id: russo-one)
Copyright (c) 2011-2012, Jovanny Lemonad (jovanny.ru), with Reserved Font Name "Russo"

Bungee (id: bungee, przyciete do lacinki)
Copyright 2023 The Bungee Project Authors (https://github.com/djrrb/Bungee)

Oswald (id: oswald, przyciete do lacinki)
Copyright 2016 The Oswald Project Authors (https://github.com/googlefonts/OswaldFont)

Audiowide (id: audiowide)
Copyright (c) 2012, Brian J. Bonislawsky DBA Astigmatic (AOETI) (astigma@astigmatic.com), with Reserved Font Names "Audiowide"

Caveat (id: caveat, przyciete do lacinki)
Copyright 2014 The Caveat Project Authors (https://github.com/googlefonts/caveat)

Pacifico (id: pacifico, przyciete do lacinki)
Copyright 2018 The Pacifico Project Authors (https://github.com/googlefonts/Pacifico)

Dancing Script (id: dancing-script)
Copyright 2016 The Dancing Script Project Authors (https://github.com/googlefonts/DancingScript), with Reserved Font Name 'Dancing Script'.

Patrick Hand (id: patrick-hand, przyciete do lacinki)
Copyright (c) 2010-2012 Patrick Wagesreiter (mail@patrickwagesreiter.at)

Kalam (id: kalam, przyciete do lacinki)
Copyright (c) 2014, Indian Type Foundry (info@indiantypefoundry.com).

Great Vibes (id: great-vibes, przyciete do lacinki)
Copyright 2015 The Great Vibes Pro Project Authors (https://github.com/googlefonts/great-vibes)

Baloo 2 (id: baloo, przyciete do lacinki)
﻿Copyright 2019 The Baloo 2 Project Authors (https://github.com/EkType/Baloo2)

Bangers (id: bangers, przyciete do lacinki)
Copyright 2010 The Bangers Project Authors (https://github.com/googlefonts/bangers)

Comic Neue (id: comic-neue, przyciete do lacinki)
Copyright 2014 The Comic Neue Project Authors (https://github.com/crozynski/comicneue)

Grandstander (id: grandstander, przyciete do lacinki)
Copyright 2020 The Grandstander Project Authors (https://github.com/Etcetera-Type-Co/Grandstander)

Itim (id: itim, przyciete do lacinki)
Copyright (c) 2015, Cadson Demak (info@cadsondemak.com), Copyright (c) 2014, Pablo Impallari (www.impallari.com|impallari@gmail.com)

Rubik Bubbles (id: rubik-bubbles, przyciete do lacinki)
Copyright 2020 The Rubik Filtered Project Authors (https://https://github.com/NaN-xyz/Rubik-Filtered)

------------------------------------------------------------

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
https://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded, 
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

)WNLIC",
R"WNLIC(4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
)WNLIC",
        nullptr
    };
}
