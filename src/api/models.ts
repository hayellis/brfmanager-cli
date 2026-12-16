/** Loosely-typed models for BRF Manager MCP tool responses (extra backend fields are preserved for --json). */

export interface CooperativeSummary {
  id: string;
  name?: string | null;
  orgNumber?: string | null;
  organizationNumber?: string | null;
  city?: string | null;
  address?: string | null;
  municipality?: string | null;
  apartmentsCount?: number | null;
  role?: string | null;
  [key: string]: unknown;
}

export interface UserProfile {
  id?: string | null;
  name?: string | null;
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  role?: string | null;
  [key: string]: unknown;
}

export interface BoardMember {
  id?: string;
  name?: string | null;
  fullName?: string | null;
  role?: string | null;
  title?: string | null;
  email?: string | null;
  phone?: string | null;
  [key: string]: unknown;
}

export interface BoardMeeting {
  id: string;
  title?: string | null;
  name?: string | null;
  date?: string | null;
  meetingDate?: string | null;
  scheduledAt?: string | null;
  status?: string | null;
  location?: string | null;
  [key: string]: unknown;
}

export interface CooperativeDocument {
  id: string;
  name?: string | null;
  fileName?: string | null;
  title?: string | null;
  category?: string | null;
  documentCategory?: string | null;
  folderName?: string | null;
  sizeBytes?: number | null;
  fileSize?: number | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  downloadUrl?: string | null;
  url?: string | null;
  [key: string]: unknown;
}

export interface TaskItem {
  id: string;
  title?: string | null;
  name?: string | null;
  status?: string | null;
  priority?: string | null;
  category?: string | null;
  dueDate?: string | null;
  assigneeName?: string | null;
  cooperativeName?: string | null;
  [key: string]: unknown;
}

export interface MaintenancePlan {
  id: string;
  name?: string | null;
  title?: string | null;
  startYear?: number | null;
  endYear?: number | null;
  horizonYears?: number | null;
  status?: string | null;
  isActive?: boolean | null;
  actionsCount?: number | null;
  [key: string]: unknown;
}

export interface MaintenanceAction {
  id: string;
  title?: string | null;
  name?: string | null;
  plannedYear?: number | null;
  plannedDate?: string | null;
  status?: string | null;
  baseCost?: number | null;
  estimatedCost?: number | null;
  costActual?: number | null;
  category?: string | null;
  componentName?: string | null;
  [key: string]: unknown;
}

export interface LoanItem {
  id: string;
  lender?: string | null;
  bank?: string | null;
  loanNumber?: string | null;
  amount?: number | null;
  principal?: number | null;
  interestRate?: number | null;
  maturityDate?: string | null;
  bindingEndDate?: string | null;
  [key: string]: unknown;
}

export interface BudgetItem {
  id: string;
  name?: string | null;
  year?: number | null;
  status?: string | null;
  totalIncome?: number | null;
  totalExpenses?: number | null;
  [key: string]: unknown;
}

export interface PropertyItem {
  id: string;
  name?: string | null;
  designation?: string | null;
  municipality?: string | null;
  address?: string | null;
  [key: string]: unknown;
}

export interface BuildingItem {
  id: string;
  name?: string | null;
  address?: string | null;
  buildYear?: number | null;
  totalArea?: number | null;
  [key: string]: unknown;
}

export interface AreaItem {
  id: string;
  name?: string | null;
  designation?: string | null;
  kind?: string | null;
  objectType?: string | null;
  areaSqm?: number | null;
  [key: string]: unknown;
}

export interface ComponentItem {
  id: string;
  name?: string | null;
  category?: string | null;
  buildingName?: string | null;
  condition?: string | null;
  installedAtYear?: number | null;
  [key: string]: unknown;
}

export interface IncidentItem {
  id: string;
  title?: string | null;
  subject?: string | null;
  status?: string | null;
  priority?: string | null;
  category?: string | null;
  createdAt?: string | null;
  reportedBy?: string | null;
  [key: string]: unknown;
}

export interface WorkOrderItem {
  id: string;
  title?: string | null;
  status?: string | null;
  supplierName?: string | null;
  contractorName?: string | null;
  createdAt?: string | null;
  dueDate?: string | null;
  [key: string]: unknown;
}

export interface AgreementItem {
  id: string;
  name?: string | null;
  title?: string | null;
  supplierName?: string | null;
  vendor?: string | null;
  category?: string | null;
  status?: string | null;
  endDate?: string | null;
  annualCost?: number | null;
  [key: string]: unknown;
}

export interface ProjectItem {
  id: string;
  name?: string | null;
  title?: string | null;
  status?: string | null;
  budget?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  [key: string]: unknown;
}

export interface ComplianceRequirement {
  id: string;
  name?: string | null;
  title?: string | null;
  category?: string | null;
  status?: string | null;
  nextDueDate?: string | null;
  lastInspectionDate?: string | null;
  [key: string]: unknown;
}

/** Extracts an array from either a bare array response or a wrapped `{items|data|...}` object. */
export function extractList<T>(value: unknown, ...keys: string[]): T[] {
  if (Array.isArray(value)) return value as T[];
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const k of [...keys, "items", "data", "results"]) {
      if (Array.isArray(obj[k])) return obj[k] as T[];
    }
  }
  return [];
}
