/** A bundle's PDF417 barcode (holding its details), with its ID printed underneath. */
import React, { useMemo } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { SvgXml } from "react-native-svg";
import { Txt } from "@/components/Txt";
import { bundleBarcodeSvg } from "@/utils/barcode";

export function Barcode({
  value,
  data,
  showValue = true,
  style,
}: {
  /** The bundle ID, printed under the barcode. */
  value: string;
  /** What the barcode holds (`bundleBarcodeText`); just the ID when absent. */
  data?: string;
  showValue?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { svg, width, height } = useMemo(() => bundleBarcodeSvg(data ?? "", value), [data, value]);
  return (
    // Black on white whatever the theme, so scanners can read it off the screen.
    <View style={[{ backgroundColor: "#fff", borderRadius: 6, padding: 8 }, style]} accessibilityLabel={`Barcode ${value}`}>
      <View style={{ width: "100%", aspectRatio: width / height }}>
        <SvgXml xml={svg} width="100%" height="100%" />
      </View>
      {showValue && (
        <Txt mono size={13} weight="bold" color="#000" align="center" style={{ marginTop: 4, letterSpacing: 1 }}>
          {value}
        </Txt>
      )}
    </View>
  );
}
