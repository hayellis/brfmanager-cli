import type { BrfManagerClient } from "./client.js";
import type {
  AgreementItem,
  AreaItem,
  BoardMeeting,
  BoardMember,
  BudgetItem,
  BuildingItem,
  ComplianceRequirement,
  ComponentItem,
  CooperativeDocument,
  CooperativeSummary,
  IncidentItem,
  ListResult,
  LoanItem,
  MaintenanceAction,
  MaintenancePlan,
  ProjectDetails,
  ProjectItem,
  PropertyItem,
  TaskItem,
  WorkOrderItem,
} from "./models.js";
import { listResult } from "./models.js";

/** Read-only wrappers around BRF Manager's MCP tools (https://www.brfmanager.se/api/mcp). */

export const getConnectionStatus = (client: BrfManagerClient) =>
  client.callTool<Record<string, unknown>>("get_connection_status");

export const getUserProfile = (client: BrfManagerClient) =>
  client.callTool<Record<string, unknown>>("get_user_profile");

export async function searchCooperatives(
  client: BrfManagerClient,
  opts: { query?: string; limit?: number } = {},
): Promise<ListResult<CooperativeSummary>> {
  const res = await client.callTool<unknown>("search_cooperatives", opts);
  return listResult<CooperativeSummary>(res, "cooperatives");
}

export const getCooperativeOverview = (client: BrfManagerClient, cooperativeId: string) =>
  client.callTool<Record<string, unknown>>("get_cooperative_overview", { cooperativeId });

export const getYearOverview = (
  client: BrfManagerClient,
  cooperativeId: string,
  opts: { year?: number; status?: string; limit?: number } = {},
) => client.callTool<Record<string, unknown>>("get_year_overview", { cooperativeId, ...opts });

export async function listBoardMembers(client: BrfManagerClient, cooperativeId: string): Promise<ListResult<BoardMember>> {
  const res = await client.callTool<unknown>("list_board_members", { cooperativeId });
  return listResult<BoardMember>(res, "boardMembers");
}

export async function listBoardMeetings(
  client: BrfManagerClient,
  cooperativeId: string,
  opts: { limit?: number } = {},
): Promise<ListResult<BoardMeeting>> {
  const res = await client.callTool<unknown>("list_board_meetings", { cooperativeId, ...opts });
  return listResult<BoardMeeting>(res, "meetings");
}

export const getBoardMeetingDetails = (client: BrfManagerClient, cooperativeId: string, meetingId: string) =>
  client.callTool<Record<string, unknown>>("get_board_meeting_details", { cooperativeId, meetingId });

export async function listDocuments(
  client: BrfManagerClient,
  cooperativeId: string,
  opts: { query?: string; documentCategory?: string; limit?: number } = {},
): Promise<ListResult<CooperativeDocument>> {
  const res = await client.callTool<unknown>("list_cooperative_documents", { cooperativeId, ...opts });
  return listResult<CooperativeDocument>(res, "documents");
}

export const getDocumentDownload = (
  client: BrfManagerClient,
  cooperativeId: string,
  documentId: string,
  opts: { includeText?: boolean } = {},
) => client.callTool<Record<string, unknown>>("get_cooperative_document_download", { cooperativeId, documentId, ...opts });

export async function listTasks(
  client: BrfManagerClient,
  opts: { cooperativeId?: string; status?: string; priority?: string; search?: string; limit?: number } = {},
): Promise<ListResult<TaskItem>> {
  const res = await client.callTool<unknown>("list_tasks", opts);
  return listResult<TaskItem>(res, "tasks");
}

export const getTaskDetails = (client: BrfManagerClient, taskId: string) =>
  client.callTool<Record<string, unknown>>("get_task_details", { taskId });

export async function listMaintenancePlans(client: BrfManagerClient, cooperativeId: string): Promise<ListResult<MaintenancePlan>> {
  const res = await client.callTool<unknown>("list_maintenance_plans", { cooperativeId });
  return listResult<MaintenancePlan>(res, "plans");
}

export async function listMaintenanceActions(
  client: BrfManagerClient,
  maintenancePlanId: string,
  opts: { limit?: number; page?: number; pageSize?: number } = {},
): Promise<ListResult<MaintenanceAction>> {
  const res = await client.callTool<unknown>("list_maintenance_actions", { maintenancePlanId, ...opts });
  return listResult<MaintenanceAction>(res, "actions");
}

export const getFinancialOverview = (client: BrfManagerClient, cooperativeId: string) =>
  client.callTool<Record<string, unknown>>("get_financial_overview", { cooperativeId });

export async function listLoans(client: BrfManagerClient, cooperativeId: string): Promise<ListResult<LoanItem>> {
  const res = await client.callTool<unknown>("list_loans", { cooperativeId });
  return listResult<LoanItem>(res, "loans");
}

export async function listBudgets(client: BrfManagerClient, cooperativeId: string): Promise<ListResult<BudgetItem>> {
  const res = await client.callTool<unknown>("list_budgets", { cooperativeId });
  return listResult<BudgetItem>(res, "budgets");
}

export const listFinancialYears = (client: BrfManagerClient, cooperativeId: string) =>
  client.callTool<unknown>("list_financial_years", { cooperativeId });

export const getIncomeStatement = (client: BrfManagerClient, cooperativeId: string, financialYearId?: number) =>
  client.callTool<Record<string, unknown>>("get_income_statement", { cooperativeId, financialYearId });

export const getBalanceSheet = (client: BrfManagerClient, cooperativeId: string, financialYearId?: number) =>
  client.callTool<Record<string, unknown>>("get_balance_sheet", { cooperativeId, financialYearId });

export async function listProperties(client: BrfManagerClient, cooperativeId: string): Promise<ListResult<PropertyItem>> {
  const res = await client.callTool<unknown>("list_properties", { cooperativeId });
  return listResult<PropertyItem>(res, "properties");
}

export async function listBuildings(client: BrfManagerClient, cooperativeId: string): Promise<ListResult<BuildingItem>> {
  const res = await client.callTool<unknown>("list_buildings", { cooperativeId });
  return listResult<BuildingItem>(res, "buildings");
}

export async function listAreas(
  client: BrfManagerClient,
  cooperativeId: string,
  opts: { buildingId?: string; kind?: string } = {},
): Promise<ListResult<AreaItem>> {
  const res = await client.callTool<unknown>("list_areas", { cooperativeId, ...opts });
  return listResult<AreaItem>(res, "areas");
}

export async function listComponents(
  client: BrfManagerClient,
  cooperativeId: string,
  opts: { buildingId?: string; searchQuery?: string; limit?: number } = {},
): Promise<ListResult<ComponentItem>> {
  const res = await client.callTool<unknown>("list_components", { cooperativeId, ...opts });
  return listResult<ComponentItem>(res, "components");
}

export async function listIncidents(
  client: BrfManagerClient,
  cooperativeId: string,
  opts: { status?: string[]; priority?: string[]; search?: string; limit?: number } = {},
): Promise<ListResult<IncidentItem>> {
  const res = await client.callTool<unknown>("list_incidents", { cooperativeId, ...opts });
  return listResult<IncidentItem>(res, "incidents");
}

export const getIncident = (client: BrfManagerClient, incidentId: string) =>
  client.callTool<Record<string, unknown>>("get_incident", { incidentId });

export async function listWorkOrders(
  client: BrfManagerClient,
  cooperativeId: string,
  opts: { status?: string[]; limit?: number } = {},
): Promise<ListResult<WorkOrderItem>> {
  const res = await client.callTool<unknown>("list_work_orders", { cooperativeId, ...opts });
  return listResult<WorkOrderItem>(res, "workOrders");
}

export async function searchAgreements(
  client: BrfManagerClient,
  cooperativeId: string,
  opts: { query?: string; limit?: number } = {},
): Promise<ListResult<AgreementItem>> {
  const res = await client.callTool<unknown>("search_agreements", { cooperativeId, ...opts });
  return listResult<AgreementItem>(res, "agreements");
}

export const getAgreementDetails = (client: BrfManagerClient, agreementId: string) =>
  client.callTool<Record<string, unknown>>("get_agreement_details", { agreementId });

export async function listProjects(
  client: BrfManagerClient,
  opts: { cooperativeId?: string; status?: string; search?: string; limit?: number } = {},
): Promise<ListResult<ProjectItem>> {
  const res = await client.callTool<unknown>("list_projects", opts);
  return listResult<ProjectItem>(res, "projects");
}

export const getProjectDetails = (client: BrfManagerClient, cooperativeId: string, projectId: string) =>
  client.callTool<ProjectDetails>("get_project_details", { cooperativeId, projectId });

export const getParkingOverview = (client: BrfManagerClient, cooperativeId: string) =>
  client.callTool<Record<string, unknown>>("get_parking_overview", { cooperativeId });

export async function listComplianceRequirements(
  client: BrfManagerClient,
  cooperativeId: string,
  opts: { category?: string; status?: string } = {},
): Promise<ListResult<ComplianceRequirement>> {
  const res = await client.callTool<unknown>("list_compliance_requirements", { cooperativeId, ...opts });
  return listResult<ComplianceRequirement>(res, "requirements");
}
