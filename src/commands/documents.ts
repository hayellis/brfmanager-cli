import { Command, InvalidArgumentError } from "commander";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { getDocumentDownload, listDocuments } from "../api/brfmanager.js";
import {
  type CooperativeFile,
  type DocumentMetadataPatch,
  hasDocumentMetadataUpdates,
  listAllCooperativeFiles,
  updateCooperativeFile,
} from "../api/documentBrowser.js";
import { type CooperativeDocument, type DocumentDownload, extractObject } from "../api/models.js";
import {
  type DataFlags,
  cooperativeCommand,
  cooperativeContext,
  dash,
  formatDate,
  keyValues,
  oneLine,
  parseId,
  parsePositiveInt,
  printJson,
  printList,
} from "./shared.js";

export function formatDocumentRow(d: CooperativeDocument): string[] {
  return [
    d.id,
    oneLine(d.originalName ?? d.fileName, 44),
    dash(d.documentCategory),
    dash(d.year),
    formatDate(d.createdAt),
  ];
}

export function formatBrowserFileRow(f: CooperativeFile): string[] {
  return [
    f.fileId,
    oneLine(f.fileName, 44),
    oneLine(f.folderPath, 24),
    dash(f.documentCategory),
    dash(f.relatedYear),
    formatDate(f.createdAt),
  ];
}

export function parseDocumentYear(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1900 || n > 2100) {
    throw new InvalidArgumentError(`'${value}' must be a 4-digit year (1900–2100).`);
  }
  return n;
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
    .option(
      "--all",
      "list all files via the paginated document browser API (no 50-item cap, includes folders, descriptions, years & content hashes)",
    )
    .option("--folder-id <id>", "filter by folder ID (uses the document browser API)", parseId)
    .action(
      async (
        flags: DataFlags & { query?: string; category?: string; limit?: number; all?: boolean; folderId?: string },
      ) => {
        const { client, cooperativeId } = await cooperativeContext(flags);
        if (flags.all || flags.folderId) {
          const files = await listAllCooperativeFiles(client, cooperativeId, {
            query: flags.query,
            category: flags.category,
            folderId: flags.folderId,
            limit: flags.limit,
          });
          printList(
            files,
            flags.json,
            "No documents found.",
            ["ID", "Name", "Folder", "Category", "Year", "Created"],
            formatBrowserFileRow,
          );
          return;
        }
        const docs = await listDocuments(client, cooperativeId, {
          query: flags.query,
          documentCategory: flags.category,
          limit: flags.limit,
        });
        printList(docs, flags.json, "No documents found.", ["ID", "Name", "Category", "Year", "Created"], formatDocumentRow);
      },
    );
}

export function updateDocumentCommand(): Command {
  return cooperativeCommand("update-document")
    .alias("rename-document")
    .description("Update a cooperative document's metadata or rename it while preserving all other fields.")
    .argument("<fileId>", "document file ID (from 'brfmanager-cli documents --all')", parseId)
    .option("--name <fileName>", "new file name")
    .option("--year <year>", "related year (integer, e.g. 2024)", parseDocumentYear)
    .option("--description <text>", "document description")
    .option("--category <category>", "document category (e.g. protokoll)")
    .option("--folder-id <id>", "target folder ID", parseId)
    .option("--visibility <visibility>", "portal visibility (e.g. board_internal)")
    .action(
      async (
        fileId: string,
        flags: DataFlags & {
          name?: string;
          year?: number;
          description?: string;
          category?: string;
          folderId?: string;
          visibility?: string;
        },
      ) => {
        const patch: DocumentMetadataPatch = {
          fileName: flags.name,
          relatedYear: flags.year,
          description: flags.description,
          documentCategory: flags.category,
          folderId: flags.folderId,
          portalVisibility: flags.visibility,
        };
        if (!hasDocumentMetadataUpdates(patch)) {
          throw new Error(
            "Specify at least one field to update: --name, --year, --description, --category, --folder-id, or --visibility.",
          );
        }
        const { client, cooperativeId } = await cooperativeContext(flags);
        const result = await updateCooperativeFile(client, cooperativeId, fileId, patch);
        if (flags.json) return printJson(result.payload);
        console.log(
          keyValues([
            ["ID", result.payload.fileId],
            ["Name", result.payload.fileName],
            ["Category", result.payload.documentCategory],
            ["Year", result.payload.relatedYear],
            ["Folder", result.folderPath ?? result.payload.folderId],
            ["Visibility", result.payload.portalVisibility],
            ["Description", result.payload.description],
          ]),
        );
      },
    );
}

export function downloadCommand(): Command {
  return cooperativeCommand("download")
    .description("Download a cooperative document (or print its download metadata with --json).")
    .argument("<documentId>", "document ID (from 'brfmanager-cli documents')", parseId)
    .option("-o, --output <file>", "destination file path, overwritten if it exists (default: the document's filename in the current directory, never overwritten)")
    .option("--text", "include extracted text when using --json")
    .action(async (documentId: string, flags: DataFlags & { output?: string; text?: boolean }) => {
      const { client, cooperativeId, http } = await cooperativeContext(flags);
      // The server includes the text unless told not to.
      const info = await getDocumentDownload(client, cooperativeId, documentId, { includeText: flags.text ?? false });
      if (flags.json) return printJson(info);

      if (info.document === null) throw new Error(`No document with ID '${documentId}' found.`);
      const doc = extractObject<DocumentDownload>(info, "document");
      const urlStr = doc.downloadUrl;
      if (!urlStr) {
        throw new Error("BRF Manager did not return a download URL for this document.");
      }
      const url = assertDownloadUrl(urlStr);
      // Pre-signed storage URLs must NOT receive the BRF Manager bearer token.
      const res = await http.fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`Download failed with HTTP ${res.status}.`);
      const bytes = Buffer.from(await res.arrayBuffer());
      const defaultName = path.basename((doc.originalName ?? doc.fileName ?? `${documentId}.bin`).replace(/[/\\]/g, "_"));
      const dest = flags.output ?? defaultName;
      // The server chose the default name, so it must not replace a file; -o is the user's own choice.
      await writeFile(dest, bytes, { flag: flags.output ? "w" : "wx" }).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== "EEXIST") throw err;
        throw new Error(`'${dest}' already exists. Use -o <file> to save under another name, or -o with this name to overwrite it.`);
      });
      console.log(`Saved ${dest} (${bytes.length} bytes).`);
    });
}
