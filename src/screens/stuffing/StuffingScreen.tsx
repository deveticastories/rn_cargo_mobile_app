/**
 * Stuffing — the web console's stuffing pages in one tab:
 *   Ready to stuff: fully packed bookings; select some and "Go to stuffing".
 *   The selected bookings' bundles get bundle marks — serial numbers 1, 2, 3…
 *   in list order — and "Go to stuffing" downloads their container packing
 *   list as an Excel sheet. Ready to stuff is locked while bookings are still
 *   waiting on Stuffing — one batch at a time.
 *   Stuffing: the queue sent from Ready to stuff; pick a container and
 *   "Submit stuffing" stuffs the whole queue into it (or send one back first).
 *   Scan (camera button by the search): opens the scanned bundle's details page.
 *   Stuffed list: every stuffing (container, bookings, date), downloadable as a PDF.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { ArrowLeftRight, Check, FileText, ScanLine, Search, X } from "lucide-react-native";
import { showAlert, showError } from "@/components/AppAlert";
import { BarcodeScanner } from "@/components/BarcodeScanner";
import { Button } from "@/components/Button";
import { Chip } from "@/components/primitives";
import { EmptyView, LargeHeader, LoadingView, Notice, Screen } from "@/components/Screen";
import { SelectField } from "@/components/SelectSheet";
import { Txt } from "@/components/Txt";
import { useRefresh } from "@/hooks/useBootstrapData";
import { errorMessage, traceApi } from "@/api/client";
import { bookingService } from "@/services/bookingService";
import { packageService, type PackingLine } from "@/services/packageService";
import { str } from "@/services/mappers";
import { ensureMaster } from "@/store/ensure";
import { useTabScrollReset } from "@/hooks/useTabScrollReset";
import type { TabScreenProps } from "@/navigation/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { selectAwaitingStuffing, selectPackingByBooking, selectReadyToStuff, selectStuffableContainers } from "@/store/selectors";
import { fetchBookings, sendManyToStuffing } from "@/store/slices/bookingsSlice";
import { fetchContainers, loadIntoContainer } from "@/store/slices/containersSlice";
import { fetchFinance } from "@/store/slices/financeSlice";
import { StuffedListView } from "@/screens/stuffedContainers/StuffedListView";
import { fonts, radius } from "@/theme/fonts";
import { useTheme } from "@/theme/ThemeProvider";
import type { Booking } from "@/types";
import { bundleBarcodeId, parseScannedBarcode } from "@/utils/barcode";
import { fullDate, markList, shortDate } from "@/utils/format";
import { downloadTablePdf } from "@/utils/tablePdf";
import { downloadXlsx, type XlsxCell } from "@/utils/xlsx";

type Tab = "ready" | "stuffing" | "stuffed";

const TAB_LABEL: Record<Tab, string> = { ready: "Ready to stuff", stuffing: "Stuffing", stuffed: "Stuffed list" };

const bundlesOf = (b: Booking) => b.actualBundle || b.bundleCount;

export function StuffingScreen({ navigation }: TabScreenProps<"Stuffing">) {
  const t = useTheme();
  const dispatch = useAppDispatch();
  const ready = useAppSelector(selectReadyToStuff);
  const awaiting = useAppSelector(selectAwaitingStuffing);
  const packing = useAppSelector(selectPackingByBooking);
  const stuffable = useAppSelector(selectStuffableContainers);
  const { stuffings, status, error, stuffingStatus } = useAppSelector((s) => s.containers);
  const bookingsStatus = useAppSelector((s) => s.bookings.status);
  const allBookings = useAppSelector((s) => s.bookings.items);

  // Product, fabric, unit and pricing names for the Stuffed list's booking details and the packing list PDF.
  useEffect(() => {
    dispatch(ensureMaster("products"));
    dispatch(ensureMaster("fabrics"));
    dispatch(ensureMaster("units"));
    dispatch(ensureMaster("pricing"));
  }, [dispatch]);

  const [tab, setTab] = useState<Tab>("ready");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Record<Tab, string[]>>({ ready: [], stuffing: [], stuffed: [] });
  const [containerId, setContainerId] = useState("");
  const [moving, setMoving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const load = useCallback(() => Promise.all([dispatch(fetchContainers()), dispatch(fetchBookings()), dispatch(fetchFinance())]), [dispatch]);
  const { refreshing, onRefresh } = useRefresh(load);
  const listRef = useRef<FlatList<Booking>>(null);
  useTabScrollReset(listRef);

  const source = tab === "ready" ? ready : tab === "stuffing" ? awaiting : [];
  const data = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? source.filter((b) => [b.code, b.sender.name, b.receiver.name].join(" ").toLowerCase().includes(q)) : source;
  }, [source, query]);

  // Only count selections that are still in the list (a refresh may have moved them on).
  // One batch at a time: while bookings sent to Stuffing aren't stuffed yet, Ready to stuff is locked
  // (and anything ticked there earlier doesn't count).
  const readyLocked = tab === "ready" && awaiting.length > 0;
  const picked = readyLocked ? [] : selected[tab].filter((id) => source.some((b) => b.id === id));
  const allPicked = data.length > 0 && data.every((b) => picked.includes(b.id));
  const setPicked = (ids: string[]) => setSelected((s) => ({ ...s, [tab]: ids }));
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const toggleAll = () => {
    const ids = data.map((b) => b.id);
    setPicked(allPicked ? picked.filter((id) => !ids.includes(id)) : [...new Set([...picked, ...ids])]);
  };

  const switchTab = (next: Tab) => {
    setTab(next);
    setQuery("");
    setActionError(null);
  };

  /** Go to stuffing, with every API call it makes logged (endpoint, body, status, response). */
  const goToStuffing = async () => {
    traceApi("go to stuffing");
    try {
      await runGoToStuffing();
    } finally {
      traceApi(null);
    }
  };

  /** Moves the selected bookings to Stuffing, then downloads their container packing list (Excel). */
  const runGoToStuffing = async () => {
    const list = readyScope;
    if (list.length === 0) return;
    setMoving(true);
    setActionError(null);
    console.log(
      "[go to stuffing] bookings",
      JSON.stringify(list.map((b) => ({ id: b.id, code: b.code, bundles: bundlesOf(b), rowMarkRange: markRanges.get(b.id) ?? null })), null, 2)
    );
    // Build the sheet first, while the bookings are still on Ready to stuff.
    const built = await containerPackingList(list).then(
      (sheet) => ({ sheet, failure: null }),
      (e: unknown) => ({ sheet: null, failure: e instanceof Error ? e : new Error("Couldn't read the packing lists.") })
    );
    // Save the bundle marks the selected bookings get before moving them: the same marks as the Excel
    // (read from each booking's packing list on the server), else the ranges shown on the rows.
    const marks =
      built.sheet?.marks ??
      list.flatMap((b) => {
        const range = markRanges.get(b.id);
        return range ? [{ bookingId: b.id, bundleMark: Array.from({ length: range.to - range.from + 1 }, (_, i) => range.from + i) }] : [];
      });
    console.log(
      "[go to stuffing] bundle marks from",
      built.sheet ? "packing lists (same as Excel)" : `row ranges (packing lists failed: ${built.failure?.message ?? "unknown"})`
    );
    console.log("[go to stuffing] PATCH /bookings/bundle-mark", JSON.stringify(marks, null, 2));
    const unmarked = list.filter((b) => !marks.some((m) => m.bookingId === b.id)).map((b) => b.code);
    if (unmarked.length) console.log("[go to stuffing] no bundle marks for", unmarked.join(", "));
    if (marks.length) {
      try {
        await bookingService.updateBundleMarks(marks);
        console.log("[go to stuffing] bundle marks saved");
      } catch (e) {
        console.log("[go to stuffing] bundle marks save failed", errorMessage(e, "unknown error"));
        setMoving(false);
        return setActionError(errorMessage(e, "Couldn't save the bundle marks."));
      }
    }
    console.log("[go to stuffing] moving to Stuffing", list.map((b) => b.code).join(", "));
    const result = await dispatch(sendManyToStuffing(list.map((b) => b.id)));
    if (sendManyToStuffing.rejected.match(result)) {
      console.log("[go to stuffing] move failed", result.payload ?? "unknown error");
      setMoving(false);
      return setActionError(result.payload ?? "Couldn't move the bookings to stuffing.");
    }
    setSelected((s) => ({ ...s, ready: [] }));
    switchTab("stuffing");
    try {
      const { sheet, failure } = built;
      if (!sheet) throw failure;
      const stamp = new Date().toISOString().slice(0, 10);
      await downloadXlsx(`container-packing-list-${stamp}.xlsx`, {
        name: "Container Packing List",
        title: "CONTAINER PACKING LIST",
        info: [
          ["No. of Bookings", list.length],
          ["No. of Bundles", sheet.bundleCount],
          ["Generated On", fullDate(new Date().toISOString())],
        ],
        centered: true,
        head: sheet.head,
        rows: sheet.rows,
        foot: sheet.foot,
        widths: [12, 16, 18, 28, 10, 10, 18, 11, 11],
      });
      console.log("[go to stuffing] Excel downloaded:", sheet.bundleCount, "bundles");
    } catch (e) {
      console.log("[go to stuffing] Excel download failed", e instanceof Error ? e.message : e);
      showError("Moved to stuffing, but the Excel download failed", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setMoving(false);
    }
  };

  /** One scanned label ("BK1023_01" = booking BK1023, bundle 1): close the camera and open the bundle's details. */
  const onScan = (raw: string) => {
    const parsed = parseScannedBarcode(raw);
    if (!parsed) return;
    setScanning(false);
    const booking = allBookings.find((b) => b.code.toLowerCase() === parsed.bookingCode.toLowerCase());
    // Bundle mark, when the booking is on the Stuffing list or ticked on Ready to stuff.
    const markList = booking && awaiting.some((b) => b.id === booking.id) ? awaiting : readyScope;
    navigation.navigate("BundleDetail", {
      bookingCode: booking?.code ?? parsed.bookingCode,
      bundleNo: parsed.bundleNo,
      mark: booking ? bundleMark(markList, booking.id, parsed.bundleNo) : null,
      raw,
    });
  };

  /**
   * A booking's bundle numbers, sorted: those on its packing list, or — when none are loaded (a booking the
   * server marks packed, e.g. after repacking) — 1…N from its bundle count, so it still gets bundle marks.
   */
  const bundleNosOf = (b: Booking) => {
    const nos = [...(packing.get(b.id)?.bundleNos ?? [])].sort((x, y) => x - y);
    if (nos.length) return nos;
    return Array.from({ length: Math.max(0, b.actualBundle || b.bundleCount || 0) }, (_, i) => i + 1);
  };

  /** The bundle mark (serial no) of one bundle — or the range of a whole booking — counting through `list` in order. */
  const bundleMark = (list: Booking[], bookingId: string, bundleNo: number | null) => {
    let next = 1;
    for (const b of list) {
      const nos = bundleNosOf(b);
      if (b.id === bookingId) {
        if (bundleNo == null) return nos.length ? { from: next, to: next + nos.length - 1 } : null;
        const i = nos.indexOf(bundleNo);
        return i < 0 ? null : { from: next + i, to: next + i };
      }
      next += nos.length;
    }
    return null;
  };

  const container = stuffable.find((c) => c.id === containerId);
  /** Stuffs every booking on the Stuffing list into the chosen container — the whole batch at once. */
  const submitStuffing = async () => {
    if (!container) return setActionError("Choose a container first.");
    const ids = awaiting.map((b) => b.id);
    if (ids.length === 0) return;
    setActionError(null);
    const result = await dispatch(loadIntoContainer({ containerId: container.id, bookingIds: ids }));
    if (loadIntoContainer.rejected.match(result)) return setActionError(result.payload ?? "Couldn't submit the stuffing.");
    showAlert("Stuffing completed", `${ids.length} booking${ids.length === 1 ? "" : "s"} stuffed into ${container.code}.`, { tone: "success" });
    setContainerId("");
  };

  // Ready to stuff downloads cover the ticked bookings only, in list order.
  const readyScope = ready.filter((b) => picked.includes(b.id));
  const products = useAppSelector((s) => s.masters.products.items);
  const fabrics = useAppSelector((s) => s.masters.fabrics.items);
  const units = useAppSelector((s) => s.masters.units.items);

  /** Bundle marks of the selected bookings: serial numbers running across them in list order, bundles in bundle-no order. */
  const markRanges = useMemo(() => {
    const ranges = new Map<string, { from: number; to: number }>();
    let next = 1;
    for (const b of readyScope) {
      const count = bundleNosOf(b).length;
      if (count === 0) continue;
      ranges.set(b.id, { from: next, to: next + count - 1 });
      next += count;
    }
    return ranges;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bundleNosOf only reads `packing`
  }, [readyScope, packing]);

  /**
   * Container packing list of `list`: one row per product line with its bundle mark (serial no),
   * booking ID, barcode, quantity and the bundle's weights. Numbers stay numbers for Excel.
   */
  const containerPackingList = async (list: Booking[]) => {
    const lists = await Promise.all(list.map((b) => packageService.getCached(b.id).catch(() => null)));
    const nameOf = (items: { _id: string; name?: unknown }[], id?: string) => (id ? str(items.find((x) => x._id === id)?.name) : "") || "-";
    // Bundle marks run 1, 2, 3… across the bookings in list order, each booking's bundles by bundle no.
    const bundles = lists.flatMap((l, i) =>
      [...(l?.bundles ?? [])].sort((a, b) => a.bundleNo - b.bundleNo).map((bundle) => ({ bundle, booking: list[i] }))
    );
    let qty = 0;
    let net = 0;
    let gross = 0;
    const rows: XlsxCell[][] = bundles.flatMap(({ bundle, booking }, n) => {
      net += bundle.netWeight || 0;
      gross += bundle.grossWeight || 0;
      const lines: PackingLine[] = bundle.lines.length ? bundle.lines : [{ productId: "", quantity: 0 }];
      // Mark, booking, barcode and weights belong to the bundle, so they print on its first product line only.
      return lines.map((l, i): XlsxCell[] => {
        qty += Number(l.quantity) || 0;
        return [
          i === 0 ? n + 1 : "",
          i === 0 ? booking.code : "",
          i === 0 ? bundleBarcodeId(booking.code, bundle.bundleNo) : "",
          nameOf(products, l.productId),
          l.quantity ? Number(l.quantity) : "-",
          nameOf(units, l.unitId),
          nameOf(fabrics, l.fabricId),
          i === 0 ? bundle.netWeight || 0 : "",
          i === 0 ? bundle.grossWeight || 0 : "",
        ];
      });
    });
    const round = (v: number) => Math.round(v * 100) / 100;
    // The bundle marks each booking got on this sheet (same numbering), for saving to the server.
    const marks = list
      .map((b) => ({ bookingId: b.id, bundleMark: bundles.flatMap((x, n) => (x.booking.id === b.id ? [n + 1] : [])) }))
      .filter((m) => m.bundleMark.length > 0);
    return {
      marks,
      bundleCount: bundles.length,
      head: ["Bundle Mark", "Booking ID", "Barcode", "Product Name", "Quantity", "Unit", "Fabric", "N.Wt (kg)", "Gr.Wt (kg)"],
      rows,
      foot: ["", "", "", "Total", qty, "", "", round(net), round(gross)] as XlsxCell[],
    };
  };

  /** Ready to stuff list: booking, sender, receiver, bundle count, bundle barcodes and booking date. */
  const downloadReadyList = async () => {
    const list = readyScope;
    if (list.length === 0) return;
    const total = list.reduce((n, b) => n + bundlesOf(b), 0);
    setDownloading("readyList");
    try {
      await downloadTablePdf("ready-to-stuff.pdf", {
        title: "READY TO STUFF",
        info: [
          ["No. of Bookings", String(list.length)],
          ["No. of Bundles", String(total)],
          ["Generated On", fullDate(new Date().toISOString())],
        ],
        centered: true,
        head: ["Sl No", "Booking ID", "Sender", "Receiver", "Bundle Count", "Barcodes", "Booking Date"],
        body: list.map((b, i) => [
          String(i + 1),
          b.code,
          b.sender.name || "-",
          b.receiver.name || "-",
          String(bundlesOf(b)),
          markList(packing.get(b.id)?.barcodes ?? []) || "-",
          fullDate(b.date),
        ]),
        foot: ["", "", "", "Total", String(total), "", ""],
      });
    } catch (e) {
      showError("Couldn't create the PDF", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setDownloading(null);
    }
  };

  const loading = (status === "loading" || bookingsStatus === "loading") && source.length === 0;
  const submitting = stuffingStatus === "loading";
  // While "Go to stuffing" / "Submit stuffing" runs, nothing on the page can be changed.
  const busy = moving || submitting;

  return (
    <Screen>
      <LargeHeader title="Stuffing" />
      <View pointerEvents={busy ? "none" : "auto"}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Chip label={TAB_LABEL.ready} count={ready.length} active={tab === "ready"} onPress={() => switchTab("ready")} />
          <Chip label={TAB_LABEL.stuffing} count={awaiting.length} active={tab === "stuffing"} onPress={() => switchTab("stuffing")} />
          <Chip label={TAB_LABEL.stuffed} count={stuffings.length} active={tab === "stuffed"} onPress={() => switchTab("stuffed")} />
        </ScrollView>
      </View>
      <View pointerEvents={busy ? "none" : "auto"} style={{ paddingHorizontal: 20, marginBottom: 8, flexDirection: "row", gap: 10, opacity: busy ? 0.6 : 1 }}>
        <View style={[styles.search, { flex: 1 }, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Search size={17} color={t.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={tab === "stuffed" ? "Search container or booking ID" : "Search booking ID, sender, receiver"}
            placeholderTextColor={t.textSoft}
            style={[styles.searchInput, { color: t.text }]}
            autoCorrect={false}
            autoCapitalize="none"
          />
          {query ? (
            <Pressable onPress={() => setQuery("")} hitSlop={10} accessibilityLabel="Clear search">
              <X size={16} color={t.textMuted} />
            </Pressable>
          ) : null}
        </View>
        {tab !== "stuffed" && (
          <Pressable
            onPress={() => setScanning(true)}
            hitSlop={6}
            style={[styles.scanButton, { backgroundColor: t.primary }]}
            accessibilityRole="button"
            accessibilityLabel="Scan bundle barcode"
          >
            <ScanLine size={20} color={t.onPrimary} />
          </Pressable>
        )}
      </View>

      {tab === "stuffed" ? (
        <StuffedListView query={query} refreshing={refreshing} onRefresh={onRefresh} />
      ) : loading ? (
        <LoadingView label="Loading stuffing…" />
      ) : (
        <FlatList showsVerticalScrollIndicator={false}
          ref={listRef}
          data={data}
          keyExtractor={(b) => b.id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.primary} />}
          ListHeaderComponent={
            <View pointerEvents={busy ? "none" : "auto"}>
              {error && <Notice message={error} onRetry={() => dispatch(fetchContainers())} />}
              {actionError && <Notice message={actionError} tone="danger" />}
              {readyLocked && (
                <Pressable onPress={() => switchTab("stuffing")} accessibilityRole="button" accessibilityHint="Opens the Stuffing tab">
                  <Notice
                    message={`${awaiting.length} booking${awaiting.length === 1 ? " is" : "s are"} still waiting on Stuffing. Stuff ${awaiting.length === 1 ? "it" : "them"} into a container before sending more — tap to open Stuffing.`}
                  />
                </Pressable>
              )}
              {tab === "stuffing" && (
                <SelectField
                  label="Container"
                  placeholder="Choose a container"
                  value={containerId}
                  onChange={setContainerId}
                  // Opening the picker reads containers again, so new ones show without a refresh.
                  onOpen={() => dispatch(fetchContainers())}
                  options={stuffable.map((c) => ({ value: c.id, label: `${c.code} — ${c.company}` }))}
                  emptyText="No containers free for stuffing. Create one on the web console first."
                />
              )}
              {data.length > 0 && (
                <View style={styles.listHead}>
                  <Txt size={13} weight="semibold" muted>
                    {tab === "ready" ? `${data.length} booking${data.length === 1 ? "" : "s"}` : `${awaiting.length} booking${awaiting.length === 1 ? "" : "s"} — all go into the chosen container`}
                  </Txt>
                  <View style={styles.headActions}>
                  {tab === "ready" && (
                    // Ready-to-stuff list of the selected bookings, as a PDF.
                    <Pressable
                      onPress={downloadReadyList}
                      disabled={readyLocked || picked.length === 0 || downloading !== null}
                      hitSlop={8}
                      style={[styles.pdfButton, { borderColor: t.border, opacity: readyLocked || picked.length === 0 ? 0.45 : 1 }]}
                      accessibilityRole="button"
                      accessibilityLabel="Download PDF of the selected bookings"
                      accessibilityState={{ disabled: picked.length === 0 }}
                    >
                      {downloading === "readyList" ? <ActivityIndicator size="small" color={t.primary} /> : <FileText size={15} color={t.primary} />}
                      <Txt size={13} weight="semibold" color={t.primary}>
                        Download PDF
                      </Txt>
                    </Pressable>
                  )}
                  {tab === "ready" && (
                  <Pressable
                    onPress={toggleAll}
                    disabled={readyLocked}
                    hitSlop={8}
                    style={[styles.selectAll, readyLocked && { opacity: 0.45 }]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: allPicked, disabled: readyLocked }}
                  >
                    <Checkbox checked={allPicked} />
                    <Txt size={13} weight="semibold">
                      {allPicked ? "Deselect all" : "Select all"}
                    </Txt>
                  </Pressable>
                  )}
                  </View>
                </View>
              )}
            </View>
          }
          ListEmptyComponent={
            query ? (
              <EmptyView title="No matching bookings" message="Try a different booking ID or name." />
            ) : tab === "ready" ? (
              <EmptyView title="Nothing ready to stuff" message="Bookings show up here once every bundle is on their packing list." />
            ) : (
              <EmptyView title="No bookings waiting" message='Select them on Ready to stuff and tap "Go to stuffing".' />
            )
          }
          renderItem={({ item }) => (
            <SelectableBooking
              booking={item}
              checked={picked.includes(item.id)}
              // Stuffing has no selection: the whole list is stuffed together.
              onToggle={tab === "ready" ? () => toggle(item.id) : undefined}
              marks={tab === "ready" ? packing.get(item.id)?.barcodes : undefined}
              markRange={tab === "ready" ? markRanges.get(item.id) : undefined}
              disabled={busy || readyLocked}
            />
          )}
        />
      )}

      {tab !== "stuffed" && source.length > 0 && (
        <View style={[styles.footer, { backgroundColor: t.bg, borderTopColor: t.border, paddingBottom: 12 }]}>
          {tab === "ready" ? (
            <Button
              title={moving ? "Moving & creating Excel…" : `Go to stuffing${picked.length ? ` (${picked.length})` : ""}`}
              icon={ArrowLeftRight}
              onPress={goToStuffing}
              loading={moving}
              disabled={readyLocked || picked.length === 0}
            />
          ) : (
            <Button
              title={`Submit stuffing (${awaiting.length})`}
              icon={ArrowLeftRight}
              onPress={submitStuffing}
              loading={submitting}
              disabled={awaiting.length === 0 || !containerId}
            />
          )}
        </View>
      )}
      <BarcodeScanner
        visible={scanning}
        title="Scan bundle"
        onClose={() => setScanning(false)}
        onScan={onScan}
      />
    </Screen>
  );
}

function Checkbox({ checked }: { checked: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.checkbox, { borderColor: checked ? t.primary : t.borderStrong, backgroundColor: checked ? t.primary : t.surface }]}>
      {checked && <Check size={14} color={t.onPrimary} strokeWidth={3} />}
    </View>
  );
}

/** Booking row, with a checkbox when selectable (tap to select). Rows don't open the booking. */
function SelectableBooking({
  booking: b,
  checked,
  onToggle,
  marks,
  markRange,
  disabled,
}: {
  booking: Booking;
  checked: boolean;
  /** Tick / untick; without it the row has no checkbox and isn't tappable. */
  onToggle?: () => void;
  marks?: string[];
  /** Bundle marks (serial nos) this booking gets while selected. */
  markRange?: { from: number; to: number };
  disabled: boolean;
}) {
  const t = useTheme();
  const n = bundlesOf(b);
  return (
    <Pressable
      onPress={onToggle}
      disabled={disabled || !onToggle}
      accessibilityRole={onToggle ? "checkbox" : undefined}
      accessibilityState={onToggle ? { checked } : undefined}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: t.surface, borderColor: checked ? t.primary : t.border, opacity: disabled ? 0.55 : pressed ? 0.85 : 1 },
      ]}
    >
      {onToggle && <Checkbox checked={checked} />}
      <View style={{ flex: 1, marginLeft: onToggle ? 12 : 0 }}>
        <View style={styles.rowTop}>
          <Txt mono size={12.5} weight="semibold" color={t.code}>
            {b.code}
          </Txt>
          <Txt size={12} muted>
            {n} bundle{n === 1 ? "" : "s"} · {shortDate(b.date)}
          </Txt>
        </View>
        <Txt size={14.5} weight="bold" numberOfLines={1} style={{ marginTop: 4 }}>
          {b.sender.name || "—"} → {b.receiver.name || "—"}
        </Txt>
        {marks && (
          <Txt size={12} muted numberOfLines={1} style={{ marginTop: 2 }}>
            Barcodes: {marks.length ? markList(marks) : "—"}
          </Txt>
        )}
        {markRange && (
          <Txt size={12} weight="semibold" color={t.primary} style={{ marginTop: 2 }}>
            Bundle mark{markRange.to > markRange.from ? "s" : ""}: {markRange.to > markRange.from ? `${markRange.from}–${markRange.to}` : markRange.from}
          </Txt>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chips: { paddingHorizontal: 20, paddingVertical: 12 },
  search: { flexDirection: "row", alignItems: "center", gap: 10, height: 46, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: 14 },
  searchInput: { flex: 1, fontSize: 15, fontFamily: fonts.medium, paddingVertical: 0 },
  list: { paddingHorizontal: 20, paddingBottom: 30, flexGrow: 1 },
  listHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4, marginBottom: 10 },
  selectAll: { flexDirection: "row", alignItems: "center", gap: 8 },
  checkbox: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "flex-start", padding: 14, borderRadius: radius.lg, borderWidth: 1, marginBottom: 10 },
  rowTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  footer: { paddingHorizontal: 20, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  headActions: { flexDirection: "row", alignItems: "center", gap: 14 },
  scanButton: { width: 46, height: 46, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  pdfButton: { flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 10, borderRadius: radius.pill, borderWidth: 1 },
});
