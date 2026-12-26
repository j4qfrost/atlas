const sequence = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'b',
  'a'
];

/** Track only progress, not typed text. Leave scrolling and other shortcuts alone. */
export function konami(launch: () => void) {
  let index = 0;
  return (event: KeyboardEvent) => {
    const target = event.target;
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      (target instanceof Element &&
        target.closest('input, textarea, select, [contenteditable], [role="textbox"]'))
    ) {
      index = 0;
      return;
    }
    if (event.repeat || event.key === 'Shift') return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (key === sequence[index]) index++;
    else if (key === 'ArrowUp') index = index === 2 ? 2 : 1;
    else index = 0;
    if (index === sequence.length) {
      index = 0;
      launch();
    }
  };
}
