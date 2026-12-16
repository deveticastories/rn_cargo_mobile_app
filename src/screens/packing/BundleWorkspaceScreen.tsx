/**
 * Packing lists — the web console's BundleWorkspace, in two modes:
 *
 *   Repacking (booking is "Repacking Required"): Create bundle → fill its
 *   packing list → Save adds it to "Added bundles" (local only). Confirm, with
 *   "Repacked by", saves every bundle, sets the bundle count and marks the
 *   booking Ready to Ship.
 *
 *   Ready to ship (booking is "Ready to Ship"): pick a bundle without a packing
 *   list and Save it straight to cargo-backend. Once every bundle has one, the
 *   booking's package list is marked Added (and it shows up in Ready to stuff).
 *
 *   A bundle gets its barcode (booking ID + "_" + 2-digit bundle no, e.g.
 *   BK1023_01) once it's confirmed — Repacking: after Confirm; Package ready:
 *   once its packing list is saved. Each barcode can be downloaded as a label.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check, CheckCircle2, ChevronLeft, Copy, Download, Plus, Save, X } from "lucide-react-native";
import { errorMessage } from "@/api/client";
import { showError } from "@/components/AppAlert";
import { Barcode } from "@/components/Barcode";
import { Button } from "@/components/Button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Badge, Card, Chip, IconButton, SectionTitle } from "@/components/primitives";
import { NavHeader, Notice, Screen } from "@/components/Screen";
import { SelectField, type SelectOption } from "@/components/SelectSheet";
import { Bone, SkeletonGroup } from "@/components/Skeleton";
import { TextField } from "@/components/TextField";
import { Txt } from "@/components/Txt";
import { useCustomerLookup } from "@/hooks/useCustomerLookup";
import type { RootScreenProps } from "@/navigation/types";
import { bookingService } from "@/services/bookingService";
import { str } from "@/services/mappers";
import { packageService, type BookingPackingList, type PackingLine } from "@/services/packageService";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchBookings } from "@/store/slices/bookingsSlice";
import { fetchContainers } from "@/store/slices/containersSlice";
import { ensureMaster } from "@/store/ensure";
import { MASTERS, isActive } from "@/features/masters/config";
import { radius } from "@/theme/fonts";
import { useTheme } from "@/theme/ThemeProvider";
import type { Booking } from "@/types";
import { bundleBarcodeId, bundleBarcodeText, downloadBarcodeLabelsPdf } from "@/utils/barcode";
import { fullDate } from "@/utils/format";
import { downloadPackingListPdf } from "@/utils/tablePdf";

type Mode = "repack" | "ready";

/** One product line as typed into the form. */
interface Line {
  product: string;
  qty: string;
  fabric: string;
  unit: string;
  description: string;
}

/** A bundle's packing list as typed (weights live on the bundle, not the lines). */
interface DraftBundle {
  bundleNo: number;
  netWeight: string;
  grossWeight: string;
  lines: Line[];
}

const emptyLine = (): Line => ({ product: "", qty: "", fabric: "", unit: "", description: "" });
const hasData = (l: Line) => !!(l.product || l.qty || l.fabric || l.unit || l.description);
const digits = (v: string) => v.replace(/\D/g, "");
/** Weights in kg: digits with at most one decimal point and two decimals. */
const decimal = (v: string) => v.replace(/[^\d.]/g, "").replace(/^(\d*\.?\d{0,2}).*$/, "$1");

const MAX_QTY = 100000;
const MAX_WEIGHT = 10000;
const MAX_DESCRIPTION = 200;

interface DraftErrors {
  netWeight?: string;
  grossWeight?: string;
  lines: { product?: string; qty?: string; description?: string }[];
}

/** Field-level checks for one bundle's packing list; null when it can be saved. */
function validateBundle(d: DraftBundle): DraftErrors | null {
  const errors: DraftErrors = { lines: d.lines.map(() => ({})) };
  let bad = false;
  const net = Number(d.netWeight);
  const gross = Number(d.grossWeight);
  if (!d.netWeight) errors.netWeight = "Enter the net weight.";
  else if (!(net > 0)) errors.netWeight = "Net weight must be more than 0.";
  else if (net > MAX_WEIGHT) errors.netWeight = `Net weight can't exceed ${MAX_WEIGHT} kg.`;
  if (!d.grossWeight) errors.grossWeight = "Enter the gross weight.";
  else if (!(gross > 0)) errors.grossWeight = "Gross weight must be more than 0.";
  else if (gross > MAX_WEIGHT) errors.grossWeight = `Gross weight can't exceed ${MAX_WEIGHT} kg.`;
  else if (net > 0 && gross < net) errors.grossWeight = "Gross weight can't be less than net weight.";
  if (errors.netWeight || errors.grossWeight) bad = true;

  const seen = new Set<string>();
  d.lines.forEach((l, i) => {
    const e = errors.lines[i];
    const qty = Number(l.qty);
    if (!l.product) e.product = "Choose a product.";
    else if (seen.has(`${l.product}|${l.fabric}`)) e.product = "This product and fabric is already listed in this bundle.";
    else seen.add(`${l.product}|${l.fabric}`);
    if (!l.qty) e.qty = "Enter qty.";
    else if (!(qty >= 1)) e.qty = "At least 1.";
    else if (qty > MAX_QTY) e.qty = "Too large.";
    if (l.description.length > MAX_DESCRIPTION) e.description = `Keep it under ${MAX_DESCRIPTION} characters.`;
    if (e.product || e.qty || e.description) bad = true;
  });
  return bad ? errors : null;
}

/** "Repacked by" must name a person. */
function repackedByError(v: string): string | null {
  const name = v.trim();
  if (!name) return "Enter who repacked these bundles.";
  if (name.length < 2) return "Enter at least 2 characters.";
  if (name.length > 60) return "Keep it under 60 characters.";
  return null;
}
const needed = (b: Booking) => Math.max(1, b.actualBundle || b.bundleCount || 1);

const toPackingLines = (lines: Line[]): PackingLine[] =>
  lines.filter(hasData).map((l) => ({ productId: l.product, quantity: Number(l.qty) || 1, fabricId: l.fabric || undefined, unitId: l.unit || undefined, description: l.description || undefined }));

export function RepackingScreen(props: RootScreenProps<"Repacking">) {
  return (
    <BundleWorkspace
      mode="repack"
      bookingId={props.route.params?.bookingId}
      onBack={() => props.navigation.goBack()}
      // After repacking is confirmed, "Go back" returns to the Bookings list (closing the booking too).
      onDone={() => props.navigation.popTo("Main", { screen: "Bookings" })}
    />
  );
}

export function ReadyToShipScreen(props: RootScreenProps<"ReadyToShip">) {
  return (
    <BundleWorkspace
      mode="ready"
      bookingId={props.route.params?.bookingId}
      onBack={() => props.navigation.goBack()}
      // Once every bundle has its packing list, "Go back" returns to the Bookings list (closing the booking too).
      onDone={() => props.navigation.popTo("Main", { screen: "Bookings" })}
    />
  );
}

function BundleWorkspace({
  mode,
  bookingId: initialId,
  onBack,
  onDone,
}: {
  mode: Mode;
  bookingId?: string;
  onBack: () => void;
  /** Where "Go back" leads once the work is finished (defaults to onBack). */
  onDone?: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const dispatch = useAppDispatch();
  const bookings = useAppSelector((s) => s.bookings.items);
  const products = useAppSelector((s) => s.masters.products.items);
  const fabrics = useAppSelector((s) => s.masters.fabrics.items);
  const units = useAppSelector((s) => s.masters.units.items);
  const lookup = useCustomerLookup();

  const [bookingId, setBookingId] = useState(initialId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Field errors for the open bundle, shown once Save has been tapped; re-checked as the user types.
  const [draftErrors, setDraftErrors] = useState<DraftErrors | null>(null);
  const [triedConfirm, setTriedConfirm] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // The bundle being edited (null = editor closed).
  const [draft, setDraft] = useState<DraftBundle | null>(null);
  // Repacking: bundles created so far, the ones saved to "Added bundles", and who repacked them.
  const [created, setCreated] = useState(0);
  const [staged, setStaged] = useState<DraftBundle[]>([]);
  const [repackedBy, setRepackedBy] = useState("");
  const [repackDone, setRepackDone] = useState(false);
  // The bundle count as it was when the booking was opened: Confirm overwrites the booking's
  // bundleCount with the repacked total, but "Actual bundles" keeps showing the original.
  const firstCounts = useRef(new Map<string, number>());
  // Ready to ship: the booking's packing list as saved on cargo-backend.
  const [saved, setSaved] = useState<BookingPackingList | null>(null);
  const [loadingList, setLoadingList] = useState(false);

  useEffect(() => {
    dispatch(ensureMaster("products"));
    dispatch(ensureMaster("fabrics"));
    dispatch(ensureMaster("units"));
  }, [dispatch]);

  const booking = bookings.find((b) => b.id === bookingId);
  const productOptions = useMemo<SelectOption[]>(() => products.filter((p) => p.status !== false).map((p) => ({ value: p._id, label: str(p.name) })), [products]);
  const fabricOptions = useMemo<SelectOption[]>(() => fabrics.filter((f) => f.status !== false).map((f) => ({ value: f._id, label: str(f.name) })), [fabrics]);
  const unitOptions = useMemo<SelectOption[]>(() => units.filter((u) => isActive(MASTERS.units, u)).map((u) => ({ value: u._id, label: str(u.name) })), [units]);
  const productName = (id?: string) => (id ? str(products.find((p) => p._id === id)?.name) || "—" : "");
  const fabricName = (id?: string) => (id ? str(fabrics.find((f) => f._id === id)?.name) : "");
  const unitName = (id?: string) => (id ? str(units.find((u) => u._id === id)?.name) : "");
  const withUnit = (qty: string, unit?: string) => [qty, unitName(unit)].filter(Boolean).join(" ");

  // Same booking lists as the web pages.
  const eligible = useMemo(
    () =>
      bookings.filter((b) =>
        mode === "repack"
          ? b.repackingStatus === "Repacking Required" && (!b.actualBundle || b.id === bookingId)
          : b.repackingStatus === "Ready to Ship" &&
            (b.id === bookingId || (b.stuffStatus === "Pending" && b.packageListStatus !== "Added"))
      ),
    [bookings, mode, bookingId]
  );
  const bookingOptions = eligible.map((b) => ({ value: b.id, label: b.code, sublabel: `${b.sender.name} → ${b.receiver.name}` }));

  // Barcode ID of a bundle of this booking (shown only once the bundle is confirmed).
  const barcodeOf = (bundleNo: number) => (booking ? bundleBarcodeId(booking.code, bundleNo) : "");
  // Popup after a save: each saved bundle with its barcode and the items added.
  // `grid`: after repacking is confirmed — every bundle's barcode, small, with Download all.
  const [savedPopup, setSavedPopup] = useState<{ title: string; message: string; grid?: boolean; bundles: { bundleNo: number; barcode: string; lines: PopupLine[] }[] } | null>(null);
  const { height: screenHeight } = useWindowDimensions();
  // Which barcode label is being downloaded: a bundle no, "all", or null.
  const [printing, setPrinting] = useState<number | "all" | null>(null);
  const popupLines = (lines: DraftBundle["lines"]): PopupLine[] =>
    lines.filter(hasData).map((l) => ({ product: [productName(l.product), fabricName(l.fabric)].filter(Boolean).join(" · "), qty: withUnit(l.qty || "1", l.unit) }));
  const savedNos = useMemo(() => new Set(saved?.bundles.map((b) => b.bundleNo) ?? []), [saved]);
  if (booking && !firstCounts.current.has(booking.id)) firstCounts.current.set(booking.id, booking.bundleCount || 0);
  const actualBundles = booking ? firstCounts.current.get(booking.id) ?? booking.bundleCount : 0;
  const bundleNos = booking ?Array.from({ length: Math.max(1, booking.bundleCount || 1) }, (_, i) => i + 1) : [];
  const allPacked = !loadingList && bundleNos.length > 0 && bundleNos.every((n) => savedNos.has(n));

  // Bundles already added (repacking: saved to "Added bundles"; package ready: saved to the server) — any can be copied into the open one.
  const copySources: DraftBundle[] =
    mode === "repack"
      ? staged
      : (saved?.bundles ?? []).map((b) => ({
          bundleNo: b.bundleNo,
          netWeight: b.netWeight ? String(b.netWeight) : "",
          grossWeight: b.grossWeight ? String(b.grossWeight) : "",
          lines: b.lines.map((l) => ({ product: l.productId, qty: String(l.quantity || ""), fabric: l.fabricId ?? "", unit: l.unitId ?? "", description: l.description ?? "" })),
        }));

  // Which bundle's items were copied into which open bundle — its "Same items as" chip stays highlighted.
  const [copied, setCopied] = useState<{ into: number; from: number } | null>(null);

  /** Fills the open bundle with another bundle's items and weights; everything stays editable. */
  const copyFrom = (source: DraftBundle) => {
    if (draft) setCopied({ into: draft.bundleNo, from: source.bundleNo });
    setNotice(`Copied Bundle ${source.bundleNo}'s items — edit anything that's different, then save.`);
    setError(null);
    setDraft((d) => (d ? { ...d, netWeight: source.netWeight, grossWeight: source.grossWeight, lines: source.lines.map((l) => ({ ...l })) } : d));
  };

  const openBundle = (bundleNo: number) => {
    setDraftErrors(null);
    setDraft({ bundleNo, netWeight: "", grossWeight: "", lines: [emptyLine()] });
  };

  // After a failed Save, keep the highlighted fields in step with what's typed.
  useEffect(() => {
    if (draftErrors && draft) setDraftErrors(validateBundle(draft) ?? { lines: draft.lines.map(() => ({})) });
    // Only re-check when the draft changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const loadSaved = useCallback(async (id: string) => {
    setLoadingList(true);
    try {
      const list = await packageService.getByBooking(id);
      setSaved(list);
      return list;
    } catch (e) {
      setError(errorMessage(e, "Couldn't load the packing list."));
      return null;
    } finally {
      setLoadingList(false);
    }
  }, []);

  // Choosing a booking resets the workspace; Ready to ship opens its first bundle without a packing list.
  useEffect(() => {
    setError(null);
    setNotice(null);
    setDraft(null);
    setCreated(0);
    setStaged([]);
    setRepackedBy("");
    setTriedConfirm(false);
    setDraftErrors(null);
    setSaved(null);
    if (!bookingId || mode !== "ready") return;
    void loadSaved(bookingId).then((list) => {
      const b = bookings.find((x) => x.id === bookingId);
      const done = new Set(list?.bundles.map((x) => x.bundleNo) ?? []);
      const first = b ? Array.from({ length: Math.max(1, b.bundleCount || 1) }, (_, i) => i + 1).find((n) => !done.has(n)) : undefined;
      if (first) openBundle(first);
      // Every bundle already has a packing list but the status was never set — set it now.
      else if (b && list && list.bundles.length >= needed(b) && b.packageListStatus !== "Added") {
        void bookingService
          .markPackageListAdded(b.id)
          .then(() => dispatch(fetchBookings()))
          .then(() => setNotice("Every bundle has a packing list — package list marked as added."))
          .catch((e) => setError(errorMessage(e, "Couldn't update the package list status.")));
      }
    });
    // Only when the booking changes — not on every bookings refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId, mode, loadSaved]);

  const updateLine = (i: number, patch: Partial<Line>) => {
    setNotice(null);
    setDraft((d) => (d ? { ...d, lines: d.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) } : d));
  };

  // Where each part of the form sits in the scroll view, so a failed Confirm can scroll to it.
  const scrollRef = useRef<ScrollView>(null);
  const sectionY = useRef<Record<"draft" | "repackedBy", number>>({ draft: 0, repackedBy: 0 });
  const trackY = (key: "draft" | "repackedBy") => (e: LayoutChangeEvent) => {
    sectionY.current[key] = e.nativeEvent.layout.y;
  };
  const scrollToSection = (key: "top" | "draft" | "repackedBy") => {
    // Next frame, so a message that just appeared above has been laid out.
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: key === "top" ? 0 : Math.max(0, sectionY.current[key] - 12), animated: true }));
  };

  const saveDraft = async () => {
    if (!draft || !booking || saving) return;
    setNotice(null);
    if (draft.lines.length === 0) return setError("Add at least one item to the packing list before saving.");
    const errors = validateBundle(draft);
    setDraftErrors(errors);
    if (errors) return setError("Fix the highlighted fields before saving.");
    if (mode === "ready" && savedNos.has(draft.bundleNo)) return setError(`Bundle ${draft.bundleNo} already has a packing list.`);
    setError(null);

    if (mode === "repack") {
      setStaged((s) => [...s.filter((b) => b.bundleNo !== draft.bundleNo), draft].sort((a, b) => a.bundleNo - b.bundleNo));
      setDraftErrors(null);
      setNotice(`Added Bundle ${draft.bundleNo} to the list below — tap Confirm to save it.`);
      setDraft(null);
      return;
    }

    Keyboard.dismiss();
    setSaving(true);
    try {
      const count = draft.lines.length;
      const list = await packageService.upsertBundle(booking.id, {
        bundleNo: draft.bundleNo,
        netWeight: Number(draft.netWeight) || 0,
        grossWeight: Number(draft.grossWeight) || 0,
        lines: toPackingLines(draft.lines),
      });
      setSaved(list);
      const complete = list.bundles.length >= needed(booking);
      if (complete) await bookingService.markPackageListAdded(booking.id).catch(() => {});
      await Promise.all([dispatch(fetchContainers()), dispatch(fetchBookings())]);
      // Like the web: a popup with the saved bundle's barcode and what was added.
      const barcode = barcodeOf(draft.bundleNo);
      setSavedPopup({
        title: barcode,
        message: `Bundle ${draft.bundleNo} saved`,
        bundles: [{ bundleNo: draft.bundleNo, barcode, lines: popupLines(draft.lines) }],
      });
      const done = new Set(list.bundles.map((b) => b.bundleNo));
      const next = bundleNos.find((n) => !done.has(n));
      setNotice(`Saved ${count} item${count === 1 ? "" : "s"} for Bundle ${draft.bundleNo}.${next ? "" : " Every bundle now has a packing list."}`);
      if (next) openBundle(next);
      else setDraft(null);
    } catch (e) {
      setError(errorMessage(e, "Failed to save the packing list."));
    } finally {
      setSaving(false);
    }
  };

  const confirmRepack = async () => {
    if (!booking || saving) return;
    setTriedConfirm(true);
    // A failed check scrolls to what needs fixing.
    if (draft) {
      scrollToSection("draft");
      return setError(`Save or discard Bundle ${draft.bundleNo} before confirming.`);
    }
    if (staged.length === 0) {
      scrollToSection("repackedBy");
      return setError("Create and save at least one bundle before confirming.");
    }
    const who = repackedByError(repackedBy);
    if (who) {
      scrollToSection("repackedBy");
      return setError(who);
    }
    Keyboard.dismiss();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      for (const b of staged) {
        await packageService.upsertBundle(
          booking.id,
          { bundleNo: b.bundleNo, netWeight: Number(b.netWeight) || 0, grossWeight: Number(b.grossWeight) || 0, lines: toPackingLines(b.lines) },
          { repackedBy: repackedBy.trim() }
        );
      }
      await bookingService.update(booking.id, { bundleCount: staged.length, packingStatus: "Ready to Ship" });
      await bookingService.markPackageListAdded(booking.id).catch(() => {});
      await Promise.all([dispatch(fetchBookings()), dispatch(fetchContainers())]);
      setSavedPopup({
        title: "Repacking confirmed",
        grid: true,
        message: `${staged.length} bundle${staged.length === 1 ? "" : "s"} saved`,
        bundles: staged.map((b) => ({ bundleNo: b.bundleNo, barcode: barcodeOf(b.bundleNo), lines: popupLines(b.lines) })),
      });
      setRepackDone(true);
      setNotice(`Repacking confirmed: saved ${staged.length} bundle${staged.length === 1 ? "" : "s"} for ${booking.code}. It's now package ready.`);
    } catch (e) {
      setError(errorMessage(e, "Failed to save the bundles."));
    } finally {
      setSaving(false);
    }
  };

  // What "Added bundles" / "Added items" lists, and the PDF prints.
  const added: { bundleNo: number; lines: { product: string; fabric: string; qty: string; description: string }[] }[] =
    mode === "repack"
      ? staged.map((b) => ({ bundleNo: b.bundleNo, lines: b.lines.filter(hasData).map((l) => ({ product: productName(l.product), fabric: fabricName(l.fabric), qty: withUnit(l.qty, l.unit), description: l.description })) }))
      : (saved?.bundles ?? []).map((b) => ({
          bundleNo: b.bundleNo,
          lines: b.lines.map((l) => ({ product: productName(l.productId), fabric: fabricName(l.fabricId), qty: withUnit(String(l.quantity || ""), l.unitId), description: l.description ?? "" })),
        }));

  const downloadPdf = async () => {
    if (!booking || added.length === 0) return;
    const party = (id: string, name: string) => {
      const c = lookup.map.get(id);
      return { name, lines: c ? [c.location, c.whatsapp ? `Ph: ${c.whatsapp}` : ""] : [] };
    };
    setDownloading(true);
    try {
      await downloadPackingListPdf(`${booking.code}-packing-list.pdf`, {
        lrNo: booking.code,
        bookingDate: fullDate(booking.date),
        sender: party(booking.sender.id, booking.sender.name),
        receiver: party(booking.receiver.id, booking.receiver.name),
        bundles: added.map((b) => ({ bundleNo: b.bundleNo, items: b.lines.map((l) => ({ product: [l.product, l.fabric].filter(Boolean).join(" - "), qty: l.qty })) })),
      });
    } catch (e) {
      showError("Couldn't create the PDF", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setDownloading(false);
    }
  };

  // Confirmed bundles, which have barcodes: repacking → every staged bundle once Confirm succeeded;
  // package ready → each bundle whose packing list is saved.
  const barcodeNos = mode === "repack" ? (repackDone ? staged.map((b) => b.bundleNo) : []) : bundleNos.filter((n) => savedNos.has(n));
  const totalBundles = mode === "repack" ? staged.length : bundleNos.length;

  /**
   * What a bundle's barcode holds: bundle number, booking ID and date, sender, receiver and
   * products. `lines`: the items shown in a save popup; otherwise the bundle's saved items.
   */
  const barcodeDataOf = (bundleNo: number, lines?: PopupLine[]): string => {
    if (!booking) return "";
    const items = lines ?? popupLines(copySources.find((b) => b.bundleNo === bundleNo)?.lines ?? []);
    return bundleBarcodeText({
      barcodeId: barcodeOf(bundleNo),
      bundleNo,
      bundleCount: Math.max(totalBundles, bundleNo),
      bookingCode: booking.code,
      bookingDate: fullDate(booking.date),
      sender: [booking.sender.name, lookup.senderPlace(booking)].filter(Boolean).join(", "),
      receiver: [booking.receiver.name, lookup.receiverPlace(booking)].filter(Boolean).join(", "),
      products: items.map((l) => ({ name: l.product, qty: l.qty })),
    });
  };

  // A bundle's items as shown in the open save popup, if it's there (newer than the saved list).
  const popupLinesOf = (bundleNo: number) => savedPopup?.bundles.find((b) => b.bundleNo === bundleNo)?.lines;

  /** Downloads the label PDF of one bundle's barcode, or of all of them. */
  const downloadBarcodes = async (which: number | "all") => {
    const nos = which === "all" ? barcodeNos : [which];
    if (!booking || nos.length === 0 || printing !== null) return;
    setPrinting(which);
    try {
      await downloadBarcodeLabelsPdf(
        which === "all" ? `${booking.code}-barcodes.pdf` : `${barcodeOf(which)}-barcode.pdf`,
        { code: booking.code, date: fullDate(booking.date), sender: booking.sender.name, receiver: booking.receiver.name },
        nos.map((n) => ({ barcodeId: barcodeOf(n), bundleNo: n, bundleCount: totalBundles, data: barcodeDataOf(n, popupLinesOf(n)) }))
      );
    } catch (e) {
      showError("Couldn't create the barcode label", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setPrinting(null);
    }
  };

  const title = mode === "repack" ? "Repacking" : "Package ready";

  return (
    <Screen>
      <NavHeader
        left={<IconButton icon={ChevronLeft} onPress={onBack} accessibilityLabel="Back" />}
        title={title}
        right={
          downloading ? (
            <ActivityIndicator color={t.primary} style={{ width: 40 }} />
          ) : added.length > 0 ? (
            <IconButton icon={Download} onPress={downloadPdf} accessibilityLabel="Download packing list PDF" />
          ) : null
        }
      />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView showsVerticalScrollIndicator={false} ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {/* Nothing on the page can be edited while a save is in flight (it still scrolls). */}
          <View pointerEvents={saving ? "none" : "auto"}>
          {/* Opened from a booking, the workspace works on that booking only. */}
          {initialId ? (
            <TextField
              label="Booking"
              value={booking?.code ?? "—"}
              editable={false}
            />
          ) : (
            <SelectField
              label="Booking"
              placeholder="Choose a booking"
              value={bookingId}
              options={bookingOptions}
              onChange={setBookingId}
              emptyText={mode === "repack" ? "No bookings need repacking." : "Every ready-to-ship booking already has its packing list."}
            />
          )}
          {booking && (
            <>
              <TextField label="Sender" value={[booking.sender.name, lookup.senderPlace(booking)].filter(Boolean).join(" · ") || "—"} editable={false} />
              <TextField label="Receiver" value={booking.receiver.name || "—"} editable={false} />
            </>
          )}

          {/* Repacking shows no banners up here: each problem shows next to what needs fixing (see below). */}
          {mode !== "repack" && error && <Notice message={error} tone="danger" />}
          {mode !== "repack" && notice && <SuccessNote text={notice} />}

          {!booking ? (
            <Txt size={13} muted align="center" style={{ marginTop: 24 }}>
              Choose a booking above to build its packing list.
            </Txt>
          ) : (
            <>
              {mode === "repack" ? (
                <Card style={{ marginBottom: 14 }}>
                  <View style={styles.rowBetween}>
                    <View>
                      <Txt size={12} muted>
                        Actual bundles
                      </Txt>
                      <Txt size={20} weight="bold">
                        {actualBundles}
                      </Txt>
                    </View>
                    <Button
                      title="Create bundle"
                      icon={Plus}
                      variant="secondary"
                      height={44}
                      disabled={!!draft || repackDone}
                      onPress={() => {
                        const n = created + 1;
                        setCreated(n);
                        setNotice(null);
                        openBundle(n);
                      }}
                    />
                  </View>
                  {draft && (
                    <Txt size={12} muted style={{ marginTop: 8 }}>
                      Save the open packing list before creating the next bundle.
                    </Txt>
                  )}
                </Card>
              ) : (
                <>
                  <Txt size={13} weight="semibold" style={{ marginBottom: 8 }}>
                    Bundle
                  </Txt>
                  {loadingList ? (
                    <SkeletonGroup label="Loading bundles" style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
                      {[0, 1, 2, 3].map((i) => (
                        <Bone key={i} w={64} h={34} r={17} />
                      ))}
                    </SkeletonGroup>
                  ) : (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                      {bundleNos.map((n) => (
                        <BundleChip
                          key={n}
                          n={n}
                          saved={savedNos.has(n)}
                          barcode={savedNos.has(n) ? barcodeOf(n) : ""}
                          active={draft?.bundleNo === n}
                          onPress={() => {
                            setNotice(null);
                            setError(null);
                            openBundle(n);
                          }}
                        />
                      ))}
                    </ScrollView>
                  )}
                </>
              )}

              {barcodeNos.length > 0 && (
                <Card style={{ marginBottom: 14 }}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Txt size={13} weight="semibold">
                        Bundle barcodes
                      </Txt>
                      <Txt size={12} muted>
                        {barcodeNos.length} barcode{barcodeNos.length === 1 ? "" : "s"} for {booking.code}
                      </Txt>
                    </View>
                    {barcodeNos.length > 1 && (
                      <Button title="Download all" icon={Download} variant="secondary" height={38} loading={printing === "all"} onPress={() => downloadBarcodes("all")} />
                    )}
                  </View>
                  {barcodeNos.map((n) => (
                    <BarcodeRow key={n} bundleNo={n} barcode={barcodeOf(n)} data={barcodeDataOf(n)} downloading={printing === n} onDownload={() => downloadBarcodes(n)} />
                  ))}
                </Card>
              )}

              {draft ? (
                <View onLayout={trackY("draft")}>
                {mode === "repack" && error ? <Notice message={error} tone="danger" /> : null}
                <DraftEditor
                  draft={draft}
                  mode={mode}
                  productOptions={productOptions}
                  fabricOptions={fabricOptions}
                  unitOptions={unitOptions}
                  copySources={copySources.filter((b) => b.bundleNo !== draft.bundleNo && b.lines.some(hasData))}
                  onCopy={copyFrom}
                  copiedFrom={copied?.into === draft.bundleNo ? copied.from : null}
                  errors={draftErrors}
                  onWeight={(key, v) => setDraft((d) => (d ? { ...d, [key]: decimal(v) } : d))}
                  onLine={updateLine}
                  onAddLine={() => setDraft((d) => (d ? { ...d, lines: [...d.lines, emptyLine()] } : d))}
                  onRemoveLine={(i) => setDraft((d) => (d ? { ...d, lines: d.lines.filter((_, j) => j !== i) } : d))}
                  onDiscard={
                    mode === "repack"
                      ? () => {
                          // Discarding the newest unsaved bundle gives its number back.
                          if (!staged.some((b) => b.bundleNo === draft.bundleNo) && draft.bundleNo === created) setCreated(created - 1);
                          setDraft(null);
                          setDraftErrors(null);
                          setError(null);
                        }
                      : undefined
                  }
                  onSave={saveDraft}
                  saving={saving}
                />
                </View>
              ) : mode === "ready" ? (
                <Txt size={13} muted align="center" style={{ marginVertical: 12 }}>
                  {allPacked ? "Every bundle has its packing list." : "Select another bundle above to add its packing list."}
                </Txt>
              ) : null}

              {mode === "repack" && (
                <View style={{ marginTop: 14 }} onLayout={trackY("repackedBy")}>
                {/* Confirm problems other than "Repacked by" (which shows under its field), e.g. no bundles yet or a failed save. */}
                {!draft && error && error !== repackedByError(repackedBy) ? <Notice message={error} tone="danger" /> : null}
                <Card>
                  <Txt size={12} muted>
                    Bundle count
                  </Txt>
                  <Txt size={18} weight="bold" style={{ marginBottom: 10 }}>
                    {staged.length}
                  </Txt>
                  <TextField
                    label="Repacked by"
                    value={repackedBy}
                    onChangeText={(v) => setRepackedBy(v.replace(/[^\p{L}\p{M} .,\-'&/()]/gu, ""))}
                    placeholder="Who repacked these bundles?"
                    editable={!repackDone}
                    error={triedConfirm || (staged.length > 0 && repackedBy !== "") ? repackedByError(repackedBy) : null}
                  />
                </Card>
                </View>
              )}

              {added.length > 0 && (
                <View style={{ marginTop: 18 }}>
                  <SectionTitle title={mode === "repack" ? "Added bundles" : "Added items"} />
                  {added.map((b) => (
                    <AddedBundle key={b.bundleNo} bundleNo={b.bundleNo} barcode={barcodeNos.includes(b.bundleNo) ? barcodeOf(b.bundleNo) : ""} lines={b.lines} />
                  ))}
                </View>
              )}
            </>
          )}
          </View>
        </ScrollView>

        {mode === "repack" && booking && (
          <View style={[styles.footer, { backgroundColor: t.bg, borderTopColor: t.border, paddingBottom: insets.bottom + 12 }]}>
            {repackDone ? (
              <Button title="Go back" onPress={onDone ?? onBack} />
            ) : (
              <Button
                title={saving && !draft ? "Saving…" : "Confirm"}
                onPress={confirmRepack}
                loading={saving}
                disabled={staged.length === 0}
              />
            )}
          </View>
        )}

        {/* Package ready: once every bundle has its packing list, offer the way back. */}
        {mode === "ready" && booking && !draft && allPacked && (
          <View style={[styles.footer, { backgroundColor: t.bg, borderTopColor: t.border, paddingBottom: insets.bottom + 12 }]}>
            <Button title="Go back" onPress={onDone ?? onBack} />
          </View>
        )}
      </KeyboardAvoidingView>

      <ConfirmDialog
        visible={savedPopup !== null}
        icon={CheckCircle2}
        tone="success"
        title={savedPopup?.title ?? ""}
        message={savedPopup?.message}
        confirmLabel="OK"
        cancelLabel={null}
        onConfirm={() => setSavedPopup(null)}
        onCancel={() => setSavedPopup(null)}
      >
        {savedPopup?.grid ? (
          <View style={{ alignSelf: "stretch", marginTop: 14 }}>
            {savedPopup.bundles.length > 1 && (
              <Button
                title={`Download all (${savedPopup.bundles.length})`}
                icon={Download}
                variant="secondary"
                height={42}
                loading={printing === "all"}
                onPress={() => downloadBarcodes("all")}
                style={{ marginBottom: 10 }}
              />
            )}
            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: Math.max(200, screenHeight * 0.45) }} contentContainerStyle={styles.barcodeGrid}>
              {savedPopup.bundles.map((b) => (
                <View key={b.bundleNo} style={[styles.barcodeTile, { borderColor: t.border }]}>
                  <View style={styles.addedHead}>
                    <Txt size={11} muted weight="semibold">
                      Bundle {b.bundleNo}
                    </Txt>
                    {printing === b.bundleNo ? (
                      <ActivityIndicator size="small" color={t.primary} />
                    ) : (
                      <Pressable onPress={() => downloadBarcodes(b.bundleNo)} hitSlop={10} accessibilityLabel={`Download barcode ${b.barcode}`}>
                        <Download size={16} color={t.primary} />
                      </Pressable>
                    )}
                  </View>
                  <Barcode value={b.barcode} data={barcodeDataOf(b.bundleNo, b.lines)} showValue={false} style={{ marginTop: 4, padding: 4 }} />
                  <Txt mono size={10.5} weight="bold" align="center" numberOfLines={1} adjustsFontSizeToFit style={{ marginTop: 3 }}>
                    {b.barcode}
                  </Txt>
                </View>
              ))}
            </ScrollView>
          </View>
        ) : (
        <ScrollView showsVerticalScrollIndicator={false} style={{ alignSelf: "stretch", maxHeight: 320, marginTop: 14 }}>
          {savedPopup?.bundles.map((b) => (
            <View key={b.bundleNo} style={[styles.popupBundle, { borderColor: t.border }]}>
              <View style={styles.addedHead}>
                <Txt size={11} muted uppercase weight="semibold">
                  Barcode
                </Txt>
                <Txt size={12.5} muted weight="semibold">
                  Bundle {b.bundleNo}
                </Txt>
              </View>
              <BarcodeRow bundleNo={b.bundleNo} barcode={b.barcode} data={barcodeDataOf(b.bundleNo, b.lines)} downloading={printing === b.bundleNo} onDownload={() => downloadBarcodes(b.bundleNo)} compact />
              {b.lines.map((l, i) => (
                <View key={i} style={styles.popupLine}>
                  <Txt size={13} style={{ flex: 1 }} numberOfLines={2}>
                    {l.product || "—"}
                  </Txt>
                  <Txt size={13} weight="bold">
                    × {l.qty}
                  </Txt>
                </View>
              ))}
            </View>
          ))}
        </ScrollView>
        )}
      </ConfirmDialog>
    </Screen>
  );
}

function DraftEditor({
  draft,
  mode,
  productOptions,
  fabricOptions,
  unitOptions,
  copySources,
  onCopy,
  copiedFrom,
  onWeight,
  onLine,
  onAddLine,
  onRemoveLine,
  onSave,
  onDiscard,
  saving,
  errors,
}: {
  draft: DraftBundle;
  errors: DraftErrors | null;
  onDiscard?: () => void;
  mode: Mode;
  productOptions: SelectOption[];
  fabricOptions: SelectOption[];
  unitOptions: SelectOption[];
  copySources: DraftBundle[];
  onCopy: (source: DraftBundle) => void;
  /** The bundle whose items were copied into this one (its chip is highlighted). */
  copiedFrom: number | null;
  onWeight: (key: "netWeight" | "grossWeight", value: string) => void;
  onLine: (i: number, patch: Partial<Line>) => void;
  onAddLine: () => void;
  onRemoveLine: (i: number) => void;
  onSave: () => void;
  saving: boolean;
}) {
  const t = useTheme();
  return (
    <Card>
      <Txt size={15} weight="bold" style={{ marginBottom: 10 }}>
        Packing list — Bundle {draft.bundleNo}
      </Txt>
      {copySources.length > 0 && (
        <View style={{ marginBottom: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 }}>
            <Copy size={14} color={t.textMuted} />
            <Txt size={12.5} weight="semibold" muted>
              Same items as
            </Txt>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {copySources.map((b) => (
              <Chip key={b.bundleNo} label={`Bundle ${b.bundleNo}`} active={copiedFrom === b.bundleNo} onPress={() => onCopy(b)} />
            ))}
          </ScrollView>
        </View>
      )}
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <TextField label="Net wt (kg)" value={draft.netWeight} onChangeText={(v) => onWeight("netWeight", v)} keyboardType="decimal-pad" placeholder="0" error={errors?.netWeight} />
        </View>
        <View style={{ flex: 1 }}>
          <TextField label="Gross wt (kg)" value={draft.grossWeight} onChangeText={(v) => onWeight("grossWeight", v)} keyboardType="decimal-pad" placeholder="0" error={errors?.grossWeight} />
        </View>
      </View>

      {draft.lines.map((l, i) => (
        <View key={i} style={[styles.line, { borderColor: t.border, backgroundColor: t.surfaceAlt }]}>
          <View style={styles.rowBetween}>
            <Txt size={12.5} weight="semibold" muted>
              Item {i + 1}
            </Txt>
            {draft.lines.length > 1 && (
              <Pressable onPress={() => onRemoveLine(i)} hitSlop={10} accessibilityLabel={`Remove item ${i + 1}`}>
                <X size={16} color={t.textMuted} />
              </Pressable>
            )}
          </View>
          <SelectField label="Product" placeholder="Choose product" value={l.product} options={productOptions} onChange={(v) => onLine(i, { product: v })} emptyText="No products yet — add one under More → Products." error={errors?.lines[i]?.product} />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ width: 90 }}>
              <TextField label="Qty" value={l.qty} onChangeText={(v) => onLine(i, { qty: digits(v).slice(0, 6) })} keyboardType="number-pad" placeholder="1" error={errors?.lines[i]?.qty} />
            </View>
            <View style={{ flex: 1 }}>
              <SelectField label="Unit" placeholder="Choose unit" value={l.unit} options={unitOptions} onChange={(v) => onLine(i, { unit: v })} emptyText="No units yet — add one under More → Units." />
            </View>
          </View>
          <SelectField label="Fabric" placeholder="Choose fabric" value={l.fabric} options={fabricOptions} onChange={(v) => onLine(i, { fabric: v })} emptyText="No fabrics yet — add one under More → Fabrics." />
          <TextField
            label="Description"
            value={l.description}
            onChangeText={(v) => onLine(i, { description: v })}
            placeholder="Optional"
            maxLength={MAX_DESCRIPTION}
            error={errors?.lines[i]?.description}
          />
        </View>
      ))}

      <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
        <Button title="Add item" icon={Plus} variant="secondary" height={46} onPress={onAddLine} disabled={saving} style={{ flex: 1 }} />
        <Button title={mode === "repack" ? "Save bundle" : "Save packing list"} icon={Save} height={46} onPress={onSave} loading={saving} style={{ flex: 1.4 }} />
      </View>
      {onDiscard && (
        <Pressable onPress={onDiscard} hitSlop={8} style={{ alignSelf: "center", marginTop: 12 }} accessibilityRole="button">
          <Txt size={13} weight="semibold" muted>
            Discard this bundle
          </Txt>
        </Pressable>
      )}
    </Card>
  );
}

type PopupLine = { product: string; qty: string };

function BundleChip({ n, saved, barcode, active, onPress }: { n: number; saved: boolean; barcode: string; active: boolean; onPress: () => void }) {
  const t = useTheme();
  if (!saved) return <Chip label={barcode || `Bundle ${n}`} active={active} onPress={onPress} />;
  // Saved bundles can't be picked again, same as the web's "(saved)" options.
  return (
    <View style={[styles.savedChip, { borderColor: t.border, backgroundColor: t.tones.success.bg }]} accessibilityLabel={`Bundle ${n}, saved, barcode ${barcode}`}>
      <Check size={13} color={t.tones.success.fg} strokeWidth={2.6} />
      <Txt size={13} weight="semibold" color={t.tones.success.fg}>
        {barcode || `Bundle ${n}`}
      </Txt>
    </View>
  );
}

function AddedBundle({
  bundleNo,
  barcode,
  lines,
}: {
  bundleNo: number;
  /** The bundle's barcode ID once confirmed; "" before. */
  barcode: string;
  lines: { product: string; fabric: string; qty: string; description: string }[];
}) {
  const t = useTheme();
  return (
    <Card style={{ marginBottom: 10 }}>
      <View style={[styles.addedHead, { marginBottom: 6 }]}>
        <Txt size={13.5} weight="bold">
          Bundle {bundleNo}
        </Txt>
        {barcode ? <Badge label={barcode} tone="info" size="sm" /> : null}
      </View>
      {lines.length === 0 ? (
        <Txt size={12.5} muted>
          No items
        </Txt>
      ) : (
        lines.map((l, i) => (
          <View key={i} style={[styles.addedLine, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.border }]}>
            <View style={{ flex: 1 }}>
              <Txt size={13.5} weight="semibold">
                {[l.product, l.fabric].filter(Boolean).join(" · ") || "—"}
              </Txt>
              {l.description ? (
                <Txt size={12} muted>
                  {l.description}
                </Txt>
              ) : null}
            </View>
            <Txt size={13.5} weight="bold">
              × {l.qty || 1}
            </Txt>
          </View>
        ))
      )}
    </Card>
  );
}

/** One confirmed bundle's barcode with its download button beside it. */
function BarcodeRow({
  bundleNo,
  barcode,
  data,
  downloading,
  onDownload,
  compact = false,
}: {
  bundleNo: number;
  barcode: string;
  /** What the barcode holds. */
  data: string;
  downloading: boolean;
  onDownload: () => void;
  /** Inside the saved popup: no bundle heading (the popup shows it). */
  compact?: boolean;
}) {
  const t = useTheme();
  return (
    <View style={[styles.barcodeRow, { borderColor: t.border }, compact && { marginTop: 6 }]}>
      <View style={{ flex: 1 }}>
        {!compact && (
          <Txt size={12} muted weight="semibold" style={{ marginBottom: 4 }}>
            Bundle {bundleNo}
          </Txt>
        )}
        <Barcode value={barcode} data={data} />
      </View>
      {downloading ? (
        <ActivityIndicator color={t.primary} style={{ width: 40 }} />
      ) : (
        <IconButton icon={Download} onPress={onDownload} accessibilityLabel={`Download barcode ${barcode}`} />
      )}
    </View>
  );
}

function SuccessNote({ text }: { text: string }) {
  const t = useTheme();
  return (
    <View style={[styles.note, { backgroundColor: t.tones.success.bg }]}>
      <CheckCircle2 size={15} color={t.tones.success.fg} />
      <Txt size={12.5} color={t.tones.success.fg} style={{ flex: 1 }}>
        {text}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 30 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  line: { borderWidth: 1, borderRadius: radius.md, padding: 12, marginTop: 4, marginBottom: 10 },
  addedLine: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  addedHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  popupBundle: { borderWidth: 1, borderRadius: radius.md, padding: 12, marginBottom: 8 },
  popupLine: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 6 },
  savedChip: { flexDirection: "row", alignItems: "center", gap: 5, height: 34, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, marginRight: 8 },
  note: { flexDirection: "row", alignItems: "center", gap: 8, padding: 10, borderRadius: 10, marginBottom: 12 },
  barcodeGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 8 },
  barcodeTile: { width: "48.5%", borderWidth: 1, borderRadius: radius.md, padding: 6 },
  barcodeRow: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: radius.md, padding: 8, marginTop: 10 },
  footer: { paddingHorizontal: 20, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
});
