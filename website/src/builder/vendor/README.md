# Vendored assets for the web builder

The builder compiles resumes in the browser with [typst.ts](https://github.com/Myriad-Dreamin/typst.ts).
Everything it needs is served from the docs site, so it works without reaching packages.typst.org or a font CDN.

| File | Source | Licence |
| --- | --- | --- |
| `packages/rendercv-0.3.0.tar.gz` | Typst package `@preview/rendercv:0.3.0` ([typst/packages](https://github.com/typst/packages/tree/main/packages/preview/rendercv/0.3.0)), the version bundled with RenderCV 2.8 | MIT |
| `packages/fontawesome-0.6.0.tar.gz` | Typst package `@preview/fontawesome:0.6.0` ([typst/packages](https://github.com/typst/packages/tree/main/packages/preview/fontawesome/0.6.0)), imported by `rendercv` | MIT |
| `fonts/<Family>/` | The fonts RenderCV's themes use, from the `rendercv-fonts` pip package: XCharter, Source Sans 3, Raleway, Fontin, Gentium Book Plus, Ubuntu, EB Garamond, Lato, and Font Awesome 7 (for header icons) | Each folder's own licence file: SIL OFL (Source Sans 3, Raleway, EB Garamond, Lato, Gentium Book Plus), Ubuntu Font Licence, Bitstream Charter (XCharter), Font Awesome Free licence. Fontin is free from exljbris and ships without a licence file in rendercv-fonts |
| `fonts/New Computer Modern/` | NewCM10 Regular/Bold/Italic/BoldItalic from [typst/typst-assets](https://github.com/typst/typst-assets) (the Typst CLI bundles it, so rendercv-fonts doesn't), used by sb2nov | GUST Font Licence |

Only XCharter loads up front. The worker fetches a theme's font folder the first time someone picks that theme.

## Updating after a RenderCV upgrade

Theme settings and templates live in `src/builder/themes.json`, generated from RenderCV itself:

```bash
pip install "rendercv[full]" pillow
python3 website/scripts/gen-themes.py --thumbnails
```

That rewrites `themes.json` and the picker thumbnails in `src/builder/themes/`. If a theme starts using a font that isn't in `fonts/` yet, copy its folder from rendercv-fonts.

Then for the Typst package:

1. Run `rendercv render example_CV.yaml` with the new version and look at the first line of the generated `.typ` file for the package version (`#import "@preview/rendercv:X.Y.Z"`).
2. Rebuild the tarball from that version's folder in typst/packages, with files at the archive root (no `./` prefix):
   ```bash
   tar -czf rendercv-X.Y.Z.tar.gz -C packages/preview/rendercv/X.Y.Z typst.toml lib.typ LICENSE README.md
   ```
   Do the same for any package its `lib.typ` imports.
3. Update the file names in `src/builder/typst.worker.ts` and `RENDERCV_TYPST_VERSION` in `src/builder/render.ts`.
4. Check the builder still matches RenderCV for every theme, and port any templating changes until it does. Render a YAML with `design: theme: <id>` in a scratch folder, then:
   ```bash
   rendercv render cv.yaml
   cd website && npx tsx scripts/builder-parity.ts path/to/cv.yaml path/to/rendercv_output/<Name>_CV.typ
   ```
   The script reads the theme from the YAML (or pass `--theme=<id>`).
