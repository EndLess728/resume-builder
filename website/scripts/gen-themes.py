"""Generate src/builder/themes.json from the installed RenderCV.

Each RenderCV theme is a set of Typst settings, entry templates and a few
header/date options. Instead of copying them by hand, this asks RenderCV for
them, so the web builder renders every theme exactly like `rendercv render`.

    pip install "rendercv[full]"
    python3 website/scripts/gen-themes.py                # themes.json
    python3 website/scripts/gen-themes.py --thumbnails   # + picker images

--thumbnails renders example_CV.yaml in every theme with the RenderCV CLI and
saves page 1 as src/builder/themes/<id>.webp (needs Pillow, and the Typst
packages RenderCV imports, which it downloads on first run).

engineeringresumes uses this repo's own design tweaks from example_CV.yaml
(the default theme for the GitHub workflow); every other theme uses
RenderCV's defaults. Re-run after upgrading RenderCV, then check the output
with scripts/builder-parity.ts.
"""

import json
import pathlib
import re
import subprocess
import sys
import tempfile

import rendercv
import rendercv_fonts
import ruamel.yaml
from rendercv.renderer.templater.templater import render_full_template
from rendercv.schema.rendercv_model_builder import build_rendercv_dictionary_and_model

REPO = pathlib.Path(__file__).resolve().parents[2]
OUT = REPO / "website/src/builder/themes.json"

THEMES = {
    # id: (label, one-line description shown in the picker)
    "engineeringresumes": ("Engineering Resumes", "Clean, single column, ATS-friendly. The default."),
    "classic": ("Classic", "Blue accents with icons and time spans."),
    "sb2nov": ("sb2nov", "The popular LaTeX resume look."),
    "engineeringclassic": ("Engineering Classic", "Light, airy and blue, with icons."),
    "harvard": ("Harvard", "Traditional serif, centred headings."),
    "moderncv": ("ModernCV", "Dates in a left column, with icons."),
    "ember": ("Ember", "Warm red accents, serif headings."),
    "ink": ("Ink", "Small-caps serif, editorial feel."),
    "opal": ("Opal", "Teal accents and centred headings."),
}

DUMMY = "Zzname Placeholder"
PER_PERSON = re.compile(r"^\s*(name|title|footer|top-note):")

yaml = ruamel.yaml.YAML()
example = yaml.load((REPO / "example_CV.yaml").read_text())


def design_for(theme: str) -> dict:
    if theme == "engineeringresumes":
        return json.loads(json.dumps(example["design"]))
    return {"theme": theme}


def locale_for(theme: str) -> dict:
    if theme == "engineeringresumes":
        return json.loads(json.dumps(example["locale"]))
    return {"language": "english"}


def typst_settings(typst: str) -> str:
    """The `#show: rendercv.with(...)` arguments that don't depend on the person."""
    m = re.search(r"#show: rendercv\.with\(\n(.*?)\n  date: datetime\(", typst, re.S)
    assert m, "couldn't find the rendercv.with(...) block"
    return "\n".join(line for line in m.group(1).split("\n") if not PER_PERSON.match(line))


def fonts_of(typst: str) -> list[str]:
    return sorted(set(re.findall(r'typography-font-family-[a-z-]+: "([^"]+)"', typst)))


themes = []
locale = None
for theme, (label, blurb) in THEMES.items():
    src = {
        "cv": {"name": DUMMY, "sections": {"x": ["y"]}},
        "design": design_for(theme),
        "locale": locale_for(theme),
    }
    buf = __import__("io").StringIO()
    yaml.dump(src, buf)
    _, model = build_rendercv_dictionary_and_model(buf.getvalue())
    typst = render_full_template(model, "typst")
    d = model.design
    conn = d.header.connections
    themes.append(
        {
            "id": theme,
            "label": label,
            "blurb": blurb,
            "design": design_for(theme),
            "locale": locale_for(theme),
            "lastUpdated": model.locale.last_updated,
            "settings": typst_settings(typst),
            "fonts": fonts_of(typst),
            "icons": conn.show_icons,
            "connections": {
                "hyperlink": conn.hyperlink,
                "showIcons": conn.show_icons,
                "displayUrls": conn.display_urls_instead_of_usernames,
                "phoneFormat": conn.phone_number_format,
            },
            "showTimeSpansIn": list(d.sections.show_time_spans_in),
            "shortSecondRow": d.entries.short_second_row,
            "templates": d.templates.model_dump(mode="json"),
            "pdfTitle": model.settings.pdf_title,
        }
    )
    if locale is None:
        loc = model.locale
        locale = {
            "present": loc.present,
            "lastUpdated": loc.last_updated,
            "monthNames": list(loc.month_names),
            "monthAbbreviations": list(loc.month_abbreviations),
            "year": loc.year,
            "years": loc.years,
            "month": loc.month,
            "months": loc.months,
            "phrases": loc.phrases.model_dump(),
        }

# Font files to serve, per family (Regular/Bold/Italic/BoldItalic as shipped by rendercv-fonts).
font_root = pathlib.Path(rendercv_fonts.__file__).parent
families = sorted({f for t in themes for f in t["fonts"]} | {"Font Awesome 7"})
font_files = {}
for fam in families:
    folder = font_root / fam
    if folder.is_dir():
        font_files[fam] = sorted(p.name for p in folder.iterdir() if p.suffix.lower() in {".otf", ".ttf"})
    else:
        font_files[fam] = []  # e.g. New Computer Modern, which ships with Typst itself

OUT.write_text(
    json.dumps(
        {
            "generatedBy": f"scripts/gen-themes.py with RenderCV {rendercv.__version__}",
            "locale": locale,
            "fontFiles": font_files,
            "themes": themes,
        },
        indent=2,
        ensure_ascii=False,
    )
    + "\n"
)
if "--thumbnails" in sys.argv:
    from PIL import Image

    thumbs = REPO / "website/src/builder/themes"
    thumbs.mkdir(exist_ok=True)
    for t in themes:
        with tempfile.TemporaryDirectory() as tmp:
            doc = {"cv": example["cv"], "design": t["design"], "locale": t["locale"]}
            src_path = pathlib.Path(tmp) / "cv.yaml"
            with src_path.open("w") as f:
                yaml.dump(doc, f)
            subprocess.run(["rendercv", "render", "cv.yaml", "--dont-generate-markdown", "--dont-generate-html"], cwd=tmp, check=True, capture_output=True)
            png = sorted(pathlib.Path(tmp).glob("rendercv_output/*_1.png"))[0]
            im = Image.open(png).convert("RGB")
            im.thumbnail((480, 10_000), Image.LANCZOS)
            im.save(thumbs / f"{t['id']}.webp", "WEBP", quality=82, method=6)
    print(f"wrote {len(themes)} thumbnails to {thumbs.relative_to(REPO)}")

print(f"wrote {OUT.relative_to(REPO)}: {len(themes)} themes, fonts: {', '.join(families)}")
