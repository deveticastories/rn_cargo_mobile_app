/**
 * CRM (More → CRM) — the web console's /admin/crm on the phone. What shows depends on the login role:
 *   Admin        Dashboard · Leads (lead register) · Revisits · Inactive customers · Follow-ups
 *   Salesman     My performance · My leads · Revisits
 *   Tele Caller  My follow-up calls
 * Leads are salesmen's daily visits; an admin hands a lead or a customer gone quiet (no booking
 * in 60+ days) to a tele caller as a follow-up call, and the tele caller logs what was said.
 * A lead can also get a revisit date: the salesman goes back then and marks it visited.
 *
 * Salesman and Tele Caller logins don't open this through More: they get their own bottom tabs
 * (see RootNavigator), each showing one part of it through `CrmView` with a fixed `view`.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { CalendarClock, Check, ChevronLeft, Flag, PhoneCall, UserX } from "lucide-react-native";
import { showToast } from "@/components/AppToast";
import { traceApi } from "@/api/client";
import { BottomSheet } from "@/components/ActionSheet";
import { Button } from "@/components/Button";
import { DatePickerField } from "@/components/DatePickerField";
import { Card, Chip } from "@/components/primitives";
import { EmptyView, LoadingView, Notice, Screen } from "@/components/Screen";
import { SelectField } from "@/components/SelectSheet";
import { Txt } from "@/components/Txt";
import {
  dueBadge,
  INACTIVE_DAYS,
  isHot,
  revisitPending,
  useCrmUser,
  useInactiveCustomers,
  type InactiveCustomer,
} from "@/features/crm/crm";
import type { LeadPreset, MoreScreenProps } from "@/navigation/types";
import { POSITIONS, type FollowUp, type Lead, type Position } from "@/services/crmService";
import { ensureMaster } from "@/store/ensure";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchBookings } from "@/store/slices/bookingsSlice";
import { fetchCrm, saveLead } from "@/store/slices/crmSlice";
import { useTheme } from "@/theme/ThemeProvider";
import { initials, shortDate, todayISO } from "@/utils/format";
import { AssignCallSheet, LogResponseSheet, RevisitSheet, type CallTarget } from "./CallSheets";
import { CallCard, CrmDashboard, CrmDashboardSkeleton, InactiveRow, LeadCard, RevisitCard, STAGE_TONE } from "./CrmParts";
import { CenterHeader, crmCard, RoundButton, SearchPill, SoftBackground, useSurface } from "./CrmUi";

export type Tab = "dash" | "leads" | "rev" | "dorm" | "fu";
type RevTab = "due" | "next" | "done";
type FuTab = "all" | "over" | "today" | "next" | "done";
type Sort = "dateD" | "dateA" | "sales" | "pri";

interface Filters {
  q: string;
  pos: string;
  hot: boolean;
  from: string;
  to: string;
  sales: string;
  ship: "" | "AIR" | "SEA";
  sort: Sort;
}
const NO_FILTERS: Filters = { q: "", pos: "", hot: false, from: "", to: "", sales: "", ship: "", sort: "dateD" };
const SORTS: [Sort, string][] = [
  ["dateD", "Newest"],
  ["dateA", "Oldest"],
  ["sales", "Salesman"],
  ["pri", "Priority"],
];
const PRI_ORDER: Record<string, number> = { High: 0, Medium: 1, Low: 2 };

/** More → CRM (admins): every part of the CRM, switched with the chips under the header. */
export function CrmScreen(_: MoreScreenProps<"Crm">) {
  return <CrmView />;
}

/** The bottom tab each fixed view lives on, for Salesman / Tele Caller logins. */
const TAB_ROUTE: Partial<Record<Tab, "Home" | "Leads" | "Revisits" | "Calls">> = { dash: "Home", leads: "Leads", rev: "Revisits", fu: "Calls" };

export function CrmView({
  view,
  title = "CRM",
  callsMode,
  preset,
}: {
  /** Show only this part (a role's own tab); without it, the admin's chips switch between all parts. */
  view?: Tab;
  title?: string;
  /** Calls view: "open" = calls still to make (no Completed chip), "done" = completed calls only. */
  callsMode?: "open" | "done";
  /** Leads view: filters another tab asked for (e.g. Home's "Conversion calls" tile), applied when `at` changes. */
  preset?: { filters: LeadPreset; at: number };
}) {
  const t = useTheme();
  const surface = useSurface();
  const navigation = useNavigation();
  const dispatch = useAppDispatch();
  const me = useCrmUser();
  const { leads, calls, status, error } = useAppSelector((s) => s.crm);
  // Bookings (for inactive customers) are read once if no other screen has yet; a ref so it doesn't re-run `load`.
  const bookingsLoaded = useRef(false);
  bookingsLoaded.current = useAppSelector((s) => s.bookings.items.length > 0);
  const inactive = useInactiveCustomers();
  const isAdmin = me.crmRole === "Admin";
  const isSales = me.crmRole === "Salesman";
  const isTele = me.crmRole === "Tele Caller";

  const tabs: [Tab, string][] = isAdmin
    ? [
        ["dash", "Dashboard"],
        ["leads", "Leads"],
        ["rev", "Revisits"],
        ["dorm", "Inactive"],
        ["fu", "Follow-ups"],
      ]
    : isSales
      ? [
          ["dash", "My performance"],
          ["leads", "My leads"],
          ["rev", "Revisits"],
        ]
      : [["fu", "My calls"]];
  const [tabState, setTabState] = useState<Tab>(tabs[0][0]);
  const tab = view ?? (tabs.some(([k]) => k === tabState) ? tabState : tabs[0][0]);
  const [F, setF] = useState<Filters>(NO_FILTERS);
  // Sections visited inside this screen, so Back returns to the previous one (with its filters) before leaving the CRM.
  const history = useRef<{ tab: Tab; F: Filters }[]>([]);
  // With a fixed view, "go to another part" switches bottom tab instead.
  const setTab = (k: Tab, params?: { preset: LeadPreset; at: number }) => {
    if (!view) {
      if (k !== tab) history.current.push({ tab, F });
      return setTabState(k);
    }
    const route = TAB_ROUTE[k];
    if (route && k !== view) navigation.navigate("Main", { screen: route, params } as never);
  };
  const goBack = useCallback(() => {
    const prev = history.current.pop();
    if (!prev) return false;
    setTabState(prev.tab);
    setF(prev.F);
    return true;
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (view) return;
      const sub = BackHandler.addEventListener("hardwareBackPress", goBack);
      return () => sub.remove();
    }, [view, goBack])
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [fuTabState, setFuTab] = useState<FuTab>("all");
  const fuTab: FuTab = callsMode === "done" ? "done" : callsMode === "open" && fuTabState === "done" ? "all" : fuTabState;
  const presetAt = preset?.at;
  useEffect(() => {
    if (preset) setF({ ...NO_FILTERS, ...preset.filters });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetAt]);
  const [assignTo, setAssignTo] = useState<CallTarget | null>(null);
  const [logCall, setLogCall] = useState<FollowUp | null>(null);
  const [revTab, setRevTab] = useState<RevTab>("due");
  const [revisitLead, setRevisitLead] = useState<Lead | null>(null);
  // Change a lead's position (status) from its card.
  const [statusLead, setStatusLead] = useState<Lead | null>(null);
  const [statusSaving, setStatusSaving] = useState<Position | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const openStatus = (l: Lead) => {
    setStatusError(null);
    setStatusLead(l);
  };
  const changeStatus = async (l: Lead, position: Position) => {
    if (position === l.position) return setStatusLead(null);
    setStatusSaving(position);
    setStatusError(null);
    const { id: _id, salesmanName: _n, revisitDone, revisitDoneOn: _d, ...rest } = l;
    // As on the lead form: a revisit already made isn't sent again (that would reopen it).
    const input = revisitDone ? { ...rest, revisitDate: "", revisitNote: "", position } : { ...rest, position };
    traceApi("change status");
    const result = await dispatch(saveLead({ id: l.id, input })).finally(() => traceApi(null));
    setStatusSaving(null);
    if (saveLead.rejected.match(result)) return setStatusError(result.payload ?? "Couldn't change the status.");
    setStatusLead(null);
    showToast(`Moved to ${position}`, undefined, "success");
  };
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(() => {
    dispatch(ensureMaster("team"));
    dispatch(ensureMaster("customers"));
    if (isAdmin && !bookingsLoaded.current) dispatch(fetchBookings());
    return dispatch(fetchCrm());
  }, [dispatch, isAdmin]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );
  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), isAdmin ? dispatch(fetchBookings()) : null]);
    setRefreshing(false);
  };

  const today = todayISO();
  const mine = useMemo(() => (isSales ? leads.filter((l) => me.isMe(l.salesmanId)) : leads), [leads, isSales, me]);
  const myCalls = useMemo(() => (isTele ? calls.filter((c) => me.isMe(c.teleCallerId)) : calls), [calls, isTele, me]);
  const pendingFor = (type: "Lead" | "Customer", id: string) => calls.find((c) => c.type === type && c.refId === id && c.status === "Pending");
  const teleName = (c: FollowUp) => c.teleCallerName || me.teleCallers.find((p) => p.id === c.teleCallerId)?.name || "tele caller";
  const salesName = (l: Lead) => l.salesmanName || me.salesmen.find((p) => p.id === l.salesmanId)?.name || "—";

  const goLeads = (f: LeadPreset) => {
    if (view && view !== "leads") return setTab("leads", { preset: f, at: Date.now() });
    setF({ ...NO_FILTERS, ...f });
    setTab("leads");
  };
  const assignLead = (l: Lead) =>
    setAssignTo({ type: "Lead", id: l.id, name: l.name, country: l.country, contact: [l.contactPerson, l.phone].filter(Boolean).join(" · ") });
  const assignCustomer = (c: InactiveCustomer) => setAssignTo({ type: "Customer", id: c.id, name: c.name, country: c.country, contact: c.phone });

  // Lead register, filtered and sorted.
  const shownLeads = useMemo(() => {
    const q = F.q.trim().toLowerCase();
    const sorts: Record<Sort, (a: Lead, b: Lead) => number> = {
      dateD: (a, b) => b.date.localeCompare(a.date),
      dateA: (a, b) => a.date.localeCompare(b.date),
      sales: (a, b) => salesName(a).localeCompare(salesName(b)) || b.date.localeCompare(a.date),
      pri: (a, b) => PRI_ORDER[a.priority] - PRI_ORDER[b.priority],
    };
    return mine
      .filter(
        (l) =>
          (!F.from || l.date >= F.from) &&
          (!F.to || l.date <= F.to) &&
          (!isAdmin || !F.sales || l.salesmanId === F.sales) &&
          (!F.ship || l.shipment === F.ship) &&
          (!F.pos || l.position === F.pos) &&
          (!F.hot || isHot(l)) &&
          (!q || `${l.name} ${l.country} ${l.location}`.toLowerCase().includes(q))
      )
      .sort(sorts[F.sort]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine, F, isAdmin]);

  const fuFilter: Record<FuTab, (c: FollowUp) => boolean> = {
    all: (c) => c.status === "Pending",
    over: (c) => c.status === "Pending" && c.dueDate < today,
    today: (c) => c.status === "Pending" && c.dueDate === today,
    next: (c) => c.status === "Pending" && c.dueDate > today,
    done: (c) => c.status === "Done",
  };
  const shownCalls = myCalls
    .filter(fuFilter[fuTab])
    .sort((a, b) => (fuTab === "done" ? b.completedOn.localeCompare(a.completedOn) : a.dueDate.localeCompare(b.dueDate)));

  const revFilter: Record<RevTab, (l: Lead) => boolean> = {
    due: (l) => revisitPending(l) && l.revisitDate <= today,
    next: (l) => revisitPending(l) && l.revisitDate > today,
    done: (l) => !!l.revisitDate && l.revisitDone,
  };
  const shownRevisits = mine
    .filter(revFilter[revTab])
    .sort((a, b) => (revTab === "done" ? (b.revisitDoneOn || b.revisitDate).localeCompare(a.revisitDoneOn || a.revisitDate) : a.revisitDate.localeCompare(b.revisitDate)));

  const loading = status === "loading" && leads.length === 0 && calls.length === 0;
  const refresh = <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.primary} />;
  // Salesmen for the admin's dashboard: the team's, plus anyone who logged leads but isn't listed (e.g. role changed).
  const people = useMemo(
    () =>
      [...me.salesmen, ...leads.filter((l) => l.salesmanId).map((l) => ({ id: l.salesmanId, name: l.salesmanName || "Salesman" }))].filter(
        (p, i, a) => a.findIndex((x) => x.id === p.id) === i
      ),
    [me.salesmen, leads]
  );

  return (
    <Screen style={{ backgroundColor: t.isDark ? t.bg : "#EAF4F8" }}>
      <SoftBackground />
      {/* Salesman's Home has no title bar: the date and greeting sit at the top. */}
      {view !== "dash" && (
        <CenterHeader
          title={title}
          left={
            view ? (
              // Role tabs: the round avatar opens Profile.
              <RoundButton label="Profile" onPress={() => navigation.navigate("Main", { screen: "Profile" } as never)}>
                <Txt size={15} weight="bold" color={t.primary}>
                  {initials(me.name)}
                </Txt>
              </RoundButton>
            ) : (
              <RoundButton icon={ChevronLeft} label="Back" onPress={() => goBack() || navigation.goBack()} />
            )
          }
        />
      )}
      {!view && tabs.length > 1 && (
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {tabs.map(([k, l]) => (
              <Chip key={k} label={l} active={tab === k} onPress={() => setTab(k)} />
            ))}
          </ScrollView>
        </View>
      )}

      {loading ? (
        tab === "dash" ? <CrmDashboardSkeleton /> : <LoadingView label="Loading CRM…" />
      ) : tab === "dash" ? (
        <CrmDashboard
          mine={mine}
          leads={leads}
          calls={calls}
          inactive={inactive}
          isAdmin={isAdmin}
          name={me.name}
          people={people}
          error={error}
          refresh={refresh}
          onKpi={(k) => {
            if (k === "dorm") return setTab("dorm");
            if (k === "search") return goLeads({});
            if (k === "likely") return goLeads({ pos: "Decision Call" });
            if (k === "rev") {
              setRevTab("due");
              return setTab("rev");
            }
            if (k === "calls") {
              setFuTab("all");
              return setTab("fu");
            }
            goLeads(k === "today" ? { from: today, to: today } : k === "hot" ? { hot: true } : k === "won" ? { pos: "Conversion Call" } : {});
          }}
          onStage={(pos) => goLeads({ pos })}
          onOpenLead={(l) => navigation.navigate("CrmLeadForm", { id: l.id })}
          onRevisit={setRevisitLead}
          profile={
            view ? (
              <RoundButton label="Profile" onPress={() => navigation.navigate("Main", { screen: "Profile" } as never)}>
                <Txt size={15} weight="bold" color={t.primary}>
                  {initials(me.name)}
                </Txt>
              </RoundButton>
            ) : undefined
          }
          todo={[
            ...(isAdmin
              ? calls.filter(fuFilter.over).map((c) => ({
                  key: `c${c.id}`,
                  name: c.name,
                  why: `Follow-up overdue · ${teleName(c)}`,
                  when: `Overdue ${shortDate(c.dueDate)}`,
                  tone: "danger" as const,
                  icon: PhoneCall,
                  go: () => (setFuTab("over"), setTab("fu")),
                }))
              : []),
            ...mine
              .filter(revFilter.due)
              .sort((a, b) => a.revisitDate.localeCompare(b.revisitDate))
              .map((l) => ({
                key: `r${l.id}`,
                name: l.name,
                why: `Revisit${isAdmin ? ` · ${salesName(l)}` : ""}${l.revisitNote ? ` · ${l.revisitNote}` : ""}`,
                when: l.revisitDate < today ? `Overdue ${shortDate(l.revisitDate)}` : "Today",
                tone: l.revisitDate < today ? ("danger" as const) : ("warning" as const),
                icon: CalendarClock,
                go: () => setRevisitLead(l),
              })),
            ...mine
              .filter((l) => isHot(l) && (!isAdmin || !pendingFor("Lead", l.id)))
              .map((l) => ({
                key: `l${l.id}`,
                name: l.name,
                why: `${l.position} · ${[l.location, l.country].filter(Boolean).join(", ")}`,
                when: isAdmin ? "Follow-up required" : "High priority",
                tone: "warning" as const,
                icon: Flag,
                go: () => (isAdmin ? assignLead(l) : goLeads({ q: l.name })),
              })),
            ...(isAdmin
              ? inactive
                  .filter((c) => !pendingFor("Customer", c.id))
                  .slice(0, 3)
                  .map((c) => ({
                    key: `d${c.id}`,
                    name: c.name,
                    why: `No booking since ${shortDate(c.last)}`,
                    when: `${c.days} days`,
                    tone: "neutral" as const,
                    icon: UserX,
                    go: () => assignCustomer(c),
                  }))
              : []),
          ]}
        />
      ) : tab === "leads" ? (
        <FlatList
          data={shownLeads}
          keyExtractor={(l) => l.id}
          contentContainerStyle={styles.list}
          refreshControl={refresh}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <>
              {error && <Notice message={error} onRetry={onRefresh} />}
              <View style={{ marginBottom: 14 }}>
                <SearchPill
                  value={F.q}
                  onChangeText={(q) => setF((f) => ({ ...f, q }))}
                  placeholder="Search leads"
                  onFilter={() => setFiltersOpen(true)}
                  filterActive={!!(F.from || F.to || F.sales || F.ship || F.sort !== "dateD")}
                />
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12 }}>
                <Chip label="All" count={mine.length} active={!F.pos && !F.hot} onPress={() => setF((f) => ({ ...f, pos: "", hot: false }))} />
                <Chip label="High priority" count={mine.filter(isHot).length} active={F.hot} onPress={() => setF((f) => ({ ...f, pos: "", hot: true }))} />
                {POSITIONS.map((p) => (
                  <Chip key={p} label={p} count={mine.filter((l) => l.position === p).length} active={F.pos === p} onPress={() => setF((f) => ({ ...f, pos: p, hot: false }))} />
                ))}
              </ScrollView>
            </>
          }
          ListEmptyComponent={<EmptyView title="No leads found" message={mine.length ? "Adjust the search or reset the filters." : "Use the + button to add a lead."} />}
          renderItem={({ item: l }) => {
            const pending = isAdmin ? pendingFor("Lead", l.id) : undefined;
            return (
              <LeadCard
                lead={l}
                salesman={isAdmin ? salesName(l) : undefined}
                onOpen={() => navigation.navigate("CrmLeadForm", { id: l.id })}
                onRevisit={() => setRevisitLead(l)}
                onStatus={() => openStatus(l)}
                assign={isAdmin ? { withName: pending ? teleName(pending) : undefined, onAssign: () => assignLead(l) } : undefined}
              />
            );
          }}
        />
      ) : tab === "rev" ? (
        <FlatList
          data={shownRevisits}
          keyExtractor={(l) => l.id}
          contentContainerStyle={styles.list}
          refreshControl={refresh}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12 }}>
              {(
                [
                  ["due", "Due"],
                  ["next", "Upcoming"],
                  ["done", "Completed"],
                ] as [RevTab, string][]
              ).map(([k, l]) => (
                <Chip key={k} label={l} count={mine.filter(revFilter[k]).length} active={revTab === k} onPress={() => setRevTab(k)} />
              ))}
            </ScrollView>
          }
          ListEmptyComponent={
            <EmptyView
              title={revTab === "done" ? "No completed revisits" : "No revisits scheduled"}
              message={revTab === "done" ? "Completed revisits will appear here." : "Use the Revisit option on a lead to schedule one."}
            />
          }
          renderItem={({ item: l }) => <RevisitCard lead={l} salesman={isAdmin ? salesName(l) : undefined} onOpen={() => setRevisitLead(l)} />}
        />
      ) : tab === "dorm" ? (
        <ScrollView contentContainerStyle={styles.list} refreshControl={refresh} showsVerticalScrollIndicator={false}>
          {inactive.length === 0 ? (
            <EmptyView title="No inactive customers" message={`All customers have booked within the last ${INACTIVE_DAYS} days.`} />
          ) : (
            <>
              <Txt size={13} muted style={{ marginBottom: 10 }}>
                {inactive.length} customer{inactive.length === 1 ? "" : "s"} without a booking in {INACTIVE_DAYS}+ days
              </Txt>
              <Card padded={false} style={[crmCard.card, surface]}>
                {inactive.map((c, i) => {
                  const pending = pendingFor("Customer", c.id);
                  return (
                    <InactiveRow
                      key={c.id}
                      customer={c}
                      withName={pending ? teleName(pending) : undefined}
                      onAssign={() => assignCustomer(c)}
                      last={i === inactive.length - 1}
                    />
                  );
                })}
              </Card>
            </>
          )}
        </ScrollView>
      ) : (
        <FlatList
          data={shownCalls}
          keyExtractor={(c) => c.id}
          contentContainerStyle={styles.list}
          refreshControl={refresh}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <>
              {error && <Notice message={error} onRetry={onRefresh} />}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12 }}>
                {(
                  [
                    ["all", "Pending"],
                    ["over", "Overdue"],
                    ["today", "Due today"],
                    ["next", "Upcoming"],
                    ["done", "Completed"],
                  ] as [FuTab, string][]
                )
                  // A role's Calls tab leaves Completed to its own tab; that tab has no chips at all.
                  .filter(([k]) => (callsMode === "open" ? k !== "done" : callsMode !== "done"))
                  .map(([k, l]) => (
                  <Chip key={k} label={l} count={myCalls.filter(fuFilter[k]).length} active={fuTab === k} onPress={() => setFuTab(k)} />
                ))}
              </ScrollView>
            </>
          }
          ListEmptyComponent={<EmptyView title="No follow-ups" message={isTele ? "Follow-ups assigned to you will appear here." : "Assign follow-ups from the Leads or Inactive tab."} />}
          renderItem={({ item: c }) => {
            const lead = c.type === "Lead" ? leads.find((l) => l.id === c.refId) : undefined;
            return (
              <CallCard
                call={c}
                lead={lead}
                due={dueBadge(c)}
                teleName={isTele ? undefined : teleName(c)}
                onLog={isTele ? () => setLogCall(c) : undefined}
                onRevisit={lead ? () => setRevisitLead(lead) : undefined}
              />
            );
          }}
        />
      )}

      <BottomSheet visible={filtersOpen} title="Filters" onClose={() => setFiltersOpen(false)}>
        <ScrollView style={{ maxHeight: 560 }} showsVerticalScrollIndicator={false}>
          <View style={{ flexDirection: "row", gap: 12 }}>
            <View style={{ flex: 1 }}>
              <DatePickerField label="From" value={F.from} onChange={(from) => setF((f) => ({ ...f, from }))} />
            </View>
            <View style={{ flex: 1 }}>
              <DatePickerField label="To" value={F.to} onChange={(to) => setF((f) => ({ ...f, to }))} />
            </View>
          </View>
          <View style={{ height: 14 }} />
          {isAdmin && (
            <SelectField
              label="Salesman"
              placeholder="All salesmen"
              value={F.sales}
              onChange={(sales) => setF((f) => ({ ...f, sales }))}
              options={[{ value: "", label: "All salesmen" }, ...me.salesmen.map((p) => ({ value: p.id, label: p.name }))]}
            />
          )}
          <Txt size={13} weight="semibold" style={{ marginTop: 14, marginBottom: 8 }}>
            Shipment
          </Txt>
          <View style={styles.wrapRow}>
            {(["", "AIR", "SEA"] as const).map((v) => (
              <Chip key={v || "all"} label={v || "All"} active={F.ship === v} onPress={() => setF((f) => ({ ...f, ship: v }))} />
            ))}
          </View>
          <Txt size={13} weight="semibold" style={{ marginTop: 14, marginBottom: 8 }}>
            Sort by
          </Txt>
          <View style={styles.wrapRow}>
            {SORTS.map(([v, l]) => (
              <Chip key={v} label={l} active={F.sort === v} onPress={() => setF((f) => ({ ...f, sort: v }))} />
            ))}
          </View>
          <View style={{ flexDirection: "row", gap: 10, marginTop: 18 }}>
            <Button title="Reset" variant="secondary" style={{ flex: 1 }} onPress={() => setF(NO_FILTERS)} />
            <Button title="Apply" style={{ flex: 1 }} onPress={() => setFiltersOpen(false)} />
          </View>
        </ScrollView>
      </BottomSheet>

      <BottomSheet visible={!!statusLead} title="Change status" subtitle={statusLead?.name} onClose={() => setStatusLead(null)}>
        {statusError && <Notice message={statusError} tone="danger" />}
        {POSITIONS.map((p, i) => {
          const tone = STAGE_TONE[p] ?? "neutral";
          const color = tone === "neutral" ? t.textMuted : t.tones[tone].fg;
          const current = statusLead?.position === p;
          return (
            <Pressable
              key={p}
              disabled={!!statusSaving}
              onPress={() => statusLead && changeStatus(statusLead, p)}
              style={({ pressed }) => [
                styles.statusRow,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border },
                pressed && { opacity: 0.6 },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: current }}
            >
              <View style={[styles.statusDot, { backgroundColor: color }]} />
              <Txt size={15} weight={current ? "bold" : "regular"} style={{ flex: 1 }}>
                {p}
              </Txt>
              {statusSaving === p ? (
                <Txt size={12} muted>
                  Saving…
                </Txt>
              ) : current ? (
                <Check size={18} color={t.primary} />
              ) : null}
            </Pressable>
          );
        })}
      </BottomSheet>

      <AssignCallSheet target={assignTo} teleCallers={me.teleCallers} onClose={() => setAssignTo(null)} />
      <LogResponseSheet
        call={logCall}
        lead={logCall?.type === "Lead" ? leads.find((l) => l.id === logCall.refId) : undefined}
        onClose={() => setLogCall(null)}
      />
      <RevisitSheet lead={revisitLead} canMarkVisited={!isTele} onClose={() => setRevisitLead(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  statusRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  chipRow: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
  list: { paddingHorizontal: 20, paddingBottom: 40, flexGrow: 1 },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", rowGap: 8 },
});
