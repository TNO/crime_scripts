# PAX built-in icon catalogue

Except for the Noun Project SVGs and the AI-generated icons described below, the catalogue contains original PAX Crime Scripting repository artwork or user-contributed artwork authorized for publication under the repository MIT license. Source SVGs for user-contributed icons are retained in `packages/gui/src/assets/icons/`.

Earlier original artwork is retained for the non-scene catalogue icons, including money laundering and illegal dumping. Scene-specific multi-symbol pictograms remain replaced by single-subject artwork at their existing keys, so previously saved bundles continue to resolve the same keys. Their source templates and mappings are in `packages/gui/scripts/rework-composite-icons.mjs`.

The following Noun Project images are used under [Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/) (CC BY 3.0), **not** the repository's MIT license. The published SVGs preserve the supplied vectors, some of which were optimized before being added to the repository. These are interim images pending replacement with new artwork:

| File | Icon and attribution |
| --- | --- |
| `asbestos-fibers.svg` | [Asbestos Exposure](https://thenounproject.com/icon/asbestos-exposure-8074144/) by Mia Elysia |
| `blast.svg` | [blast](https://thenounproject.com/icon/blast-6297938/) by Gacem Tachfin |
| `bribe.svg` | [bribe](https://thenounproject.com/icon/bribe-26816/) by Luis Prado |
| `burner.svg` | [burner](https://thenounproject.com/icon/burner-5533364/) by diyah farida |
| `car-robber.svg` | [car robber](https://thenounproject.com/icon/car-robber-3239398/) by Vectors Point |
| `car-theft-noun.svg` | [car theft](https://thenounproject.com/icon/car-theft-1829133/) by Minh Do; published under a different filename to preserve the existing hand-drawn car-theft icon |
| `chemical-lab.svg` | [chemical laboratory](https://thenounproject.com/icon/chemical-laboratory-6317241/) by Amethyst Studio |
| `clothing.svg` | [clothing](https://thenounproject.com/icon/clothing-5260292/) by Iconbunny |
| `cocaine.svg` | [Cocaine](https://thenounproject.com/icon/cocaine-7946744/) by Vanicon studio |
| `containership.svg` | [container ship](https://thenounproject.com/icon/container-ship-8400487/) by bis kim |
| `crane.svg` | [Crane](https://thenounproject.com/icon/crane-8215808/) by Houda Mbarki |
| `gang.svg` | [gang](https://thenounproject.com/icon/gang-3859536/) by WEBTECHOPS LLP |
| `lab-flask.svg` | [lab](https://thenounproject.com/icon/lab-6650883/) by Dwi Budiyanto |
| `mortgage-house.svg` | [mortage](https://thenounproject.com/icon/mortage-7360676/) by Ridwan Hamdani |
| `oil-drop.svg` | [Oil](https://thenounproject.com/icon/oil-7301814/) by okta |
| `oil-pipeline-tap.svg` | [oil pipeline tap](https://thenounproject.com/icon/oil-pipeline-tap-7237799/), anonymous at the creator's request |
| `pollution.svg` | [Pollution](https://thenounproject.com/icon/pollution-901396/) by Bakunetsu Kaito |
| `souvenir-shop.svg` | [Souvenir shop](https://thenounproject.com/icon/souvenir-shop-4687505/) by Eucalyp |

Most original and user-contributed catalogue SVGs were normalized and optimized with SVGO 4.0.0 using `packages/gui/svgo.config.mjs`. Machine-readable provenance is recorded in `catalogue.json`.

The user-supplied `sexual-exploitation.svg` and `money-laundering-washer.svg` were normalized from `noun_ForcedProstitution_858484.svg` and `noun_moneylaundering_8133868.svg` respectively; their supplied sources do not identify creators or state licenses. `mobile-gangs.svg` was drawn for PAX; `biogas-waste.svg` reuses the existing user-contributed biogas-digester artwork.

AI-generated catalogue icons were generated with [Qwen-Image 2.1](https://huggingface.co/Qwen/Qwen-Image-2.1) and converted with [Unlimited-SVG](https://huggingface.co/baidu/Unlimited-SVG). Their output licensing and suitability for public distribution have not been verified; do not assume they are MIT-licensed.
