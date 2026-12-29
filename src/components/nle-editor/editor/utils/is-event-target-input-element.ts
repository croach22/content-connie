export const isEventTargetInputElement = (
  e: KeyboardEvent | ClipboardEvent,
) => {
  return (
    (e.target instanceof HTMLInputElement && e.target.type !== "range") ||
    e.target instanceof HTMLTextAreaElement ||
    e.target instanceof HTMLSelectElement
  );
};

// For single-letter shortcuts: also true inside contenteditable text, where
// isEventTargetInputElement alone would let the letter both type and fire.
export const isEventTargetTextEntry = (e: KeyboardEvent) => {
  if (isEventTargetInputElement(e)) {
    return true;
  }
  const target = e.target;
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest('[contenteditable="true"], [role="textbox"]') !== null)
  );
};

// For arrow-key shortcuts: true where the arrows already move something
// (a slider's value, the highlight in an open menu or list).
export const isEventTargetArrowNavigable = (e: KeyboardEvent) => {
  const target = e.target;
  return (
    target instanceof HTMLElement &&
    ((target instanceof HTMLInputElement && target.type === "range") ||
      target.closest(
        '[role="menu"], [role="listbox"], [role="slider"], [role="dialog"], [role="tablist"], [role="radiogroup"], [role="tree"]',
      ) !== null)
  );
};
