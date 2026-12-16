/**
 * Declarative description of every master / operations module the "More"
 * tab manages. One generic list screen + one generic form screen render all
 * of them from this config, mirroring the web app's `MasterView`.
 */
import type { ComponentType } from "react";
import {
  CalendarClock,
  ClipboardList,
  Globe,
  Package,
  PackageCheck,
  Ruler,
  Shirt,
  Store,
  Tag,
  Truck,
  User,
  Users,
  Bike,
} from "lucide-react-native";
import { API_ENDPOINTS } from "@/api/endpoints";
import type { PlaceSeg } from "@/components/Place";
import type { BackendDoc } from "@/types";
import type { Tone } from "@/theme/palette";
import { money, shortDate } from "@/utils/format";
import { canonicalPlace } from "@/utils/pricing";
import { nameOf, refField, refId, str } from "@/services/mappers";

export type MasterKey =
  | "team"
  | "customers"
  | "stores"
  | "countries"
  | "deliveryPartners"
  | "pickupPartners"
  | "pricing"
  | "products"
  | "fabrics"
  | "units"
  | "pickupAssigns"
  | "preBookings"
  | "deliveryAssigns"
  /** Not a module of its own: the bookings Delivery assign picks from (`/bookings/outside-uae`). */
  | "outsideUaeBookings";

export type FieldType = "text" | "number" | "email" | "phone" | "password" | "date" | "select" | "ref";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  placeholder?: string;
  options?: string[];
  /** For `select` fields: options are another master's records, saved by their name (not their id). */
  choicesFrom?: { master: MasterKey; labelKey: string };
  /**
   * For `select` fields: the options are a list on the record picked in another field — e.g. Location
   * lists the locations of the Country chosen above. Changing that field clears a value not in its list.
   */
  optionsFrom?: { parent: string; master: MasterKey; listKey: string; emptyText?: string };
  /** For `ref` fields: which master the options come from and how to label them. */
  ref?: {
    master: MasterKey;
    labelKey: string;
    filter?: (doc: BackendDoc, ctx: FormContext, pick: FormPick) => boolean;
    /**
     * Options depend on what's chosen in this other field (filter with `pick`): until it's chosen the list
     * is empty, and changing it clears a choice that no longer fits.
     */
    after?: string;
    /** With `after`: once that field is chosen, the first fitting record is filled in automatically. */
    autoPick?: boolean;
    /** Option text when one field isn't enough (default: the `labelKey` field). */
    label?: (doc: BackendDoc) => string;
    /** Shown when there's nothing to pick (default: "No … yet — add one under More first."). */
    emptyText?: string;
  };
  /** Always this value: shown locked, and sent on every save (e.g. a sender's location is always India). */
  fixedValue?: string;
  /** Cleans up what's typed, as it's typed (e.g. LR numbers: allowed characters only, upper case). */
  sanitize?: (value: string) => string;
  /** Only shown when this returns true for the current form values. */
  visibleWhen?: (values: Record<string, string>) => boolean;
  /** Password-style fields: blank on edit means "keep current". */
  optionalOnEdit?: boolean;
  /** Pre-filled on a new record (and sent even when the field is hidden). */
  defaultValue?: string;
  /** For `ref` fields: pre-selects the matching active record on a new record, once its master has loaded. */
  defaultRef?: (doc: BackendDoc) => boolean;
  /** Not shown at all in this context. */
  hidden?: (ctx: FormContext) => boolean;
  /** Shown but locked in this context; its value is never sent. */
  readOnly?: (ctx: FormContext) => boolean;
  /** Once the select is set to this value it can't be switched back (still sent on save). */
  finalValue?: string;
  /** A stored 0 shows as an empty box, so a number can be typed straight in. */
  blankWhenZero?: boolean;
  /** Help text under the field. */
  hint?: string;
  /** Ask before switching to another option; return null to switch straight away. */
  confirmChange?: (next: string, ctx: FormContext) => { title: string; message: string } | null;
}

/** The form's current values, and a way to read the record a ref field points at. */
export interface FormPick {
  values: Record<string, string>;
  /** The record of `master` with this id (e.g. the booking chosen above). */
  lookup: (master: MasterKey, id: string) => BackendDoc | undefined;
}

/** Whether the form is editing, and the record's values as loaded (empty for a new one). */
export interface FormContext {
  isEdit: boolean;
  initial: Record<string, string>;
  /** The saved record, for rules that depend on fields not on the form. */
  doc?: BackendDoc;
  /** Signed in with the Pickup role. */
  pickupMode?: boolean;
  /** This module's saved records, for rules across them (unique values, one assign per booking). */
  records?: BackendDoc[];
}

/** Pickup partners that aren't a transport: "Direct to Store" and "Our pickup boy". */
const isInHousePickup = (d: BackendDoc) => /^\s*(direct\s*to\s*store|our\s*pick\s*-?\s*up\s*boy|our\s*pick\s*boy)\s*$/i.test(str(d.name));

/** Pickup assign saved as Paid. */
const isPaid = (ctx: FormContext) => ctx.isEdit && ctx.initial.paymentStatus === "Paid";
/** Pickup assign saved as Collected. */
const isCollected = (ctx: FormContext) => ctx.isEdit && Boolean(ctx.doc) && pickupStarted(ctx.doc!);
/** Pickup assign with every bundle collected. */
const isFullyCollected = (ctx: FormContext) => ctx.isEdit && Boolean(ctx.doc) && pickupFullyCollected(ctx.doc!);
/** Pickup details are fixed once the pickup is paid or collected. */
const pickupClosed = (ctx: FormContext) => isPaid(ctx) || isCollected(ctx);

type IconType = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

export interface MasterDef {
  key: MasterKey;
  title: string;
  singular: string;
  endpoint: string;
  listKey: string;
  itemKey: string;
  icon: IconType;
  tone: Tone;
  hasStatus: boolean;
  /** Status kept as an "Active"/"Inactive" string in this field instead of the boolean `status`. */
  statusKey?: string;
  /** Added from elsewhere (the tab bar's + menu), so its list has no + button. */
  noListAdd?: boolean;
  fields: FieldDef[];
  primary: (doc: BackendDoc) => string;
  /** Lines with coloured locations / countries, shown instead of the plain primary / secondary text. */
  primarySegs?: (doc: BackendDoc) => PlaceSeg[];
  secondarySegs?: (doc: BackendDoc) => PlaceSeg[];
  secondary: (doc: BackendDoc) => string;
  /** Extra badge besides Active/Inactive (e.g. a pickup's collection status). */
  badge?: (doc: BackendDoc) => { label: string; tone: Tone } | null;
  /** cargo-backend requires a unique code this module's form never collects — generated on create. */
  autoCode?: { field: string; prefix: string };
  /** Other masters a ref field needs loaded. */
  dependsOn?: MasterKey[];
  /** Of those, the ones read again every time the form opens (lists that change outside this module). */
  refreshOnOpen?: MasterKey[];
  /** Module-specific checks after the per-field ones. */
  validate?: (values: Record<string, string>, ctx: FormContext) => string | null;
  /** Last tweaks to the payload before it's sent. */
  adjustPayload?: (payload: Record<string, unknown>, ctx: FormContext) => void;
  /** Whether a record may be deleted (default: always). */
  canDelete?: (doc: BackendDoc) => boolean;
  /** A saved record that can no longer be edited: returns why (the form shows it read-only, without Save). */
  locked?: (ctx: FormContext) => string | null;
  /** The edit form re-reads the record from the server (GET endpoint/:id) before showing it. */
  loadOnEdit?: boolean;
  /** A note shown at the top of the form (e.g. why some fields are locked). */
  notice?: (ctx: FormContext) => string | null;
}

/** Whether a record is active, whichever way its module stores status. */
export const isActive = (def: MasterDef, doc: BackendDoc) =>
  def.statusKey ? doc[def.statusKey] !== "Inactive" : doc.status !== false;

/** The fields that set a record's status. */
export const statusPayload = (def: MasterDef, active: boolean): Record<string, unknown> =>
  def.statusKey ? { [def.statusKey]: active ? "Active" : "Inactive" } : { status: active };

/** Pickup assigns: some bundles recorded — cargo-backend's "Collected" or "Partially Collected". */
export const pickupStarted = (d: BackendDoc) => d.pickupStatus === "Collected" || d.pickupStatus === "Partially Collected";

/** Bundles collected so far (0 while the pickup is pending). */
export const pickupCollectedCount = (d: BackendDoc) => (pickupStarted(d) ? Number(d.collectedBundle ?? 0) : 0);

/** Pickup assigns: every assigned bundle collected — the count is final. */
export const pickupFullyCollected = (d: BackendDoc) => pickupStarted(d) && pickupCollectedCount(d) >= Number(d.bundleCount ?? 0);

/** The pickup status cargo-backend uses for a collected count. */
export const pickupStatusFor = (collected: number, assigned: number) =>
  collected <= 0 ? "Pending" : collected >= assigned ? "Collected" : "Partially Collected";

const name = (doc: BackendDoc) => str(doc.name);
/** Segments joined with " · ", skipping empty ones; an array is one already-built group. */
const joinSegs = (...parts: (PlaceSeg | PlaceSeg[])[]): PlaceSeg[] => {
  const filled = parts.filter((p) => (Array.isArray(p) ? p.length > 0 : typeof p === "string" ? p !== "" : "location" in p ? p.location : p.country));
  return filled.flatMap((p, i) => [...(i ? [" · "] : []), ...(Array.isArray(p) ? p : [p])]);
};
/** "India → UAE" with both countries coloured. */
const routeSegs = (from: string, to: string): PlaceSeg[] => [{ country: from || "—" }, " → ", { country: to || "—" }];
const join = (...parts: unknown[]) => parts.filter((p) => p !== undefined && p !== null && p !== "").map(String).join(" · ");

const BUNDLE_TYPES = ["Bundle", "Box", "CBM", "KG"];


/* ----------------------------- Delivery assign ---------------------------- */

/** LR numbers as typed: letters, digits, - and / only, upper case, at most 20 (same as the web console). */
export const sanitizeLrNo = (v: string) =>
  v
    .replace(/[^A-Za-z0-9/-]/g, "")
    .replace(/^[/-]+/, "")
    .toUpperCase()
    .slice(0, 20);

/** The web console's LR number rule; null when it's fine. */
export function lrNoError(v: string): string | null {
  if (!/^[A-Za-z0-9][A-Za-z0-9/-]*$/.test(v) || !/\d/.test(v))
    return "LR number can only contain letters, numbers, - and / (no spaces or other symbols), and must include a number.";
  return v.length >= 3 && v.length <= 20 ? null : "LR number must be 3–20 characters long.";
}

/** "BK1023 — Sender → Receiver (Muscat, Oman)", as the web console lists a booking going outside the UAE. */
const outsideBookingLabel = (d: BackendDoc) => {
  const place = [str(refField(d.receiverDetails, "location")), str(refField(d.receiverCountry, "name"))].filter(Boolean).join(", ");
  const sender = str(refField(d.senderDetails, "name")) || "—";
  const receiver = str(refField(d.receiverDetails, "name")) || "—";
  return `${str(d.bookingId ?? d._id)} — ${sender} → ${receiver}${place ? ` (${place})` : ""}`;
};

/** Whether a delivery partner's route ends in `country` (a populated country, its id, or its name). */
function deliversTo(partner: BackendDoc, country: unknown): boolean {
  const to = partner.toCountry;
  const toId = refId(to);
  const wantId = refId(country);
  if (toId && wantId && toId === wantId) return true;
  const toName = canonicalPlace(nameOf(to)).toUpperCase();
  const wantName = canonicalPlace(nameOf(country)).toUpperCase();
  return Boolean(toName) && toName === wantName;
}

/** "Name — UAE → Oman": a delivery partner with its route. */
const partnerLabel = (d: BackendDoc) => {
  const route = [str(refField(d.from, "name")), str(refField(d.toCountry, "name"))].filter(Boolean).join(" → ");
  return [str(d.name), route].filter(Boolean).join(" — ");
};

export const MASTERS: Record<MasterKey, MasterDef> = {
  team: {
    key: "team",
    title: "Team",
    singular: "team member",
    endpoint: API_ENDPOINTS.EMPLOYEES.BASE,
    listKey: "employees",
    itemKey: "employee",
    icon: Users,
    tone: "purple",
    hasStatus: true,
    primary: name,
    secondary: (d) => join(d.empId, d.role, d.contact),
    fields: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "empId", label: "Employee ID", type: "text", required: true },
      { key: "contact", label: "Contact", type: "phone", required: true },
      { key: "role", label: "Role", type: "select", options: ["Admin", "Employee"], required: true },
      { key: "email", label: "Login email", type: "email" },
      { key: "password", label: "Password", type: "password", optionalOnEdit: true, placeholder: "Leave blank to keep current" },
      { key: "bloodGroup", label: "Blood group", type: "select", options: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] },
    ],
  },
  customers: {
    key: "customers",
    title: "Customers",
    singular: "customer",
    endpoint: API_ENDPOINTS.CUSTOMERS.BASE,
    listKey: "customers",
    itemKey: "customer",
    icon: User,
    tone: "info",
    hasStatus: true,
    dependsOn: ["countries"],
    primary: name,
    secondary: (d) => join(d.customerType, d.location, nameOf(d.country), d.whatsapp),
    secondarySegs: (d) => joinSegs(str(d.customerType), { location: str(d.location) }, { country: nameOf(d.country) }, str(d.whatsapp)),
    badge: (d) => (d.customerType ? { label: str(d.customerType), tone: d.customerType === "Sender" ? "info" : "purple" } : null),
    fields: [
      { key: "customerType", label: "Type", type: "select", options: ["Sender", "Receiver"], required: true },
      { key: "name", label: "Name", type: "text", required: true },
      { key: "whatsapp", label: "WhatsApp", type: "phone", required: true },
      // Senders are always in India.
      { key: "location", label: "Location", type: "text", fixedValue: "India", visibleWhen: (v) => v.customerType !== "Receiver" },
      // Receivers: Country first (saved by its id), then one of that country's locations.
      {
        key: "country",
        label: "Country",
        type: "ref",
        ref: { master: "countries", labelKey: "name" },
        visibleWhen: (v) => v.customerType === "Receiver",
        required: true,
      },
      {
        key: "location",
        label: "Location",
        type: "select",
        optionsFrom: { parent: "country", master: "countries", listKey: "location", emptyText: "This country has no locations yet — add them to the country on the web console." },
        visibleWhen: (v) => v.customerType === "Receiver",
        required: true,
      },
      { key: "alternativeNo", label: "Alternative number", type: "phone", visibleWhen: (v) => v.customerType === "Receiver" },
      { key: "discount", label: "Discount", type: "number", visibleWhen: (v) => v.customerType === "Receiver" },
    ],
  },
  stores: {
    key: "stores",
    title: "Stores",
    singular: "store",
    endpoint: API_ENDPOINTS.STORES.BASE,
    listKey: "stores",
    itemKey: "store",
    icon: Store,
    tone: "success",
    hasStatus: true,
    primary: (d) => str(d.location),
    primarySegs: (d) => [{ location: str(d.location) }],
    secondary: (d) => join(d.inCharge, d.contact),
    fields: [
      { key: "location", label: "Location", type: "text", required: true },
      { key: "inCharge", label: "In charge", type: "text", required: true },
      { key: "contact", label: "Contact", type: "phone", required: true },
    ],
  },
  countries: {
    key: "countries",
    title: "Country",
    singular: "country",
    endpoint: API_ENDPOINTS.COUNTRIES.BASE,
    listKey: "countries",
    itemKey: "country",
    icon: Globe,
    tone: "purple",
    hasStatus: true,
    primary: name,
    primarySegs: (d) => [{ country: str(d.name) }],
    secondary: () => "Delivery route endpoint",
    fields: [{ key: "name", label: "Country name", type: "text", required: true }],
  },
  deliveryPartners: {
    key: "deliveryPartners",
    title: "Delivery",
    singular: "delivery partner",
    endpoint: API_ENDPOINTS.DELIVERY_PARTNERS.BASE,
    listKey: "deliveryPartners",
    itemKey: "deliveryPartner",
    icon: Truck,
    tone: "warning",
    hasStatus: true,
    dependsOn: ["countries"],
    primary: name,
    secondary: (d) => join(`${str(refField(d.from, "name"))} → ${str(refField(d.toCountry, "name"))}`, d.charge !== undefined ? money(Number(d.charge)) : ""),
    secondarySegs: (d) =>
      joinSegs(routeSegs(str(refField(d.from, "name")), str(refField(d.toCountry, "name"))), d.charge !== undefined ? money(Number(d.charge)) : ""),
    fields: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "whatsapp", label: "WhatsApp", type: "phone", required: true },
      { key: "from", label: "From", type: "ref", ref: { master: "countries", labelKey: "name" }, required: true, defaultRef: (d) => canonicalPlace(d.name) === "UAE" },
      { key: "toCountry", label: "To", type: "ref", ref: { master: "countries", labelKey: "name" }, required: true },
      { key: "charge", label: "Charge", type: "number" },
    ],
  },
  pickupPartners: {
    key: "pickupPartners",
    title: "Pickup",
    singular: "pickup partner",
    endpoint: API_ENDPOINTS.PICKUP_PARTNERS.BASE,
    listKey: "pickupPartners",
    itemKey: "pickupPartner",
    icon: Bike,
    tone: "info",
    hasStatus: true,
    primary: name,
    secondary: (d) => str(d.whatsapp),
    fields: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "whatsapp", label: "WhatsApp", type: "phone", required: true },
    ],
  },
  pricing: {
    key: "pricing",
    title: "Pricing",
    singular: "price",
    endpoint: API_ENDPOINTS.PRICING.BASE,
    listKey: "pricings",
    itemKey: "pricing",
    icon: Tag,
    tone: "success",
    hasStatus: false,
    dependsOn: ["countries"],
    primary: (d) => `${str(d.from)} → ${str(d.to)}`,
    primarySegs: (d) => routeSegs(str(d.from), str(d.to)),
    secondary: (d) => `${money(Number(d.price ?? 0))} per ${str(d.uom)}`,
    fields: [
      { key: "from", label: "From", type: "select", choicesFrom: { master: "countries", labelKey: "name" }, required: true },
      { key: "to", label: "To", type: "select", choicesFrom: { master: "countries", labelKey: "name" }, required: true },
      { key: "uom", label: "Unit", type: "select", options: BUNDLE_TYPES, required: true },
      { key: "price", label: "Price", type: "number", required: true },
    ],
  },
  products: {
    key: "products",
    title: "Product",
    singular: "product",
    endpoint: API_ENDPOINTS.PRODUCTS.BASE,
    listKey: "products",
    itemKey: "product",
    icon: Package,
    tone: "purple",
    hasStatus: true,
    primary: name,
    secondary: () => "Packing list product",
    fields: [{ key: "name", label: "Product name", type: "text", required: true }],
  },
  fabrics: {
    key: "fabrics",
    title: "Fabric",
    singular: "fabric",
    endpoint: API_ENDPOINTS.FABRICS.BASE,
    listKey: "fabrics",
    itemKey: "fabric",
    icon: Shirt,
    tone: "purple",
    hasStatus: true,
    primary: name,
    secondary: () => "Packing list fabric",
    fields: [{ key: "name", label: "Fabric name", type: "text", required: true }],
  },
  units: {
    key: "units",
    title: "Units",
    singular: "unit",
    endpoint: API_ENDPOINTS.UNITS.BASE,
    listKey: "units",
    itemKey: "unit",
    icon: Ruler,
    tone: "info",
    hasStatus: true,
    statusKey: "unitStatus",
    primary: name,
    secondary: () => "Unit of measure",
    fields: [{ key: "name", label: "Unit name", type: "text", required: true, placeholder: "Kilogram" }],
  },
  pickupAssigns: {
    key: "pickupAssigns",
    title: "Pickup assign",
    singular: "pickup assign",
    endpoint: API_ENDPOINTS.PICKUP_ASSIGNS.BASE,
    listKey: "pickupAssigns",
    itemKey: "pickupAssign",
    icon: ClipboardList,
    tone: "info",
    hasStatus: true,
    dependsOn: ["pickupPartners"],
    loadOnEdit: true,
    primary: (d) => `LR ${str(d.lrNo)}`,
    secondary: (d) =>
      join(
        str(refField(d.transport, "name")),
        pickupStarted(d)
          ? `${str(d.collectedBundle ?? 0)}/${str(d.bundleCount)} collected · balance ${Math.max(0, Number(d.bundleCount ?? 0) - Number(d.collectedBundle ?? 0))}`
          : `${str(d.bundleCount)} bundles`,
        money(Number(d.amount ?? 0)),
        d.paymentStatus
      ),
    // From the counts, so an older record saved as "Collected" with bundles still due reads as partial.
    badge: (d) =>
      pickupFullyCollected(d)
        ? { label: "Collected", tone: "success" }
        : pickupStarted(d)
          ? { label: "Partially collected", tone: "info" }
          : { label: "Pending", tone: "warning" },
    fields: [
      {
        key: "transport",
        label: "Transport",
        type: "ref",
        // The Pickup role picks a real transport, not "Direct to Store" / "Our pickup boy" (a pickup already saved with one keeps it).
        ref: {
          master: "pickupPartners",
          labelKey: "name",
          filter: (d, ctx) => !(ctx.pickupMode && isInHousePickup(d) && d._id !== ctx.initial.transport),
        },
        required: true,
        readOnly: pickupClosed,
      },
      { key: "lrNo", label: "LR No", type: "text", required: true, readOnly: pickupClosed },
      { key: "bundleCount", label: "Bundle count", type: "number", required: true, readOnly: pickupClosed },
      // Nothing is collected on a new pickup; editing can correct the count.
      { key: "collectedBundle", label: "Collected bundles", type: "number", hidden: (ctx) => !ctx.isEdit, readOnly: isFullyCollected, placeholder: "0" },
      { key: "amount", label: "Amount", type: "number", required: true, readOnly: pickupClosed },
      // New pickups start Unpaid. An Unpaid pickup can still be marked Paid when edited; once Paid the whole record is locked.
      {
        key: "paymentStatus",
        label: "Payment",
        type: "select",
        options: ["Unpaid", "Paid"],
        required: true,
        defaultValue: "Unpaid",
        readOnly: isPaid,
        finalValue: "Paid",
        // Same question the web console asks before a payment status changes.
        confirmChange: (next) => ({ title: "Change payment status?", message: `Are you sure you want to change the payment status to ${next}?` }),
      },
      // Pickup status isn't on the form: like the web console, it's set from the list by recording collected bundles.
    ],
    validate: (values) =>
      Number(values.collectedBundle || 0) > Number(values.bundleCount || 0) ? "Collected bundles can't be more than the bundle count." : null,
    adjustPayload: (payload, ctx) => {
      if (!ctx.isEdit) payload.pickupStatus = "Pending";
      // Same as recording collected bundles from the list.
      else if (payload.collectedBundle !== undefined) {
        payload.pickupStatus = pickupStatusFor(Number(payload.collectedBundle), Number(payload.bundleCount ?? ctx.initial.bundleCount ?? 0));
      }
    },
    canDelete: (d) => !pickupStarted(d) && d.paymentStatus !== "Paid",
    // Paid: only the collected bundles can be updated. Collected: only the payment. Both: closed.
    locked: (ctx) => (isPaid(ctx) && isFullyCollected(ctx) ? "This pickup is paid and collected, so it can't be edited." : null),
    notice: (ctx) =>
      isPaid(ctx)
        ? "This pickup is paid — only the collected bundles can be updated."
        : isFullyCollected(ctx)
          ? "This pickup is collected — only the payment can be updated."
          : isCollected(ctx)
            ? "This pickup is partially collected — only the payment and collected bundles can be updated."
            : null,
  },
  preBookings: {
    key: "preBookings",
    title: "Pre-booking",
    singular: "pre-booking",
    endpoint: API_ENDPOINTS.PRE_BOOKINGS.BASE,
    listKey: "preBookingList",
    itemKey: "preBooking",
    icon: CalendarClock,
    tone: "purple",
    hasStatus: false,
    dependsOn: ["customers"],
    autoCode: { field: "preBookingId", prefix: "PBK" },
    noListAdd: true,
    primary: (d) => `${str(d.preBookingId)} · ${str(refField(d.sender, "name"))}`,
    secondary: (d) => join(`${str(d.bundleCount)} × ${str(d.bundleType)}`, d.phoneNumber, str(d.date).slice(0, 10)),
    badge: (d) => {
      const s = str(d.preBookingStatus || "Pending");
      return { label: s, tone: s === "Collected" ? "success" : s === "Canceled" ? "danger" : "warning" };
    },
    fields: [
      {
        key: "sender",
        label: "Sender",
        type: "ref",
        ref: { master: "customers", labelKey: "name", filter: (d) => d.customerType === "Sender" },
        required: true,
      },
      { key: "phoneNumber", label: "Phone number", type: "phone", required: true },
      { key: "date", label: "Date", type: "date", required: true },
      { key: "bundleCount", label: "Bundle count", type: "number", required: true },
      { key: "bundleType", label: "Bundle type", type: "select", options: BUNDLE_TYPES, required: true },
      { key: "preBookingStatus", label: "Status", type: "select", options: ["Pending", "Collected", "Canceled"], required: true, defaultValue: "Pending" },
    ],
    // Collected and Canceled pre-bookings are closed: view only, no delete.
    locked: (ctx) =>
      ctx.isEdit && (ctx.initial.preBookingStatus === "Collected" || ctx.initial.preBookingStatus === "Canceled")
        ? `This pre-booking is ${ctx.initial.preBookingStatus === "Collected" ? "collected" : "cancelled"}, so it can't be edited.`
        : null,
    canDelete: (d) => d.preBookingStatus !== "Collected" && d.preBookingStatus !== "Canceled",
  },
  // Web console: Operations → Delivery assign. A delivery partner for a stuffed booking going outside the UAE.
  deliveryAssigns: {
    key: "deliveryAssigns",
    title: "Delivery assign",
    singular: "delivery assign",
    endpoint: API_ENDPOINTS.DELIVERY_ASSIGNS.BASE,
    listKey: "deliveryAssigns",
    itemKey: "deliveryAssign",
    icon: PackageCheck,
    tone: "success",
    hasStatus: true,
    dependsOn: ["deliveryPartners", "outsideUaeBookings"],
    // Bookings join that list once stuffed, so it's read again each time the form opens.
    refreshOnOpen: ["outsideUaeBookings"],
    primary: (d) => join(str(refField(d.booking, "bookingId")) || "Booking", str(refField(d.deliveryPartner, "name"))),
    secondary: (d) =>
      join(
        d.lrNumber ? `LR ${str(d.lrNumber)}` : "",
        d.expectedDeliveryDate ? `Delivery ${shortDate(str(d.expectedDeliveryDate))}` : "",
        money(Number(d.amount ?? 0))
      ),
    fields: [
      {
        key: "booking",
        label: "Booking",
        type: "ref",
        required: true,
        ref: {
          master: "outsideUaeBookings",
          labelKey: "bookingId",
          label: outsideBookingLabel,
          // One delivery assign per booking: bookings already assigned are left out (except this one's own).
          filter: (d, ctx) => d._id === ctx.initial.booking || !(ctx.records ?? []).some((a) => refId(a.booking) === d._id && a._id !== ctx.doc?._id),
          emptyText: "No stuffed bookings going outside the UAE are waiting for a delivery partner.",
        },
      },
      {
        key: "deliveryPartner",
        label: "Delivery partner",
        type: "ref",
        required: true,
        // A dropdown shown once a booking is chosen: only partners for its country, the first one pre-selected.
        visibleWhen: (v) => Boolean(v.booking),
        ref: {
          autoPick: true,
          master: "deliveryPartners",
          labelKey: "name",
          label: partnerLabel,
          // Only partners whose route ends in the chosen booking's receiver country.
          after: "booking",
          filter: (partner, _ctx, { values, lookup }) => {
            const booking = lookup("outsideUaeBookings", values.booking);
            return booking ? deliversTo(partner, booking.receiverCountry) : false;
          },
          emptyText: "No delivery partner delivers to this booking's country — add one under More → Delivery.",
        },
      },
      { key: "lrNumber", label: "LR number", type: "text", required: true, placeholder: "e.g. LR-2026/0012", sanitize: sanitizeLrNo },
      { key: "expectedDeliveryDate", label: "Expected delivery date", type: "date", required: true },
      { key: "amount", label: "Amount", type: "number", required: true },
    ],
    validate: (values, ctx) => {
      const lr = values.lrNumber?.trim() ?? "";
      const lrProblem = lrNoError(lr);
      if (lrProblem) return lrProblem;
      const taken = (ctx.records ?? []).some((a) => a._id !== ctx.doc?._id && str(a.lrNumber).trim().toUpperCase() === lr.toUpperCase());
      if (taken) return `LR number ${lr} is already used by another delivery assign.`;
      if (!/^\d+(\.\d{1,2})?$/.test(values.amount?.trim() ?? "")) return "Enter a valid amount — numbers only, up to 2 decimal places.";
      return null;
    },
  },
  // Read-only list behind Delivery assign's Booking picker; never shown as a module.
  outsideUaeBookings: {
    key: "outsideUaeBookings",
    title: "Bookings going outside the UAE",
    singular: "booking",
    endpoint: API_ENDPOINTS.BOOKINGS.OUTSIDE_UAE,
    listKey: "data",
    itemKey: "data",
    icon: Package,
    tone: "info",
    hasStatus: false,
    fields: [],
    primary: (d) => str(d.bookingId),
    secondary: () => "",
  },
};

export const MASTER_GRID: MasterKey[] = [
  "team",
  "customers",
  "stores",
  // Country isn't offered as a module: countries are only read (GET) to fill the Country pickers.
  "deliveryPartners",
  "pickupPartners",
  "pricing",
  "products",
  "fabrics",
  "units",
];

/** Turns a raw doc into editable string form values (refs → their id, dates → YYYY-MM-DD). */
export function docToFormValues(def: MasterDef, doc: BackendDoc | undefined): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of def.fields) {
    const raw = doc?.[field.key];
    if (field.fixedValue !== undefined) values[field.key] = field.fixedValue;
    else if (!doc && field.defaultValue !== undefined) values[field.key] = field.defaultValue;
    else if (field.blankWhenZero && Number(raw) === 0) values[field.key] = "";
    else if (field.type === "password") values[field.key] = "";
    else if (field.type === "ref") values[field.key] = raw && typeof raw === "object" ? str((raw as { _id?: unknown })._id) : str(raw);
    else if (field.type === "date") values[field.key] = str(raw).slice(0, 10);
    else values[field.key] = str(raw);
  }
  return values;
}

/** Turns form values into a cargo-backend payload. */
const NEW_RECORD: FormContext = { isEdit: false, initial: {} };

export function formValuesToPayload(def: MasterDef, values: Record<string, string>, ctx: FormContext = NEW_RECORD): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const field of def.fields) {
    if (field.visibleWhen && !field.visibleWhen(values)) continue;
    if (field.fixedValue !== undefined) {
      payload[field.key] = field.fixedValue;
      continue;
    }
    // Locked fields keep whatever the record already has.
    if (field.readOnly?.(ctx)) continue;
    const value = values[field.key]?.trim() ?? "";
    // Blank optional fields (and a blank password on edit) are simply not sent.
    if (value === "") continue;
    payload[field.key] = field.type === "number" ? Number(value) : value;
  }
  def.adjustPayload?.(payload, ctx);
  return payload;
}

export function validateForm(def: MasterDef, values: Record<string, string>, ctx: FormContext): string | null {
  const isEdit = ctx.isEdit;
  for (const field of def.fields) {
    if (field.visibleWhen && !field.visibleWhen(values)) continue;
    if (field.hidden?.(ctx) || field.readOnly?.(ctx) || field.fixedValue !== undefined) continue;
    const value = values[field.key]?.trim() ?? "";
    if (field.required && !value && !(isEdit && field.optionalOnEdit)) return `${field.label} is required.`;
    if (value && field.type === "number" && !Number.isFinite(Number(value))) return `${field.label} must be a number.`;
    if (value && field.type === "email" && !/^\S+@\S+\.\S+$/.test(value)) return `${field.label} must be a valid email.`;
    if (value && field.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${field.label} must be in YYYY-MM-DD format.`;
  }
  return def.validate?.(values, ctx) ?? null;
}
