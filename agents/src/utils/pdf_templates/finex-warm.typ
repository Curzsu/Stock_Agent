// FINEX warm crayon notebook theme for Pandoc 3 + Typst.
// Zero external Typst packages: compiles completely offline in milliseconds.

#let finex-ink = rgb("#3F3A36")
#let finex-muted = rgb("#917D6D")
#let finex-cream = rgb("#FFF8EF")
#let finex-peach = rgb("#F7D9C4")
#let finex-clay = rgb("#B85F48")
#let finex-sage = rgb("#C9D9BC")
#let finex-sage-dark = rgb("#53785C")
#let finex-lilac = rgb("#DCD2E9")
#let finex-honey = rgb("#F1CE78")
#let finex-blue = rgb("#5578C4")
#let finex-mint = rgb("#A9DCC5")
#let finex-paper = rgb("#FFFCF6")
#let finex-plum = rgb("#806297")

#let finex-body-fonts = (
$for(body-fonts)$
  "$body-fonts$",
$endfor$
)

#let finex-hand-fonts = (
$for(hand-fonts)$
  "$hand-fonts$",
$endfor$
)

#let finex-cover-fonts = (
$for(cover-fonts)$
  "$cover-fonts$",
$endfor$
)

#let finex-mono-fonts = (
$for(mono-fonts)$
  "$mono-fonts$",
$endfor$
)

// Exact equivalent of LaTeX xcolor `color!ratio!white`.
#let tint(color, ratio) = color.lighten(100% - ratio)

// Hand-drawn wavy pencil rule using deterministic gentle jitter.
#let draw-pencil-rule(total, stroke-color, width, seed, amp) = {
  let steps = calc.max(8, int(total / 8pt))
  let pts = range(steps + 1).map(i => {
    let x = total * (i / steps)
    let y = if i == 0 or i == steps { 0pt } else {
      calc.sin(i * 1.9 + seed * 2.3) * amp + calc.cos(i * 3.1 + seed) * (amp * 0.45)
    }
    (x, y)
  })
  box(
    width: total,
    height: amp * 2 + width + 0.5pt,
    baseline: 0pt,
    place(dy: amp + width / 2, curve(
      stroke: (paint: stroke-color, thickness: width, cap: "round", join: "round"),
      curve.move(pts.at(0)),
      ..pts.slice(1).map(p => curve.line(p)),
    )),
  )
}

#let pencil-line(length: 100%, stroke-color: finex-blue, width: 0.7pt, seed: 1, amp: 0.45pt) = {
  if type(length) == ratio {
    layout(avail => draw-pencil-rule(avail.width * (length / 100%), stroke-color, width, seed, amp))
  } else {
    draw-pencil-rule(length, stroke-color, width, seed, amp)
  }
}

#let finex-spark(color) = box(width: 9pt, height: 9pt, baseline: 1pt, {
  place(dx: 4.5pt, dy: 4.5pt, curve(
    stroke: (paint: color, thickness: 0.7pt, cap: "round"),
    curve.move((-3.2pt, 0pt)), curve.line((3.2pt, 0pt)),
    curve.move((0pt, -4pt)), curve.line((0pt, 4pt)),
  ))
  place(dx: 4.5pt, dy: 4.5pt, curve(
    stroke: (paint: color, thickness: 0.5pt, cap: "round"),
    curve.move((-1.8pt, -2.2pt)), curve.line((1.8pt, 2.2pt)),
    curve.move((-1.8pt, 2.2pt)), curve.line((1.8pt, -2.2pt)),
  ))
})

#let finex-diamond-bullet = box(width: 8pt, height: 7pt, baseline: 0.5pt,
  place(dx: 1pt, dy: 1.5pt, polygon(
    fill: tint(finex-blue, 25%),
    stroke: (paint: finex-blue, thickness: 0.55pt, join: "round"),
    (2.5pt, 0pt), (5.5pt, 2.2pt), (2.5pt, 4.4pt), (0pt, 2.2pt),
  ))
)

#let finex-warning-icon = box(width: 10pt, height: 9pt, baseline: 1pt, {
  place(polygon(
    fill: tint(finex-honey, 40%),
    stroke: (paint: finex-clay, thickness: 0.6pt, join: "round"),
    (0.5pt, 8.2pt), (9.5pt, 8.2pt), (5pt, 0.8pt),
  ))
  place(dx: 3.7pt, dy: 2.8pt, text(size: 5.8pt, weight: "bold", fill: finex-ink)[!])
})

#let finex-star(filled: true) = box(width: 9.5pt, height: 9.5pt, baseline: 1.2pt, {
  let pts = range(10).map(i => {
    let angle = -90deg + i * 36deg
    let r = if calc.rem(i, 2) == 0 { 4.3pt } else { 1.9pt }
    (4.75pt + calc.cos(angle) * r, 4.75pt + calc.sin(angle) * r)
  })
  polygon(
    fill: if filled { finex-honey } else { white },
    stroke: (paint: tint(finex-clay, 75%), thickness: 0.5pt, join: "round"),
    ..pts,
  )
})

#let finex-face(mood) = box(width: 9.5pt, height: 9.5pt, baseline: 1.5pt, {
  place(dx: 0.75pt, dy: 0.75pt, circle(radius: 4pt, fill: finex-honey, stroke: none))
  place(dx: 3.1pt, dy: 3.3pt, circle(radius: 0.55pt, fill: finex-ink))
  place(dx: 5.6pt, dy: 3.3pt, circle(radius: 0.55pt, fill: finex-ink))
  let mouth = if mood == "happy" {
    curve(stroke: (paint: finex-ink, thickness: 0.55pt, cap: "round"),
      curve.move((3.1pt, 5.8pt)), curve.quad((4.75pt, 7.3pt), (6.4pt, 5.8pt)))
  } else if mood == "sad" {
    curve(stroke: (paint: finex-ink, thickness: 0.55pt, cap: "round"),
      curve.move((3.1pt, 6.9pt)), curve.quad((4.75pt, 5.4pt), (6.4pt, 6.9pt)))
  } else {
    line(start: (3.1pt, 6.3pt), end: (6.4pt, 6.3pt), stroke: (paint: finex-ink, thickness: 0.55pt, cap: "round"))
  }
  place(mouth)
})

#let finex-note-title(accent, label) = box(baseline: 0pt, {
  let badge = box(
    fill: tint(accent, 14%),
    radius: 3pt,
    inset: (x: 8pt, y: 3.5pt),
    text(font: finex-hand-fonts, size: 10pt, weight: "bold", fill: accent)[#label],
  )
  badge
  h(2pt)
  box(width: 10pt, height: 10pt, baseline: 2pt, {
    place(line(start: (0pt, 3pt), end: (4pt, 7pt), stroke: (paint: tint(accent, 55%), thickness: 0.7pt, cap: "round")))
    place(line(start: (4pt, 2pt), end: (8pt, 6pt), stroke: (paint: tint(accent, 55%), thickness: 0.7pt, cap: "round")))
  })
})

// Breakable pastel note cards for 研究速览 and 风险备忘.
#let finex-panel(accent, bg-tint, border-tint, title-text, body) = {
  v(6pt)
  block(
    width: 100%,
    breakable: true,
    fill: bg-tint,
    stroke: (paint: border-tint, thickness: 0.85pt),
    radius: 8pt,
    inset: (x: 14pt, top: 11pt, bottom: 12pt),
    {
      block(below: 8pt, sticky: true, finex-note-title(accent, title-text))
      body
    },
  )
  v(6pt)
}

#let finex-summary(body) = finex-panel(
  finex-sage-dark,
  tint(finex-mint, 14%),
  tint(finex-sage-dark, 35%),
  "研究速览",
  body,
)

#let finex-risk(body) = finex-panel(
  finex-clay,
  tint(finex-peach, 24%),
  tint(finex-clay, 40%),
  "风险备忘",
  body,
)

#let finex-needspace(height) = {
  layout(avail => context {
    let here-pos = here().position()
    let remaining = page.height - page.margin.bottom - here-pos.y
    if remaining < height.to-absolute() {
      pagebreak(weak: true)
    }
  })
}

// Measure the dedicated 摘要 page before output; fail explicitly if it
// exceeds one page rather than silently clipping or shrinking research text.
#let finex-executive-page(body) = {
  pagebreak(weak: true)
  let styled = {
    set text(size: 9.8pt, tracking: 0.012em, cjk-latin-spacing: auto)
    set par(leading: 0.74em, spacing: 0.65em, justify: true)
    set list(spacing: 0.56em)
    body
  }
  layout(avail => context {
    let measured = measure(width: avail.width, styled)
    let page-body-height = page.height - page.margin.top - page.margin.bottom
    if measured.height > page-body-height {
      panic("Executive summary exceeds one page. Rewrite the summary more concisely. No content has been clipped.")
    }
    styled
  })
  pagebreak(weak: true)
}

// Margin doodles & header/footer pencil lines for body pages (physical page >= 2).
#let finex-page-background() = context {
  let phys = counter(page).get().first()
  // Header double pencil underline
  place(top + left, dx: 23mm, dy: 20.5mm,
    pencil-line(length: 164mm, stroke-color: tint(finex-mint, 55%), width: 2pt, seed: phys * 3 + 1, amp: 0.4pt))
  place(top + left, dx: 23mm, dy: 20.9mm,
    pencil-line(length: 164mm, stroke-color: tint(finex-blue, 60%), width: 0.55pt, seed: phys * 3 + 2, amp: 0.35pt))
  // Footer double pencil rule
  place(bottom + left, dx: 23mm, dy: -16.5mm,
    pencil-line(length: 164mm, stroke-color: tint(finex-peach, 70%), width: 1.8pt, seed: phys * 5 + 1, amp: 0.4pt))
  place(bottom + left, dx: 23mm, dy: -16.1mm,
    pencil-line(length: 164mm, stroke-color: tint(finex-clay, 48%), width: 0.45pt, seed: phys * 5 + 2, amp: 0.3pt))

  // Subtle crayon hatching at outer page edges
  for offset in (0mm, 1.1mm, 2.2mm, 3.3mm) {
    place(top + left, dx: 5mm + offset, dy: 34mm,
      line(start: (0mm, 0mm), end: (3.6mm, -3.8mm),
        stroke: (paint: tint(finex-lilac, 65%), thickness: 2.2pt, cap: "round")))
    place(bottom + right, dx: -8mm - offset, dy: -31mm,
      line(start: (0mm, 0mm), end: (3.1mm, -5mm),
        stroke: (paint: tint(finex-mint, 65%), thickness: 2pt, cap: "round")))
  }

  // Alternating small sun / star trail / leaf doodle at upper-right margin
  let doodle = calc.rem(phys, 3)
  if doodle == 0 {
    place(top + right, dx: -10.5mm, dy: 27mm, {
      circle(radius: 1.6mm, fill: tint(finex-honey, 25%), stroke: (paint: color.mix((finex-honey, 85%), (finex-clay, 15%)), thickness: 0.7pt))
      for deg in (0, 60, 120, 180, 240, 300) {
        let a = deg * 1deg
        place(dx: 1.6mm + calc.cos(a) * 2.3mm, dy: 1.6mm + calc.sin(a) * 2.3mm,
          line(start: (0mm, 0mm), end: (calc.cos(a) * 1.1mm, calc.sin(a) * 1.1mm),
            stroke: (paint: color.mix((finex-honey, 85%), (finex-clay, 15%)), thickness: 0.7pt, cap: "round")))
      }
    })
  } else if doodle == 1 {
    place(top + right, dx: -12mm, dy: 26mm, rotate(13deg, {
      let pts = range(10).map(i => {
        let angle = -90deg + i * 36deg
        let r = if calc.rem(i, 2) == 0 { 2.1mm } else { 0.95mm }
        (2.2mm + calc.cos(angle) * r, 2.2mm + calc.sin(angle) * r)
      })
      polygon(fill: tint(finex-blue, 14%), stroke: (paint: tint(finex-blue, 65%), thickness: 0.6pt), ..pts)
    }))
    place(top + right, dx: -10mm, dy: 31.5mm,
      curve(stroke: (paint: tint(finex-blue, 45%), thickness: 0.6pt, dash: (1pt, 2pt)),
        curve.move((0mm, 0mm)), curve.cubic((3mm, 2.5mm), (-2mm, 4.5mm), (0.8mm, 7.2mm))))
  } else {
    place(top + right, dx: -12mm, dy: 26.5mm, {
      place(curve(stroke: (paint: tint(finex-sage-dark, 65%), thickness: 0.7pt, cap: "round"),
        curve.move((0.2mm, 6.2mm)), curve.quad((1.8mm, 3.4mm), (3.4mm, 0.8mm))))
      place(curve(fill: tint(finex-mint, 45%), stroke: (paint: tint(finex-sage-dark, 55%), thickness: 0.55pt),
        curve.move((1.4mm, 4.1mm)),
        curve.cubic((-1.0mm, 3.1mm), (-0.4mm, 0.4mm), (2.5mm, 1.8mm)),
        curve.cubic((3.1mm, 3.6mm), (2.2mm, 4.4mm), (1.4mm, 4.1mm))))
    })
  }

  // Mini tilted notepad doodle at lower-left margin
  place(bottom + left, dx: 9.5mm, dy: -22mm, rotate(-12deg, {
    rect(width: 3.4mm, height: 3.4mm, radius: 0.5pt, stroke: (paint: tint(finex-plum, 55%), thickness: 0.65pt))
    place(dx: 0.7mm, dy: 1.1mm, line(length: 2mm, stroke: (paint: tint(finex-plum, 45%), thickness: 0.5pt, cap: "round")))
    place(dx: 0.7mm, dy: 2.1mm, line(length: 1.5mm, stroke: (paint: tint(finex-plum, 45%), thickness: 0.5pt, cap: "round")))
  }))
}

// Pandoc helper definitions
#let horizontalRule = align(center, pencil-line(length: 55%, stroke-color: tint(finex-muted, 55%), width: 0.75pt, seed: 7))
#let divider = if "divider" in std { horizontalRule } else { horizontalRule }

$if(highlighting-definitions)$
$highlighting-definitions$
$endif$

// Document metadata
#set document(
$if(title)$
  title: [$title$],
$endif$
  author: ("FINEX 研究手记",),
)

// Global text, paragraph, list, link, code, and symbol styling
#set text(
  font: finex-body-fonts,
  size: 10.2pt,
  fill: finex-ink,
  lang: "zh",
  region: "cn",
  tracking: 0.015em,
  cjk-latin-spacing: auto,
)
#set par(
  leading: 0.88em,
  spacing: 1.02em,
  justify: true,
)
#set list(
  marker: (finex-diamond-bullet, text(fill: finex-sage-dark)[◦], text(fill: finex-clay)[▪]),
  indent: 0.25em,
  body-indent: 0.65em,
  spacing: 0.68em,
)
#set enum(
  numbering: n => text(font: finex-hand-fonts, fill: finex-blue, weight: "bold")[#n.],
  indent: 0.25em,
  body-indent: 0.65em,
  spacing: 0.68em,
)

#show link: it => {
  let dest = it.dest
  if type(dest) == str {
    text(fill: finex-sage-dark, underline(stroke: 0.45pt + tint(finex-sage-dark, 45%), offset: 2pt, it))
  } else {
    text(fill: finex-clay, it)
  }
}

#show raw.where(block: false): it => box(
  fill: tint(finex-cream, 85%),
  stroke: (paint: tint(finex-muted, 25%), thickness: 0.4pt),
  radius: 2.5pt,
  inset: (x: 3.5pt, y: 1.5pt),
  outset: (y: 1pt),
  text(font: finex-mono-fonts, size: 9pt, fill: finex-ink, it),
)

#show raw.where(block: true): it => block(
  width: 100%,
  breakable: true,
  fill: tint(finex-cream, 75%),
  stroke: (paint: tint(finex-muted, 30%), thickness: 0.6pt),
  radius: 5pt,
  inset: 10pt,
  text(font: finex-mono-fonts, size: 8.8pt, fill: finex-ink, it),
)

// Styled ordinary blockquotes (outside summary/risk panels)
#show quote.where(block: true): it => block(
  width: 100%,
  breakable: true,
  inset: (left: 11pt, top: 5pt, bottom: 5pt, right: 8pt),
  stroke: (left: 2.5pt + finex-mint),
  text(fill: rgb("#705B4B"), it.body),
)

// Styled tables with warm honey/mint stripes
#set table(
  inset: (x: 9pt, y: 7pt),
  stroke: (x, y) => (
    top: if y == 0 { 1.1pt + tint(finex-blue, 60%) } else { 0.45pt + tint(finex-blue, 30%) },
    bottom: 0.55pt + tint(finex-blue, 45%),
    left: none,
    right: none,
  ),
  fill: (_, y) => if y == 0 {
    tint(finex-cream, 90%)
  } else if calc.odd(y) {
    tint(finex-honey, 15%)
  } else {
    tint(finex-mint, 12%)
  },
)
#show table.cell: set par(leading: 0.78em, spacing: 0.55em, justify: true)
#show table.cell.where(x: 0): set par(justify: false)
#show table.cell.where(y: 0): set text(weight: "bold", fill: finex-ink)
#show figure.where(kind: table): set block(breakable: true)

// Portable vector symbol replacements (never lost when emoji fonts are absent)
#show "\u{fe0f}": ""
#show "★": finex-star(filled: true)
#show "☆": finex-star(filled: false)
#show "✅": text(fill: finex-sage-dark, weight: "bold")[✓]
#show "✓": text(fill: finex-sage-dark, weight: "bold")[✓]
#show "❌": text(fill: finex-clay, weight: "bold")[×]
#show "✗": text(fill: finex-clay, weight: "bold")[×]
#show "⚠": finex-warning-icon
#show "🟢": text(fill: finex-sage-dark)[●]
#show "🔴": text(fill: finex-clay)[●]
#show "🟡": text(fill: color.mix((finex-honey, 65%), (finex-ink, 35%)))[●]
#show "📈": text(fill: finex-sage-dark, weight: "bold")[↗]
#show "😟": finex-face("sad")
#show "😐": finex-face("neutral")
#show "😊": finex-face("happy")
#show "🤝": text(fill: finex-sage-dark)[[协作]]
#show "🔥": text(fill: finex-clay)[[热度]]

// Section numbering and four-color chapter tabs
#set heading(numbering: "1.1")
#show heading: set block(sticky: true)

#show heading.where(level: 1): it => {
  let palette = (
    (finex-sage-dark, tint(finex-mint, 24%)),
    (finex-blue, tint(finex-blue, 10%)),
    (finex-plum, tint(finex-lilac, 43%)),
    (finex-clay, tint(finex-peach, 44%)),
  )
  let num = if it.numbering != none { counter(heading).get().first() } else { 1 }
  let idx = calc.rem(calc.max(num - 1, 0), 4)
  let (accent, wash) = palette.at(idx)

  v(16pt, weak: true)
  block(width: 100%, sticky: true, below: 11pt, {
    block(
      width: 100%,
      fill: wash,
      radius: 6pt,
      inset: (x: 10pt, y: 6.5pt),
      below: 0pt,
      grid(
        columns: (auto, 1fr, auto),
        column-gutter: 9pt,
        align: horizon,
        if it.numbering != none {
          rotate(-4deg, box(
            fill: accent,
            radius: 3pt,
            inset: (x: 7.5pt, y: 3pt),
            text(font: finex-hand-fonts, size: 10pt, weight: "bold", fill: white, tracking: 0pt)[#num],
          ))
        },
        {
          show regex("\p{Han}"): set text(stroke: (paint: accent, thickness: 0.35pt, join: "round", cap: "round"))
          text(font: finex-cover-fonts, size: 14pt, weight: "bold", fill: accent, tracking: 0.03em)[#it.body]
        },
        finex-spark(tint(accent, 70%)),
      ),
    )
    place(bottom + left, dx: 12pt, dy: 2.5pt,
      pencil-line(length: 58pt, stroke-color: tint(accent, 52%), width: 0.75pt, seed: num + 3, amp: 0.35pt))
  })
}

#show heading.where(level: 2): it => {
  v(7pt, weak: true)
  block(sticky: true, below: 5pt,
    text(font: finex-hand-fonts, size: 11.5pt, weight: "bold", fill: finex-blue)[
      #if it.numbering != none [#counter(heading).display() ]#it.body
    ]
  )
}

#show heading.where(level: 3): it => {
  v(5pt, weak: true)
  block(sticky: true, below: 4pt,
    text(font: finex-hand-fonts, size: 10.5pt, weight: "bold", fill: finex-sage-dark)[#it.body]
  )
}

// =====================================================================
// Cover Page (Page 1)
// =====================================================================
#page(
  paper: "a4",
  margin: 0pt,
  fill: finex-cream,
  header: none,
  footer: none,
  background: {
$if(cover-image)$
    image("$cover-image$", width: 100%, height: 100%, fit: "cover")
$endif$
  },
)[
  // Top editorial wordmark
  #place(top + left, dx: 35mm, dy: 30mm, {
    text(font: finex-hand-fonts, size: 32pt, weight: "bold", fill: finex-ink)[FINEX]
    v(-6pt)
    text(font: finex-hand-fonts, size: 12.5pt, fill: finex-muted, tracking: 0.06em)[RESEARCH, WITH A LITTLE WARMTH]
    v(-2pt)
    pencil-line(length: 44mm, stroke-color: tint(finex-blue, 72%), width: 1.8pt, seed: 42, amp: 0.45pt)
  })

  // Main cover title block in open upper-middle canvas area
  // Match chunky rounded Comic Sans MS weight on YouYuan CJK glyphs via rounded stroke.
  #place(top + left, dx: 35mm, dy: 76mm, box(width: 140mm, {
    set par(justify: false, leading: 0.8em)
    {
      show regex("\p{Han}"): set text(stroke: (paint: finex-ink, thickness: 1.25pt, join: "round", cap: "round"))
      text(font: finex-cover-fonts, size: 35pt, weight: "bold", fill: finex-ink, tracking: 0.04em)[$title$]
    }
$if(subtitle)$
    v(8pt)
    {
      show regex("\p{Han}"): set text(stroke: (paint: finex-ink, thickness: 0.35pt, join: "round", cap: "round"))
      text(font: finex-cover-fonts, size: 17pt, fill: finex-ink, tracking: 0.03em)[$subtitle$]
    }
$endif$
    v(18pt)
    text(font: finex-cover-fonts, size: 13.5pt, fill: finex-muted, tracking: 0.02em)[$for(author)$$author$$sep$ · $endfor$]
$if(date)$
    v(3pt)
    text(font: finex-cover-fonts, size: 13pt, fill: finex-muted, tracking: 0.02em)[$date$]
$endif$
  }))
]

// =====================================================================
// Running Page Layout (TOC + Report Body)
// =====================================================================
#set page(
  paper: "a4",
  fill: finex-paper,
  margin: (top: 26mm, bottom: 23mm, left: 23mm, right: 23mm),
  background: finex-page-background(),
  header-ascent: 8mm,
  footer-descent: 8mm,
  header: grid(
    columns: (1fr, 1fr),
    align: (left + bottom, right + bottom),
    text(font: finex-hand-fonts, size: 8.5pt, fill: finex-muted)[$header-left$],
    text(font: finex-hand-fonts, size: 8.5pt, fill: finex-muted)[$header-right$],
  ),
  footer: grid(
    columns: (1fr, 1fr, 1fr),
    align: (left + top, center + top, right + top),
    text(font: finex-hand-fonts, size: 8.5pt, fill: finex-muted)[$footer-left$],
    text(font: finex-hand-fonts, size: 8.5pt, fill: finex-muted)[$footer-center$],
    context rotate(-4deg, box(
      fill: tint(finex-honey, 38%),
      radius: 2.5pt,
      inset: (x: 5.5pt, y: 2pt),
      text(font: finex-hand-fonts, size: 8.5pt, fill: finex-ink)[#counter(page).display()],
    )),
  ),
)
#counter(page).update(1)

// =====================================================================
// Optional Rating Card & Table of Contents Page
// =====================================================================
$if(finex-rating)$
#{
  let rating-str = "$finex-rating$"
  let (r-accent, r-bg, r-border, r-badge-bg) = if rating-str == "买入" or rating-str == "增持" {
    (finex-sage-dark, tint(finex-mint, 14%), tint(finex-sage-dark, 30%), tint(finex-mint, 32%))
  } else if rating-str == "卖出" {
    (finex-clay, tint(finex-peach, 20%), tint(finex-clay, 32%), tint(finex-peach, 48%))
  } else if rating-str == "持有" {
    (finex-blue, tint(finex-blue, 8%), tint(finex-blue, 30%), tint(finex-blue, 18%))
  } else {
    (finex-muted, tint(finex-cream, 85%), tint(finex-muted, 30%), tint(finex-cream, 100%))
  }
  block(
    width: 100%,
    breakable: false,
    fill: r-bg,
    stroke: (paint: r-border, thickness: 0.8pt),
    radius: 10pt,
    inset: (x: 18pt, y: 15pt),
    below: 26pt,
    grid(
      columns: (auto, 1pt, 1fr),
      column-gutter: 16pt,
      align: horizon,
      box(
        fill: r-badge-bg,
        radius: 8pt,
        inset: (x: 18pt, y: 11pt),
        align(center, stack(
          dir: ttb,
          spacing: 6pt,
          text(size: 8.5pt, fill: r-accent, tracking: 0.08em)[FINEX 评级],
          {
            show regex("\p{Han}"): set text(stroke: (paint: r-accent, thickness: 0.65pt, join: "round", cap: "round"))
            text(font: finex-cover-fonts, size: 22pt, weight: "bold", fill: r-accent, tracking: 0.08em)[#rating-str]
          },
        )),
      ),
      line(start: (0pt, 0pt), end: (0pt, 40pt), stroke: (paint: r-border, thickness: 0.75pt)),
      {
        set par(justify: false, leading: 0.78em, spacing: 0.45em)
        text(size: 10.2pt, weight: "bold", fill: finex-ink)[
          未来 6 至 12 个月相对沪深 300
$if(finex-rating-excess)$
          #h(2pt)
          #text(fill: r-accent)[$finex-rating-excess$]（预期）
$else$
          （缺少可用的超额涨跌幅测算）
$endif$
        ]
        linebreak()
        v(3pt)
        text(size: 9pt, fill: finex-muted)[评级分档参考中信证券 · 结合四维研究结果综合研判]
      },
    ),
  )
}
$endif$

$if(toc)$
#block(width: 100%, below: 16pt, {
  set par(justify: false)
  grid(
    columns: (auto, 1fr),
    column-gutter: 10pt,
    align: horizon,
    {
      show regex("\p{Han}"): set text(stroke: (paint: finex-ink, thickness: 0.45pt, join: "round", cap: "round"))
      text(font: finex-cover-fonts, size: 17pt, weight: "bold", fill: finex-ink, tracking: 0.06em)[$if(toc-title)$$toc-title$$else$阅读目录$endif$]
    },
    text(font: finex-hand-fonts, size: 9.5pt, fill: finex-muted, tracking: 0.1em)[CONTENTS],
  )
  v(4pt)
  pencil-line(length: 100%, stroke-color: tint(finex-muted, 38%), width: 0.75pt, seed: 19, amp: 0.3pt)
})

#show outline.entry: it => {
  let el = it.element
  let lvl = el.level
  let loc = el.location()
  let nums = counter(heading).at(loc)
  let page-num = counter(page).at(loc).first()
  let palette = (
    (finex-sage-dark, tint(finex-mint, 26%)),
    (finex-blue, tint(finex-blue, 12%)),
    (finex-plum, tint(finex-lilac, 45%)),
    (finex-clay, tint(finex-peach, 46%)),
  )
  if lvl == 1 {
    let n = if nums.len() > 0 { nums.first() } else { 1 }
    let (accent, wash) = palette.at(calc.rem(calc.max(n - 1, 0), 4))
    let badge-label = if n < 10 { "0" + str(n) } else { str(n) }
    link(loc, block(width: 100%, above: 9pt, below: 9pt, {
      set par(justify: false)
      grid(
        columns: (auto, auto, 1fr, auto),
        column-gutter: 10pt,
        align: horizon,
        box(
          width: 24pt,
          fill: wash,
          radius: 4pt,
          inset: (y: 3pt),
          align(center, text(font: finex-hand-fonts, size: 9pt, weight: "bold", fill: accent)[#badge-label]),
        ),
        text(size: 11pt, weight: "medium", fill: finex-ink, tracking: 0.025em)[#el.body],
        line(length: 100%, stroke: (paint: tint(finex-muted, 42%), thickness: 0.75pt, dash: (0.8pt, 3.8pt), cap: "round")),
        text(font: finex-hand-fonts, size: 10pt, weight: "bold", fill: accent)[#page-num],
      )
    }))
  } else {
    link(loc, block(width: 100%, above: 4pt, below: 4pt, inset: (left: 34pt), {
      set par(justify: false)
      grid(
        columns: (auto, 1fr, auto),
        column-gutter: 8pt,
        align: horizon,
        text(size: 9.8pt, fill: finex-muted, tracking: 0.02em)[#el.body],
        line(length: 100%, stroke: (paint: tint(finex-muted, 24%), thickness: 0.5pt, dash: ("dot", 3pt))),
        text(font: finex-hand-fonts, size: 9.2pt, fill: finex-muted)[#page-num],
      )
    }))
  }
}

#outline(
  title: none,
  depth: $if(toc-depth)$$toc-depth$$else$2$endif$,
)
#pagebreak(weak: true)
$endif$

// =====================================================================
// Report Body
// =====================================================================
$body$
