import { extractText, getDocumentProxy, getMeta } from "unpdf";

export const PDF_SIGNATURE = "%PDF";
const SCREENSHOT_HINT =
  "Open it in the profile browser (follow the browser skill), take a screenshot, and read the screenshot.";

export interface ExtractedPdf {
  readonly title?: string;
  readonly pages: readonly string[];
}

export function isPdf(bytes: Uint8Array): boolean {
  return Buffer.from(bytes.subarray(0, PDF_SIGNATURE.length)).toString("latin1") === PDF_SIGNATURE;
}

export async function extractPdf(bytes: Uint8Array): Promise<ExtractedPdf> {
  const document = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });

  try {
    const [{ text }, { info }] = await Promise.all([extractText(document), getMeta(document)]);
    const title = typeof info.Title === "string" ? info.Title.trim() : "";

    return { ...(title !== "" ? { title } : {}), pages: text };
  } finally {
    await document.loadingTask.destroy();
  }
}

function hasText(page: string): boolean {
  return page.trim() !== "";
}

export function formatPdfText(pdf: ExtractedPdf): string {
  if (!pdf.pages.some(hasText)) {
    return `[This PDF has ${pdf.pages.length} page(s) but no text layer, so it is probably scanned. ${SCREENSHOT_HINT}]`;
  }

  return pdf.pages
    .map((page, index) => {
      const body = hasText(page)
        ? page.trim()
        : `[This page has no text layer, so it is probably scanned. ${SCREENSHOT_HINT}]`;

      return `--- Page ${index + 1} ---\n${body}`;
    })
    .join("\n\n");
}
