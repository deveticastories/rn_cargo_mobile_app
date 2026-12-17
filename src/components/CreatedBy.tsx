/** "👤 Ravi  [Salesman]": who created an entry (expense, fund), with a coloured role badge. */
import React, { useCallback } from "react";
import { StyleSheet, View } from "react-native";
import { UserRound } from "lucide-react-native";
import { Txt } from "@/components/Txt";
import { useCrmUser } from "@/features/crm/crm";
import { roleName } from "@/services/authService";
import { refId, str } from "@/services/mappers";
import { useAppSelector } from "@/store/hooks";
import { useTheme } from "@/theme/ThemeProvider";

/** Creator fields an entry may carry (see `creatorFrom` in financeService). */
export interface Creator {
  createdById?: string;
  createdByName?: string;
  createdByRole?: string;
  createdByEmail?: string;
}

/** Role badge colours, separate from the status tones. */
const ROLE_COLORS: { test: RegExp; fg: string; fgDark: string; bg: string; bgDark: string }[] = [
  { test: /super[\s_-]*admin/i, fg: "#BE185D", fgDark: "#F9A8D4", bg: "#FCE7F3", bgDark: "#3B1027" }, // pink
  { test: /admin/i, fg: "#4338CA", fgDark: "#A5B4FC", bg: "#E0E7FF", bgDark: "#1E1B4B" }, // indigo
  { test: /sales/i, fg: "#0F766E", fgDark: "#5EEAD4", bg: "#CCFBF1", bgDark: "#042F2E" }, // teal
  { test: /pickup/i, fg: "#C2410C", fgDark: "#FDBA74", bg: "#FFEDD5", bgDark: "#3A1A06" }, // orange
  { test: /tele/i, fg: "#7E22CE", fgDark: "#D8B4FE", bg: "#F3E8FF", bgDark: "#2E1047" }, // violet
];
const OTHER_ROLE = { fg: "#475569", fgDark: "#CBD5E1", bg: "#E2E8F0", bgDark: "#1E293B" }; // slate

export function RoleBadge({ role }: { role: string }) {
  const t = useTheme();
  const c = ROLE_COLORS.find((r) => r.test.test(role)) ?? OTHER_ROLE;
  return (
    <View style={[styles.role, { backgroundColor: t.isDark ? c.bgDark : c.bg }]}>
      <Txt size={10.5} weight="semibold" color={t.isDark ? c.fgDark : c.fg} numberOfLines={1}>
        {role}
      </Txt>
    </View>
  );
}

export function CreatedBy({ name, role }: { name: string; role?: string }) {
  const t = useTheme();
  return (
    <View style={styles.by}>
      <UserRound size={13} color={t.primary} />
      <Txt size={12} weight="bold" color={t.primary} numberOfLines={1} style={{ flexShrink: 1 }}>
        {name}
      </Txt>
      {!!role && <RoleBadge role={role} />}
    </View>
  );
}

/**
 * Resolves an entry's creator to a name and role: what the API sent, else the Team record matched by
 * id (employee or its login user), login email, then name; for the signed-in user's own entries, their login.
 */
export function useCreatorOf() {
  const team = useAppSelector((s) => s.masters.team.items);
  const myRole = useAppSelector((s) => s.auth.user?.role);
  const me = useCrmUser();
  return useCallback(
    (x: Creator): { name: string; role?: string } | undefined => {
      const { createdById: id, createdByEmail: email, createdByName: name } = x;
      const lc = (v: unknown) => str(v).trim().toLowerCase();
      const e =
        (id && team.find((m) => str(m._id) === id || (m.user ? refId(m.user) : "") === id || (m.userId ? refId(m.userId) : "") === id)) ||
        (email && team.find((m) => lc(m.email) === lc(email))) ||
        (name && team.find((m) => lc(m.name) === lc(name))) ||
        undefined;
      const self = !!id && me.isMe(id);
      const outName = name || (e ? str(e.name) : "") || (self ? me.name : "");
      const outRole = x.createdByRole || (e ? roleName(e.role) : "") || (self ? roleName(myRole) : "");
      return outName ? { name: outName, role: outRole || undefined } : undefined;
    },
    [team, myRole, me]
  );
}

const styles = StyleSheet.create({
  by: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
  role: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
});
