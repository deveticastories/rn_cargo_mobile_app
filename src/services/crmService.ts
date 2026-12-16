/**
 * CRM — the web console's /admin/crm, backed by cargo-backend's two CRM modules:
 *   /crm/daily-visits      a salesman's visit, logged as an enquiry (a "lead")
 *   /crm/follow-up-calls   a call an admin hands to a tele caller, and what the customer said
 *
 * NOTE: the field names below are taken from the CRM design, not read from the backend
 * (its responses need a login). Everything that names a backend field is in this file:
 * `pick(...)` lists the names read (first one found wins) and `toVisitBody` /
 * `toCallBody` the names sent. If saving fails or a column shows empty, compare with a
 * real response from the web console and fix the names here only.
 */
import { api } from "@/api/client";
import { API_ENDPOINTS } from "@/api/endpoints";
import type { BackendDoc } from "@/types";
import { isObjectId, nameOf, num, refId, str } from "./mappers";

export const SHIPMENTS = ["AIR", "SEA"] as const;
export const POSITIONS = ["Fresh Call", "Follow Up", "Decision Call", "Conversion Call", "Revisit"] as const;
export const PRIORITIES = ["High", "Medium", "Low"] as const;
export const CATEGORIES = ["Garments", "Electronics", "Spices & Food", "Auto Parts", "Machinery", "Pharma", "Handicrafts", "Other"] as const;
export const OUTCOMES = ["Interested", "Will confirm later", "Shipment planned", "Not interested", "No answer – retry"] as const;
export const RETRY = "No answer – retry";

export type Shipment = (typeof SHIPMENTS)[number];
export type Position = (typeof POSITIONS)[number];
export type Priority = (typeof PRIORITIES)[number];

export interface Lead {
  id: string;
  /** Visit date, YYYY-MM-DD. */
  date: string;
  salesmanId: string;
  salesmanName: string;
  name: string;
  /** Country name, for showing. */
  country: string;
  /** The country's _id (countries master): what's sent on save. "" for leads saved by name. */
  countryId: string;
  location: string;
  category: string;
  contactPerson: string;
  phone: string;
  whatsapp: string;
  shipment: Shipment;
  position: Position;
  priority: Priority;
  /** Next revisit the salesman should make, YYYY-MM-DD; "" when none is scheduled. */
  revisitDate: string;
  revisitNote: string;
  /** The scheduled revisit was made (on `revisitDoneOn`). */
  revisitDone: boolean;
  revisitDoneOn: string;
}

export type LeadInput = Omit<Lead, "id" | "salesmanName" | "revisitDone" | "revisitDoneOn">;
export type RevisitChange = Partial<Pick<Lead, "revisitDate" | "revisitNote" | "revisitDone" | "revisitDoneOn">>;

export interface FollowUp {
  id: string;
  /** Who is called: a lead from the register or an existing customer gone quiet. */
  type: "Lead" | "Customer";
  refId: string;
  name: string;
  country: string;
  contact: string;
  teleCallerId: string;
  teleCallerName: string;
  instruction: string;
  status: "Pending" | "Done";
  /** Call date, YYYY-MM-DD. */
  dueDate: string;
  outcome: string;
  response: string;
  /** "No answer" attempts so far, the last one's date and note. */
  tries: number;
  lastTriedOn: string;
  tryNote: string;
  createdAt: string;
  completedOn: string;
}

export type FollowUpInput = Omit<FollowUp, "id" | "teleCallerName" | "createdAt">;

/** The first of `keys` that `doc` has a value for. */
function pick(doc: BackendDoc, ...keys: string[]): unknown {
  for (const k of keys) {
    const v = (doc as Record<string, unknown>)[k];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

const day = (v: unknown) => str(v).slice(0, 10);

/** The list in a response, whatever key it comes under. */
function listOf(body: unknown, ...keys: string[]): BackendDoc[] {
  if (Array.isArray(body)) return body as BackendDoc[];
  const o = (body ?? {}) as Record<string, unknown>;
  for (const k of [...keys, "data", "items", "results"]) {
    const v = o[k];
    if (Array.isArray(v)) return v as BackendDoc[];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const inner = listOf(v, ...keys);
      if (inner.length) return inner;
    }
  }
  return [];
}

const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => {
  // Case, spaces and hyphens ignored: "follow-up" matches "Follow Up".
  const key = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  const s = key(str(v));
  return list.find((x) => key(x) === s) ?? fallback;
};

export function toLead(d: BackendDoc): Lead {
  const salesman = pick(d, "salesman", "salesMan", "salesmanId", "employee", "createdBy");
  return {
    id: str(d._id ?? (d as Record<string, unknown>).id),
    date: day(pick(d, "date", "visitDate", "createdAt")),
    salesmanId: refId(salesman),
    salesmanName: nameOf(salesman) || str(pick(d, "salesmanName")),
    name: str(pick(d, "leadName", "name", "companyName", "company")),
    // The country may come populated ({ _id, name }), as a bare id (named on load, see fetchCrm) or as an older name.
    country: nameOf(pick(d, "country")),
    countryId: isObjectId(refId(pick(d, "country"))) ? refId(pick(d, "country")) : "",
    location: str(pick(d, "location", "city")),
    category: str(pick(d, "businessCategory", "category")),
    contactPerson: str(pick(d, "contactPerson", "contactName", "person")),
    phone: str(pick(d, "phone", "phoneNumber", "contactNumber", "mobile")),
    whatsapp: str(pick(d, "whatsapp", "whatsApp", "whatsappNumber")),
    shipment: oneOf(SHIPMENTS, pick(d, "shipmentCategory", "shipment", "shipmentType"), "AIR"),
    position: oneOf(POSITIONS, pick(d, "position", "possibility", "stage", "leadStatus"), "Fresh Call"),
    priority: oneOf(PRIORITIES, pick(d, "priority", "followUpPriority"), "Medium"),
    revisitDate: day(pick(d, "revisitDate", "nextVisitDate", "nextRevisit")),
    revisitNote: str(pick(d, "revisitNote", "nextVisitNote")),
    revisitDone: ["done", "completed", "true"].includes(str(pick(d, "revisitStatus", "revisitDone")).toLowerCase()),
    revisitDoneOn: day(pick(d, "revisitDoneOn", "revisitedOn")),
  };
}

/** Revisit fields as sent; `revisitStatus` is "Pending" for a newly scheduled one. */
function toRevisitBody(r: RevisitChange) {
  return {
    // "" clears a scheduled revisit: sent as null.
    revisitDate: r.revisitDate === "" ? null : r.revisitDate,
    revisitNote: r.revisitNote === "" ? null : r.revisitNote,
    revisitStatus: r.revisitDone === undefined ? undefined : r.revisitDone ? "Done" : "Pending",
    revisitDoneOn: r.revisitDoneOn,
  };
}

function toVisitBody(l: LeadInput) {
  return {
    date: l.date,
    salesman: l.salesmanId || undefined,
    leadName: l.name.trim(),
    country: l.countryId || l.country.trim(),
    location: l.location.trim(),
    businessCategory: l.category,
    contactPerson: l.contactPerson.trim(),
    phone: l.phone.trim(),
    whatsapp: l.whatsapp.trim(),
    shipmentCategory: l.shipment,
    position: l.position,
    priority: l.priority,
    // A revisit date set on the form starts out pending.
    ...(l.revisitDate ? toRevisitBody({ revisitDate: l.revisitDate, revisitNote: l.revisitNote, revisitDone: false }) : {}),
  };
}

export function toFollowUp(d: BackendDoc): FollowUp {
  const tele = pick(d, "teleCaller", "telecaller", "teleCallerId", "assignedTo");
  const lead = pick(d, "lead", "dailyVisit", "visit");
  const customer = pick(d, "customer");
  const type = str(pick(d, "type", "refType", "targetType")).toLowerCase() === "customer" || (!lead && customer) ? "Customer" : "Lead";
  const ref = type === "Customer" ? customer : lead;
  return {
    id: str(d._id ?? (d as Record<string, unknown>).id),
    type,
    refId: refId(ref ?? pick(d, "refId")),
    name: str(pick(d, "name", "leadName", "customerName")) || nameOf(ref) || str(refField(ref, "leadName")),
    country: nameOf(pick(d, "country")) || nameOf(refField(ref, "country")),
    contact: str(pick(d, "contact", "phone", "contactNumber")),
    teleCallerId: refId(tele),
    teleCallerName: nameOf(tele) || str(pick(d, "teleCallerName")),
    instruction: str(pick(d, "instruction", "instructionNote", "note", "notes")) || "Follow up call",
    status: str(pick(d, "status", "callStatus")).toLowerCase() === "done" || str(pick(d, "status")).toLowerCase() === "completed" ? "Done" : "Pending",
    dueDate: day(pick(d, "dueDate", "callDate", "date")),
    outcome: str(pick(d, "outcome", "callOutcome", "result")),
    response: str(pick(d, "response", "responseNote", "remarks")),
    tries: num(pick(d, "tries", "attempts", "retryCount")),
    lastTriedOn: day(pick(d, "lastTriedOn", "lastAttempt", "triedOn")),
    tryNote: str(pick(d, "tryNote", "retryNote")),
    createdAt: day(pick(d, "createdAt", "assignedOn")),
    completedOn: day(pick(d, "completedOn", "doneOn", "completedAt")),
  };
}

function refField(ref: unknown, key: string): unknown {
  return ref && typeof ref === "object" ? (ref as Record<string, unknown>)[key] : undefined;
}

function toCallBody(f: Partial<FollowUpInput>) {
  return {
    type: f.type,
    ...(f.type === "Customer" ? { customer: f.refId } : f.type === "Lead" ? { lead: f.refId } : {}),
    name: f.name,
    country: f.country,
    contact: f.contact,
    teleCaller: f.teleCallerId,
    instruction: f.instruction,
    status: f.status,
    dueDate: f.dueDate,
    outcome: f.outcome,
    response: f.response,
    tries: f.tries,
    lastTriedOn: f.lastTriedOn,
    tryNote: f.tryNote,
    completedOn: f.completedOn,
  };
}

/** Drops fields left undefined, so an update only sends what changed. */
const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

const V = API_ENDPOINTS.CRM.DAILY_VISITS;
const F = API_ENDPOINTS.CRM.FOLLOW_UP_CALLS;

export const crmService = {
  async listLeads(): Promise<Lead[]> {
    const { data } = await api.get(V.BASE);
    return listOf(data, "dailyVisits", "visits", "leads", "dailyVisitList").map(toLead);
  },
  async createLead(input: LeadInput): Promise<void> {
    await api.post(V.BASE, clean(toVisitBody(input)));
  },
  async updateLead(id: string, input: LeadInput): Promise<void> {
    await api.put(V.BY_ID(id), clean(toVisitBody(input)));
  },
  /** Schedules, reschedules or completes a lead's revisit (only the revisit fields are sent). */
  async updateRevisit(id: string, change: RevisitChange): Promise<void> {
    await api.put(V.BY_ID(id), clean(toRevisitBody(change)));
  },
  async removeLead(id: string): Promise<void> {
    await api.delete(V.BY_ID(id));
  },
  async listCalls(): Promise<FollowUp[]> {
    const { data } = await api.get(F.BASE);
    return listOf(data, "followUpCalls", "calls", "followUps", "followUpCallList").map(toFollowUp);
  },
  async createCall(input: FollowUpInput): Promise<void> {
    await api.post(F.BASE, clean(toCallBody(input)));
  },
  async updateCall(id: string, changes: Partial<FollowUpInput>): Promise<void> {
    await api.put(F.BY_ID(id), clean(toCallBody(changes)));
  },
};
