/**
 * The fields the CLI reads from BRF Manager's MCP tool responses, named as in each tool's published
 * `outputSchema` (see docs/api.md). There are no index signatures, so a misspelled field is a type
 * error; `--json` still prints every field the server sent.
 */

export interface CooperativeSummary {
  id: string;
  name?: string | null;
  orgNumber?: number | null;
  orgType?: string | null;
  city?: string | null;
}

export interface CooperativeOverview extends CooperativeSummary {
  address?: string | null;
  numberOfApartments?: number | null;
  numberOfProperties?: number | null;
  status?: string | null;
}

export interface UserProfile {
  id: string;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface BoardMember {
  userId: string;
  name?: string | null;
  role?: string | null;
  email?: string | null;
}

export interface BoardMeeting {
  id: string;
  title?: string | null;
  meetingDate?: string | null;
  status?: string | null;
  publishedAt?: string | null;
}

export interface BoardMeetingDetails extends BoardMeeting {
  actions?: { title: string; status?: string | null; responsibleName?: string | null; dueDate?: string | null }[];
}

export interface CooperativeDocument {
  id: string;
  fileName?: string | null;
  originalName?: string | null;
  documentCategory?: string | null;
  year?: number | null;
  createdAt?: string | null;
}

export interface DocumentDownload {
  id: string;
  fileName?: string | null;
  originalName?: string | null;
  downloadUrl?: string | null;
}

export interface TaskItem {
  id: string;
  title?: string | null;
  description?: string | null;
  status?: string | null;
  priority?: string | null;
  dueAt?: string | null;
  assigneeName?: string | null;
}

export interface MaintenancePlan {
  id: string;
  name?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  startYear?: number | null;
  endYear?: number | null;
  isActive?: boolean | null;
}

export interface MaintenanceAction {
  id: string;
  actionType?: string | null;
  componentName?: string | null;
  specificationDisplayName?: string | null;
  plannedDate?: string | null;
  status?: string | null;
  costActual?: number | null;
  estimatedCost?: number | null;
}

export interface LoanItem {
  id: string;
  lender?: string | null;
  loanNumber?: string | null;
  principal?: number | null;
  interestRate?: number | null;
  maturityDate?: string | null;
}

export interface BudgetItem {
  id: string;
  year?: number | null;
  fiscalYearLabel?: string | null;
  annualFees?: number | null;
  annualRentalResidential?: number | null;
  annualRentalCommercial?: number | null;
  annualOtherIncome?: number | null;
  annualOperatingOpex?: number | null;
  annualAdminOpex?: number | null;
}

export interface PropertyItem {
  id: string;
  name?: string | null;
  designation?: string | null;
  address?: string | null;
  city?: string | null;
}

export interface BuildingItem {
  id: string;
  name?: string | null;
  streetAddress?: string | null;
  city?: string | null;
  addresses?: { id: string; address: string }[];
}

export interface AreaItem {
  id: string;
  name?: string | null;
  objectType?: string | null;
  floor?: string | null;
  rooms?: number | null;
  sizeSqm?: number | null;
}

export interface ComponentItem {
  id: string;
  name?: string | null;
  status?: string | null;
  units?: number | null;
  unitType?: string | null;
  installedAt?: string | null;
  lastMaintenanceAt?: string | null;
}

export interface IncidentItem {
  id: string;
  title?: string | null;
  description?: string | null;
  status?: string | null;
  priority?: string | null;
  category?: string | null;
  locationText?: string | null;
  createdAt?: string | null;
}

export interface WorkOrderItem {
  id: string;
  subject?: string | null;
  status?: string | null;
  supplierName?: string | null;
  dueDate?: string | null;
}

export interface AgreementItem {
  id: string;
  supplierName?: string | null;
  agreementType?: string | null;
  status?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  yearlyCost?: number | null;
}

export interface AgreementDetails extends AgreementItem {
  noticePeriodMonths?: number | null;
  notes?: string | null;
}

export interface ProjectItem {
  id: string;
  title?: string | null;
  status?: string | null;
  ownerName?: string | null;
  nextTaskTitle?: string | null;
}

export interface ProjectDetails extends ProjectItem {
  description?: string | null;
  propertyName?: string | null;
  checkpointTitle?: string | null;
  checkpointDueAt?: string | null;
}

export interface ComplianceRequirement {
  id: string;
  name?: string | null;
  category?: string | null;
  status?: string | null;
  nextInspectionDate?: string | null;
}

function field(value: unknown, key: string): unknown {
  return value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
}

function unexpected(key: string): Error {
  return new Error(
    `Unexpected response from BRF Manager: '${key}' is missing. The CLI may be out of date; try 'brfmanager-cli update'.`,
  );
}

/** The array under `key`. Throws when it's missing, so a changed API never looks like an empty list. */
export function extractList<T>(value: unknown, key: string): T[] {
  const list = field(value, key);
  if (!Array.isArray(list)) throw unexpected(key);
  return list as T[];
}

/** A list tool's response: the rows, plus everything the server sent (totals, paging) for `--json`. */
export interface ListResult<T> {
  items: T[];
  raw: unknown;
}

export function listResult<T>(raw: unknown, key: string): ListResult<T> {
  return { items: extractList<T>(raw, key), raw };
}

/** The object under `key`: detail tools wrap their result, e.g. `{ task: {...} }`. */
export function extractObject<T extends object>(value: unknown, key: string): T {
  const obj = field(value, key);
  if (!obj || typeof obj !== "object") throw unexpected(key);
  return obj as T;
}
