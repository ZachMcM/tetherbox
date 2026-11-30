import { constants } from "node:fs";
import { access, open, readFile } from "node:fs/promises";
import {
  createReadToolDefinition,
  defineTool,
  detectSupportedImageMimeTypeFromFile,
  type ReadOperations,
} from "@earendil-works/pi-coding-agent";
import { extractPdf, formatPdfText, isPdf, PDF_SIGNATURE } from "./pdf.ts";

async function readFileWithPdfText(path: string): Promise<Buffer> {
  const bytes = await readFile(path);

  return isPdf(bytes) ? Buffer.from(formatPdfText(await extractPdf(bytes))) : bytes;
}

async function* streamFileWithPdfText(path: string): AsyncIterable<Uint8Array> {
  const handle = await open(path, "r");

  try {
    const { buffer, bytesRead } = await handle.read({
      buffer: Buffer.alloc(PDF_SIGNATURE.length),
      position: 0,
    });

    if (isPdf(buffer.subarray(0, bytesRead))) {
      yield await readFileWithPdfText(path);

      return;
    }

    const stats = await handle.stat();
    const end = stats.isFile() && stats.size > 0 ? stats.size - 1 : undefined;

    yield* handle.createReadStream({ start: 0, end, autoClose: false });
  } finally {
    await handle.close();
  }
}

const pdfAwareOperations: ReadOperations = {
  readFile: readFileWithPdfText,
  createReadStream: streamFileWithPdfText,
  access: (path) => access(path, constants.R_OK),
  detectImageMimeType: detectSupportedImageMimeTypeFromFile,
};

export function createPdfAwareReadTool(cwd: string) {
  const piRead = createReadToolDefinition(cwd, { operations: pdfAwareOperations });

  return defineTool({
    ...piRead,
    description: `${piRead.description} PDFs are returned as extracted text with "--- Page N ---" markers, and offset/limit apply to those lines.`,
  });
}
