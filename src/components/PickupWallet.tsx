/**
 * The Pickup role's wallet: petty-cash funds credited to "Our Pickup Boy"
 * (Finance → Funds / the web console's Credit note), what's been used — the
 * amount of every pickup assign marked Paid (what the pickup boy paid the
 * transport) — the balance, and the history of those payments.
 */
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Truck } from "lucide-react-native";
import { Card, IconTile, ProgressBar, SectionTitle } from "@/components/primitives";
import { Txt } from "@/components/Txt";
import { refField, str } from "@/services/mappers";
import { useAppSelector } from "@/store/hooks";
import { useTheme } from "@/theme/ThemeProvider";
import { money, shortDate } from "@/utils/format";

const PICKUP_BOY = "Our Pickup Boy";
const PAGE = 5;

export function PickupWallet() {
  const t = useTheme();
  const creditNotes = useAppSelector((s) => s.finance.creditNotes);
  const financeStatus = useAppSelector((s) => s.finance.status);
  const pickups = useAppSelector((s) => s.masters.pickupAssigns.items);
  const [showAll, setShowAll] = useState(false);

  const credited = useMemo(() => creditNotes.filter((n) => n.assigned === PICKUP_BOY).reduce((sum, n) => sum + n.amount, 0), [creditNotes]);
  // Paid pickups, newest payment first (a pickup is last updated when it's marked Paid).
  const used = useMemo(
    () =>
      pickups
        .filter((p) => p.paymentStatus === "Paid")
        .map((p) => ({
          id: p._id,
          lrNo: str(p.lrNo),
          transport: str(refField(p.transport, "name")) || "Transport",
          date: str(p.updatedAt ?? p.createdAt),
          amount: Number(p.amount ?? 0),
        }))
        .sort((a, b) => (b.date > a.date ? 1 : -1)),
    [pickups]
  );
  const usedTotal = used.reduce((sum, u) => sum + u.amount, 0);
  const balance = credited - usedTotal;
  const shown = showAll ? used : used.slice(0, PAGE);

  // Dev only: what the wallet is worked out from, printed to the Metro console whenever it changes.
  useEffect(() => {
    if (!__DEV__) return;
    const credits = creditNotes.filter((n) => n.assigned === PICKUP_BOY);
    console.log(
      "[Wallet]",
      JSON.stringify(
        {
          balance,
          credited,
          usedTotal,
          credits: credits.map((n) => ({ id: n.id, date: n.date, amount: n.amount, assigned: n.assigned, description: n.description })),
          otherCreditNotes: creditNotes.length - credits.length,
          used: used.map((u) => ({ id: u.id, lrNo: u.lrNo, transport: u.transport, date: u.date, amount: u.amount })),
          pickupsTotal: pickups.length,
          unpaidPickups: pickups.filter((p) => p.paymentStatus !== "Paid").length,
        },
        null,
        2
      )
    );
  }, [creditNotes, pickups, used, credited, usedTotal, balance]);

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
            {used.length} paid pickup{used.length === 1 ? "" : "s"}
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
        {balance < 0 && (
          <Txt size={12} color={t.tones.danger.fg} style={{ marginTop: 10 }}>
            More has been paid out than credited — ask for funds to be added.
          </Txt>
        )}
      </Card>

      <SectionTitle title="Used history" />
      <Card padded={false}>
        {used.length === 0 ? (
          <Txt muted align="center" style={{ padding: 24 }}>
            {financeStatus === "loading" ? "Loading…" : "No paid pickups yet."}
          </Txt>
        ) : (
          shown.map((u, i) => (
            <View key={u.id} style={[styles.row, i < shown.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: t.border }]}>
              <IconTile icon={Truck} tone="info" size={38} />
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
