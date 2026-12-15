type VerticalBounds = { top: number; bottom: number };

/** Reveal a field and its error without recentering an already visible field. */
export function acquisitionScrollDelta(viewport: VerticalBounds, field: VerticalBounds): number {
  const top = viewport.top + 16;
  const bottom = viewport.bottom - 16;
  if (field.top < top || field.bottom - field.top > bottom - top) return field.top - top;
  if (field.bottom > bottom) return field.bottom - bottom;
  return 0;
}
