/** 07 · Finance — invoices, receipts and petty cash funds (expenses live under More → Masters). */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChartColumn, ChevronLeft, FileText, Receipt, Truck, Wallet, X } from "lucide-react-native";
import { financeService, type PickupPayment } from "@/services/financeService";
import { Button } from "@/components/Button";
import { TextField } from "@/components/TextField";
import { Badge, Card, IconButton, IconTile, ProgressBar, SectionTitle } from "@/components/primitives";
import { EmptyView, Notice, Screen } from "@/components/Screen";
import { Segmented } from "@/components/Segmented";
import { SelectField } from "@/components/SelectSheet";
import { Txt } from "@/components/Txt";
import { useRefresh } from "@/hooks/useBootstrapData";
import type { MoreScreenProps } from "@/navigation/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { INVOICE_TONE, invoiceStatus, selectPettyCash, selectReceivedByInvoice } from "@/store/selectors";
import { fetchBookings } from "@/store/slices/bookingsSlice";
import { addFund, deleteFund, fetchFinance } from "@/store/slices/financeSlice";
import { useTheme } from "@/theme/ThemeProvider";
import { isSameMonth, money, shortDate } from "@/utils/format";
import { showAlert } from "@/components/AppAlert";
import { CreatedBy } from "@/components/CreatedBy";
import { roleName } from "@/services/authService";
import { refId, str } from "@/services/mappers";
import type { BackendDoc } from "@/types";
import { ensureMaster } from "@/store/ensure";
import { FUND_ASSIGNEES, type CreditNoteEntry, type FundAssignee } from "@/types";

type Tab = "invoices" | "receipts" | "funds";
const TABS = ["funds", "invoices", "receipts"] as const;
const TAB_LABELS = { invoices: "Invoices", receipts: "Receipts", funds: "Funds" } as const;
const PAGE = 8;
/** The Funds tab's two lists. */
type FundView = "funds" | "pickups";
const FUND_VIEWS = ["funds", "pickups"] as const;
const FUND_VIEW_LABELS = { funds: "Funds", pickups: "Pickup payments" } as const;

export function FinanceScreen({ navigation, route }: MoreScreenProps<"Finance">) {
  const t = useTheme();
  const dispatch = useAppDispatch();
  const { invoices, receipts, creditNotes, expenses, pettyCash: pettyCashTotals } = useAppSelector((s) => s.finance);
  const bookings = useAppSelector((s) => s.bookings.items);
  const receivedByInvoice = useAppSelector(selectReceivedByInvoice);
  const pettyCash = useAppSelector(selectPettyCash);

  const [tab, setTab] = useState<Tab>(route.params?.tab ?? "funds");
  const [monthOnly, setMonthOnly] = useState(true);
  // Shortcuts (dashboard "Invoice", booking detail) can deep-link to a tab while this screen is already open.
  useEffect(() => {
    if (route.params?.tab) setTab(route.params.tab);
  }, [route.params?.tab]);
  const [showAll, setShowAll] = useState(false);
  // The fund sheet: closed, adding a new fund, or editing this entry.
  const [fundOpen, setFundOpen] = useState<false | "new" | CreditNoteEntry>(false);

  // Pickup payments paid from petty cash (`GET /petty-cash/pickup-payments`): null until loaded or when it fails.
  const [pickupPayments, setPickupPayments] = useState<PickupPayment[] | null>(null);
  const [showAllPickups, setShowAllPickups] = useState(false);
  // Funds tab: which list is shown.
  const [fundsView, setFundsView] = useState<FundView>("funds");
  const loadPickupPayments = useCallback(
    () =>
      financeService
        .getPickupPayments()
        .then((r) => setPickupPayments(r.entries))
        .catch(() => setPickupPayments((prev) => prev ?? [])),
    []
  );
  useEffect(() => {
    loadPickupPayments();
  }, [loadPickupPayments]);

  const load = useCallback(
    () => Promise.all([dispatch(fetchFinance()), dispatch(fetchBookings()), loadPickupPayments()]),
    [dispatch, loadPickupPayments]
  );
  const { refreshing, onRefresh } = useRefresh(load);

  const inScope = useCallback((date?: string) => !monthOnly || isSameMonth(date), [monthOnly]);
  const scopeLabel = monthOnly ? "this month" : "overall";

  const bookingById = useMemo(() => new Map(bookings.map((b) => [b.id, b])), [bookings]);

  const invoiceRows = useMemo(
    () =>
      invoices
        .filter((i) => inScope(i.createdAt))
        .sort((a, b) => (b.code > a.code ? 1 : -1))
        .map((inv) => {
          const received = receivedByInvoice.get(inv.id) ?? 0;
          const booking = bookingById.get(inv.bookingId);
          return { inv, received, status: invoiceStatus(inv, received), party: booking?.receiver.name || booking?.sender.name || inv.bookingCode || "—" };
        }),
    [invoices, inScope, receivedByInvoice, bookingById]
  );
  const receiptRows = useMemo(() => receipts.filter((r) => inScope(r.receivedDate || r.date)).sort((a, b) => (b.id > a.id ? 1 : -1)), [receipts, inScope]);

  const invoiced = invoiceRows.reduce((s, r) => s + r.inv.amount, 0);
  const collected = invoiceRows.reduce((s, r) => s + Math.min(r.received, r.inv.amount), 0);
  const receivedTotal = receiptRows.reduce((s, r) => s + r.receivedAmount, 0);
  const partnerPending = receiptRows.filter((r) => r.deliveryPartnerStatus === "Pending").reduce((s, r) => s + r.deliveryPartnerAmount, 0);
  const balancePending = receiptRows.reduce((s, r) => s + r.balanceAmount, 0);
  // Name of the salesman a fund was given to, when the API sends only the id.
  const salesmen = useSalesmanUsers();
  const salesmanName = (id: string) => salesmen.find((p) => p.id === id || p.employeeId === id)?.name ?? "";
  const fundRows = useMemo(() => creditNotes.filter((n) => inScope(n.date)).sort((a, b) => (b.date > a.date ? 1 : -1)), [creditNotes, inScope]);
  const fundsAdded = fundRows.reduce((s, n) => s + n.amount, 0);
  const pickupRows = useMemo(
    () => (pickupPayments ?? []).filter((p) => inScope(p.date)).sort((a, b) => (b.date > a.date ? 1 : -1)),
    [pickupPayments, inScope]
  );
  const spent = expenses.filter((e) => inScope(e.date)).reduce((s, e) => s + e.amount, 0);

  const summary = {
    invoices: {
      title: `Outstanding ${scopeLabel}`,
      value: invoiced - collected,
      progress: invoiced ? collected / invoiced : 0,
      left: `${invoiced ? Math.round((collected / invoiced) * 100) : 0}% collected`,
      right: `of ${money(invoiced)}`,
      tiles: [
        { label: "Received", value: money(collected), positive: true },
        { label: "Invoices", value: String(invoiceRows.length) },
      ],
    },
    receipts: {
      title: `Received ${scopeLabel}`,
      value: receivedTotal,
      progress: receivedTotal + balancePending ? receivedTotal / (receivedTotal + balancePending) : 0,
      left: `${receiptRows.length} receipt${receiptRows.length === 1 ? "" : "s"}`,
      right: `${money(balancePending)} balance`,
      tiles: [
        { label: "Balance pending", value: money(balancePending) },
        { label: "Partner payouts due", value: money(partnerPending) },
      ],
    },
    funds: {
      title: "Petty cash balance",
      value: pettyCash,
      progress: fundsAdded ? Math.min(1, spent / fundsAdded) : 0,
      left: `${fundRows.length} fund${fundRows.length === 1 ? "" : "s"} ${scopeLabel}`,
      right: `${fundsAdded ? Math.round((spent / fundsAdded) * 100) : 0}% spent`,
      tiles: [
        { label: "Funds added", value: money(fundsAdded), positive: true },
        { label: "Expenses", value: money(spent) },
      ],
    },
  }[tab];

  const listLength = tab === "invoices" ? invoiceRows.length : tab === "receipts" ? receiptRows.length : fundRows.length;
  const limit = showAll ? Infinity : PAGE;

  return (
    <Screen>
      <View style={styles.header}>
        {navigation.canGoBack() && <IconButton icon={ChevronLeft} onPress={() => navigation.goBack()} accessibilityLabel="Back" />}
        <Txt size={30} weight="bold" style={{ flex: 1, marginLeft: navigation.canGoBack() ? 12 : 0 }}>
          Finance
        </Txt>
        <IconButton
          icon={ChartColumn}
          filled={!monthOnly}
          onPress={() => setMonthOnly((m) => !m)}
          accessibilityLabel={monthOnly ? "Show all-time totals" : "Show this month"}
        />
      </View>

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.primary} />}
        showsVerticalScrollIndicator={false}
      >
        <Segmented
          options={TABS}
          value={tab}
          labels={TAB_LABELS}
          onChange={(v) => {
            setTab(v);
            setShowAll(false);
          }}
        />

        {tab === "funds" && pettyCashTotals ? (
          // Petty cash totals from cargo-backend (GET /petty-cash), one card each.
          <View style={styles.cashGrid}>
            {[
              { label: "Balance Amount", value: pettyCashTotals.balance, tone: pettyCashTotals.balance < 0 ? t.tones.danger.fg : t.tones.success.fg },
              { label: "Total Fund", value: pettyCashTotals.cashInHand, tone: t.text },
              { label: "Daily expense", value: pettyCashTotals.dailyExpense, tone: t.text },
              { label: "Pickup payments", value: pettyCashTotals.pickupPayments, tone: t.text },
            ].map((c) => (
              <Card key={c.label} style={styles.cashCard}>
                <Txt size={12.5} muted numberOfLines={1}>
                  {c.label}
                </Txt>
                <Txt size={20} weight="bold" color={c.tone} style={{ marginTop: 6 }} numberOfLines={1} adjustsFontSizeToFit>
                  {money(c.value)}
                </Txt>
              </Card>
            ))}
          </View>
        ) : (
        <Card style={{ marginTop: 14 }}>
          <Txt size={13} muted>
            {summary.title}
          </Txt>
          <Txt size={34} weight="bold" style={{ marginTop: 4, lineHeight: 40 }}>
            {money(summary.value)}
          </Txt>
          <View style={{ marginTop: 14 }}>
            <ProgressBar value={summary.progress} color={t.tones.success.fg} height={7} />
          </View>
          <View style={styles.between}>
            <Txt size={12} muted>
              {summary.left}
            </Txt>
            <Txt size={12} muted>
              {summary.right}
            </Txt>
          </View>
          <View style={styles.tiles}>
            {summary.tiles.map((tile) => (
              <View key={tile.label} style={[styles.tile, { backgroundColor: t.surfaceAlt }]}>
                <Txt size={12} muted>
                  {tile.label}
                </Txt>
                <Txt size={17} weight="bold" color={"positive" in tile && tile.positive ? t.tones.success.fg : t.text} style={{ marginTop: 4 }} numberOfLines={1} adjustsFontSizeToFit>
                  {tile.value}
                </Txt>
              </View>
            ))}
          </View>
        </Card>
        )}

        {tab === "funds" ? (
          <>
            {/* Funds tab: choose which list to show — fund entries or pickup payments. */}
            <View style={{ marginTop: 18 }}>
              <Segmented options={FUND_VIEWS} value={fundsView} labels={FUND_VIEW_LABELS} onChange={setFundsView} />
            </View>
            {fundsView === "funds" ? (
              <SectionTitle title="Funds" action="+ Add fund" onAction={() => setFundOpen("new")} />
            ) : (
              <SectionTitle title="Pickup payments" />
            )}
          </>
        ) : (
          <SectionTitle
            title={TAB_LABELS[tab]}
            action={listLength > PAGE ? (showAll ? "Show less" : "See all") : undefined}
            onAction={() => setShowAll((s) => !s)}
          />
        )}

        {!(tab === "funds" && fundsView === "pickups") && (
        <Card padded={false}>
          {listLength === 0 && <EmptyView title={`No ${TAB_LABELS[tab].toLowerCase()} ${scopeLabel}`} message={monthOnly ? "Tap the chart button to see all-time." : undefined} />}

          {tab === "invoices" &&
            invoiceRows.slice(0, limit).map(({ inv, status, party }, i, arr) => (
              <FinanceRow
                key={inv.id}
                last={i === arr.length - 1}
                icon={<IconTile icon={FileText} tone={INVOICE_TONE[status]} size={40} />}
                title={party}
                subtitle={`${inv.code}${inv.container ? ` · ${inv.container}` : ""}`}
                amount={money(inv.amount)}
                badge={<Badge label={status} tone={INVOICE_TONE[status]} size="sm" />}
              />
            ))}

          {tab === "receipts" &&
            receiptRows.slice(0, limit).map((r, i, arr) => (
              <FinanceRow
                key={r.id}
                last={i === arr.length - 1}
                icon={<IconTile icon={Receipt} tone="success" size={40} />}
                title={r.invoiceNo || r.code}
                subtitle={`${shortDate(r.receivedDate || r.date)} · bal ${money(r.balanceAmount)}`}
                amount={money(r.receivedAmount)}
                badge={<Badge label={`Partner ${r.deliveryPartnerStatus.toLowerCase()}`} tone={r.deliveryPartnerStatus === "Paid" ? "success" : "warning"} size="sm" />}
              />
            ))}

          {tab === "funds" &&
            fundRows.slice(0, limit).map((n, i, arr) => (
              // Tap an entry to edit or delete it, like the web console's Fund entries.
              <Pressable key={n.id} onPress={() => setFundOpen(n)} accessibilityRole="button" accessibilityHint="Edit or delete this fund entry">
                <FinanceRow
                  last={i === arr.length - 1}
                  icon={<IconTile icon={Wallet} tone="success" size={40} />}
                  title={n.description || "Fund added"}
                  subtitle={shortDate(n.date)}
                  amount={money(n.amount)}
                  badge={null}
                  byline={(() => {
                    // Who the fund was given to: the salesman's name with a Salesman badge, else the assignee.
                    const name = n.assigned === "Salesman" && n.salesmanId ? n.salesmanName || salesmanName(n.salesmanId) : "";
                    return name ? <CreatedBy name={name} role="Salesman" /> : <CreatedBy name={n.assigned} />;
                  })()}
                />
              </Pressable>
            ))}
        </Card>
        )}
        {tab === "funds" && fundsView === "funds" && fundRows.length > PAGE && (
          <Pressable onPress={() => setShowAll((s) => !s)} style={{ alignSelf: "center", padding: 12 }}>
            <Txt size={13} weight="semibold" color={t.primary}>
              {showAll ? "Show less" : `See all ${fundRows.length}`}
            </Txt>
          </Pressable>
        )}

        {tab === "funds" && fundsView === "pickups" && (
          <>
            <Card padded={false}>
              {pickupRows.length === 0 ? (
                <EmptyView
                  title={pickupPayments === null ? "Loading pickup payments…" : `No pickup payments ${scopeLabel}`}
                  message={pickupPayments !== null && monthOnly ? "Tap the chart button to see all-time." : undefined}
                />
              ) : (
                pickupRows.slice(0, showAllPickups ? undefined : PAGE).map((p, i, arr) => (
                  <FinanceRow
                    key={p.id || `${p.lrNo}-${i}`}
                    last={i === arr.length - 1}
                    icon={<IconTile icon={Truck} tone="info" size={40} />}
                    title={p.transport || "Transport"}
                    subtitle={[p.lrNo ? `LR ${p.lrNo}` : "", p.date ? shortDate(p.date) : ""].filter(Boolean).join(" · ")}
                    amount={`−${money(p.amount)}`}
                    badge={null}
                  />
                ))
              )}
            </Card>
            {pickupRows.length > PAGE && (
              <Pressable onPress={() => setShowAllPickups((s) => !s)} style={{ alignSelf: "center", padding: 12 }}>
                <Txt size={13} weight="semibold" color={t.primary}>
                  {showAllPickups ? "Show less" : `See all ${pickupRows.length}`}
                </Txt>
              </Pressable>
            )}
          </>
        )}
      </ScrollView>

      <AddFundSheet visible={fundOpen !== false} entry={typeof fundOpen === "object" ? fundOpen : null} onClose={() => setFundOpen(false)} />
    </Screen>
  );
}

/**
 * Team members whose role is Salesman, with the id of their login user: the employee record's
 * `user` / `userId` when it has one, else the employee's own id.
 */
function useSalesmanUsers(): { id: string; employeeId: string; name: string }[] {
  const team = useAppSelector((s) => s.masters.team.items);
  return useMemo(() => {
    const list = team
      .filter((e) => /sales/i.test(roleName(e.role)) && e.status !== false)
      .map((e) => {
        const d = e as BackendDoc;
        const user = d.user ?? d.userId;
        return { id: user ? refId(user) : str(d._id), employeeId: str(d._id), name: str(d.name) || "—" };
      });
    console.log("[fund] salesmen (user id):", JSON.stringify(list, null, 2));
    return list;
  }, [team]);
}

/** "Add fund" / "Edit fund": money put into petty cash (the web console's Credit note). */
function AddFundSheet({ visible, entry, onClose }: { visible: boolean; entry: CreditNoteEntry | null; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const dispatch = useAppDispatch();
  const [amount, setAmount] = useState("");
  const [assigned, setAssigned] = useState<FundAssignee | "">("");
  const [salesman, setSalesman] = useState("");
  // Team members whose role is Salesman, for "Assigned to: Salesman" (value: their user id).
  const salesmen = useSalesmanUsers();
  const teamStatus = useAppSelector((s) => s.masters.team.status);
  useEffect(() => {
    if (visible) dispatch(ensureMaster("team"));
  }, [visible, dispatch]);
  const salesmanOptions = useMemo(() => {
    const list = salesmen.map((p) => ({ value: p.id, label: p.name }));
    // Keep the entry's salesman choosable even if they're no longer a Salesman.
    if (entry?.salesmanId && !list.some((o) => o.value === entry.salesmanId))
      list.unshift({ value: entry.salesmanId, label: entry.salesmanName || "Salesman" });
    return list;
  }, [salesmen, entry]);
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Opening the sheet starts from the entry being edited, or blank for a new fund.
  useEffect(() => {
    if (!visible) return;
    setAmount(entry ? String(entry.amount) : "");
    setAssigned(entry ? entry.assigned : "");
    setSalesman(entry?.salesmanId ?? "");
    setDescription(entry?.description ?? "");
    setErr(null);
  }, [visible, entry]);

  const save = async () => {
    if (!(Number(amount) > 0)) return setErr("Enter an amount above zero.");
    if (!assigned) return setErr("Choose who the fund is assigned to.");
    if (assigned === "Salesman" && !salesman) return setErr("Choose the salesman.");
    setSaving(true);
    const res = await dispatch(
      addFund({
        id: entry?.id,
        amount: Number(amount),
        assigned,
        salesman: assigned === "Salesman" ? salesman : undefined,
        description: description.trim() || undefined,
      })
    );
    setSaving(false);
    if (addFund.fulfilled.match(res)) onClose();
    else setErr(res.payload ?? (entry ? "Couldn't save the fund entry." : "Couldn't add the fund."));
  };

  const remove = () => {
    if (!entry) return;
    showAlert("Delete fund entry?", `Delete the ${money(entry.amount)} fund entry from ${shortDate(entry.date)}?`, {
      confirmLabel: "Delete",
      cancelLabel: "Cancel",
      destructive: true,
      onConfirm: async () => {
        setDeleting(true);
        const res = await dispatch(deleteFund(entry.id));
        setDeleting(false);
        if (deleteFund.fulfilled.match(res)) onClose();
        else setErr(res.payload ?? "Couldn't delete the fund entry.");
      },
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: t.overlay }]} onPress={onClose} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: "flex-end" }} pointerEvents="box-none">
        <View style={[styles.sheet, { backgroundColor: t.bg, paddingBottom: insets.bottom + 16 }]}>
          <View style={[styles.between, { marginBottom: 14, marginTop: 0 }]}>
            <Txt size={18} weight="bold">
              {entry ? "Edit fund" : "Add fund"}
            </Txt>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
              <X size={20} color={t.textMuted} />
            </Pressable>
          </View>
          {err && <Notice message={err} tone="danger" />}
          <TextField label="Amount" value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="0" />
          <SelectField
            label="Assigned to"
            placeholder="Choose who it's assigned to"
            value={assigned}
            options={FUND_ASSIGNEES.map((o) => ({ value: o, label: o }))}
            onChange={(v) => setAssigned(v as FundAssignee)}
          />
          {assigned === "Salesman" && (
            <SelectField
              label="Salesman"
              placeholder="Choose the salesman"
              value={salesman}
              options={salesmanOptions}
              onChange={setSalesman}
              withAvatar
              loading={teamStatus === "loading" && salesmanOptions.length === 0}
              emptyText="No salesmen found. Assign the Salesman role to team members in the web console."
            />
          )}
          <TextField label="Description" value={description} onChangeText={setDescription} placeholder="Optional" multiline />
          <Button title={entry ? "Save" : "Add fund"} onPress={save} loading={saving} disabled={deleting} />
          {entry && (
            <Pressable onPress={remove} disabled={saving || deleting} hitSlop={8} style={{ alignSelf: "center", marginTop: 14 }} accessibilityRole="button">
              <Txt size={13.5} weight="semibold" color={t.tones.danger.fg}>
                {deleting ? "Deleting…" : "Delete fund entry"}
              </Txt>
            </Pressable>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** One invoice / receipt / expense line. */
export function FinanceRow({
  icon,
  title,
  subtitle,
  amount,
  badge,
  last,
  byline,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  /** Optional third line, e.g. who logged an expense: text, or a custom element. */
  byline?: React.ReactNode;
  amount: string;
  badge?: React.ReactNode;
  last?: boolean;
}) {
  const t = useTheme();
  return (
    <View style={[styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: t.border }]}>
      {icon}
      <View style={{ flex: 1, marginHorizontal: 12 }}>
        <Txt size={14.5} weight="bold" numberOfLines={1}>
          {title}
        </Txt>
        <Txt size={11.5} mono muted numberOfLines={1} style={{ marginTop: 2 }}>
          {subtitle}
        </Txt>
        {typeof byline === "string" ? (
          !!byline && (
            <Txt size={11.5} muted numberOfLines={2} style={{ marginTop: 2 }}>
              {byline}
            </Txt>
          )
        ) : (
          byline
        )}
      </View>
      <View style={{ alignItems: "flex-end", gap: 5 }}>
        <Txt size={14.5} weight="bold">
          {amount}
        </Txt>
        {badge}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 8 },
  tiles: { flexDirection: "row", gap: 10, marginTop: 14 },
  tile: { flex: 1, padding: 12, borderRadius: 12 },
  cashGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 14 },
  cashCard: { width: "48%", flexGrow: 1, marginBottom: 0 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingHorizontal: 14 },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
});

