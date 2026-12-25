const open = new Set<string>();

/** Remembers whose video runs, wherever it was opened. Returns what to call once it ends. */
export function cameraOpened(entityId: string): () => void {
  open.add(entityId);
  return () => {
    open.delete(entityId);
  };
}

export const isCameraOpen = (entityId: string): boolean => open.has(entityId);
