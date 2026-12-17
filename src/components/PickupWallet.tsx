/**
 * The Pickup role's wallet: petty-cash funds credited to "Our Pickup Boy"
 * (Finance → Funds / the web console's Credit note), what's been used — the
 * amount of every pickup assign marked Paid (what the pickup boy paid the
 * transport) — the balance, and the history of those payments.
 */
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Receipt, Truck } from "lucide-react-native";
import { Card, IconTile, ProgressBar, SectionTitle } from "@/components/primitives";
import { Bone, SkeletonGroup, SkeletonRow } from "@/components/Skeleton";
import { Txt } from "@/components/Txt";
import type { PickupPayment } from "@/services/financeService";
import { refField, str } from "@/services/mappers";
import { useAppSelector } from "@/store/hooks";
import { useCrmUser } from "@/features/crm/crm";
import { useTheme } from "@/theme/ThemeProvider";
import { money, shortDate } from "@/utils/format";

const PICKUP_BOY = "Our Pickup Boy";
const SALESMAN = "Salesman";
const PAGE = 5;

/**
 * `payments`: from `GET /petty-cash/pickup-payments` (or `/petty-cash/salesman-payments` when `sales`) —
 * used for "Used" and its history. Without them (not loaded / the call failed) the wallet falls back to
 * the pickup assigns marked Paid, or the salesman's daily expenses.
 */
export function PickupWallet({
  payments,
  sales = false,
}: {
  payments?: { total: number | null; entries: PickupPayment[] } | null;
  /** Salesman's wallet: funds credited to "Salesman", used by their salesman payments. */
  sales?: boolean;
}) {
  const t = useTheme();
  const creditNotes = useAppSelector((s) => s.finance.creditNotes);
  const expenses = useAppSelector((s) => s.finance.expenses);
  const financeStatus = useAppSelector((s) => s.finance.status);
  const pickups = useAppSelector((s) => s.masters.pickupAssigns.items);
  const [showAll, setShowAll] = useState(false);

  // A salesman counts only "Salesman" funds given to them (or to no one in particular, from before the choice existed).
  const { isMe } = useCrmUser();
  const mine = useMemo(
    () => creditNotes.filter((n) => n.assigned === (sales ? SALESMAN : PICKUP_BOY) && (!sales || !n.salesmanId || isMe(n.salesmanId))),
    [creditNotes, sales, isMe]
  );
  const credited = useMemo(() => mine.reduce((sum, n) => sum + n.amount, 0), [mine]);
  // Newest first. Salesman: the daily expenses they logged. Pickup: the pickup-payments API, else the Paid pickups.
  const used = useMemo(() => {
    const list: PickupPayment[] = sales
      ? expenses
          .filter((e) => !!e.createdById && isMe(e.createdById))
          .map((e) => ({
            id: e.id,
            lrNo: "",
            transport: e.type || "Expense",
            date: e.date,
            amount: e.amount,
            note: [e.paymentType, e.description].filter(Boolean).join(" · "),
          }))
      : payments
      ? payments.entries.map((p) => ({ ...p, transport: p.transport || "Transport" }))
      : pickups
          .filter((p) => p.paymentStatus === "Paid")
          .map((p) => ({
            id: p._id,
            lrNo: str(p.lrNo),
            transport: str(refField(p.transport, "name")) || "Transport",
            date: str(p.updatedAt ?? p.createdAt),
            amount: Number(p.amount ?? 0),
          }));
    return [...list].sort((a, b) => (b.date > a.date ? 1 : -1));
  }, [payments, pickups, sales, expenses, isMe]);
  // Salesman: the sum of their expenses. Pickup: the API's own total when it sends one, else the sum.
  const usedTotal = (sales ? null : payments?.total) ?? used.reduce((sum, u) => sum + u.amount, 0);
  const balance = credited - usedTotal;
  const shown = showAll ? used : used.slice(0, PAGE);

  // Debug: everything the wallet is worked out from, and what it worked out.
  useEffect(() => {
    console.log("[wallet] role:", sales ? "Salesman" : "Pickup");
    console.log("[wallet] all funds (creditNotes):", JSON.stringify(creditNotes, null, 2));
    console.log(`[wallet] funds counted (assigned === "${sales ? SALESMAN : PICKUP_BOY}"${sales ? " and given to me" : ""}):`, JSON.stringify(mine, null, 2));
    console.log("[wallet] payments from API:", JSON.stringify(payments, null, 2));
    if (sales) console.log("[wallet] daily expenses (fallback):", JSON.stringify(expenses, null, 2));
    else console.log("[wallet] paid pickups (fallback):", pickups.filter((p) => p.paymentStatus === "Paid").length);
    console.log("[wallet] used (history shown):", JSON.stringify(used, null, 2));
    console.log("[wallet] totals:", { credited, usedTotal, apiTotal: payments?.total ?? null, balance });
  }, [sales, creditNotes, mine, payments, expenses, pickups, used, credited, usedTotal, balance]);

  return (
    <>
      {/* Same layout as Finance's summary card: big balance, progress, then Credited / Used tiles. */}
      <Card>
        <Txt size={13} muted>
          Balance
        </Txt>
        <Txt size={34} weight="bold" color={balance < 0 ? t.tones.danger.fg : t.text} style={{ marginTop: 4, lineHeight: 40 }}>
          {money(balance)}
        </Txt>
        <View style={{ marginTop: 14 }}>
          <ProgressBar value={credited ? Math.min(1, usedTotal / credited) : usedTotal ? 1 : 0} color={balance < 0 ? t.tones.danger.fg : t.tones.success.fg} height={7} />
        </View>
        <View style={styles.between}>
          <Txt size={12} muted>
            {used.length} {sales ? "expense" : "paid pickup"}
            {used.length === 1 ? "" : "s"}
          </Txt>
          <Txt size={12} muted>
            {credited ? Math.round((usedTotal / credited) * 100) : 0}% used
          </Txt>
        </View>
        <View style={styles.tiles}>
          <View style={[styles.tile, { backgroundColor: t.surfaceAlt }]}>
            <Txt size={12} muted>
              Credited
            </Txt>
            <Txt size={17} weight="bold" color={t.tones.success.fg} style={{ marginTop: 4 }} numberOfLines={1} adjustsFontSizeToFit>
              {money(credited)}
            </Txt>
          </View>
          <View style={[styles.tile, { backgroundColor: t.surfaceAlt }]}>
            <Txt size={12} muted>
              Used
            </Txt>
            <Txt size={17} weight="bold" style={{ marginTop: 4 }} numberOfLines={1} adjustsFontSizeToFit>
              {money(usedTotal)}
            </Txt>
          </View>
        </View>
      </Card>

      <SectionTitle title="Used history" />
      <Card padded={false}>
        {used.length === 0 ? (
          <Txt muted align="center" style={{ padding: 24 }}>
            {financeStatus === "loading" ? "Loading…" : sales ? "No expenses yet." : "No paid pickups yet."}
          </Txt>
        ) : (
          shown.map((u, i) => (
            <View key={u.id} style={[styles.row, i < shown.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: t.border }]}>
              <IconTile icon={sales ? Receipt : Truck} tone={sales ? "neutral" : "info"} size={38} />
              <View style={{ flex: 1, marginHorizontal: 12 }}>
                {/* Transport, then its LR number, then the paid date. */}
                <Txt size={14} weight="bold" numberOfLines={1}>
                  {u.transport}
                </Txt>
                {!!u.note && (
                  <Txt size={11.5} muted numberOfLines={1} style={{ marginTop: 2 }}>
                    {u.note}
                  </Txt>
                )}
                {!!u.lrNo && (
                  <Txt size={11.5} mono muted numberOfLines={1} style={{ marginTop: 2 }}>
                    LR {u.lrNo}
                  </Txt>
                )}
                {!!u.date && (
                  <Txt size={11.5} muted numberOfLines={1} style={{ marginTop: 2 }}>
                    {shortDate(u.date)}
                  </Txt>
                )}
              </View>
              <Txt size={14.5} weight="bold">
                −{money(u.amount)}
              </Txt>
            </View>
          ))
        )}
      </Card>
      {used.length > PAGE && (
        <Pressable onPress={() => setShowAll((s) => !s)} style={{ alignSelf: "center", padding: 12 }} accessibilityRole="button">
          <Txt size={13} weight="semibold" color={t.primary}>
            {showAll ? "Show less" : `See all ${used.length}`}
          </Txt>
        </Pressable>
      )}
    </>
  );
}

/** Wallet-shaped placeholder while it loads: balance card with its two tiles, then history rows. */
export function PickupWalletSkeleton() {
  const t = useTheme();
  return (
    <SkeletonGroup label="Loading wallet">
      <Card>
        <Bone w={60} h={11} />
        <Bone w={170} h={30} r={8} style={{ marginTop: 10 }} />
        <Bone h={7} r={4} style={{ marginTop: 16 }} />
        <View style={styles.between}>
          <Bone w={90} h={10} />
          <Bone w={60} h={10} />
        </View>
        <View style={styles.tiles}>
          {[0, 1].map((i) => (
            <View key={i} style={[styles.tile, { backgroundColor: t.surfaceAlt, gap: 8 }]}>
              <Bone w="45%" h={10} />
              <Bone w="70%" h={16} />
            </View>
          ))}
        </View>
      </Card>
      <Bone w={110} h={15} style={{ marginTop: 24, marginBottom: 12 }} />
      <Card padded={false} style={{ paddingHorizontal: 14 }}>
        {[0, 1, 2, 3].map((i) => (
          <SkeletonRow key={i} card={false} />
        ))}
      </Card>
    </SkeletonGroup>
  );
}

const styles = StyleSheet.create({
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 8 },
  tiles: { flexDirection: "row", gap: 10, marginTop: 14 },
  tile: { flex: 1, padding: 12, borderRadius: 12 },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 12 },
});
