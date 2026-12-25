let open = 0;

/** Counts a popup that makes everything else inert. Returns what to call once it is gone. */
export function modalOpened(): () => void {
  open++;
  return () => {
    open--;
  };
}

/** Whether something outside of popups can be seen but not touched, if at all. */
export const isModalOpen = (): boolean => open > 0;
