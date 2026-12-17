/** Wallet (Profile → Wallet): funds credited and what was used — paid pickups for the Pickup role, daily expenses for a Salesman. */
import React, { useCallback, useEffect, useState } from "react";
import { financeService, type PickupPayment } from "@/services/financeService";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { ChevronLeft } from "lucide-react-native";
import { PickupWallet, PickupWalletSkeleton } from "@/components/PickupWallet";
import { IconButton } from "@/components/primitives";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { useRefresh } from "@/hooks/useBootstrapData";
import type { RootScreenProps } from "@/navigation/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { selectCrmMode } from "@/store/slices/authSlice";
import { fetchFinance } from "@/store/slices/financeSlice";
import { fetchMaster } from "@/store/slices/mastersSlice";
import { useTheme } from "@/theme/ThemeProvider";

export function WalletScreen({ navigation }: RootScreenProps<"Wallet">) {
  const t = useTheme();
  const dispatch = useAppDispatch();
  const sales = useAppSelector(selectCrmMode) === "sales";
  // Payments from `GET /petty-cash/pickup-payments`, or `/petty-cash/salesman-payments` for a Salesman
  // (null until loaded, or when it fails).
  const [payments, setPayments] = useState<{ total: number | null; entries: PickupPayment[] } | null>(null);
  const loadPayments = useCallback(
    () =>
      (sales ? financeService.getSalesmanPayments() : financeService.getPickupPayments())
        .then(setPayments)
        .catch(() => setPayments(null)),
    [sales, setPayments]
  );
  // Funds and payments, re-read on open and on pull to refresh.
  const load = useCallback(
    () =>
      sales
        ? Promise.all([dispatch(fetchFinance()), loadPayments()])
        : Promise.all([dispatch(fetchFinance()), dispatch(fetchMaster("pickupAssigns")), loadPayments()]),
    [sales, dispatch, loadPayments]
  );
  const { refreshing, onRefresh } = useRefresh(load);

  // Skeleton until the first fresh read finishes, so the store's previous values never show.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setLoaded(false);
    setPayments(null);
    load().finally(() => setLoaded(true));
  }, [load]);

  return (
    <Screen>
      <View style={styles.header}>
        <IconButton icon={ChevronLeft} onPress={() => navigation.goBack()} accessibilityLabel="Back" />
        <Txt size={24} weight="bold" style={{ flex: 1, marginLeft: 12 }}>
          Wallet
        </Txt>
      </View>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.primary} />}
      >
        {loaded ? <PickupWallet payments={payments} sales={sales} /> : <PickupWalletSkeleton />}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },
});
