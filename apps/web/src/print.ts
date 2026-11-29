/**
 * Prints one sheet of the lab (an observation table, a circuit diagram) and
 * nothing else: the sheet is put at the end of the page, everything else is
 * hidden while it prints (app.css), and the sheet goes once printing is done.
 * Nothing leaves the device; the browser's own print dialog also saves a PDF.
 */
export function printSheet(sheet: HTMLElement): void {
  sheet.classList.add('print-sheet');
  document.body.append(sheet);
  const root = document.documentElement;
  root.classList.add('printing');
  const done = () => {
    root.classList.remove('printing');
    sheet.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}

/** An element with text, for building a sheet without writing markup by hand. */
export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (text !== undefined) made.textContent = text;
  if (className) made.className = className;
  return made;
}
