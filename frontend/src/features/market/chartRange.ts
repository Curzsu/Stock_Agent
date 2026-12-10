type LogicalRange = { from: number; to: number };

export function constrainRange(range: LogicalRange, count: number, canLoadEarlier = false): LogicalRange {
  if (canLoadEarlier) {
    const to = Math.min(count - 0.5, range.to);
    return { from: range.from - (range.to - to), to };
  }
  const span = Math.min(range.to - range.from, count);
  const to = Math.min(count - 0.5, Math.max(span - 0.5, range.to));
  return { from: to - span, to };
}

export function zoomFromRight(range: LogicalRange, delta: number, count: number, canLoadEarlier = false): LogicalRange {
  const factor = Math.exp(Math.max(-400, Math.min(delta, 400)) * 0.001);
  const span = Math.max(Math.min(2, count), (range.to - range.from) * factor);
  const from = range.to - span;
  return constrainRange({ from: canLoadEarlier ? from : Math.max(-0.5, from), to: range.to }, count, canLoadEarlier);
}
