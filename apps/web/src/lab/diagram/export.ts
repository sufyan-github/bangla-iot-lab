import { printSheet } from '../../print';
import { downloadBlob } from '../csv';

/**
 * The notebook diagram (D-121) as a file or on paper. On screen its colours
 * are the page's own (CSS variables, set to black on white for the notebook
 * view); a file has no page around it, so they are written out as colours.
 */

/** The notebook's colours: ink and paper. Any other colour of the page is ink. */
const NOTEBOOK: Record<string, string> = {
  '--color-surface': '#ffffff',
  '--color-paper': '#ffffff',
  '--color-amber-soft': '#ffffff',
};

/** The text with every `var(--color-…)` written as the notebook's colour for it. */
export function literalColours(text: string): string {
  return text.replace(
    /var\((--color-[a-z-]+)\)/g,
    (_, name: string) => NOTEBOOK[name] ?? '#000000',
  );
}

/** The drawing as an SVG file of its own, at its natural size, black on white. */
export function standaloneSvg(svg: SVGSVGElement): string {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const [, , width, height] = (copy.getAttribute('viewBox') ?? '0 0 0 0').split(' ');
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', width!);
  copy.setAttribute('height', height!);
  copy.setAttribute('color', '#000000');
  copy.removeAttribute('class');
  copy.removeAttribute('style');
  // What is only there for the screen (the logic sheet's grid dots) stays off the paper.
  for (const skipped of copy.querySelectorAll('[data-print="skip"]')) skipped.remove();
  // Paper behind it, so it is white wherever it is opened.
  const paper = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  paper.setAttribute('width', '100%');
  paper.setAttribute('height', '100%');
  paper.setAttribute('fill', '#ffffff');
  copy.insertBefore(paper, copy.firstChild);
  return literalColours(new XMLSerializer().serializeToString(copy));
}

export function downloadSvg(svg: SVGSVGElement, name: string): void {
  downloadBlob(`${name}.svg`, new Blob([standaloneSvg(svg)], { type: 'image/svg+xml' }));
}

/** How many pixels a PNG has for each unit of the drawing: sharp enough to print. */
const PNG_SCALE = 3;

/** The drawing as a picture (PNG), for a document or a message. */
export async function downloadPng(svg: SVGSVGElement, name: string): Promise<void> {
  const text = standaloneSvg(svg);
  const [, , width, height] = (svg.getAttribute('viewBox') ?? '0 0 0 0').split(' ').map(Number);
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width! * PNG_SCALE);
    canvas.height = Math.round(height! * PNG_SCALE);
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob) downloadBlob(`${name}.png`, blob);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Prints the drawing alone, the width of the page. */
export function printDiagram(svg: SVGSVGElement): void {
  const sheet = document.createElement('section');
  sheet.className = 'print-diagram';
  sheet.innerHTML = standaloneSvg(svg);
  printSheet(sheet);
}
