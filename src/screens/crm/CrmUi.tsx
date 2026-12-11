/**
 * The CRM's look: a soft aqua-to-lavender wash behind everything, a centred title between round
 * buttons, a pill search, square shortcut tiles with glowing gradient icons, a deep-teal banner for
 * the main action, and frosted white panels with a "View all" link.
 */
import React from "react";
import { Pressable, StyleSheet, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronRight, Plus, Search, SlidersHorizontal, X } from "lucide-react-native";
import { IconTile } from "@/components/primitives";
import { Txt } from "@/components/Txt";
import type { Tone } from "@/theme/palette";
import { fonts } from "@/theme/fonts";
import { useTheme } from "@/theme/ThemeProvider";

type IconType = React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;


/** Panel / card surface: frosted white in light mode, the normal surface in dark. */
export function useSurface() {
  const t = useTheme();
  return t.isDark
    ? { backgroundColor: t.surface, borderColor: t.border, borderWidth: StyleSheet.hairlineWidth }
    : { backgroundColor: "rgba(255,255,255,0.88)", borderColor: "rgba(255,255,255,0.9)", borderWidth: 1 };
}

/** The pastel wash behind a CRM screen (plain background in dark mode). */
export function SoftBackground() {
  const t = useTheme();
  if (t.isDark) return null;
  return (
    <LinearGradient
      pointerEvents="none"
      colors={["#DDF3F8", "#F3F8FB", "#EEEBFD"]}
      locations={[0, 0.45, 1]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={StyleSheet.absoluteFill}
    />
  );
}

/** Header button, styled like Home's IconButton: bordered rounded square. */
export function RoundButton({ icon: Icon, onPress, label, children }: { icon?: IconType; onPress?: () => void; label: string; children?: React.ReactNode }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.round, { borderColor: t.border, backgroundColor: t.surface }, pressed && { opacity: 0.7 }]}
    >
      {children ?? (Icon ? <Icon size={18} color={t.text} strokeWidth={2} /> : null)}
    </Pressable>
  );
}

/** Title centred between two round buttons (or empty slots, so the title stays centred). */
export function CenterHeader({ title, left, right }: { title: string; left?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={styles.header}>
      <View style={styles.side}>{left}</View>
      <Txt size={20} weight="bold" numberOfLines={1} style={{ flex: 1, textAlign: "center" }}>
        {title}
      </Txt>
      <View style={[styles.side, { alignItems: "flex-end" }]}>{right}</View>
    </View>
  );
}

/** Pill search. Typing mode with `onChangeText`; with only `onPress` it's a shortcut that opens a search elsewhere. */
export function SearchPill({
  value,
  onChangeText,
  placeholder = "Search",
  onPress,
  onFilter,
  filterActive,
}: {
  value?: string;
  onChangeText?: (v: string) => void;
  placeholder?: string;
  onPress?: () => void;
  onFilter?: () => void;
  filterActive?: boolean;
}) {
  const t = useTheme();
  const surface = useSurface();
  const body = (
    <>
      <Search size={19} color={t.textMuted} strokeWidth={1.8} />
      {onChangeText ? (
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={t.textSoft}
          style={[styles.searchInput, { color: t.text }]}
          autoCorrect={false}
        />
      ) : (
        <Txt size={14} muted style={{ flex: 1 }}>
          {placeholder}
        </Txt>
      )}
      {value ? (
        <Pressable onPress={() => onChangeText?.("")} hitSlop={10} accessibilityLabel="Clear search">
          <X size={17} color={t.textMuted} />
        </Pressable>
      ) : null}
      {onFilter && (
        <Pressable onPress={onFilter} hitSlop={10} accessibilityLabel="Filters">
          <SlidersHorizontal size={19} color={filterActive ? t.primary : t.textMuted} strokeWidth={1.8} />
          {filterActive && <View style={[styles.filterDot, { backgroundColor: t.primary }]} />}
        </Pressable>
      )}
    </>
  );
  return onChangeText ? (
    <View style={[styles.search, surface, styles.softShadow]}>{body}</View>
  ) : (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.search, surface, styles.softShadow, pressed && { opacity: 0.85 }]}>
      {body}
    </Pressable>
  );
}

/** Square shortcut: tinted icon tile (as on Home) over a label, with an optional count badge. */
export function ActionTile({ icon, tone, label, count, onPress }: { icon: IconType; tone: Tone; label: string; count?: number; onPress: () => void }) {
  const t = useTheme();
  const surface = useSurface();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.tile, surface, styles.softShadow, pressed && { opacity: 0.85 }]} accessibilityRole="button">
      <IconTile icon={icon} tone={tone} size={46} />
      <Txt size={13} weight="semibold" numberOfLines={1} style={{ marginTop: 12 }}>
        {label}
      </Txt>
      {count ? (
        <View style={[styles.count, { backgroundColor: t.tones[tone].fg, borderColor: t.isDark ? t.surface : "#FFFFFF" }]}>
          <Txt size={11} weight="bold" color="#FFFFFF">
            {count > 99 ? "99+" : count}
          </Txt>
        </View>
      ) : null}
    </Pressable>
  );
}

/** Deep-teal call-to-action: icon square, title and line, round + on the right. */
export function Banner({ icon: Icon, title, line, onPress, actionIcon: Action = Plus }: { icon: IconType; title: string; line: string; onPress: () => void; actionIcon?: IconType }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.bannerShadow, pressed && { opacity: 0.92 }]} accessibilityRole="button">
      <LinearGradient colors={["#174A5A", "#0E3341"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.banner}>
        <View style={styles.bannerIcon}>
          <Icon size={22} color="#FFFFFF" strokeWidth={1.8} />
        </View>
        <View style={{ flex: 1, marginLeft: 14 }}>
          <Txt size={16} weight="bold" color="#FFFFFF" numberOfLines={1}>
            {title}
          </Txt>
          <Txt size={12} color="rgba(255,255,255,0.75)" numberOfLines={1} style={{ marginTop: 2 }}>
            {line}
          </Txt>
        </View>
        <View style={styles.bannerAction}>
          <Action size={20} color="#FFFFFF" strokeWidth={1.8} />
        </View>
      </LinearGradient>
    </Pressable>
  );
}

/** Frosted white panel with a title and an optional "View all ›". */
export function Panel({ title, onViewAll, children, style }: { title?: string; onViewAll?: () => void; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const surface = useSurface();
  return (
    <View style={[styles.panel, surface, styles.softShadow, style]}>
      {title ? (
        <View style={styles.panelHead}>
          <Txt size={16} weight="bold">
            {title}
          </Txt>
          {onViewAll && (
            <Pressable onPress={onViewAll} hitSlop={8} style={styles.viewAll} accessibilityRole="button">
              <Txt size={13} weight="semibold" color={t.primary}>
                View all
              </Txt>
              <ChevronRight size={15} color={t.primary} />
            </Pressable>
          )}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Small tile for a panel's 2-column grid: tinted icon tile and a two-line label with a number. */
export function MiniTile({ icon, tone, value, label, onPress }: { icon: IconType; tone: Tone; value: number | string; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.mini, { backgroundColor: t.isDark ? t.surfaceAlt : "#F6F9FB" }, pressed && { opacity: 0.8 }]}
      accessibilityRole="button"
    >
      <IconTile icon={icon} tone={tone} size={38} />
      <View style={{ flex: 1, marginLeft: 10 }}>
        <Txt size={20} weight="bold" numberOfLines={1}>
          {value}
        </Txt>
        <Txt size={12} muted numberOfLines={1}>
          {label}
        </Txt>
      </View>
    </Pressable>
  );
}

export const crmCard = StyleSheet.create({
  /** List cards: bigger radius, no hard border, soft shadow — matches the panels. */
  card: {
    borderRadius: 22,
    shadowColor: "#4A6B8A",
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
});

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 6, paddingBottom: 14 },
  side: { width: 52 },
  round: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  softShadow: {
    shadowColor: "#4A6B8A",
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  search: { flexDirection: "row", alignItems: "center", gap: 12, height: 54, borderRadius: 27, paddingHorizontal: 18 },
  searchInput: { flex: 1, fontSize: 14, fontFamily: fonts.medium, paddingVertical: 0 },
  filterDot: { position: "absolute", top: -2, right: -3, width: 7, height: 7, borderRadius: 4 },
  tile: { flex: 1, alignItems: "center", borderRadius: 22, paddingTop: 18, paddingBottom: 14, paddingHorizontal: 6 },
  count: { position: "absolute", top: 10, right: 10, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  bannerShadow: { borderRadius: 24, shadowColor: "#0E3341", shadowOpacity: 0.3, shadowRadius: 16, shadowOffset: { width: 0, height: 10 }, elevation: 6 },
  banner: { flexDirection: "row", alignItems: "center", borderRadius: 24, padding: 16 },
  bannerIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.12)", alignItems: "center", justifyContent: "center" },
  bannerAction: { width: 46, height: 46, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.12)" },
  panel: { borderRadius: 26, padding: 18 },
  panelHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  viewAll: { flexDirection: "row", alignItems: "center", gap: 2 },
  mini: { width: "48.5%", flexDirection: "row", alignItems: "center", borderRadius: 16, padding: 12 },
});
