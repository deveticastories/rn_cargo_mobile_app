/**
 * Bottom tabs for the CRM roles (see RootNavigator → MainTabs):
 *   Salesman     Home (my performance) · Leads · Revisits · Profile   (+ opens New lead)
 *   Tele Caller  Calls · Completed · Profile
 * Each is one fixed part of the CRM screen.
 */
import React from "react";
import type { TabScreenProps } from "@/navigation/types";
import { CrmView } from "./CrmScreen";

export function SalesHomeScreen(_: TabScreenProps<"Home">) {
  return <CrmView view="dash" title="My performance" />;
}

export function SalesLeadsScreen({ route }: TabScreenProps<"Leads">) {
  const { preset, at } = route.params ?? {};
  return <CrmView view="leads" title="My leads" preset={preset && at ? { filters: preset, at } : undefined} />;
}

export function SalesRevisitsScreen(_: TabScreenProps<"Revisits">) {
  return <CrmView view="rev" title="Revisits" />;
}

export function TeleCallsScreen(_: TabScreenProps<"Calls">) {
  return <CrmView view="fu" callsMode="open" title="My follow-ups" />;
}

export function TeleCompletedScreen(_: TabScreenProps<"Completed">) {
  return <CrmView view="fu" callsMode="done" title="Completed follow-ups" />;
}
