/** What can show a bubble: text the CSS cuts (`truncate`), or an element that says what to show. */
export const TIP_SELECTOR = ".truncate, [data-tip]";

/** The nearest element at or above `target` that may need a bubble. */
export function tipTarget(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>(TIP_SELECTOR) : null;
}

/** Part of the text is hidden by the element's width (an ellipsis is drawn). */
export function isTruncated(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth + 1;
}

/**
 * What the bubble says: `data-tip` when the element has one (the full path of a file shown by
 * its name, say), else its own `title`, else its text.
 */
export function tipText(el: HTMLElement): string {
  const given = el.dataset.tip ?? el.getAttribute("title");
  if (given) return given;
  return (el.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** The bubble is set in a monospace font when the text it explains is. */
export const isMono = (el: HTMLElement): boolean => el.closest(".font-mono") !== null;

/**
 * Where to put a bubble of `size` for an element at `rect`: under it, at its left edge, moved
 * back inside the window; above it when there is no room below.
 */
export function placeTip(
  rect: Pick<DOMRect, "left" | "top" | "bottom">,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 8,
): { x: number; y: number } {
  const x = Math.max(margin, Math.min(rect.left, viewport.width - size.width - margin));
  const below = rect.bottom + 6;
  const y =
    below + size.height > viewport.height - margin
      ? Math.max(margin, rect.top - size.height - 6)
      : below;
  return { x, y };
}
