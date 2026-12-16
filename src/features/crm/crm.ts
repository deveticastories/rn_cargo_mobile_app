/** CRM helpers shared by its screens: who's using it, the team lists, inactive customers and badge colours. */
import { useMemo } from "react";
import { Linking } from "react-native";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { roleName } from "@/services/authService";
import { isSalesRole, isTeleRole } from "@/store/slices/authSlice";
import { countryNameFrom } from "@/hooks/useCustomerLookup";
import { str } from "@/services/mappers";
import type { FollowUp, Lead } from "@/services/crmService";
import { useAppSelector } from "@/store/hooks";
import type { Tone } from "@/theme/palette";
import { daysFromToday, fullDate, todayISO } from "@/utils/format";

export type CrmRole = "Admin" | "Salesman" | "Tele Caller";

/** CRM view by login role: salesmen see their own leads, tele callers their own calls, everyone else everything. */
export function crmRoleOf(role: string): CrmRole {
  if (isSalesRole(role)) return "Salesman";
  if (isTeleRole(role)) return "Tele Caller";
  return "Admin";
}

export interface Person {
  id: string;
  name: string;
}

/** The signed-in user, their CRM role, and the team's salesmen and tele callers (by their Team role). */
export function useCrmUser() {
  const { user, name, role } = useCurrentUser();
  const team = useAppSelector((s) => s.masters.team.items);
  return useMemo(() => {
    const people = (re: RegExp): Person[] =>
      team.filter((e) => re.test(roleName(e.role)) && e.status !== false).map((e) => ({ id: str(e._id), name: str(e.name) || "—" }));
    const crmRole = crmRoleOf(role);
    // Leads and calls point at the Team (employee) record; the login account may have its own id, so find the
    // employee by id or login email. Both ids count as "me".
    const email = user?.email?.toLowerCase() ?? "";
    const employee = team.find((e) => str(e._id) === user?.id || (email && str(e.email).toLowerCase() === email));
    const ids = [user?.id ?? "", employee ? str(employee._id) : ""].filter(Boolean);
    return {
      id: ids[ids.length - 1] ?? "",
      isMe: (id: string) => !!id && ids.includes(id),
      name,
      crmRole,
      salesmen: people(/sales/i),
      teleCallers: people(/tele/i),
    };
  }, [user, name, role, team]);
}

export interface InactiveCustomer {
  id: string;
  name: string;
  country: string;
  phone: string;
  /** Last booking date and how many days ago it was. */
  last: string;
  days: number;
  jobs: number;
}

export const INACTIVE_DAYS = 60;

/** Customers who have booked before but not in the last 60 days, longest-quiet first. */
export function useInactiveCustomers(): InactiveCustomer[] {
  const customers = useAppSelector((s) => s.masters.customers.items);
  const bookings = useAppSelector((s) => s.bookings.items);
  const countries = useAppSelector((s) => s.masters.countries.items);
  return useMemo(() => {
    const seen = new Map<string, { last: string; jobs: number }>();
    for (const b of bookings) {
      const id = b.sender.id;
      if (!id) continue;
      const e = seen.get(id) ?? { last: "", jobs: 0 };
      e.jobs += 1;
      if (b.date > e.last) e.last = b.date;
      seen.set(id, e);
    }
    const out: InactiveCustomer[] = [];
    for (const c of customers) {
      const e = seen.get(str(c._id));
      if (!e || c.status === false) continue;
      const days = -(daysFromToday(e.last) ?? 0);
      if (days < INACTIVE_DAYS) continue;
      out.push({ id: str(c._id), name: str(c.name) || "—", country: countryNameFrom(countries, c.country), phone: str(c.whatsapp || c.alternativeNo), last: e.last, days, jobs: e.jobs });
    }
    return out.sort((a, b) => b.days - a.days);
  }, [customers, bookings, countries]);
}

export const isHot = (l: Lead) => l.priority === "High" && l.position !== "Conversion Call";


/** "Overdue · 05 Dec", "Due today", "Due 12 Dec" or "Completed", with its colour. */
export function dueBadge(f: FollowUp): { label: string; tone: Tone } {
  if (f.status === "Done") return { label: "Completed", tone: "success" };
  const today = todayISO();
  if (f.dueDate < today) return { label: `Overdue · ${fullDate(f.dueDate)}`, tone: "danger" };
  if (f.dueDate === today) return { label: "Due today", tone: "warning" };
  return { label: `Due ${fullDate(f.dueDate)}`, tone: "neutral" };
}

/** A lead's revisit: "Revisit overdue · 05 Dec", "Revisit today", "Revisit 12 Dec" or "Revisit completed · 08 Dec"; null when none. */
export function revisitBadge(l: Lead): { label: string; tone: Tone } | null {
  if (!l.revisitDate) return null;
  if (l.revisitDone) return { label: `Revisit completed · ${fullDate(l.revisitDoneOn || l.revisitDate)}`, tone: "success" };
  const today = todayISO();
  if (l.revisitDate < today) return { label: `Revisit overdue · ${fullDate(l.revisitDate)}`, tone: "danger" };
  if (l.revisitDate === today) return { label: "Revisit today", tone: "warning" };
  return { label: `Revisit ${fullDate(l.revisitDate)}`, tone: "info" };
}

/** A revisit still to make (scheduled, not done). */
export const revisitPending = (l: Lead) => !!l.revisitDate && !l.revisitDone;

/** YYYY-MM-DD `n` days from today. */
export function daysAhead(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const digits = (v?: string) => (v ?? "").replace(/[^\d]/g, "");
export const hasPhone = (v?: string) => digits(v).length >= 6;
export const callPhone = (v?: string) => hasPhone(v) && void Linking.openURL(`tel:+${digits(v)}`);
export const openWhatsApp = (v?: string) => hasPhone(v) && void Linking.openURL(`https://wa.me/${digits(v)}`);
