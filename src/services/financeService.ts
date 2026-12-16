/** Invoices, receipt entries, daily expenses and petty-cash credit notes. */
import { api } from "@/api/client";
import { API_ENDPOINTS } from "@/api/endpoints";
import type { BackendDoc, CreditNoteEntry, DailyExpense, FundAssignee, Invoice, PettyCashSummary, ReceiptEntry } from "@/types";
import { fallbackCode, itemFrom, listFrom, num, refField, refId, str } from "./mappers";

/** One pickup paid from petty cash, as the Wallet's "Used history" shows it. */
export interface PickupPayment {
  id: string;
  lrNo: string;
  transport: string;
  amount: number;
  date: string;
}

function toInvoice(doc: BackendDoc): Invoice {
  const charge = refField(doc.deliveryPartner, "charge");
  return {
    id: doc._id,
    code: str(doc.invoiceNo ?? doc._id),
    bookingId: refId(doc.booking),
    bookingCode: str(refField(doc.booking, "bookingId") ?? ""),
    containerId: refId(doc.container),
    container: refField(doc.container, "containerCode") ? str(refField(doc.container, "containerCode")) : undefined,
    deliveryPartner: refField(doc.deliveryPartner, "name") ? str(refField(doc.deliveryPartner, "name")) : undefined,
    deliveryCharge: charge !== undefined ? num(charge) : undefined,
    subtotal: num(doc.subtotal),
    additionalCharges: num(doc.additionalCharges),
    receivableDiscount: num(doc.receivableDiscount),
    amount: num(doc.total),
    createdAt: doc.createdAt ? str(doc.createdAt) : undefined,
  };
}

function toReceipt(doc: BackendDoc): ReceiptEntry {
  return {
    id: doc._id,
    code: fallbackCode("RCP", doc._id),
    date: str(doc.date),
    invoiceId: refId(doc.invoice),
    invoiceNo: str(refField(doc.invoice, "invoiceNo") ?? ""),
    receivableAmount: num(doc.receivableAmount),
    receivedAmount: num(doc.receivedAmount),
    balanceAmount: num(doc.balanceAmount),
    receivedDate: str(doc.receivedDate),
    deliveryPartnerAmount: num(doc.deliveryPartnerAmount),
    deliveryPartnerStatus: doc.deliveryPartnerStatus === "Paid" ? "Paid" : "Pending",
  };
}

function toExpense(doc: BackendDoc): DailyExpense {
  return {
    id: doc._id,
    code: fallbackCode("EXP", doc._id),
    date: str(doc.date),
    type: str(doc.expenseType),
    paymentType: (doc.paymentType as DailyExpense["paymentType"]) ?? "",
    amount: num(doc.amount),
    description: doc.description ? str(doc.description) : "",
  };
}

function toCreditNote(doc: BackendDoc): CreditNoteEntry {
  return {
    id: doc._id,
    code: fallbackCode("CRN", doc._id),
    date: str(doc.createdAt),
    amount: num(doc.amount),
    description: doc.description ? str(doc.description) : "",
    // Same reading as the web console: anything but "Our Pickup Boy" is "Other".
    assigned: doc.assigned === "Our Pickup Boy" ? "Our Pickup Boy" : "Other",
  };
}

/** A fund entry as the Add / Edit fund form sends it. */
export interface FundInput {
  amount: number;
  assigned: FundAssignee;
  description?: string;
}

export const financeService = {
  async listInvoices(): Promise<Invoice[]> {
    const { data } = await api.get(API_ENDPOINTS.INVOICES.BASE);
    return listFrom(data, "invoiceList").map(toInvoice);
  },
  async listReceipts(): Promise<ReceiptEntry[]> {
    const { data } = await api.get(API_ENDPOINTS.RECEIPT_ENTRIES.BASE);
    return listFrom(data, "receiptEntryList").map(toReceipt);
  },
  async listExpenses(): Promise<DailyExpense[]> {
    const { data } = await api.get(API_ENDPOINTS.DAILY_EXPENSES.BASE);
    return listFrom(data, "data").map(toExpense);
  },
  async listCreditNotes(): Promise<CreditNoteEntry[]> {
    // This one nests a level deeper: `{ creditNotes: { creditNoteList, pettyCashBalance, ... } }`.
    const { status, data } = await api.get<{ creditNotes?: { creditNoteList?: BackendDoc[] } }>(API_ENDPOINTS.CREDIT_NOTES.BASE, {
      params: { _t: Date.now() },
    });
    console.log("[funds] GET /credit-notes", status, JSON.stringify(data, null, 2));
    const list = (data.creditNotes?.creditNoteList ?? []).map(toCreditNote);
    console.log("[funds] mapped", list.length, "entries", JSON.stringify(list, null, 2));
    return list;
  },
  /**
   * Pickup payments paid from petty cash (`GET /petty-cash/pickup-payments`), for the Wallet.
   * The list may come as `data`, `data.<list>` or a top-level list, and each entry may carry the
   * pickup assign's fields itself or under `pickupAssign`; all of those are read.
   */
  async getPickupPayments(): Promise<{ total: number | null; entries: PickupPayment[] }> {
    const { status, data } = await api.get(API_ENDPOINTS.PETTY_CASH_PICKUP_PAYMENTS, { params: { _t: Date.now() } });
    console.log("[wallet] GET /petty-cash/pickup-payments", status, JSON.stringify(data, null, 2));
    const body = (data ?? {}) as Record<string, unknown>;
    const inner = body.data;
    const firstArray = (o: unknown): BackendDoc[] | null => {
      if (Array.isArray(o)) return o as BackendDoc[];
      if (o && typeof o === "object") for (const v of Object.values(o)) if (Array.isArray(v)) return v as BackendDoc[];
      return null;
    };
    const list = firstArray(inner) ?? firstArray(body) ?? [];
    const totalOf = (o: unknown): number | null => {
      if (!o || typeof o !== "object") return null;
      const r = o as Record<string, unknown>;
      for (const k of ["total", "totalAmount", "totalPickupPayments", "pickupPayments"]) if (typeof r[k] === "number") return r[k] as number;
      return null;
    };
    const entries = list.map((d): PickupPayment => {
      const pa = (d.pickupAssign && typeof d.pickupAssign === "object" ? d.pickupAssign : d) as BackendDoc;
      return {
        id: str(d._id ?? pa._id),
        lrNo: str(d.lrNo ?? pa.lrNo),
        transport: str(refField(d.transport ?? pa.transport, "name")),
        amount: num(d.amount ?? pa.amount),
        date: str(d.paidAt ?? d.paymentDate ?? d.date ?? d.updatedAt ?? d.createdAt ?? pa.updatedAt),
      };
    });
    console.log("[wallet] pickup payments mapped", entries.length, "entries");
    return { total: totalOf(inner) ?? totalOf(body), entries };
  },
  /** Petty cash totals as cargo-backend works them out (`GET /petty-cash`). */
  async getPettyCash(): Promise<PettyCashSummary> {
    // `_t` makes every read a new URL, so no cached copy (device or proxy) can hide a new fund.
    const { status, data } = await api.get(API_ENDPOINTS.PETTY_CASH, { params: { _t: Date.now() } });
    console.log("[funds] GET /petty-cash", status, JSON.stringify(data, null, 2));
    const doc = itemFrom(data, "data");
    return {
      cashInHand: num(doc.pettyCashInHand),
      dailyExpense: num(doc.dailyExpense),
      pickupPayments: num(doc.pickupPayments),
      balance: num(doc.balanceAfterExpenses),
    };
  },
  /** cargo-backend works out every amount from the booking, its route price and the receiver's discount. */
  async createInvoice(body: { containerId: string; bookingId: string; deliveryPartnerId: string }): Promise<Invoice> {
    const { data } = await api.post(API_ENDPOINTS.INVOICES.BASE, { container: body.containerId, booking: body.bookingId, deliveryPartner: body.deliveryPartnerId });
    return toInvoice(itemFrom(data, "data"));
  },
  /** A payment received against an invoice (same fields the web console's Receipt entry sends). */
  async createReceipt(body: {
    invoiceId: string;
    date: string;
    receivableAmount: number;
    receivedAmount: number;
    receivedDate: string;
    deliveryPartnerAmount: number;
  }): Promise<void> {
    await api.post(API_ENDPOINTS.RECEIPT_ENTRIES.BASE, {
      invoice: body.invoiceId,
      date: body.date,
      receivableAmount: body.receivableAmount,
      receivedAmount: body.receivedAmount,
      receivedDate: body.receivedDate,
      deliveryPartnerAmount: body.deliveryPartnerAmount,
    });
  },
  /** "Add fund" (web console's Credit note): money put into petty cash. */
  async createCreditNote(body: FundInput) {
    await api.post(API_ENDPOINTS.CREDIT_NOTES.BASE, { amount: body.amount, description: body.description ?? "", assigned: body.assigned });
  },
  async updateCreditNote(id: string, body: FundInput) {
    await api.put(API_ENDPOINTS.CREDIT_NOTES.BY_ID(id), { amount: body.amount, description: body.description ?? "", assigned: body.assigned });
  },
  async deleteCreditNote(id: string) {
    await api.delete(API_ENDPOINTS.CREDIT_NOTES.BY_ID(id));
  },
  async createExpense(body: { date: string; type: string; paymentType: string; amount: number; description?: string }) {
    await api.post(API_ENDPOINTS.DAILY_EXPENSES.BASE, {
      date: body.date,
      expenseType: body.type,
      paymentType: body.paymentType,
      amount: body.amount,
      description: body.description,
    });
  },
};
