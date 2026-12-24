interface PointerLike {
  readonly clientX: number;
  readonly clientY: number;
}

/** How much CSS `zoom` enlarges an element, including that of everything around it. */
export function effectiveZoom(element: Element): number {
  if ("currentCSSZoom" in element) return Number(element.currentCSSZoom) || 1;
  let zoom = 1;
  let node: Node | null = element;
  while (node) {
    if (node instanceof Element) zoom *= Number(getComputedStyle(node).zoom) || 1;
    node =
      node instanceof ShadowRoot ? node.host : ((node as Element).assignedSlot ?? node.parentNode);
  }
  return zoom;
}

/** Where a pointer is within an element: 0 is its left or top edge, 1 the opposite one. */
export type PointerTracker = (event: PointerLike) => { x: number; y: number };

/**
 * For the time of one press. Looks up the zoom only once, which is slow in old browsers.
 *
 * Up to Chrome 127, `getBoundingClientRect()` ignores CSS `zoom` while pointer
 * coordinates include it. `currentCSSZoom` arrived together with the fix.
 */
export function trackPointer(element: Element): PointerTracker {
  const zoom = "currentCSSZoom" in element ? 1 : effectiveZoom(element);
  return (event) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return {
      x: (event.clientX / zoom - left) / (width || 1),
      y: (event.clientY / zoom - top) / (height || 1),
    };
  };
}

export const pointerPosition = (event: PointerLike, element: Element): { x: number; y: number } =>
  trackPointer(element)(event);
