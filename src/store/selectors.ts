/** Memoized derived data shared by several screens. */
import { createSelector } from "@reduxjs/toolkit";
import type { Booking, Container, Invoice, ReceiptEntry } from "@/types";
import type { Tone } from "@/theme/palette";
import { bundleBarcodeId } from "@/utils/barcode";
import { daysFromToday, isSameMonth, parseDate } from "@/utils/format";
import type { RootState } from "./index";

/* ------------------------------- Bookings -------------------------------- */

export type BookingStage = "repacking" | "ready" | "readyToStuff" | "stuffed";

export function bookingStage(b: Booking): BookingStage {
  if (b.stuffStatus === "Stuffed") return "stuffed";
  if (b.stuffStatus === "Ready to Stuff") return "readyToStuff";
  if (b.repackingStatus === "Ready to Ship") return "ready";
  return "repacking";
}

export const STAGE_META: Record<BookingStage, { label: string; short: string; tone: Tone }> = {
  // The stored values are "Repacking Required" / "Ready to Ship"; the web console shows the latter as "Package Ready".
  repacking: { label: "Repacking required", short: "Repack", tone: "warning" },
  ready: { label: "Package ready", short: "Ready", tone: "success" },
  readyToStuff: { label: "Ready to Stuff", short: "To stuff", tone: "info" },
  stuffed: { label: "Stuffed", short: "Stuffed", tone: "purple" },
};

const selectBookingItems = (s: RootState) => s.bookings.items;

/** Newest first — Mongo ids embed their creation time, so they sort chronologically. */
export const selectBookingsSorted = createSelector([selectBookingItems], (items) =>
  [...items].sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
);

export const selectBookingStats = createSelector([selectBookingItems], (items) => {
  const counts: Record<BookingStage, number> = { repacking: 0, ready: 0, readyToStuff: 0, stuffed: 0 };
  let readyBundles = 0;
  let thisMonth = 0;
  let lastMonth = 0;
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  for (const b of items) {
    const stage = bookingStage(b);
    counts[stage] += 1;
    if (stage === "ready" || stage === "readyToStuff") readyBundles += b.actualBundle || b.bundleCount;
    if (isSameMonth(b.date, now)) thisMonth += 1;
    else if (isSameMonth(b.date, prev)) lastMonth += 1;
  }
  const growth = lastMonth > 0 ? Math.round(((thisMonth - lastMonth) / lastMonth) * 100) : null;
  return { total: items.length, counts, readyBundles, thisMonth, lastMonth, growth };
});

/* ------------------------------ Containers ------------------------------- */

export type ContainerPhase = "loading" | "stuffed" | "atSea" | "arrived";

export function containerPhase(c: Container): ContainerPhase {
  if (c.status !== "Stuffed") return "loading";
  const toEtd = daysFromToday(c.etdCok);
  const toEta = daysFromToday(c.etaUae);
  if (toEta !== null && toEta <= 0) return "arrived";
  if (toEtd !== null && toEtd <= 0) return "atSea";
  return "stuffed";
}

/** The container to finish loading next: active and not stuffed yet, soonest cut-off first. */
export const selectNextContainer = createSelector([(s: RootState) => s.containers.items], (items): Container | undefined =>
  items
    .filter((c) => c.status !== "Inactive" && containerPhase(c) === "loading")
    .sort((a, b) => (a.cutOffDate ?? "9999").localeCompare(b.cutOffDate ?? "9999"))[0]
);

/** Days-to-cut-off wording for a container that's still loading. */
export function cutOffLabel(toCutoff: number | null): string {
  if (toCutoff === null) return "No cut-off set";
  if (toCutoff < 0) return "Cut-off passed";
  if (toCutoff === 0) return "Cut-off today";
  return `${toCutoff} day${toCutoff === 1 ? "" : "s"} to cut-off`;
}

/** Bookings loaded into each container, from the stuffing records. */
export const selectBookingsPerContainer = createSelector([(s: RootState) => s.containers.stuffings], (stuffings) => {
  const map = new Map<string, Set<string>>();
  for (const st of stuffings) {
    const set = map.get(st.container) ?? new Set<string>();
    st.bookings.forEach((b) => set.add(b));
    map.set(st.container, set);
  }
  return map;
});

/* -------------------------------- Stuffing ------------------------------- */

/**
 * Per booking: the bundle numbers on its packing list, and its bundles'
 * barcode IDs (booking ID + "_" + 2-digit bundle no, e.g. "BK1023_01").
 */
export const selectPackingByBooking = createSelector(
  [(s: RootState) => s.containers.packages, (s: RootState) => s.bookings.items],
  (packages, bookings) => {
    const codeOf = new Map(bookings.map((b) => [b.id, b.code]));
    const map = new Map<string, { bundleNos: Set<number>; barcodes: string[] }>();
    for (const p of packages) {
      const entry = map.get(p.booking) ?? { bundleNos: new Set<number>(), barcodes: [] };
      const code = codeOf.get(p.booking);
      for (const b of [...p.bundles].sort((x, y) => x.bundleNo - y.bundleNo)) {
        entry.bundleNos.add(b.bundleNo);
        if (code) entry.barcodes.push(bundleBarcodeId(code, b.bundleNo));
      }
      map.set(p.booking, entry);
    }
    return map;
  }
);

/**
 * The packing list is complete: cargo-backend marks it "Added" (Ready to ship bookings), or
 * every bundle has its packing list. The server status wins — the bundle count can differ from
 * the packing list's bundles (e.g. after repacking), which must not hold the booking back.
 */
export function isPackingListDone(b: Booking, packing: Map<string, { bundleNos: Set<number> }>): boolean {
  if (b.repackingStatus === "Ready to Ship" && b.packageListStatus === "Added") return true;
  const { packed, total } = packedProgress(b, packing);
  return packed >= total;
}

/** Ready to stuff: not yet sent to stuffing, and the packing list is complete. */
export const selectReadyToStuff = createSelector([selectBookingsSorted, selectPackingByBooking], (bookings, packing) =>
  bookings.filter((b) => b.stuffStatus === "Pending" && isPackingListDone(b, packing))
);

export type BookingListTab = "packingList" | "readyToStuff" | "stuffing" | "stuffed";

export const LIST_TAB_META: Record<BookingListTab, { label: string; tone: Tone }> = {
  packingList: { label: "Packing list", tone: "warning" },
  readyToStuff: { label: "Ready to stuff", tone: "success" },
  stuffing: { label: "Stuffing", tone: "info" },
  stuffed: { label: "Stuffed", tone: "purple" },
};

/** Bundles on the booking's packing list vs. bundles booked. */
export function packedProgress(b: Booking, packing: Map<string, { bundleNos: Set<number> }>) {
  return { packed: packing.get(b.id)?.bundleNos.size ?? 0, total: Math.max(1, b.actualBundle || b.bundleCount || 1) };
}

/**
 * Bookings tab: Packing list (bundles still to be added), Ready to stuff
 * (fully packed), Stuffing (sent to stuffing, waiting for a container), Stuffed.
 */
export function bookingListTab(b: Booking, packing: Map<string, { bundleNos: Set<number> }>): BookingListTab {
  if (b.stuffStatus === "Stuffed") return "stuffed";
  if (b.stuffStatus === "Ready to Stuff") return "stuffing";
  return isPackingListDone(b, packing) ? "readyToStuff" : "packingList";
}

/** The stuffing queue: sent from Ready to stuff and waiting for a container. */
export const selectAwaitingStuffing = createSelector([selectBookingsSorted], (bookings) => bookings.filter((b) => b.stuffStatus === "Ready to Stuff"));

/** Containers a stuffing can go into: not stuffed and not used by an earlier stuffing. */
export const selectStuffableContainers = createSelector(
  [(s: RootState) => s.containers.items, (s: RootState) => s.containers.stuffings],
  (containers, stuffings) => {
    const used = new Set(stuffings.map((st) => st.container));
    return containers.filter((c) => c.status !== "Stuffed" && !used.has(c.id));
  }
);

/** Sea voyage progress 0..1 between ETD Kochi and ETA UAE. */
export function voyageProgress(c: Container): number | null {
  const etd = parseDate(c.etdCok);
  const eta = parseDate(c.etaUae);
  if (!etd || !eta || eta <= etd) return null;
  return Math.min(1, Math.max(0, (Date.now() - etd.getTime()) / (eta.getTime() - etd.getTime())));
}

/* -------------------------------- Finance -------------------------------- */

export type InvoiceStatus = "Paid" | "Partial" | "Unpaid";

export const INVOICE_TONE: Record<InvoiceStatus, Tone> = { Paid: "success", Partial: "warning", Unpaid: "danger" };

export const selectReceivedByInvoice = createSelector([(s: RootState) => s.finance.receipts], (receipts) => {
  const map = new Map<string, number>();
  for (const r of receipts) map.set(r.invoiceId, (map.get(r.invoiceId) ?? 0) + r.receivedAmount);
  return map;
});

export type ReceiptRowData = { receipt: ReceiptEntry; party: string };

/** Receipt entries newest first, each with the customer from its invoice's booking. */
export const selectReceiptRows = createSelector(
  [(s: RootState) => s.finance.receipts, (s: RootState) => s.finance.invoices, selectBookingItems],
  (receipts, invoices, bookings): ReceiptRowData[] => {
    const bookingIdOf = new Map(invoices.map((inv) => [inv.id, inv.bookingId]));
    const bookingById = new Map(bookings.map((b) => [b.id, b]));
    return [...receipts]
      .sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
      .map((receipt) => {
        const booking = bookingById.get(bookingIdOf.get(receipt.invoiceId) ?? "");
        return { receipt, party: booking?.receiver.name || booking?.sender.name || "" };
      });
  }
);

/** All invoices: what they total, and what's still unpaid after receipts. */
export const selectReceivables = createSelector([(s: RootState) => s.finance.invoices, selectReceivedByInvoice], (invoices, received) => ({
  total: invoices.reduce((sum, inv) => sum + inv.amount, 0),
  outstanding: invoices.reduce((sum, inv) => sum + Math.max(0, inv.amount - (received.get(inv.id) ?? 0)), 0),
}));

export function invoiceStatus(inv: Invoice, received: number): InvoiceStatus {
  if (received >= inv.amount && inv.amount > 0) return "Paid";
  if (received > 0) return "Partial";
  return "Unpaid";
}

/* ----------------------------- Transit view ----------------------------- */

/**
 * Active containers nothing has been stuffed into yet. cargo-backend can leave a container "Active"
 * after bookings are stuffed into it, so a container with any stuffing record counts as stuffed.
 * Soonest cut-off first.
 */
export const selectUnstuffedContainers = createSelector(
  [(s: RootState) => s.containers.items, selectBookingsPerContainer],
  (items, perContainer) =>
    items
      .filter((c) => c.status === "Active" && !(perContainer.get(c.id)?.size ?? 0))
      .sort((a, b) => (a.cutOffDate ?? "9999").localeCompare(b.cutOffDate ?? "9999"))
);

export const selectPettyCash = createSelector(
  [(s: RootState) => s.finance.creditNotes, (s: RootState) => s.finance.expenses],
  (notes, expenses) =>
    notes.reduce((sum, n) => sum + n.amount, 0) - expenses.reduce((sum, e) => sum + e.amount, 0)
);
