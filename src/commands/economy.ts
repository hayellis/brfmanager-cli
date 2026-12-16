import { Command } from "commander";
import {
  getBalanceSheet,
  getFinancialOverview,
  getIncomeStatement,
  listBudgets,
  listLoans,
} from "../api/brfmanager.js";
import type { BudgetItem, LoanItem } from "../api/models.js";
import { renderTable } from "../output.js";
import {
  type DataFlags,
  cooperativeCommand,
  cooperativeContext,
  dash,
  formatDate,
  formatSek,
  oneLine,
  parseId,
  printJson,
} from "./shared.js";

export function formatLoanRow(l: LoanItem): string[] {
  const rate = typeof l.interestRate === "number" ? `${l.interestRate}%` : "-";
  return [
    l.id,
    oneLine(l.lender ?? l.bank, 28),
    dash(l.loanNumber),
    formatSek(l.principal ?? l.amount),
    rate,
    formatDate(l.bindingEndDate ?? l.maturityDate),
  ];
}

export function formatBudgetRow(b: BudgetItem): string[] {
  return [
    b.id,
    dash(b.year),
    oneLine(b.name, 36),
    dash(b.status),
    formatSek(b.totalIncome),
    formatSek(b.totalExpenses),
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
      if (flags.json) return printJson(loans);
      if (loans.length === 0) {
        console.log("No loans found.");
        return;
      }
      console.log(renderTable(["ID", "Lender", "Loan #", "Principal", "Rate", "Binding End"], loans.map(formatLoanRow)));
    });
}

export function budgetsCommand(): Command {
  return cooperativeCommand("budgets")
    .description("List budgets for the cooperative.")
    .action(async (flags: DataFlags) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const budgets = await listBudgets(client, cooperativeId);
      if (flags.json) return printJson(budgets);
      if (budgets.length === 0) {
        console.log("No budgets found.");
        return;
      }
      console.log(renderTable(["ID", "Year", "Name", "Status", "Income", "Expenses"], budgets.map(formatBudgetRow)));
    });
}

export function incomeStatementCommand(): Command {
  return cooperativeCommand("income-statement")
    .description("Show income statement (resultaträkning) for the cooperative.")
    .option("--year-id <id>", "financial year ID", parseId)
    .action(async (flags: DataFlags & { yearId?: string }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const data = await getIncomeStatement(client, cooperativeId, flags.yearId);
      printJson(data);
    });
}

export function balanceSheetCommand(): Command {
  return cooperativeCommand("balance-sheet")
    .description("Show balance sheet (balansräkning) for the cooperative.")
    .option("--year-id <id>", "financial year ID", parseId)
    .action(async (flags: DataFlags & { yearId?: string }) => {
      const { client, cooperativeId } = await cooperativeContext(flags);
      const data = await getBalanceSheet(client, cooperativeId, flags.yearId);
      printJson(data);
    });
}
