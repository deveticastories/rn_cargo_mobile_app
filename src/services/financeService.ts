/** Invoices, receipt entries, daily expenses and petty-cash credit notes. */
import { api } from "@/api/client";
import { API_ENDPOINTS } from "@/api/endpoints";
import type { BackendDoc, CreditNoteEntry, DailyExpense, FundAssignee, Invoice, PettyCashSummary, ReceiptEntry } from "@/types";
import { roleName } from "./authService";
import { fallbackCode, itemFrom, listFrom, num, refField, refId, str } from "./mappers";

/** One pickup paid from petty cash, as the Wallet's "Used history" shows it. */
export interface PickupPayment {
  id: string;
  lrNo: string;
  transport: string;
  amount: number;
  date: string;
  /** Extra line under the title (a salesman expense's payment type and description). */
  note?: string;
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

/** A role's name, or undefined when it's missing or only a Mongo id. */
function readableRole(role: unknown): string | undefined {
  const r = roleName(role);
  return r && !/^[a-f\d]{24}$/i.test(r) ? r : undefined;
}

/**
 * Who created an entry: an id or a populated user `{ _id, name, role, email }` under any of these keys.
 * The role may also sit beside it on the entry; an id (not a name) is skipped.
 */
function creatorFrom(doc: BackendDoc) {
  const by = doc.createdBy ?? doc.user ?? doc.addedBy ?? doc.created_by;
  return {
    createdById: by ? refId(by) : undefined,
    createdByName: refField(by, "name") ? str(refField(by, "name")) : undefined,
    createdByRole: readableRole(refField(by, "role") ?? doc.createdByRole ?? doc.role ?? doc.userRole),
    createdByEmail: refField(by, "email") ? str(refField(by, "email")) : undefined,
  };
}

function toExpense(doc: BackendDoc): DailyExpense {
  return {
    ...creatorFrom(doc),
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
    ...creatorFrom(doc),
    id: doc._id,
    code: fallbackCode("CRN", doc._id),
    date: str(doc.createdAt),
    amount: num(doc.amount),
    description: doc.description ? str(doc.description) : "",
    // Same reading as the web console: anything but "Our Pickup Boy" or "Salesman" is "Other".
    assigned: doc.assigned === "Our Pickup Boy" || doc.assigned === "Salesman" ? doc.assigned : "Other",
    // The salesman may come as an id or a populated `{ _id, name }`.
    salesmanId: doc.salesman ? refId(doc.salesman) : undefined,
    salesmanName: refField(doc.salesman, "name") ? str(refField(doc.salesman, "name")) : undefined,
  };
}

/** A fund entry as the Add / Edit fund form sends it. */
export interface FundInput {
  amount: number;
  assigned: FundAssignee;
  description?: string;
  /** Team member id, when `assigned` is "Salesman". */
  salesman?: string;
}

/** The body the credit-note API gets: `salesman` only for a "Salesman" fund. */
const fundBody = (b: FundInput) => ({
  amount: b.amount,
  description: b.description ?? "",
  assigned: b.assigned,
  ...(b.assigned === "Salesman" && b.salesman ? { salesman: b.salesman } : {}),
});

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
    console.log("[expenses] GET /daily-expenses response:", JSON.stringify(data, null, 2));
    return listFrom(data, "data").map(toExpense);
  },
  async listCreditNotes(): Promise<CreditNoteEntry[]> {
    // This one nests a level deeper: `{ creditNotes: { creditNoteList, pettyCashBalance, ... } }`.
    const { data } = await api.get<{ creditNotes?: { creditNoteList?: BackendDoc[] } }>(API_ENDPOINTS.CREDIT_NOTES.BASE, {
      params: { _t: Date.now() },
    });
    const list = data.creditNotes?.creditNoteList ?? [];
    console.log(
      "[wallet] funds (assigned to):",
      JSON.stringify(list.map((d) => ({ id: d._id, amount: d.amount, assigned: d.assigned, salesman: d.salesman, createdBy: d.createdBy ?? d.user ?? d.addedBy, description: d.description })), null, 2)
    );
    return list.map(toCreditNote);
  },
  /**
   * Pickup payments paid from petty cash (`GET /petty-cash/pickup-payments`), for the Wallet.
   * The list may come as `data`, `data.<list>` or a top-level list, and each entry may carry the
   * pickup assign's fields itself or under `pickupAssign`; all of those are read.
   */
  async getPickupPayments(): Promise<{ total: number | null; entries: PickupPayment[] }> {
    return readPayments(API_ENDPOINTS.PETTY_CASH_PICKUP_PAYMENTS);
  },
  /**
   * Salesman payments paid from petty cash (`GET /petty-cash/salesman-payments`), for the Salesman's Wallet.
   * Read the same tolerant way as pickup payments; the row's title is the expense type (or description).
   */
  async getSalesmanPayments(): Promise<{ total: number | null; entries: PickupPayment[] }> {
    return readPayments(API_ENDPOINTS.PETTY_CASH_SALESMAN_PAYMENTS);
  },
  /** Petty cash totals as cargo-backend works them out (`GET /petty-cash`). */
  async getPettyCash(): Promise<PettyCashSummary> {
    // `_t` makes every read a new URL, so no cached copy (device or proxy) can hide a new fund.
    const { data } = await api.get(API_ENDPOINTS.PETTY_CASH, { params: { _t: Date.now() } });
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
    await api.post(API_ENDPOINTS.CREDIT_NOTES.BASE, fundBody(body));
  },
  async updateCreditNote(id: string, body: FundInput) {
    await api.put(API_ENDPOINTS.CREDIT_NOTES.BY_ID(id), fundBody(body));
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

/**
 * Petty-cash payments (pickup or salesman). The list may come as `data`, `data.<list>` or a top-level
 * list, and each entry may carry its fields itself or under `pickupAssign` / `expense`; all are read.
 */
async function readPayments(url: string): Promise<{ total: number | null; entries: PickupPayment[] }> {
  const { data } = await api.get(url, { params: { _t: Date.now() } });
  console.log(`[wallet] GET ${url} response:`, JSON.stringify(data, null, 2));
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
    for (const k of ["total", "totalAmount", "totalPickupPayments", "pickupPayments", "totalSalesmanPayments", "salesmanPayments"])
      if (typeof r[k] === "number") return r[k] as number;
    return null;
  };
  const entries = list.map((d): PickupPayment => {
    const nested = d.pickupAssign ?? d.expense;
    const pa = (nested && typeof nested === "object" ? nested : d) as BackendDoc;
    // Pickup rows are titled by transport; salesman rows by expense type, else description.
    const title = refField(d.transport ?? pa.transport, "name") ?? d.expenseType ?? pa.expenseType ?? d.description ?? pa.description;
    return {
      id: str(d._id ?? pa._id),
      lrNo: str(d.lrNo ?? pa.lrNo ?? ""),
      transport: str(title ?? ""),
      amount: num(d.amount ?? pa.amount),
      date: str(d.paidAt ?? d.paymentDate ?? d.date ?? pa.date ?? d.updatedAt ?? d.createdAt ?? pa.updatedAt ?? ""),
    };
  });
  return { total: totalOf(inner) ?? totalOf(body), entries };
}
