/** Skeleton placeholders shown while content loads, in place of a spinner. */
import React, { createContext, useContext, useEffect, useRef } from "react";
import {
  Animated,
  Easing,
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useTheme } from "@/theme/ThemeProvider";

// One shared pulse per skeleton group, so every block fades in step.
const Pulse = createContext<Animated.Value | null>(null);

function usePulse() {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, {
          toValue: 1,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(v, {
          toValue: 0,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return v;
}

/** Wraps a skeleton layout: runs the pulse and hides it from screen readers behind one label. */
export function SkeletonGroup({
  children,
  label = "Loading",
  style,
}: {
  children: React.ReactNode;
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const pulse = usePulse();
  return (
    <Pulse.Provider value={pulse}>
      <View
        style={style}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={label}
      >
        {children}
      </View>
    </Pulse.Provider>
  );
}

/** A single grey block. Width/height/radius default to a text line. */
export function Bone({
  w = "100%",
  h = 12,
  r = 6,
  style,
}: {
  w?: DimensionValue;
  h?: number;
  r?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  // Animates only inside a SkeletonGroup (one loop for all blocks); static on its own.
  const pulse = useContext(Pulse);
  const opacity = pulse
    ? pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] })
    : 0.7;
  return (
    <Animated.View
      style={[
        {
          width: w,
          height: h,
          borderRadius: r,
          backgroundColor: t.isDark ? "#1F2E36" : "#E3EAEE",
          opacity,
        },
        style,
      ]}
    />
  );
}

/** Card-shaped row: icon square, title and subtitle, trailing badge — the shape of most list rows. */
export function SkeletonRow({ card = true }: { card?: boolean }) {
  const t = useTheme();
  return (
    <View
      style={[
        styles.row,
        card && [
          styles.card,
          { backgroundColor: t.surface, borderColor: t.border },
        ],
      ]}
    >
      <Bone w={40} h={40} r={11} />
      <View style={{ flex: 1, marginHorizontal: 12, gap: 8 }}>
        <Bone w="62%" h={13} />
        <Bone w="40%" h={10} />
      </View>
      <Bone w={54} h={20} r={10} />
    </View>
  );
}

/** A list of skeleton rows — the default page loader. */
export function SkeletonList({
  rows = 6,
  label,
  card = true,
  style,
}: {
  rows?: number;
  label?: string;
  card?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <SkeletonGroup
      label={label}
      style={[{ paddingHorizontal: 16, paddingTop: 8 }, style]}
    >
      {Array.from({ length: rows }, (_, i) => (
        <SkeletonRow key={i} card={card} />
      ))}
    </SkeletonGroup>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 12 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
});
