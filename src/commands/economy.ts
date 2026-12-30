import { Command } from "commander";
import {
  getBalanceSheet,
  getFinancialOverview,
  getIncomeStatement,
  listBudgets,
  listLoans,
} from "../api/brfmanager.js";
import type { BudgetItem, LoanItem } from "../api/models.js";
import {
  type DataFlags,
  cooperativeCommand,
  cooperativeContext,
  dash,
  formatDate,
  formatSek,
  oneLine,
  parsePositiveInt,
  printJson,
  printList,
} from "./shared.js";

export function formatLoanRow(l: LoanItem): string[] {
  const rate = typeof l.interestRate === "number" ? `${l.interestRate}%` : "-";
  return [
    l.id,
    oneLine(l.lender, 28),
    dash(l.loanNumber),
    formatSek(l.principal),
    rate,
    formatDate(l.maturityDate),
  ];
}

/** The sum of the amounts that are set, or null when none are. */
function total(...amounts: (number | null | undefined)[]): number | null {
  const set = amounts.filter((a) => typeof a === "number");
  return set.length ? set.reduce((sum, a) => sum + a, 0) : null;
}

export function formatBudgetRow(b: BudgetItem): string[] {
  return [
    b.id,
    dash(b.fiscalYearLabel ?? b.year),
    formatSek(total(b.annualFees, b.annualRentalResidential, b.annualRentalCommercial, b.annualOtherIncome)),
    formatSek(total(b.annualOperatingOpex, b.annualAdminOpex)),
  ];
}

export function financialsCommand(): Command {
  return cooperativeCommand("financials")
    .description("Show financial overview for the cooperative.")
    .action(async (flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const data = await getFinancialOverview(client, cooperativeId);
      printJson(data);
    });
}

export function loansCommand(): Command {
  return cooperativeCommand("loans")
    .description("List loans (lånestock) for the cooperative.")
    .action(async (flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const loans = await listLoans(client, cooperativeId);
      printList(loans, flags.json, "No loans found.", ["ID", "Lender", "Loan #", "Principal", "Rate", "Matures"], formatLoanRow);
    });
}

export function budgetsCommand(): Command {
  return cooperativeCommand("budgets")
    .description("List budgets for the cooperative.")
    .action(async (flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const budgets = await listBudgets(client, cooperativeId);
      printList(budgets, flags.json, "No budgets found.", ["ID", "Year", "Income", "Operating Costs"], formatBudgetRow);
    });
}

export function incomeStatementCommand(): Command {
  return cooperativeCommand("income-statement")
    .description("Show income statement (resultaträkning) for the cooperative.")
    .option("--year-id <id>", "financial year ID, a number (from 'brfmanager-cli mcp list_financial_years')", parsePositiveInt)
    .action(async (flags: DataFlags & { yearId?: number }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const data = await getIncomeStatement(client, cooperativeId, flags.yearId);
      printJson(data);
    });
}

export function balanceSheetCommand(): Command {
  return cooperativeCommand("balance-sheet")
    .description("Show balance sheet (balansräkning) for the cooperative.")
    .option("--year-id <id>", "financial year ID, a number (from 'brfmanager-cli mcp list_financial_years')", parsePositiveInt)
    .action(async (flags: DataFlags & { yearId?: number }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const data = await getBalanceSheet(client, cooperativeId, flags.yearId);
      printJson(data);
    });
}
