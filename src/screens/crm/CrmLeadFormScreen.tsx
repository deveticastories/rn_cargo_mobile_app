/** CRM → New lead / Edit lead: a salesman's visit, logged as an enquiry (the web console's CRM "New lead"). */
import React, { useEffect, useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { X } from "lucide-react-native";
import { showToast } from "@/components/AppToast";
import { Button } from "@/components/Button";
import { DatePickerField } from "@/components/DatePickerField";
import { Chip } from "@/components/primitives";
import { Notice, Screen } from "@/components/Screen";
import { SelectField } from "@/components/SelectSheet";
import { TextField } from "@/components/TextField";
import { Txt } from "@/components/Txt";
import { useCrmUser } from "@/features/crm/crm";
import type { RootScreenProps } from "@/navigation/types";
import { CATEGORIES, POSITIONS, PRIORITIES, SHIPMENTS, type LeadInput } from "@/services/crmService";
import { ensureMaster } from "@/store/ensure";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { saveLead, saveRevisit } from "@/store/slices/crmSlice";
import type { Tone } from "@/theme/palette";
import { useTheme } from "@/theme/ThemeProvider";
import { todayISO } from "@/utils/format";
import { CenterHeader, Panel, RoundButton, SoftBackground } from "./CrmUi";

const blank = (salesmanId: string): LeadInput => ({
  date: todayISO(),
  salesmanId,
  name: "",
  country: "",
  location: "",
  category: "Garments",
  contactPerson: "",
  phone: "",
  whatsapp: "",
  shipment: "AIR",
  position: "Fresh Call",
  priority: "Medium",
  revisitDate: "",
  revisitNote: "",
});

export function CrmLeadFormScreen({ navigation, route }: RootScreenProps<"CrmLeadForm">) {
  const t = useTheme();
  const id = route.params?.id;
  const dispatch = useAppDispatch();
  const me = useCrmUser();
  const existing = useAppSelector((s) => (id ? s.crm.leads.find((l) => l.id === id) : undefined));
  const saving = useAppSelector((s) => s.crm.saving);
  const isAdmin = me.crmRole === "Admin";

  const [form, setForm] = useState<LeadInput>(() => {
    if (!existing) return blank(isAdmin ? "" : me.id);
    const { id: _id, salesmanName: _n, revisitDone, revisitDoneOn: _d, ...rest } = existing;
    // A revisit already made isn't offered again (saving would reopen it); a new date can be set.
    return revisitDone ? { ...rest, revisitDate: "", revisitNote: "" } : rest;
  });
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof LeadInput>(k: K) => (v: LeadInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    dispatch(ensureMaster("team"));
    dispatch(ensureMaster("countries"));
  }, [dispatch]);

  // Countries from the countries API (saved by name), plus the lead's own if it's no longer in the list.
  const countriesState = useAppSelector((s) => s.masters.countries);
  const countries = useMemo(() => {
    const names = countriesState.items.map((c) => String(c.name ?? "").trim()).filter(Boolean);
    const list = [...new Set(names)].sort((a, b) => a.localeCompare(b)).map((n) => ({ value: n, label: n }));
    if (form.country && !list.some((o) => o.value === form.country)) list.unshift({ value: form.country, label: form.country });
    return list;
  }, [countriesState.items, form.country]);

  // Salesmen: the team's salesmen, plus whoever logged this lead if they're no longer one.
  const salesmen = useMemo(() => {
    const list = me.salesmen.map((p) => ({ value: p.id, label: p.name }));
    if (existing?.salesmanId && !list.some((o) => o.value === existing.salesmanId)) {
      list.unshift({ value: existing.salesmanId, label: existing.salesmanName || "Salesman" });
    }
    return list;
  }, [me.salesmen, existing]);

  const save = async () => {
    const digits = form.phone.replace(/[^\d]/g, "");
    if (!form.date || !form.name.trim() || !form.country.trim() || !form.location.trim()) {
      return setError("Date, lead name, country and location are required.");
    }
    if (digits.length < 7) return setError("Enter a phone number with country code.");
    if (isAdmin && !form.salesmanId && salesmen.length > 0) return setError("Choose the salesman.");
    setError(null);
    const input = { ...form, salesmanId: isAdmin ? form.salesmanId : me.id };
    const result = await dispatch(saveLead({ id, input }));
    if (saveLead.rejected.match(result)) return setError(result.payload ?? "Couldn't save the lead.");
    // A pending revisit removed on the form: clear it on the server too.
    if (id && existing?.revisitDate && !existing.revisitDone && !form.revisitDate) {
      await dispatch(saveRevisit({ id, change: { revisitDate: "", revisitNote: "" } }));
    }
    showToast(id ? "Lead updated" : "Lead saved", undefined, "success");
    navigation.goBack();
  };

  return (
    <Screen style={{ backgroundColor: t.isDark ? t.bg : "#EAF4F8" }}>
      <SoftBackground />
      <CenterHeader
        title={id ? "Edit lead" : "New lead"}
        left={<RoundButton icon={X} label="Close" onPress={() => navigation.goBack()} />}
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Txt size={13} muted style={{ marginBottom: 12 }}>
            {id ? "Update the position, priority or contact details." : "Record a customer visit as a new enquiry."}
          </Txt>

          <Step n={1} title="Customer details">
            <TextField label="Lead name *" placeholder="Company / contact" value={form.name} onChangeText={set("name")} />
            <SelectField
              label="Country *"
              placeholder="Choose the country"
              value={form.country}
              onChange={set("country")}
              options={countries}
              loading={countriesState.status === "loading" && countries.length === 0}
              emptyText="No countries found. Add them on the web console."
            />
            <TextField label="Location *" placeholder="City / area" value={form.location} onChangeText={set("location")} />
            <SelectField
              label="Business category"
              value={form.category}
              onChange={set("category")}
              options={CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
          </Step>

          <Step n={2} title="Contact details">
            <TextField label="Contact person" placeholder="Name" value={form.contactPerson} onChangeText={set("contactPerson")} />
            <TextField label="Phone *" placeholder="+971 50 000 0000" keyboardType="phone-pad" value={form.phone} onChangeText={set("phone")} />
            <TextField label="WhatsApp (optional)" placeholder="With country code" keyboardType="phone-pad" value={form.whatsapp} onChangeText={set("whatsapp")} />
          </Step>

          <Step n={3} title="Enquiry details">
            <ChipPicker label="Shipment category" options={SHIPMENTS} value={form.shipment} onChange={set("shipment")} />
            <ChipPicker label="Position" options={POSITIONS} value={form.position} onChange={set("position")} />
            <ChipPicker label="Follow-up priority" options={PRIORITIES} value={form.priority} onChange={set("priority")} />
          </Step>

          <Step n={4} title="Visit details">
            <DatePickerField label="Date *" value={form.date} onChange={set("date")} maxDate={todayISO()} />
            <View style={{ height: 14 }} />
            <DatePickerField label="Next revisit (optional)" placeholder="No revisit planned" value={form.revisitDate} onChange={set("revisitDate")} minDate={todayISO()} />
            {form.revisitDate ? (
              <View style={{ marginTop: 14 }}>
                <TextField label="Revisit note" placeholder="e.g. Bring the sea rate card" value={form.revisitNote} onChangeText={set("revisitNote")} />
                <Button title="Clear revisit" variant="ghost" height={40} onPress={() => setForm((f) => ({ ...f, revisitDate: "", revisitNote: "" }))} />
              </View>
            ) : null}
            {isAdmin && (
              <View style={{ marginTop: 14 }}>
                <SelectField
                  label="Salesman *"
                  placeholder="Choose the salesman"
                  value={form.salesmanId}
                  onChange={set("salesmanId")}
                  options={salesmen}
                  withAvatar
                  emptyText="No salesmen found. Assign the Salesman role to team members in the web console."
                />
              </View>
            )}
          </Step>

          {error && <Notice message={error} tone="danger" />}
          <Button title={id ? "Save changes" : "Save lead"} onPress={save} loading={saving} style={{ marginTop: 6 }} />
          <Button
            title={id ? "Cancel" : "Clear"}
            variant="ghost"
            onPress={() => (id ? navigation.goBack() : setForm(blank(isAdmin ? "" : me.id)))}
            style={{ marginTop: 6 }}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const STEP_TONE: Tone[] = ["info", "warning", "purple", "success"];

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  const t = useTheme();
  const c = t.tones[STEP_TONE[(n - 1) % STEP_TONE.length]];
  return (
    <Panel style={{ marginBottom: 14 }}>
      <View style={styles.stepHead}>
        <View style={[styles.stepNo, { backgroundColor: c.bg }]}>
          <Txt size={13} weight="bold" color={c.fg}>
            {n}
          </Txt>
        </View>
        <Txt size={16} weight="bold">
          {title}
        </Txt>
      </View>
      {children}
    </Panel>
  );
}

export function ChipPicker<T extends string>({ label, options, value, onChange }: { label: string; options: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Txt size={13} weight="semibold" style={{ marginBottom: 8 }}>
        {label}
      </Txt>
      <View style={styles.chips}>
        {options.map((o) => (
          <Chip key={o} label={o} active={o === value} onPress={() => onChange(o)} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, paddingBottom: 40 },
  stepHead: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 },
  stepNo: { width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", rowGap: 8 },
});
