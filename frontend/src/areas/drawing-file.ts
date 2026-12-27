/** Enough to tell thin lines from thick ones on a whole sheet. */
const LONGEST = 4200;

export interface DrawingFile {
  readonly pages: number;
  /** One page as a picture on white paper. Pages count from 1. */
  page(number: number): Promise<HTMLCanvasElement>;
  /** Forgets it. */
  close(): void;
}

/** Opens a picture or a PDF. Throws if it is neither. */
export async function openDrawing(file: File): Promise<DrawingFile> {
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  return isPdf ? openPdf(file) : openPicture(file);
}

function paper(
  width: number,
  height: number,
): readonly [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No canvas");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return [canvas, context];
}

async function openPicture(file: File): Promise<DrawingFile> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    const scale = Math.min(1, LONGEST / Math.max(width, height));
    const [canvas, context] = paper(width * scale, height * scale);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { pages: 1, page: () => Promise.resolve(canvas), close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The library for PDFs is large, so it is only loaded for them. */
async function openPdf(file: File): Promise<DrawingFile> {
  const { openPdfDocument } = await import("./drawing-pdf");
  const pdf = await openPdfDocument(await file.arrayBuffer());
  return {
    pages: pdf.numPages,
    close: () => void pdf.loadingTask.destroy(),
    page: async (number) => {
      const page = await pdf.getPage(number);
      const size = page.getViewport({ scale: 1 });
      if (!(size.width > 0 && size.height > 0)) throw new Error("Empty page");
      const viewport = page.getViewport({ scale: LONGEST / Math.max(size.width, size.height) });
      const [canvas, context] = paper(viewport.width, viewport.height);
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      page.cleanup();
      return canvas;
    },
  };
}

export interface Frame {
  /** Shares of the width and of the height, from 0 to 1. */
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** A quarter turn clockwise. */
export function quarterTurned(source: HTMLCanvasElement): HTMLCanvasElement {
  const [canvas, context] = paper(source.height, source.width);
  context.translate(canvas.width, 0);
  context.rotate(Math.PI / 2);
  context.drawImage(source, 0, 0);
  return canvas;
}

/** What is inside of the frame, turned a little so that its walls are straight. */
export function cutOut(
  source: HTMLCanvasElement,
  frame: Frame,
  degrees: number,
): HTMLCanvasElement {
  const width = (frame.x1 - frame.x0) * source.width;
  const height = (frame.y1 - frame.y0) * source.height;
  const [canvas, context] = paper(width, height);
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((-degrees * Math.PI) / 180);
  context.drawImage(
    source,
    -frame.x0 * source.width - width / 2,
    -frame.y0 * source.height - height / 2,
  );
  return canvas;
}

export function pictureOf(canvas: HTMLCanvasElement): {
  readonly width: number;
  readonly height: number;
  readonly dark: Uint8Array;
} {
  const { width, height } = canvas;
  const data = canvas.getContext("2d")?.getImageData(0, 0, width, height).data;
  const dark = new Uint8Array(width * height);
  if (!data) return { width, height, dark };
  for (let i = 0; i < dark.length; i++) {
    const [red, green, blue] = [data[i * 4] ?? 0, data[i * 4 + 1] ?? 0, data[i * 4 + 2] ?? 0];
    dark[i] = 255 - Math.round(red * 0.3 + green * 0.59 + blue * 0.11);
  }
  return { width, height, dark };
}

export const toJpeg = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("No picture"))),
      "image/jpeg",
      0.85,
    );
  });
