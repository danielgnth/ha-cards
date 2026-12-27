import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
// It announces itself, so that this needs no worker with an address of its own.
import "pdfjs-dist/legacy/build/pdf.worker.mjs";

export const openPdfDocument = (data: ArrayBuffer) => getDocument({ data }).promise;
