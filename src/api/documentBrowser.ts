import type { BrfManagerClient } from "./client.js";
import type { ListResult } from "./models.js";

/** Raw `fileData` payload returned inside `options.listDocumentBrowserItems` items. */
export interface RawCooperativeFileData {
  id: string;
  cooperative_id?: string | null;
  file_name?: string | null;
  original_name?: string | null;
  description?: string | null;
  document_category?: string | null;
  supplier_id?: string | null;
  related_year?: number | null;
  valid_until?: string | null;
  responsible_person?: string | null;
  folder_id?: string | null;
  portal_visibility?: string | null;
  portal_target_type?: string | null;
  portal_target_id?: string | null;
  member_access_level?: string | null;
  tenant_access_level?: string | null;
  evidence_content_hash?: string | null;
  file_size?: number | null;
  file_type?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface DocumentBrowserItem {
  type: string;
  id: string;
  name?: string | null;
  folderId?: string | null;
  folderPath?: string | null;
  fileId?: string | null;
  fileKind?: string | null;
  fileSize?: number | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  archivedAt?: string | null;
  fileData?: RawCooperativeFileData | null;
}

export interface DocumentBrowserTotals {
  activeFileCount?: number;
  archivedFileCount?: number;
  activeTotalSize?: number;
}

export interface DocumentBrowserPage {
  items: DocumentBrowserItem[];
  totalCount: number;
  totals?: DocumentBrowserTotals;
}

/** Normalized cooperative file returned by the paginated document browser API. */
export interface CooperativeFile {
  id: string;
  fileId: string;
  cooperativeId: string;
  fileName: string;
  originalName: string | null;
  description: string | null;
  documentCategory: string | null;
  supplierId: string | null;
  relatedYear: number | null;
  validUntil: string | null;
  responsiblePerson: string | null;
  folderId: string | null;
  folderPath: string | null;
  portalVisibility: string | null;
  portalTargetType: string | null;
  portalTargetId: string | null;
  memberAccessLevel: string | null;
  tenantAccessLevel: string | null;
  evidenceContentHash: string | null;
  fileSize: number | null;
  fileType: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface DocumentMetadataPatch {
  fileName?: string;
  relatedYear?: number | null;
  description?: string | null;
  documentCategory?: string | null;
  folderId?: string | null;
  portalVisibility?: string | null;
}

/** Exact input payload expected by `POST /api/trpc/options.updateCooperativeFile`. */
export interface UpdateCooperativeFilePayload {
  fileId: string;
  cooperativeId: string;
  fileName: string;
  description: string | null;
  documentCategory: string | null;
  supplierId: string | null;
  relatedYear: number | null;
  validUntil: string | null;
  responsiblePerson: string | null;
  folderId: string | null;
  portalVisibility: string | null;
  portalTargetType: string | null;
  portalTargetId: string | undefined;
  memberAccessLevel: string | undefined;
  tenantAccessLevel: string | undefined;
}

export interface UpdateCooperativeFileResult {
  payload: UpdateCooperativeFilePayload;
  folderPath: string | null;
}

export interface ListDocumentBrowserPageOptions {
  cooperativeId: string;
  parentFolderId?: string | null;
  view?: "folder" | "search" | "trash";
  search?: string;
  category?: string | null;
  sortBy?: string;
  sortDirection?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

export interface ListAllCooperativeFilesOptions {
  query?: string;
  category?: string;
  folderId?: string;
  limit?: number;
  pageSize?: number;
}

const DEFAULT_PAGE_SIZE = 100;
const MAX_PAGE_SIZE = 100;

/** Normalizes a document browser item into a `CooperativeFile`, or returns `null` for non-file entries (e.g. folders). */
export function normalizeBrowserFile(item: DocumentBrowserItem, cooperativeId: string): CooperativeFile | null {
  if (item.type !== "file" || !item.fileData) return null;
  const fd = item.fileData;
  const fileId = fd.id || item.fileId || item.id;
  return {
    id: fileId,
    fileId,
    cooperativeId: fd.cooperative_id ?? cooperativeId,
    fileName: fd.file_name ?? item.name ?? "",
    originalName: fd.original_name ?? null,
    description: fd.description ?? null,
    documentCategory: fd.document_category ?? null,
    supplierId: fd.supplier_id ?? null,
    relatedYear: fd.related_year ?? null,
    validUntil: fd.valid_until ?? null,
    responsiblePerson: fd.responsible_person ?? null,
    folderId: fd.folder_id ?? item.folderId ?? null,
    folderPath: item.folderPath ?? null,
    portalVisibility: fd.portal_visibility ?? null,
    portalTargetType: fd.portal_target_type ?? null,
    portalTargetId: fd.portal_target_id ?? null,
    memberAccessLevel: fd.member_access_level ?? null,
    tenantAccessLevel: fd.tenant_access_level ?? null,
    evidenceContentHash: fd.evidence_content_hash ?? null,
    fileSize: fd.file_size ?? item.fileSize ?? null,
    fileType: fd.file_type ?? null,
    createdAt: fd.created_at ?? item.createdAt ?? null,
    updatedAt: fd.updated_at ?? item.updatedAt ?? null,
  };
}

/** Returns true when at least one metadata field in `patch` is explicitly provided. */
export function hasDocumentMetadataUpdates(patch: DocumentMetadataPatch): boolean {
  return (
    patch.fileName !== undefined ||
    patch.relatedYear !== undefined ||
    patch.description !== undefined ||
    patch.documentCategory !== undefined ||
    patch.folderId !== undefined ||
    patch.portalVisibility !== undefined
  );
}

/**
 * Merges a partial metadata update onto a file's current `fileData` so every field
 * not explicitly overridden is preserved 1-to-1 when calling `options.updateCooperativeFile`.
 */
export function buildUpdateCooperativeFilePayload(
  current: RawCooperativeFileData,
  cooperativeId: string,
  patch: DocumentMetadataPatch,
): UpdateCooperativeFilePayload {
  return {
    fileId: current.id,
    cooperativeId: current.cooperative_id ?? cooperativeId,
    fileName: patch.fileName !== undefined ? patch.fileName : (current.file_name ?? ""),
    description: patch.description !== undefined ? patch.description : (current.description ?? null),
    documentCategory:
      patch.documentCategory !== undefined ? patch.documentCategory : (current.document_category ?? null),
    supplierId: current.supplier_id ?? null,
    relatedYear: patch.relatedYear !== undefined ? patch.relatedYear : (current.related_year ?? null),
    validUntil: current.valid_until ?? null,
    responsiblePerson: current.responsible_person ?? null,
    folderId: patch.folderId !== undefined ? patch.folderId : (current.folder_id ?? null),
    portalVisibility:
      patch.portalVisibility !== undefined ? patch.portalVisibility : (current.portal_visibility ?? null),
    portalTargetType: current.portal_target_type ?? null,
    portalTargetId: current.portal_target_id ?? undefined,
    memberAccessLevel: current.member_access_level ?? undefined,
    tenantAccessLevel: current.tenant_access_level ?? undefined,
  };
}

/** Fetches one page from `GET /api/trpc/options.listDocumentBrowserItems`. */
export async function listDocumentBrowserPage(
  client: BrfManagerClient,
  opts: ListDocumentBrowserPageOptions,
): Promise<DocumentBrowserPage> {
  const pageSize = Math.min(Math.max(1, opts.pageSize ?? DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);
  const page = await client.trpcQuery<DocumentBrowserPage>("options.listDocumentBrowserItems", {
    cooperativeId: opts.cooperativeId,
    parentFolderId: opts.parentFolderId ?? null,
    view: opts.view ?? "search",
    search: opts.search ?? "",
    category: opts.category ?? null,
    fileKinds: [],
    sortBy: opts.sortBy ?? "name",
    sortDirection: opts.sortDirection ?? "asc",
    page: opts.page ?? 1,
    pageSize,
  });
  if (!page || !Array.isArray(page.items)) {
    throw new Error(
      "Unexpected response from BRF Manager: 'items' is missing from options.listDocumentBrowserItems.",
    );
  }
  return page;
}

/**
 * Paginates `options.listDocumentBrowserItems` across all pages to return every file in a cooperative
 * (beyond the 50-item MCP cap), complete with folder paths, descriptions, years, and content hashes.
 */
export async function listAllCooperativeFiles(
  client: BrfManagerClient,
  cooperativeId: string,
  opts: ListAllCooperativeFilesOptions = {},
): Promise<ListResult<CooperativeFile>> {
  const pageSize = Math.min(Math.max(1, opts.pageSize ?? DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);
  const view = opts.folderId ? "folder" : "search";
  const files: CooperativeFile[] = [];
  const seenIds = new Set<string>();
  let page = 1;
  let seenItems = 0;
  let totalCount = 0;
  let totals: DocumentBrowserTotals | undefined;
  let hasMore = false;

  while (true) {
    const res = await listDocumentBrowserPage(client, {
      cooperativeId,
      parentFolderId: opts.folderId ?? null,
      view,
      search: opts.query ?? "",
      category: opts.category ?? null,
      page,
      pageSize,
    });
    if (res.totals) totals = res.totals;
    if (typeof res.totalCount === "number") totalCount = res.totalCount;

    let hitLimitWithExtraOnPage = false;
    for (const item of res.items) {
      const normalized = normalizeBrowserFile(item, cooperativeId);
      if (!normalized || seenIds.has(normalized.fileId)) continue;
      if (opts.limit !== undefined && files.length >= opts.limit) {
        hitLimitWithExtraOnPage = true;
        break;
      }
      seenIds.add(normalized.fileId);
      files.push(normalized);
    }

    seenItems += res.items.length;
    const morePages = res.items.length > 0 && seenItems < totalCount;
    if (opts.limit !== undefined && files.length >= opts.limit) {
      hasMore = hitLimitWithExtraOnPage || morePages;
      break;
    }
    if (!morePages) break;
    page++;
  }

  return {
    items: files,
    raw: {
      files,
      totalCount: hasMore ? (totals?.activeFileCount ?? totalCount) : files.length,
      hasMore,
      ...(totals ? { totals } : {}),
    },
  };
}

/** Finds a single cooperative file and its raw `fileData` by ID across all browser pages. */
export async function findCooperativeFile(
  client: BrfManagerClient,
  cooperativeId: string,
  fileId: string,
  opts: { pageSize?: number } = {},
): Promise<{ file: CooperativeFile; raw: RawCooperativeFileData } | null> {
  const pageSize = Math.min(Math.max(1, opts.pageSize ?? DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);
  let page = 1;
  let seenItems = 0;

  while (true) {
    const res = await listDocumentBrowserPage(client, {
      cooperativeId,
      parentFolderId: null,
      view: "search",
      search: "",
      category: null,
      page,
      pageSize,
    });

    for (const item of res.items) {
      if (item.type !== "file" || !item.fileData) continue;
      const matches = item.fileData.id === fileId || item.fileId === fileId || item.id === fileId;
      if (!matches) continue;
      const file = normalizeBrowserFile(item, cooperativeId);
      if (file) return { file, raw: item.fileData };
    }

    seenItems += res.items.length;
    if (res.items.length === 0 || seenItems >= (res.totalCount ?? 0)) return null;
    page++;
  }
}

/**
 * Updates a cooperative file's metadata via `POST /api/trpc/options.updateCooperativeFile`.
 * Always fetches the current file first and preserves every field not explicitly provided in `patch`.
 */
export async function updateCooperativeFile(
  client: BrfManagerClient,
  cooperativeId: string,
  fileId: string,
  patch: DocumentMetadataPatch,
): Promise<UpdateCooperativeFileResult> {
  if (!hasDocumentMetadataUpdates(patch)) {
    throw new Error(
      "Specify at least one field to update: --name, --year, --description, --category, --folder-id, or --visibility.",
    );
  }
  if (patch.fileName !== undefined && !patch.fileName.trim()) {
    throw new Error("File name cannot be empty.");
  }

  const found = await findCooperativeFile(client, cooperativeId, fileId);
  if (!found) {
    throw new Error(`No document with ID '${fileId}' found.`);
  }

  const payload = buildUpdateCooperativeFilePayload(found.raw, cooperativeId, patch);
  await client.trpcMutation<null>(
    "options.updateCooperativeFile",
    payload as unknown as Record<string, unknown>,
  );

  const folderChanged = patch.folderId !== undefined && patch.folderId !== found.file.folderId;
  return {
    payload,
    folderPath: folderChanged ? null : found.file.folderPath,
  };
}
