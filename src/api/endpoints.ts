/**
 * Every cargo-backend path the app calls, relative to `API_BASE_URL`.
 * Ported 1:1 from the web app's `src/constants/ApiConstants.ts`.
 */
function crud<P extends string>(base: P) {
  return {
    BASE: base,
    BY_ID: (id: string) => `${base}/${id}`,
    STATUS: (id: string) => `${base}/${id}/status`,
  } as const;
}

export const API_ENDPOINTS = {
  AUTH: { LOGIN: "/auth/login" },
  EMPLOYEES: crud("/employees"),
  CUSTOMERS: crud("/customers"),
  STORES: crud("/stores"),
  COUNTRIES: crud("/countries"),
  DELIVERY_PARTNERS: crud("/delivery-partners"),
  PICKUP_PARTNERS: crud("/pickup-partners"),
  PRICING: { BASE: "/pricing", BY_ID: (id: string) => `/pricing/${id}` },
  FABRICS: crud("/fabrics"),
  PRODUCTS: crud("/products"),
  UNITS: crud("/units"),
  PICKUP_ASSIGNS: {
    ...crud("/pickup-assigns"),
    PAYMENT_STATUS: (id: string) => `/pickup-assigns/${id}/payment-status`,
    COLLECTED: (id: string) => `/pickup-assigns/${id}/collected`,
  },
  PRE_BOOKINGS: crud("/pre-bookings"),
  DELIVERY_ASSIGNS: crud("/delivery-assigns"),
  BOOKINGS: {
    ...crud("/bookings"),
    PACKAGE_LIST_STATUS: (id: string) => `/bookings/${id}/package-list-status`,
    STUFF_STATUS: (id: string) => `/bookings/${id}/stuff-status`,
    /** Bundle marks (serial nos) of several bookings at once, set on "Go to stuffing". */
    BUNDLE_MARK: "/bookings/bundle-mark",
    /** Stuffed bookings whose receiver is outside the UAE — the ones a delivery partner is assigned to. */
    OUTSIDE_UAE: "/bookings/outside-uae",
  },
  CONTAINERS: crud("/containers"),
  STUFFINGS: { BASE: "/stuffings", BY_ID: (id: string) => `/stuffings/${id}` },
  PACKAGES: { BASE: "/packages", BY_ID: (id: string) => `/packages/${id}`, BY_BOOKING: (id: string) => `/packages/booking/${id}` },
  INVOICES: { BASE: "/invoices", BY_ID: (id: string) => `/invoices/${id}` },
  CREDIT_NOTES: crud("/credit-notes"),
  /** Petty cash totals: cash in hand, daily expenses, pickup payments and the balance after them. */
  PETTY_CASH: "/petty-cash",
  /** Pickup payments made from petty cash (the Pickup role's Wallet "Used"). */
  PETTY_CASH_PICKUP_PAYMENTS: "/petty-cash/pickup-payments",
  /** Payments made from petty cash by a Salesman (the Salesman role's Wallet "Used"). */
  PETTY_CASH_SALESMAN_PAYMENTS: "/petty-cash/salesman-payments",
  DAILY_EXPENSES: crud("/daily-expenses"),
  RECEIPT_ENTRIES: {
    ...crud("/receipt-entries"),
    DELIVERY_PARTNER_STATUS: (id: string) => `/receipt-entries/${id}/delivery-partner-status`,
  },
  /** CRM (web console's /admin/crm): salesmen's daily visits (leads) and tele callers' follow-up calls. */
  CRM: {
    DAILY_VISITS: crud("/crm/daily-visits"),
    FOLLOW_UP_CALLS: crud("/crm/follow-up-calls"),
  },
} as const;
