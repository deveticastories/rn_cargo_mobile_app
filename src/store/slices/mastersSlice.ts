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

export const fetchMaster = createAppAsyncThunk("masters/fetch", async (key: MasterKey, { rejectWithValue }) => {
  try {
    const items = await masterService.list(MASTERS[key]);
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

/** Sets a pickup assign's payment status ("Unpaid" / "Paid") — `PATCH /pickup-assigns/:id/payment-status`. */
async function setPickupPaymentStatus(id: string, paymentStatus: string): Promise<void> {
  const body = { paymentStatus };
  console.log("[pickup assign] PATCH payment-status", id, JSON.stringify(body));
  const { status, data } = await api.patch(API_ENDPOINTS.PICKUP_ASSIGNS.PAYMENT_STATUS(id), body);
  console.log("[pickup assign] payment-status saved", status, JSON.stringify(data));
}

/** Create (no `id`) or update a record from form values, then re-read the list so refs come back populated. */
export const saveMaster = createAppAsyncThunk(
  "masters/save",
  async (args: { key: MasterKey; id?: string; values: Record<string, string> }, { getState, rejectWithValue }) => {
    const def = MASTERS[args.key];
    try {
      const doc = args.id ? getState().masters[args.key].items.find((d) => d._id === args.id) : undefined;
      const initial = docToFormValues(def, doc);
      const payload = formValuesToPayload(def, args.values, { isEdit: Boolean(args.id), initial, doc });
      const isPickup = args.key === "pickupAssigns";
      if (args.id) {
        // Pickup assigns: a changed payment status goes through its own endpoint, not the general update.
        const nextPayment = isPickup && typeof payload.paymentStatus === "string" && payload.paymentStatus !== initial.paymentStatus ? payload.paymentStatus : null;
        if (isPickup) delete payload.paymentStatus;
        await masterService.update(def, args.id, payload);
        if (nextPayment) await setPickupPaymentStatus(args.id, nextPayment);
      } else if (isPickup) {
        // Create without the payment status, then set it only through the payment-status endpoint,
        // using the _id from the create response (`{ success, message, pickupAssign: { _id, ... } }`).
        Object.assign(payload, statusPayload(def, true));
        const paymentStatus = String(payload.paymentStatus || "Unpaid");
        delete payload.paymentStatus;
        console.log("[create pickup] form values", JSON.stringify(args.values, null, 2));
        console.log("[create pickup] POST /pickup-assigns", JSON.stringify(payload, null, 2));
        try {
          const created = await masterService.create(def, payload);
          console.log("[create pickup] created", JSON.stringify(created, null, 2));
          const id = created?._id ? String(created._id) : "";
          console.log("[create pickup] id from create response", id || "missing");
          if (!id) throw new Error("The pickup assign was created, but its payment status couldn't be set (no _id in the response).");
          await setPickupPaymentStatus(id, paymentStatus);
          const fresh = await masterService.list(def);
          console.log("[create pickup] done, list has", fresh.length, "pickup assigns");
          return { key: args.key, items: fresh };
        } catch (e) {
          console.log("[create pickup] failed", errorMessage(e, "unknown error"));
          throw e;
        }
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
