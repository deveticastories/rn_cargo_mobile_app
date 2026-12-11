import type { NavigatorScreenParams } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import type { CompositeScreenProps } from "@react-navigation/native";
import type { MasterKey } from "@/features/masters/config";
import type { BookingListTab } from "@/store/selectors";

export type BookingFilter = "all" | BookingListTab;

/** Filters another CRM tab opens the Leads tab with (e.g. Home's "Won" tile). */
export type LeadPreset = { q?: string; pos?: string; hot?: boolean; from?: string; to?: string };

export type MoreStackParamList = {
  MoreHome: undefined;
  Finance: { tab?: "invoices" | "receipts" | "funds" } | undefined;
  /** Daily expenses (More → Masters). */
  Expenses: undefined;
  /** Bookings in a month / date range, grouped container-, customer- or country-wise. */
  BookingReports: undefined;
  /** Web console's Receipt entry list. */
  Receipts: undefined;
  MasterList: { masterKey: MasterKey };
  /** Web console's Stuffing → "Stuffed list": every stuffed container. */
  StuffedContainers: undefined;
  /** One stuffed container's bookings, their charges and bundles. */
  StuffedContainer: { stuffingId: string };
  /** CRM: leads, inactive customers and follow-up calls (the web console's /admin/crm). */
  Crm: undefined;
};

export type MainTabParamList = {
  Home: undefined;
  Bookings: { filter?: BookingFilter } | undefined;
  Invoices: undefined;
  DeliveryNotes: undefined;
  Stuffing: undefined;
  /** Pickup role: the Pickup assign list, Pre-booking list and Profile tabs. */
  Pickup: undefined;
  PreBookings: undefined;
  Profile: undefined;
  /** Salesman login: My leads (Home is their CRM dashboard) and Revisits. `at` re-applies `preset` each time. */
  Leads: { preset?: LeadPreset; at?: number } | undefined;
  Revisits: undefined;
  /** Tele Caller login: calls still to make, and completed calls. */
  Calls: undefined;
  Completed: undefined;
  More: NavigatorScreenParams<MoreStackParamList> | undefined;
};

export type RootStackParamList = {
  Login: undefined;
  Main: NavigatorScreenParams<MainTabParamList> | undefined;
  BookingDetail: { id: string };
  /**
   * A scanned bundle label (Stuffing → scan): "BK1023_01" is booking BK1023, bundle 1.
   * `mark` is its bundle mark when it has one; `raw` is what the label holds, shown if the booking isn't loaded.
   */
  BundleDetail: { bookingCode: string; bundleNo: number | null; mark?: { from: number; to: number } | null; raw?: string };
  Containers: undefined;
  /** Web console's Repacking page: build the bundles of a "Repacking Required" booking. */
  Repacking: { bookingId?: string } | undefined;
  /** Web console's Ready to ship page: save the packing list of each bundle. */
  ReadyToShip: { bookingId?: string } | undefined;
  /** `pickupAssignId`: booking a collected pickup (Bookings → Collected pickups → Create booking). */
  NewBooking: { pickupAssignId?: string } | undefined;
  /** Finance mode's + action: record a payment received against an invoice. */
  ReceiptEntry: undefined;
  MasterForm: { masterKey: MasterKey; id?: string };
  /** Pickup role's + action: the Expenses screen (list and "+ Add"). */
  ExpenseList: undefined;
  /** Pickup role's Profile → Wallet: funds credited, used and the used history. */
  Wallet: undefined;
  /** CRM → New lead (no id) or Edit lead. */
  CrmLeadForm: { id?: string } | undefined;
};

export type RootScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, T>;

export type TabScreenProps<T extends keyof MainTabParamList> = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, T>,
  NativeStackScreenProps<RootStackParamList>
>;

export type MoreScreenProps<T extends keyof MoreStackParamList> = CompositeScreenProps<
  NativeStackScreenProps<MoreStackParamList, T>,
  CompositeScreenProps<BottomTabScreenProps<MainTabParamList>, NativeStackScreenProps<RootStackParamList>>
>;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace ReactNavigation {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface RootParamList extends RootStackParamList {}
  }
}
