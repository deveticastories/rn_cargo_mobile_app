/**
 * Bundle details — opened by scanning a bundle label on Stuffing. The label's ID is the
 * booking ID, "_", then the bundle number ("BK1023_01" → booking BK1023, bundle 1).
 * The booking is read from the booking details API (GET /bookings/:id) and the bundle from its packing list,
 * then shown: the bundle mark first, highlighted, then the bundle and the booking's details.
 */
import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { ChevronLeft } from "lucide-react-native";
import { Card, IconButton, SectionTitle } from "@/components/primitives";
import { EmptyView, LoadingView, NavHeader, Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { useCustomerLookup, type CustomerInfo } from "@/hooks/useCustomerLookup";
import type { RootScreenProps } from "@/navigation/types";
import { bookingService } from "@/services/bookingService";
import { packageService, type SavedBundle } from "@/services/packageService";
import { str } from "@/services/mappers";
import { ensureMaster } from "@/store/ensure";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { bookingStage, STAGE_META } from "@/store/selectors";
import { radius } from "@/theme/fonts";
import { useTheme } from "@/theme/ThemeProvider";
import { bundleBarcodeId } from "@/utils/barcode";
import type { Booking, PartyRef } from "@/types";
import { fullDate } from "@/utils/format";

export function BundleDetailScreen({ navigation, route }: RootScreenProps<"BundleDetail">) {
  const { bookingCode, bundleNo, mark, raw } = route.params;
  const t = useTheme();
  const dispatch = useAppDispatch();
  const lookup = useCustomerLookup();
  const products = useAppSelector((s) => s.masters.products.items);
  const fabrics = useAppSelector((s) => s.masters.fabrics.items);
  const units = useAppSelector((s) => s.masters.units.items);
  /** Bookings already loaded — used to match the scanned booking ID to the id the details API needs. */
  const loaded = useAppSelector((s) => s.bookings.items);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [bundle, setBundle] = useState<SavedBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    dispatch(ensureMaster("products"));
    dispatch(ensureMaster("fabrics"));
    dispatch(ensureMaster("units"));
    dispatch(ensureMaster("customers"));
  }, [dispatch]);

  /** Reads the booking by its booking ID, then this bundle from its packing list. */
  const load = useCallback(async () => {
    console.log("[bundle details] scanned", JSON.stringify({ bookingCode, bundleNo, mark, raw }));
    try {
      const found = await bookingService.getByCode(bookingCode, loaded);
      console.log("[bundle details] booking", found ? JSON.stringify(found, null, 2) : `not found for ${bookingCode}`);
      setBooking(found);
      setNotFound(!found);
      if (found && bundleNo != null) {
        const list = await packageService.getByBooking(found.id).catch((e) => {
          console.log("[bundle details] packing list failed", e instanceof Error ? e.message : e);
          return null;
        });
        console.log("[bundle details] packing list", JSON.stringify(list, null, 2));
        const match = list?.bundles.find((x) => x.bundleNo === bundleNo) ?? null;
        console.log("[bundle details] bundle", match ? JSON.stringify(match, null, 2) : `bundle ${bundleNo} not in packing list`);
        setBundle(match);
      }
    } catch (e) {
      console.log("[bundle details] booking lookup failed", e instanceof Error ? e.message : e);
      setNotFound(true);
    } finally {
      setLoading(false);
    }
    // `loaded` is left out on purpose: a bookings refresh elsewhere shouldn't read the booking again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingCode, bundleNo]);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const back = <IconButton icon={ChevronLeft} onPress={() => navigation.goBack()} accessibilityLabel="Back" />;
  const nameOf = (items: { _id: string; name?: unknown }[], id?: string) => (id ? str(items.find((x) => x._id === id)?.name) : "") || "";
  const markText = mark ? (mark.to > mark.from ? `${mark.from}–${mark.to}` : String(mark.from)) : "—";
  const total = booking ? booking.actualBundle || booking.bundleCount : 0;
  const barcodeId = bundleNo != null ? bundleBarcodeId(bookingCode, bundleNo) : bookingCode;

  return (
    <Screen>
      <NavHeader
        left={back}
        title={
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
            <Txt size={17} weight="bold">
              Bundle
            </Txt>
            <Txt size={14} mono weight="semibold" color={t.code}>
              {barcodeId}
            </Txt>
          </View>
        }
      />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.primary} />}
      >
        {/* Bundle mark — first and highlighted. */}
        <View style={[styles.mark, { backgroundColor: t.primary }]}>
          <Txt size={12} weight="bold" color={t.onPrimary} style={{ letterSpacing: 1 }}>
            BUNDLE MARK
          </Txt>
          <Txt size={56} weight="bold" color={t.onPrimary} style={{ lineHeight: 64 }}>
            {markText}
          </Txt>
        </View>

        <Card style={{ marginTop: 12 }}>
          <View style={styles.grid}>
            <Field label="Bundle" value={bundleNo != null ? `${bundleNo} / ${total || "-"}` : `${total || "-"} bundles`} big />
            <Field label="Booking ID" value={bookingCode} mono big />
          </View>
          <View style={[styles.dateRow, { borderTopColor: t.border }]}>
            <Field label="Booking date" value={booking ? fullDate(booking.date || booking.createdAt) : loading ? "…" : "—"} big />
          </View>
        </Card>

        {loading ? (
          <LoadingView label={`Getting ${bookingCode}…`} />
        ) : booking ? (
          <>
            <SectionTitle title="Bundle count" />
            <Card>
              <View style={styles.grid}>
                <Field label="Bundles booked" value={String(booking.bundleCount || 0)} big />
                <Field label="Actual bundles" value={booking.actualBundle ? String(booking.actualBundle) : "—"} big />
                <Field label="Bundle type" value={booking.bundleType || "—"} />
              </View>
            </Card>

            <SectionTitle title="Sender details" />
            <PartyCard party={booking.sender} info={lookup.map.get(booking.sender.id)} />

            <SectionTitle title="Receiver details" />
            <PartyCard party={booking.receiver} info={lookup.map.get(booking.receiver.id)} />

            <SectionTitle title="Booking details" />
            <Card>
              <Row label="Status" value={STAGE_META[bookingStage(booking)].label} />
              <Row label="Product type" value={booking.productType || "—"} />
              <Row label="Bill option" value={booking.billOption || "—"} last={!booking.pickupOption} />
              {booking.pickupOption ? <Row label="Pickup LR" value={booking.pickupOption} last /> : null}
            </Card>

            {bundle && (
              <>
                <SectionTitle title={`Bundle ${bundle.bundleNo} contents`} />
                <Card>
                  {bundle.lines.map((l, i) => (
                    <Row
                      key={i}
                      label={[nameOf(products, l.productId) || "Product", nameOf(fabrics, l.fabricId)].filter(Boolean).join(" · ")}
                      value={`${l.quantity || "-"} ${nameOf(units, l.unitId)}`.trim()}
                    />
                  ))}
                  <Row label="Net weight" value={`${bundle.netWeight || 0} kg`} />
                  <Row label="Gross weight" value={`${bundle.grossWeight || 0} kg`} last />
                </Card>
              </>
            )}
          </>
        ) : raw && notFound ? (
          <>
            <SectionTitle title="Label details" />
            <Card>
              <Txt size={14}>{raw}</Txt>
            </Card>
          </>
        ) : (
          <EmptyView title="Booking not found" message={`No booking with ID ${bookingCode}. Pull down to try again.`} />
        )}
      </ScrollView>
    </Screen>
  );
}

/** Sender or receiver: name, place and phone numbers (falling back to the Customers master). */
function PartyCard({ party, info }: { party: PartyRef; info?: CustomerInfo }) {
  return (
    <Card>
      <Row label="Name" value={party.name || info?.name || "—"} />
      <Row label="Location" value={party.location || info?.location || "—"} />
      <Row label="Country" value={party.country || info?.country || "—"} />
      <Row label="WhatsApp" value={party.whatsapp || info?.whatsapp || "—"} last={!info?.alternativeNo} />
      {info?.alternativeNo ? <Row label="Alternative no" value={info.alternativeNo} last /> : null}
    </Card>
  );
}

function Field({ label, value, mono, big }: { label: string; value: string; mono?: boolean; big?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <Txt size={12} muted>
        {label}
      </Txt>
      <Txt size={big ? 22 : 15} weight="bold" mono={mono} color={mono ? t.code : undefined} style={{ marginTop: 2 }}>
        {value}
      </Txt>
    </View>
  );
}

function Row({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}>
      <Txt size={13} muted style={{ flex: 1 }}>
        {label}
      </Txt>
      <Txt size={14} weight="semibold" style={{ flex: 1.4, textAlign: "right" }}>
        {value}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { marginTop: 6, borderRadius: radius.lg, paddingVertical: 18, alignItems: "center" },
  grid: { flexDirection: "row", gap: 16 },
  dateRow: { marginTop: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 10, gap: 12 },
});
