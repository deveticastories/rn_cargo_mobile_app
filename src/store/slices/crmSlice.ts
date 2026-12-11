/** CRM lists — leads (daily visits) and follow-up calls — shared by the CRM screens and the lead form. */
import { createSlice } from "@reduxjs/toolkit";
import { errorMessage } from "@/api/client";
import { crmService, type FollowUp, type FollowUpInput, type Lead, type LeadInput, type RevisitChange } from "@/services/crmService";
import type { LoadStatus } from "@/types";
import { createAppAsyncThunk } from "../thunk";

interface CrmState {
  leads: Lead[];
  calls: FollowUp[];
  status: LoadStatus;
  error: string | null;
  saving: boolean;
}

const initialState: CrmState = { leads: [], calls: [], status: "idle", error: null, saving: false };

/** Reads both lists side by side; one failing (e.g. a role without access to it) keeps the other. */
export const fetchCrm = createAppAsyncThunk("crm/fetch", async (_: void, { getState }) => {
  const prev = getState().crm;
  const [leads, calls] = await Promise.allSettled([crmService.listLeads(), crmService.listCalls()]);
  const failed = [leads, calls].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  return {
    leads: leads.status === "fulfilled" ? leads.value : prev.leads,
    calls: calls.status === "fulfilled" ? calls.value : prev.calls,
    error: failed ? errorMessage(failed.reason, "Some CRM data couldn't be loaded.") : null,
  };
});

/** Adds a lead, or saves changes to one when `id` is given. */
export const saveLead = createAppAsyncThunk(
  "crm/saveLead",
  async ({ id, input }: { id?: string; input: LeadInput }, { dispatch, rejectWithValue }) => {
    try {
      if (id) await crmService.updateLead(id, input);
      else await crmService.createLead(input);
      await dispatch(fetchCrm());
    } catch (err) {
      return rejectWithValue(errorMessage(err, "Couldn't save the lead."));
    }
  }
);

/** Schedules, reschedules or marks done a lead's revisit. */
export const saveRevisit = createAppAsyncThunk(
  "crm/saveRevisit",
  async ({ id, change }: { id: string; change: RevisitChange }, { dispatch, rejectWithValue }) => {
    try {
      await crmService.updateRevisit(id, change);
      await dispatch(fetchCrm());
    } catch (err) {
      return rejectWithValue(errorMessage(err, "Couldn't save the revisit."));
    }
  }
);

/** Hands a lead or customer to a tele caller. */
export const assignCall = createAppAsyncThunk("crm/assignCall", async (input: FollowUpInput, { dispatch, rejectWithValue }) => {
  try {
    await crmService.createCall(input);
    await dispatch(fetchCrm());
  } catch (err) {
    return rejectWithValue(errorMessage(err, "Couldn't assign the call."));
  }
});

/** Logs a call's response, or schedules a retry after no answer. */
export const updateCall = createAppAsyncThunk(
  "crm/updateCall",
  async ({ id, changes }: { id: string; changes: Partial<FollowUpInput> }, { dispatch, rejectWithValue }) => {
    try {
      await crmService.updateCall(id, changes);
      await dispatch(fetchCrm());
    } catch (err) {
      return rejectWithValue(errorMessage(err, "Couldn't save the response."));
    }
  }
);

const crmSlice = createSlice({
  name: "crm",
  initialState,
  reducers: {},
  extraReducers: (b) => {
    b.addCase(fetchCrm.pending, (s) => {
      s.status = "loading";
    });
    b.addCase(fetchCrm.fulfilled, (s, a) => {
      s.status = "succeeded";
      s.leads = a.payload.leads;
      s.calls = a.payload.calls;
      s.error = a.payload.error;
    });
    b.addCase(fetchCrm.rejected, (s, a) => {
      s.status = "failed";
      s.error = a.error.message ?? "Couldn't load the CRM.";
    });
    for (const thunk of [saveLead, saveRevisit, assignCall, updateCall]) {
      b.addCase(thunk.pending, (s) => {
        s.saving = true;
      });
      b.addCase(thunk.fulfilled, (s) => {
        s.saving = false;
      });
      b.addCase(thunk.rejected, (s) => {
        s.saving = false;
      });
    }
  },
});

export default crmSlice.reducer;
