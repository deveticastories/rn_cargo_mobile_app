/**
 * Raw records for every master/operations module, keyed by `MasterKey`.
 * Screens describe them through `MASTERS` config; booking creation also reads
 * customers, pickup partners and pickup assigns from here.
 */
import { createSlice } from "@reduxjs/toolkit";
import { api, errorMessage } from "@/api/client";
import { API_ENDPOINTS } from "@/api/endpoints";
import { MASTERS, docToFormValues, formValuesToPayload, pickupStatusFor, statusPayload, type MasterKey } from "@/features/masters/config";
import { masterService } from "@/services/masterService";
import { nextSequentialCode } from "@/services/mappers";
import type { BackendDoc, LoadStatus } from "@/types";
import { createAppAsyncThunk } from "../thunk";
import { cacheHydrated } from "../cacheActions";

interface MasterEntry {
  items: BackendDoc[];
  status: LoadStatus;
  error: string | null;
}

type MastersState = Record<MasterKey, MasterEntry> & { mutatingId: string | null };

const emptyEntry = (): MasterEntry => ({ items: [], status: "idle", error: null });

const initialState: MastersState = {
  ...(Object.fromEntries((Object.keys(MASTERS) as MasterKey[]).map((k) => [k, emptyEntry()])) as Record<MasterKey, MasterEntry>),
  mutatingId: null,
};

/** Dev only: the pickup assign list as loaded, one summary line per pickup plus the totals. */
function logPickupAssigns(items: BackendDoc[]) {
  const name = (v: unknown) => (v && typeof v === "object" ? String((v as { name?: unknown }).name ?? "") : String(v ?? ""));
  const rows = items.map((p) => ({
    id: p._id,
    lrNo: p.lrNo,
    transport: name(p.transport),
    sender: name(p.sender),
    receiver: name(p.receiver),
    bundles: p.bundleCount,
    collected: p.collectedBundle,
    amount: p.amount,
    payment: p.paymentStatus,
    pickup: p.pickupStatus,
    active: p.status,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  }));
  const paid = items.filter((p) => p.paymentStatus === "Paid");
  console.log(
    "[Pickup assigns]",
    JSON.stringify(
      {
        total: items.length,
        paid: paid.length,
        paidAmount: paid.reduce((sum, p) => sum + Number(p.amount ?? 0), 0),
        unpaid: items.length - paid.length,
        rows,
      },
      null,
      2
    )
  );
}

export const fetchMaster = createAppAsyncThunk("masters/fetch", async (key: MasterKey, { rejectWithValue }) => {
  try {
    const items = await masterService.list(MASTERS[key]);
    if (__DEV__ && key === "pickupAssigns") logPickupAssigns(items);
    return { key, items };
  } catch (err) {
    return rejectWithValue(errorMessage(err, `Couldn't load ${MASTERS[key].title.toLowerCase()}.`));
  }
});

/** Re-reads one record (GET endpoint/:id) and puts it in the list. */
export const fetchMasterItem = createAppAsyncThunk(
  "masters/fetchItem",
  async (args: { key: MasterKey; id: string }, { rejectWithValue }) => {
    try {
      return { key: args.key, doc: await masterService.get(MASTERS[args.key], args.id) };
    } catch (err) {
      return rejectWithValue(errorMessage(err, `Couldn't load the ${MASTERS[args.key].singular}.`));
    }
  }
);

/** Create (no `id`) or update a record from form values, then re-read the list so refs come back populated. */
export const saveMaster = createAppAsyncThunk(
  "masters/save",
  async (args: { key: MasterKey; id?: string; values: Record<string, string> }, { getState, rejectWithValue }) => {
    const def = MASTERS[args.key];
    try {
      const doc = args.id ? getState().masters[args.key].items.find((d) => d._id === args.id) : undefined;
      const payload = formValuesToPayload(def, args.values, { isEdit: Boolean(args.id), initial: docToFormValues(def, doc), doc });
      if (args.id) {
        await masterService.update(def, args.id, payload);
      } else {
        if (def.hasStatus) Object.assign(payload, statusPayload(def, true));
        if (def.autoCode) {
          // Generate from the freshest list so two devices don't pick the same code.
          const latest = await masterService.list(def).catch(() => getState().masters[args.key].items);
          payload[def.autoCode.field] = nextSequentialCode(latest, def.autoCode.field, def.autoCode.prefix);
        }
        await masterService.create(def, payload);
      }
      return { key: args.key, items: await masterService.list(def) };
    } catch (err) {
      return rejectWithValue(errorMessage(err, `Couldn't save the ${def.singular}.`));
    }
  }
);

export const toggleMasterStatus = createAppAsyncThunk(
  "masters/toggleStatus",
  async (args: { key: MasterKey; id: string; next: boolean }, { rejectWithValue }) => {
    const def = MASTERS[args.key];
    try {
      await masterService.update(def, args.id, statusPayload(def, args.next));
      return { key: args.key, id: args.id, next: args.next };
    } catch (err) {
      return rejectWithValue(errorMessage(err, "Couldn't update the status."));
    }
  }
);

/** Records a pickup's collected bundles through cargo-backend's dedicated endpoint, then re-reads the list. */
export const recordPickupCollected = createAppAsyncThunk(
  "masters/pickupCollected",
  async (args: { id: string; collectedBundle: number }, { getState, rejectWithValue }) => {
    const def = MASTERS.pickupAssigns;
    const assigned = Number(getState().masters.pickupAssigns.items.find((d) => d._id === args.id)?.bundleCount ?? 0);
    try {
      await api.patch(API_ENDPOINTS.PICKUP_ASSIGNS.COLLECTED(args.id), {
        pickupStatus: pickupStatusFor(args.collectedBundle, assigned),
        collectedBundle: args.collectedBundle,
      });
      return { key: def.key, items: await masterService.list(def) };
    } catch (err) {
      return rejectWithValue(errorMessage(err, "Couldn't save the collected bundles."));
    }
  }
);

export const deleteMaster = createAppAsyncThunk(
  "masters/delete",
  async (args: { key: MasterKey; id: string }, { rejectWithValue }) => {
    try {
      await masterService.remove(MASTERS[args.key], args.id);
      return args;
    } catch (err) {
      return rejectWithValue(errorMessage(err, `Couldn't delete the ${MASTERS[args.key].singular}.`));
    }
  }
);

const mastersSlice = createSlice({
  name: "masters",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    // Saved data from last time, only until this list has loaded from the server.
    builder.addCase(cacheHydrated, (state, { payload }) => {
      for (const [key, items] of Object.entries(payload.masters ?? {}) as [MasterKey, BackendDoc[]][]) {
        if (state[key] && state[key].status !== "succeeded") state[key].items = items;
      }
    });

    builder
      .addCase(fetchMaster.pending, (state, { meta }) => {
        state[meta.arg].status = "loading";
        state[meta.arg].error = null;
      })
      .addCase(fetchMaster.fulfilled, (state, { payload }) => {
        state[payload.key].status = "succeeded";
        state[payload.key].items = payload.items;
      })
      .addCase(fetchMaster.rejected, (state, { meta, payload }) => {
        state[meta.arg].status = "failed";
        state[meta.arg].error = payload ?? "Couldn't load.";
      })
      .addCase(fetchMasterItem.fulfilled, (state, { payload }) => {
        const fresh = payload.doc;
        if (!fresh) return;
        const items = state[payload.key].items;
        const i = items.findIndex((d) => d._id === fresh._id);
        if (i < 0) return void items.push(fresh);
        // The single read may return refs as bare ids; keep the list's populated ones for those.
        const merged: BackendDoc = { ...items[i], ...fresh };
        for (const [k, v] of Object.entries(items[i])) {
          const old = v as { _id?: unknown } | null;
          if (typeof fresh[k] === "string" && old && typeof old === "object" && old._id === fresh[k]) merged[k] = v;
        }
        items[i] = merged;
      })
      .addCase(saveMaster.fulfilled, (state, { payload }) => {
        state[payload.key].items = payload.items;
      })
      .addCase(recordPickupCollected.fulfilled, (state, { payload }) => {
        state[payload.key].items = payload.items;
      })
      .addCase(toggleMasterStatus.pending, (state, { meta }) => {
        state.mutatingId = meta.arg.id;
      })
      .addCase(toggleMasterStatus.fulfilled, (state, { payload }) => {
        state.mutatingId = null;
        const doc = state[payload.key].items.find((d) => d._id === payload.id);
        if (doc) Object.assign(doc, statusPayload(MASTERS[payload.key], payload.next));
      })
      .addCase(toggleMasterStatus.rejected, (state) => {
        state.mutatingId = null;
      })
      .addCase(deleteMaster.pending, (state, { meta }) => {
        state.mutatingId = meta.arg.id;
      })
      .addCase(deleteMaster.fulfilled, (state, { payload }) => {
        state.mutatingId = null;
        state[payload.key].items = state[payload.key].items.filter((d) => d._id !== payload.id);
      })
      .addCase(deleteMaster.rejected, (state) => {
        state.mutatingId = null;
      });
  },
});

export default mastersSlice.reducer;
