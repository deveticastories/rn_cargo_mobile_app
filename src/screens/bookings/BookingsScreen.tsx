/** 03 · Bookings — Bookings / Collected pickups tabs; search, status filter chips, sender → receiver cards. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Search, SlidersHorizontal, X } from "lucide-react-native";
import { BookingCard } from "@/components/BookingViews";
import { PickupCard, type CollectedPickupRow } from "@/components/CollectedPickups";
import { Segmented } from "@/components/Segmented";
import { Txt } from "@/components/Txt";
import { Chip, IconButton } from "@/components/primitives";
import { EmptyView, LargeHeader, LoadingView, Notice, Screen } from "@/components/Screen";
import { SelectSheet } from "@/components/SelectSheet";
import { useRefresh } from "@/hooks/useBootstrapData";
import { useCustomerLookup } from "@/hooks/useCustomerLookup";
import { useTabScrollReset } from "@/hooks/useTabScrollReset";
import type { BookingFilter, TabScreenProps } from "@/navigation/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { bookingListTab, bookingStage, LIST_TAB_META, packedProgress, STAGE_META, selectBookingsSorted, selectPackingByBooking } from "@/store/selectors";
import { fetchBookings } from "@/store/slices/bookingsSlice";
import { fetchContainers } from "@/store/slices/containersSlice";
import { fetchMaster } from "@/store/slices/mastersSlice";
import { str } from "@/services/mappers";
import { fonts, radius } from "@/theme/fonts";
import { useTheme } from "@/theme/ThemeProvider";
import type { Booking } from "@/types";
import { parseDate } from "@/utils/format";

type SortKey = "newest" | "oldest" | "bundles";
const SORT_LABELS: Record<SortKey, string> = { newest: "Newest first", oldest: "Oldest first", bundles: "Most bundles" };
type BookingsView = "bookings" | "pickups";

export function BookingsScreen({ navigation, route }: TabScreenProps<"Bookings">) {
  const t = useTheme();
  const dispatch = useAppDispatch();
  const sorted = useAppSelector(selectBookingsSorted);
  const packing = useAppSelector(selectPackingByBooking);
  const { status, error } = useAppSelector((s) => s.bookings);
  const lookup = useCustomerLookup();
  const assigns = useAppSelector((s) => s.masters.pickupAssigns.items);
  const [view, setView] = useState<BookingsView>("bookings");

  const [filter, setFilter] = useState<BookingFilter>(route.params?.filter ?? "all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("newest");
  const [sortOpen, setSortOpen] = useState(false);

  // Dashboard shortcuts navigate here with a filter.
  useEffect(() => {
    if (route.params?.filter) setFilter(route.params.filter);
  }, [route.params?.filter]);

  const load = useCallback(
    () => Promise.all([dispatch(fetchBookings()), dispatch(fetchContainers()), dispatch(fetchMaster("customers")), dispatch(fetchMaster("pickupAssigns"))]),
    [dispatch]
  );
  const { refreshing, onRefresh } = useRefresh(load);
  const listRef = useRef<FlatList<Booking>>(null);
  useTabScrollReset(listRef);

  const tabOf = useMemo(() => new Map(sorted.map((b) => [b.id, bookingListTab(b, packing)])), [sorted, packing]);

  const data = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = filter === "all" ? sorted : sorted.filter((b) => tabOf.get(b.id) === filter);
    if (q) {
      list = list.filter((b) =>
        [b.code, b.sender.name, b.receiver.name, lookup.senderPlace(b), lookup.receiverPlace(b), b.pickupOption]
          .join(" ")
          .toLowerCase()
          .includes(q)
      );
    }
    // `sorted` is newest-created first; a stable sort by booking date keeps that order for same-day bookings.
    const time = (b: Booking) => parseDate(b.date)?.getTime() ?? 0;
    if (sort === "newest") return [...list].sort((a, b) => time(b) - time(a));
    if (sort === "oldest") return [...list].reverse().sort((a, b) => time(a) - time(b));
    return [...list].sort((a, b) => (b.actualBundle || b.bundleCount) - (a.actualBundle || a.bundleCount));
  }, [sorted, tabOf, filter, query, sort, lookup]);

  // Collected pickups, same rule as the web console: pickup assigns whose pickupStatus is exactly "Collected",
  // in server order, with the number of bookings whose pickup LR No matches.
  const pickupRows = useMemo<CollectedPickupRow[]>(() => {
    const booked = new Map<string, number>();
    for (const b of sorted) booked.set(b.pickupOption, (booked.get(b.pickupOption) ?? 0) + 1);
    return assigns.filter((a) => a.pickupStatus === "Collected").map((doc) => ({ doc, bookings: booked.get(str(doc.lrNo)) ?? 0 }));
  }, [assigns, sorted]);

  const count = (tab: BookingFilter) => [...tabOf.values()].filter((v) => v === tab).length;
  const chips: { key: BookingFilter; label: string; count: number }[] = [
    { key: "all", label: "All", count: sorted.length },
    { key: "packingList", label: "Packing list", count: count("packingList") },
    { key: "readyToStuff", label: "Ready to stuff", count: count("readyToStuff") },
    { key: "stuffing", label: "Stuffing", count: count("stuffing") },
    { key: "stuffed", label: "Stuffed", count: count("stuffed") },
  ];

  return (
    <Screen>
      <LargeHeader
        title="Bookings"
        right={view === "bookings" ? <IconButton icon={SlidersHorizontal} onPress={() => setSortOpen(true)} accessibilityLabel="Sort" /> : undefined}
      />

      <View style={styles.tabs}>
        <Segmented
          options={["bookings", "pickups"] as const}
          value={view}
          onChange={setView}
          labels={{ bookings: `Bookings · ${sorted.length}`, pickups: `Collected · ${pickupRows.length}` }}
        />
      </View>

      {view === "pickups" ? (
        <FlatList showsVerticalScrollIndicator={false}
          data={pickupRows}
          keyExtractor={(r) => r.doc._id}
          contentContainerStyle={styles.pickupList}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.primary} />}
          ListHeaderComponent={
            pickupRows.length ? (
              <Txt size={12.5} muted style={styles.pickupHint}>
                Collected pickups from the Pickup assign screen — book them from here.
              </Txt>
            ) : null
          }
          ListEmptyComponent={<EmptyView title="No collected pickups" message="Pickups marked Collected on the Pickup assign screen show up here." />}
          renderItem={({ item }) => <PickupCard row={item} onCreate={() => navigation.navigate("NewBooking", { pickupAssignId: item.doc._id })} />}
        />
      ) : (
        <>
          <View style={styles.searchWrap}>
            <View style={[styles.search, { backgroundColor: t.surface, borderColor: t.border }]}>
              <Search size={17} color={t.textMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search code, sender, receiver…"
                placeholderTextColor={t.textSoft}
                style={[styles.searchInput, { color: t.text }]}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
              />
              {query ? (
                <Pressable onPress={() => setQuery("")} hitSlop={10} accessibilityLabel="Clear search">
                  <X size={16} color={t.textMuted} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {chips.map((c) => (
                <Chip key={c.key} label={c.label} count={c.count} active={filter === c.key} onPress={() => setFilter(c.key)} />
              ))}
            </ScrollView>
          </View>

          {status === "loading" && sorted.length === 0 ? (
            <LoadingView label="Loading bookings…" />
          ) : (
            <FlatList showsVerticalScrollIndicator={false}
              ref={listRef}
              data={data}
              keyExtractor={(b) => b.id}
              contentContainerStyle={styles.list}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.primary} />}
              ListHeaderComponent={error ? <Notice message={error} onRetry={() => dispatch(fetchBookings())} /> : null}
              ListEmptyComponent={
                <EmptyView
                  title={query ? "No matching bookings" : "No bookings here"}
                  message={query ? "Try a different code or name." : "Tap + to create a booking."}
                />
              }
              renderItem={({ item }) => (
                <BookingCard
                  booking={item}
                  senderPlace={lookup.senderParts(item)}
                  receiverPlaceText={lookup.receiverParts(item)}
                  packed={tabOf.get(item.id) === "packingList" ? packedProgress(item, packing) : undefined}
                  // Packing list cards show the pack status (Repacking required / Package ready); the others show their tab.
                  status={tabOf.get(item.id) === "packingList" ? STAGE_META[bookingStage(item)] : LIST_TAB_META[tabOf.get(item.id) ?? bookingListTab(item, packing)]}
                  onPress={() => navigation.navigate("BookingDetail", { id: item.id })}
                />
              )}
            />
          )}
        </>
      )}

      <SelectSheet
        visible={sortOpen}
        title="Sort bookings"
        value={sort}
        options={(Object.keys(SORT_LABELS) as SortKey[]).map((k) => ({ value: k, label: SORT_LABELS[k] }))}
        onClose={() => setSortOpen(false)}
        onSelect={(v) => {
          setSort(v as SortKey);
          setSortOpen(false);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: { paddingHorizontal: 20, paddingBottom: 14 },
  pickupList: { paddingHorizontal: 20, paddingBottom: 30, flexGrow: 1 },
  pickupHint: { marginBottom: 12 },
  searchWrap: { paddingHorizontal: 20 },
  search: { flexDirection: "row", alignItems: "center", gap: 10, height: 48, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: 14 },
  searchInput: { flex: 1, fontSize: 15, fontFamily: fonts.medium, paddingVertical: 0 },
  chips: { paddingHorizontal: 20, paddingVertical: 14 },
  list: { paddingHorizontal: 20, paddingBottom: 30, flexGrow: 1 },
});
