/**
 * Bookings → "Collected pickups" tab: pickup assigns marked Collected on the Pickup assign screen,
 * with how many bookings already link to each and a shortcut to book them (same rules as the web console).
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Plus, Truck } from "lucide-react-native";
import { Badge, Card, IconTile, ProgressBar } from "@/components/primitives";
import { Txt } from "@/components/Txt";
import { refField, str } from "@/services/mappers";
import { radius } from "@/theme/fonts";
import { useTheme } from "@/theme/ThemeProvider";
import type { BackendDoc } from "@/types";

export interface CollectedPickupRow {
  doc: BackendDoc;
  /** Bookings whose pickup LR No matches this pickup's. */
  bookings: number;
}

/** One collected pickup: transport + LR, booking status, collected bundles and a Book button. */
export function PickupCard({ row, onCreate }: { row: CollectedPickupRow; onCreate: () => void }) {
  const t = useTheme();
  const { doc, bookings } = row;
  const assigned = Number(doc.bundleCount ?? 0);
  const collected = Number(doc.collectedBundle ?? 0);
  const booked = bookings > 0;
  return (
    <Card style={styles.card}>
      <View style={styles.top}>
        <IconTile icon={Truck} tone="info" size={42} />
        <View style={styles.titles}>
          <Txt size={15} weight="bold" numberOfLines={1}>
            {str(refField(doc.transport, "name")) || "—"}
          </Txt>
          <Txt mono size={12.5} weight="semibold" color={t.code} style={{ marginTop: 3 }}>
            LR {str(doc.lrNo) || "—"}
          </Txt>
        </View>
        <Badge label={booked ? `${bookings} booking${bookings === 1 ? "" : "s"}` : "Not booked yet"} tone={booked ? "success" : "warning"} size="sm" />
      </View>

      <View style={[styles.bottom, { borderColor: t.border }]}>
        <View style={{ flex: 1, marginRight: 14 }}>
          <Txt size={12.5} muted>
            <Txt size={12.5} weight="bold">
              {collected}
            </Txt>
            {` / ${assigned} bundles collected`}
          </Txt>
          <View style={{ marginTop: 7 }}>
            <ProgressBar value={assigned ? collected / assigned : 1} color={t.tones.success.fg} />
          </View>
        </View>
        <Pressable
          onPress={onCreate}
          accessibilityRole="button"
          accessibilityLabel={`Create booking for LR ${str(doc.lrNo)}`}
          hitSlop={6}
          style={({ pressed }) => [styles.book, { backgroundColor: t.primary, opacity: pressed ? 0.85 : 1 }]}
        >
          <Plus size={15} color={t.onPrimary} strokeWidth={2.4} />
          <Txt size={13} weight="bold" color={t.onPrimary} style={{ marginLeft: 4 }}>
            Book
          </Txt>
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: 12 },
  top: { flexDirection: "row", alignItems: "center" },
  titles: { flex: 1, marginHorizontal: 12 },
  bottom: { flexDirection: "row", alignItems: "center", marginTop: 14, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  book: { flexDirection: "row", alignItems: "center", height: 38, paddingHorizontal: 16, borderRadius: radius.pill },
});
