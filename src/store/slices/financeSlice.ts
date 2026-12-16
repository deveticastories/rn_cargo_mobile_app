import { createSlice } from "@reduxjs/toolkit";
import { errorMessage } from "@/api/client";
import { financeService, type FundInput } from "@/services/financeService";
import type { CreditNoteEntry, DailyExpense, Invoice, LoadStatus, PettyCashSummary, ReceiptEntry } from "@/types";
import { createAppAsyncThunk } from "../thunk";
import { cacheHydrated } from "../cacheActions";

interface FinanceState {
  invoices: Invoice[];
  receipts: ReceiptEntry[];
  expenses: DailyExpense[];
  creditNotes: CreditNoteEntry[];
  /** Petty cash totals from cargo-backend; null until first loaded. */
  pettyCash: PettyCashSummary | null;
  status: LoadStatus;
  error: string | null;
}

const initialState: FinanceState = {
  invoices: [],
  receipts: [],
  expenses: [],
  creditNotes: [],
  pettyCash: null,
  status: "idle",
  error: null,
};

/**
 * Loads the finance lists and petty cash totals side by side. One failing list (e.g. a role
 * without access) shouldn't blank the others, so each settles independently.
 */
export const fetchFinance = createAppAsyncThunk("finance/fetch", async (_: void, { getState }) => {
  const prev = getState().finance;
  const [invoices, receipts, expenses, creditNotes, pettyCash] = await Promise.allSettled([
    financeService.listInvoices(),
    financeService.listReceipts(),
    financeService.listExpenses(),
    financeService.listCreditNotes(),
    financeService.getPettyCash(),
  ]);
  if (creditNotes.status === "rejected") console.log("[funds] GET /credit-notes failed", errorMessage(creditNotes.reason, "unknown error"));
  if (pettyCash.status === "rejected") console.log("[funds] GET /petty-cash failed", errorMessage(pettyCash.reason, "unknown error"));
  const failed = [invoices, receipts, expenses, creditNotes, pettyCash].find((r) => r.status === "rejected") as
    | PromiseRejectedResult
    | undefined;
  // The Finance screen shows no warning banner, so a failed list is only reported here.
  if (failed) console.log("[finance] load failed", errorMessage(failed.reason, "Some finance data couldn't be loaded."));
  return {
    invoices: invoices.status === "fulfilled" ? invoices.value : prev.invoices,
    receipts: receipts.status === "fulfilled" ? receipts.value : prev.receipts,
    expenses: expenses.status === "fulfilled" ? expenses.value : prev.expenses,
    creditNotes: creditNotes.status === "fulfilled" ? creditNotes.value : prev.creditNotes,
    pettyCash: pettyCash.status === "fulfilled" ? pettyCash.value : prev.pettyCash,
    error: failed ? errorMessage(failed.reason, "Some finance data couldn't be loaded.") : null,
  };
});

export const addExpense = createAppAsyncThunk(
  "finance/addExpense",
  async (
    body: { date: string; type: string; paymentType: string; amount: number; description?: string },
    { dispatch, rejectWithValue }
  ) => {
    try {
      await financeService.createExpense(body);
      await dispatch(fetchFinance());
    } catch (err) {
      return rejectWithValue(errorMessage(err, "Couldn't save the expense."));
    }
  }
);

/** Adds money to petty cash (a credit note), or edits a fund entry when `id` is given, then re-reads the finance lists. */
export const addFund = createAppAsyncThunk(
  "finance/addFund",
  async ({ id, ...body }: FundInput & { id?: string }, { dispatch, rejectWithValue }) => {
    try {
      if (id) await financeService.updateCreditNote(id, body);
      else await financeService.createCreditNote(body);
      await dispatch(fetchFinance());
    } catch (err) {
      return rejectWithValue(errorMessage(err, id ? "Couldn't save the fund entry." : "Couldn't add the fund."));
    }
  }
);

/** Deletes a fund entry, then re-reads the finance lists. */
export const deleteFund = createAppAsyncThunk("finance/deleteFund", async (id: string, { dispatch, rejectWithValue }) => {
  try {
    await financeService.deleteCreditNote(id);
    await dispatch(fetchFinance());
  } catch (err) {
    return rejectWithValue(errorMessage(err, "Couldn't delete the fund entry."));
  }
});

const financeSlice = createSlice({
  name: "finance",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    // Saved data from last time, only until this list has loaded from the server.
    builder.addCase(cacheHydrated, (state, { payload }) => {
      if (state.status === "succeeded" || !payload.finance) return;
      Object.assign(state, payload.finance);
    });

    builder
      .addCase(fetchFinance.pending, (state) => {
        state.status = "loading";
      })
      .addCase(fetchFinance.fulfilled, (state, { payload }) => {
        state.status = payload.error ? "failed" : "succeeded";
        state.invoices = payload.invoices;
        state.receipts = payload.receipts;
        state.expenses = payload.expenses;
        state.creditNotes = payload.creditNotes;
        state.pettyCash = payload.pettyCash;
        state.error = payload.error;
      })
      .addCase(fetchFinance.rejected, (state) => {
        state.status = "failed";
        state.error = "Couldn't load finance data.";
      });
  },
});

export default financeSlice.reducer;
