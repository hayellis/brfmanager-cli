import { Command } from "commander";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { getDocumentDownload, listDocuments } from "../api/brfmanager.js";
import type { CooperativeDocument } from "../api/models.js";
import { renderTable } from "../output.js";
import {
  type DataFlags,
  cooperativeCommand,
  cooperativeContext,
  dash,
  formatDate,
  oneLine,
  parseId,
  parsePositiveInt,
  printJson,
} from "./shared.js";

export function formatDocumentRow(d: CooperativeDocument): string[] {
  return [
    d.id,
    oneLine(d.fileName ?? d.name ?? d.title, 44),
    dash(d.documentCategory ?? d.category),
    dash(d.folderName),
    formatDate(d.updatedAt ?? d.createdAt),
  ];
}

/** Rejects download URLs that aren't HTTPS (pre-signed Supabase/S3 storage URLs). */
export function assertDownloadUrl(rawUrl: string): URL {
  const url = new URL(rawUrl);
  if (url.protocol !== "https:") {
    throw new Error(`Refusing non-HTTPS download URL: ${url.protocol}`);
  }
  return url;
}

export function documentsCommand(): Command {
  return cooperativeCommand("documents")
    .description("List or search documents in the cooperative.")
    .option("-q, --query <text>", "search documents by name or text")
    .option("--category <category>", "filter by document category")
    .option("--limit <n>", "maximum number of documents", parsePositiveInt)
    .action(async (flags: DataFlags & { query?: string; category?: string; limit?: number }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const docs = await listDocuments(client, cooperativeId, {
        query: flags.query,
        documentCategory: flags.category,
        limit: flags.limit,
      });
      if (flags.json) return printJson(docs);
      if (docs.length === 0) {
        console.log("No documents found.");
        return;
      }
      console.log(renderTable(["ID", "Name", "Category", "Folder", "Updated"], docs.map(formatDocumentRow)));
    });
}

export function downloadCommand(): Command {
  return cooperativeCommand("download")
    .description("Download a cooperative document (or print its download metadata with --json).")
    .argument("<documentId>", "document ID (from 'brfmanager-cli documents')", parseId)
    .option("-o, --output <file>", "destination file path (defaults to the document's filename in the current directory)")
    .option("--text", "include extracted text when using --json")
    .action(async (documentId: string, flags: DataFlags & { output?: string; text?: boolean }) => {
      const { client, cooperativeId, http } = await cooperativeContext(flags);
      const info = await getDocumentDownload(client, cooperativeId, documentId, { includeText: flags.text });
      if (flags.json) return printJson(info);

      const urlStr = info.downloadUrl ?? info.url;
      if (typeof urlStr !== "string" || !urlStr) {
        throw new Error("BRF Manager did not return a download URL for this document.");
      }
      const url = assertDownloadUrl(urlStr);
      // Pre-signed storage URLs must NOT receive the BRF Manager bearer token.
      const res = await http.fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`Download failed with HTTP ${res.status}.`);
      const bytes = Buffer.from(await res.arrayBuffer());
      const defaultName = path.basename((info.fileName ?? info.name ?? `${documentId}.bin`).replace(/[/\\]/g, "_"));
      const dest = flags.output ?? defaultName;
      await writeFile(dest, bytes);
      console.log(`Saved ${dest} (${bytes.length} bytes).`);
    });
}
