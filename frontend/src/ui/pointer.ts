interface PointerLike {
  readonly clientX: number;
  readonly clientY: number;
}

/**
 * Up to Chrome 127, `getBoundingClientRect()` ignores CSS `zoom` while pointer
 * coordinates include it. `currentCSSZoom` arrived together with the fix.
 */
function legacyZoom(element: Element): number {
  if ("currentCSSZoom" in element) return 1;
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
export function pointerPosition(event: PointerLike, element: Element): { x: number; y: number } {
  const { left, top, width, height } = element.getBoundingClientRect();
  const zoom = legacyZoom(element);
  return {
    x: (event.clientX / zoom - left) / (width || 1),
    y: (event.clientY / zoom - top) / (height || 1),
  };
}
