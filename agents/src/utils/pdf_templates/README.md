# FINEX PDF templates

`finex-warm.typ` is a self-contained Pandoc 3 + Typst crayon notebook theme with
zero external Typst package dependencies, so PDFs compile completely offline in
under a second. It provides warm paper (`#FFFCF6`), handwritten-style headings
on four-color mint/blue/lilac/peach chapter tabs, tilted number stickers, and
wavy pencil underlines. Summary and risk notes render as breakable rounded
pastel cards with title pills, while lists use small blue hand-drawn diamond
markers. Sun, star-trail, leaf, and mini-notepad doodles decorate the outer
margins; page numbers sit on tilted honey-yellow tabs. Body tables use
comfortable padding with pastel honey/mint row stripes.

`report-layout.lua` formats the Pandoc AST before Typst output. It emphasizes
common financial terms and values with units, preserving existing emphasis,
code, math, and safe link targets. Summary/risk blocks are wrapped in breakable
pastel cards (`#finex-summary[...]` / `#finex-risk[...]`), while fully labeled
lists in fundamentals, valuation, and recommendations become two-column tables.
Unstructured lists retain their original form; no report facts are added.

The exact section title `摘要` (and legacy `一页摘要`) is wrapped in
`#finex-executive-page[...]`, which starts on a dedicated page, measures the
rendered height against the page body area before output, and panics explicitly
if it exceeds one page rather than silently clipping or shrinking content. The
following section starts on a new page. Legacy `执行摘要` sections retain their
breakable layout.

`assets/finex-crayon-cover.png` is the full-page crayon illustration derived from
the user's reference: a blonde girl with a high bun, black bow, and a
charcoal-and-cream penguin jacket, waving from the lower right. It is a required,
repository-local runtime asset staged into each build's isolated temporary root
directory before Typst compiles with `--root <build_dir>`. Text is typeset on
top of the image rather than baked into the bitmap. See
[the asset prompt](assets/PROMPTS.md). Report generation itself does not invoke
an image model. Common rating stars and risk/check markers are rendered with
portable vector shapes so they do not disappear when a system font lacks emoji
glyphs.

Document metadata and Chinese font selection live in `../pdf_styles.py`.
Rendering uses Pandoc 3 and Typst; see the project README for setup.
