/**
 * The Pickup role's wallet: petty-cash funds credited to "Our Pickup Boy"
 * (Finance → Funds / the web console's Credit note), what's been used — the
 * amount of every pickup assign marked Paid (what the pickup boy paid the
 * transport) — the balance, and the history of those payments.
 */
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Receipt, Truck } from "lucide-react-native";
import { Card, IconTile, ProgressBar, SectionTitle } from "@/components/primitives";
import { Txt } from "@/components/Txt";
import type { PickupPayment } from "@/services/financeService";
import { refField, str } from "@/services/mappers";
import { useAppSelector } from "@/store/hooks";
import { useTheme } from "@/theme/ThemeProvider";
import { money, shortDate } from "@/utils/format";

const PICKUP_BOY = "Our Pickup Boy";
const SALESMAN = "Salesman";
const PAGE = 5;

/**
 * `payments`: pickup payments from `GET /petty-cash/pickup-payments` — used for "Used" and its history.
 * Without them (not loaded / the call failed) the wallet falls back to the pickup assigns marked Paid.
 */
export function PickupWallet({
  payments,
  sales = false,
}: {
  payments?: { total: number | null; entries: PickupPayment[] } | null;
  /** Salesman's wallet: funds credited to "Salesman", used by their daily expenses. */
  sales?: boolean;
}) {
  const t = useTheme();
  const creditNotes = useAppSelector((s) => s.finance.creditNotes);
  const expenses = useAppSelector((s) => s.finance.expenses);
  const financeStatus = useAppSelector((s) => s.finance.status);
  const pickups = useAppSelector((s) => s.masters.pickupAssigns.items);
  const [showAll, setShowAll] = useState(false);

  const credited = useMemo(() => creditNotes.filter((n) => n.assigned === (sales ? SALESMAN : PICKUP_BOY)).reduce((sum, n) => sum + n.amount, 0),
    [creditNotes, sales]
  );
  // Newest payment first: from the pickup-payments API, else the Paid pickups (last updated when marked Paid).
  const used = useMemo(() => {
    const list: PickupPayment[] = sales
      ? expenses.map((e) => ({ id: e.id, lrNo: "", transport: e.type || "Expense", date: e.date, amount: e.amount }))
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
  }, [payments, pickups, sales, expenses]);
  // The API's own total when it sends one; otherwise the sum of the entries.
  const usedTotal = (sales ? null : payments?.total) ?? used.reduce((sum, u) => sum + u.amount, 0);
  const balance = credited - usedTotal;
  const shown = showAll ? used : used.slice(0, PAGE);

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

const styles = StyleSheet.create({
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 8 },
  tiles: { flexDirection: "row", gap: 10, marginTop: 14 },
  tile: { flex: 1, padding: 12, borderRadius: 12 },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 12 },
});
