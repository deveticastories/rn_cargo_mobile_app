/**
 * Navigation tree (React Navigation 7):
 *
 *   Root stack
 *   ├─ Login                         (signed out)
 *   ├─ Main  → bottom tabs           (signed in)
 *   │   ├─ Home
 *   │   ├─ Bookings
 *   │   ├─ Invoices        (web console's Invoicing: generate invoice)
 *   │   ├─ DeliveryNotes   (web console's Invoicing: generate delivery note)
 *   │   ├─ Stuffing
 *   │   └─ More → stack: MoreHome · Finance · Expenses · BookingReports · Receipts · MasterList · StuffedContainers · StuffedContainer · Crm
 *   ├─ BookingDetail
 *   ├─ BundleDetail
 *   ├─ Containers   (from More → Masters)
 *   ├─ Repacking · ReadyToShip   (packing lists, from Booking detail)
 *   ├─ NewBooking   (modal)
 *   └─ MasterForm   (modal)
 *
 * Which branch renders is driven by `auth.status` in Redux, so signing in,
 * signing out and session expiry all switch screens automatically.
 */
import React, { useEffect, useMemo } from "react";
import { View } from "react-native";
import { DarkTheme, DefaultTheme, NavigationContainer, type Theme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { StatusBar } from "expo-status-bar";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { selectFinanceMode, selectCrmMode, selectPickupMode, sessionExpired } from "@/store/slices/authSlice";
import { useTheme } from "@/theme/ThemeProvider";
import { msUntilExpiry } from "@/utils/jwt";
import { useBootstrapData } from "@/hooks/useBootstrapData";
import { LoginScreen } from "@/screens/auth/LoginScreen";
import { DashboardScreen } from "@/screens/dashboard/DashboardScreen";
import { BookingsScreen } from "@/screens/bookings/BookingsScreen";
import { BookingDetailScreen } from "@/screens/bookings/BookingDetailScreen";
import { BundleDetailScreen } from "@/screens/stuffing/BundleDetailScreen";
import { CrmLeadFormScreen } from "@/screens/crm/CrmLeadFormScreen";
import { CrmScreen } from "@/screens/crm/CrmScreen";
import { SalesHomeScreen, SalesLeadsScreen, SalesRevisitsScreen, TeleCallsScreen, TeleCompletedScreen } from "@/screens/crm/CrmTabScreens";
import { NewBookingScreen } from "@/screens/bookings/NewBookingScreen";
import { ContainersScreen } from "@/screens/containers/ContainersScreen";
import { StuffingScreen } from "@/screens/stuffing/StuffingScreen";
import { DeliveryNotesScreen } from "@/screens/invoicing/DeliveryNotesScreen";
import { InvoicesScreen } from "@/screens/invoicing/InvoicesScreen";
import { ReadyToShipScreen, RepackingScreen } from "@/screens/packing/BundleWorkspaceScreen";
import { FinanceScreen } from "@/screens/finance/FinanceScreen";
import { ExpenseListScreen, ExpensesScreen } from "@/screens/finance/ExpensesScreen";
import { ProfileScreen } from "@/screens/more/ProfileScreen";
import { WalletScreen } from "@/screens/more/WalletScreen";
import { ReceiptEntryScreen } from "@/screens/finance/ReceiptEntryScreen";
import { ReceiptsScreen } from "@/screens/finance/ReceiptsScreen";
import { MoreScreen } from "@/screens/more/MoreScreen";
import { BookingReportsScreen } from "@/screens/reports/BookingReportsScreen";
import { MasterListScreen, PickupTabScreen, PreBookingsTabScreen } from "@/screens/masters/MasterListScreen";
import { MasterFormScreen } from "@/screens/masters/MasterFormScreen";
import { StuffedContainerScreen } from "@/screens/stuffedContainers/StuffedContainerScreen";
import { StuffedContainersScreen } from "@/screens/stuffedContainers/StuffedContainersScreen";
import { TabBar } from "./TabBar";
import type { MainTabParamList, MoreStackParamList, RootStackParamList } from "./types";

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tabs = createBottomTabNavigator<MainTabParamList>();
const MoreStack = createNativeStackNavigator<MoreStackParamList>();

function MoreNavigator() {
  const t = useTheme();
  return (
    <MoreStack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
      <MoreStack.Screen name="MoreHome" component={MoreScreen} />
      <MoreStack.Screen name="Finance" component={FinanceScreen} />
      <MoreStack.Screen name="Expenses" component={ExpensesScreen} />
      <MoreStack.Screen name="BookingReports" component={BookingReportsScreen} />
      <MoreStack.Screen name="Receipts" component={ReceiptsScreen} />
      <MoreStack.Screen name="MasterList" component={MasterListScreen} />
      <MoreStack.Screen name="StuffedContainers" component={StuffedContainersScreen} />
      <MoreStack.Screen name="StuffedContainer" component={StuffedContainerScreen} />
      <MoreStack.Screen name="Crm" component={CrmScreen} />
    </MoreStack.Navigator>
  );
}

/** Signs the user out the moment their JWT expires, even if the app is just sitting open. */
function useSessionTimer() {
  const dispatch = useAppDispatch();
  const token = useAppSelector((s) => s.auth.token);
  useEffect(() => {
    if (!token) return;
    const ms = msUntilExpiry(token);
    if (!Number.isFinite(ms)) return;
    // setTimeout overflows above ~24.8 days; cargo-backend tokens last a day anyway.
    const timer = setTimeout(() => dispatch(sessionExpired()), Math.min(ms, 2_000_000_000));
    return () => clearTimeout(timer);
  }, [token, dispatch]);
}

function MainTabs() {
  useBootstrapData();
  useSessionTimer();
  // Finance mode (More → Finance mode) swaps Bookings / Stuffing for Invoices / Delivery notes.
  const financeMode = useAppSelector(selectFinanceMode);
  // The Pickup role gets Pickup / Pre-book / Profile instead of Bookings / Stuffing / More.
  const pickupMode = useAppSelector(selectPickupMode);
  // CRM roles: the CRM is their whole app. Salesmen log visits and revisits; tele callers make follow-up calls.
  const crmMode = useAppSelector(selectCrmMode);
  if (crmMode === "sales") {
    return (
      <Tabs.Navigator backBehavior="history" tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
        <Tabs.Screen name="Home" component={SalesHomeScreen} />
        <Tabs.Screen name="Leads" component={SalesLeadsScreen} />
        <Tabs.Screen name="Revisits" component={SalesRevisitsScreen} />
        <Tabs.Screen name="Profile" component={ProfileScreen} />
      </Tabs.Navigator>
    );
  }
  if (crmMode === "tele") {
    return (
      <Tabs.Navigator backBehavior="history" tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
        <Tabs.Screen name="Calls" component={TeleCallsScreen} />
        <Tabs.Screen name="Completed" component={TeleCompletedScreen} />
        <Tabs.Screen name="Profile" component={ProfileScreen} />
      </Tabs.Navigator>
    );
  }
  if (pickupMode) {
    return (
      <Tabs.Navigator tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
        <Tabs.Screen name="Home" component={DashboardScreen} />
        <Tabs.Screen name="Pickup" component={PickupTabScreen} />
        <Tabs.Screen name="PreBookings" component={PreBookingsTabScreen} />
        <Tabs.Screen name="Profile" component={ProfileScreen} />
      </Tabs.Navigator>
    );
  }
  return (
    <Tabs.Navigator tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="Home" component={DashboardScreen} />
      {financeMode ? (
        <>
          <Tabs.Screen name="Invoices" component={InvoicesScreen} />
          <Tabs.Screen name="DeliveryNotes" component={DeliveryNotesScreen} />
        </>
      ) : (
        <>
          <Tabs.Screen name="Bookings" component={BookingsScreen} />
          <Tabs.Screen name="Stuffing" component={StuffingScreen} />
        </>
      )}
      {/* Leaving the tab resets its stack, so tapping More again lands on the More screen. */}
      <Tabs.Screen name="More" component={MoreNavigator} options={{ popToTopOnBlur: true }} />
    </Tabs.Navigator>
  );
}

export function RootNavigator() {
  const t = useTheme();
  const status = useAppSelector((s) => s.auth.status);

  const navTheme: Theme = useMemo(() => {
    const base = t.isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: t.primary,
        background: t.bg,
        card: t.surface,
        text: t.text,
        border: t.border,
        notification: t.tones.danger.fg,
      },
    };
  }, [t]);

  // The animated splash (App.tsx) covers the app while the saved session is read.
  if (status === "restoring") return <View style={{ flex: 1, backgroundColor: t.bg }} />;

  return (
    <NavigationContainer theme={navTheme}>
      <StatusBar style={t.isDark ? "light" : "dark"} />
      <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
        {status === "authenticated" ? (
          <>
            <Stack.Screen name="Main" component={MainTabs} />
            <Stack.Screen name="BookingDetail" component={BookingDetailScreen} />
            <Stack.Screen name="BundleDetail" component={BundleDetailScreen} />
            <Stack.Screen name="Containers" component={ContainersScreen} />
            <Stack.Screen name="Repacking" component={RepackingScreen} />
            <Stack.Screen name="ReadyToShip" component={ReadyToShipScreen} />
            <Stack.Screen
              name="NewBooking"
              component={NewBookingScreen}
              options={{ presentation: "fullScreenModal", animation: "slide_from_bottom", gestureEnabled: false }}
            />
            <Stack.Screen name="MasterForm" component={MasterFormScreen} options={{ presentation: "modal" }} />
            <Stack.Screen name="ReceiptEntry" component={ReceiptEntryScreen} options={{ presentation: "modal" }} />
            <Stack.Screen name="ExpenseList" component={ExpenseListScreen} />
            <Stack.Screen name="Wallet" component={WalletScreen} />
            <Stack.Screen name="CrmLeadForm" component={CrmLeadFormScreen} options={{ presentation: "modal" }} />
          </>
        ) : (
          <Stack.Screen name="Login" component={LoginScreen} options={{ animationTypeForReplace: "pop" }} />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
