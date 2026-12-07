// New vertical splits start at 50:50. Move their boundary to 90:10 once.
// The measured diff body excludes its 30px pane header; both panes have one.
export function shellResizeDelta(diffHeight, header = 30, gap = 8) {
  if (!Number.isFinite(diffHeight) || diffHeight <= 0) return null;
  return Math.round(0.4 * (2 * (diffHeight + header) + gap));
}
