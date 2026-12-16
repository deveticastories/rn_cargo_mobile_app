/** CRM → New lead / Edit lead: a salesman's visit, logged as an enquiry (the web console's CRM "New lead"). */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowRight, X } from "lucide-react-native";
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
import { useTheme } from "@/theme/ThemeProvider";
import { fullDate, todayISO } from "@/utils/format";
import { CenterHeader, Panel, RoundButton, SoftBackground } from "./CrmUi";

const blank = (salesmanId: string): LeadInput => ({
  date: todayISO(),
  salesmanId,
  name: "",
  country: "",
  countryId: "",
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
  const insets = useSafeAreaInsets();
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
  // Step by step, like New booking: Customer → Contact → Enquiry → Visit & review.
  const [step, setStep] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const goTo = (n: number) => {
    setError(null);
    setStep(n);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };
  const set = <K extends keyof LeadInput>(k: K) => (v: LeadInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    dispatch(ensureMaster("team"));
    dispatch(ensureMaster("countries"));
  }, [dispatch]);

  // Countries from the countries API: picked by name, saved by `_id`.
  const countriesState = useAppSelector((s) => s.masters.countries);
  const countries = useMemo(
    () =>
      countriesState.items
        .map((c) => ({ value: String(c._id), label: String(c.name ?? "").trim() }))
        .filter((o) => o.label)
        .sort((a, b) => a.label.localeCompare(b.label)),
    [countriesState.items]
  );
  // A lead saved with a country name (older ones): find that country's id once the list is in.
  useEffect(() => {
    if (form.countryId || !form.country) return;
    const match = countries.find((o) => o.label.toLowerCase() === form.country.trim().toLowerCase());
    if (match) setForm((f) => ({ ...f, countryId: match.value }));
  }, [countries, form.countryId, form.country]);
  const pickCountry = (id: string) => setForm((f) => ({ ...f, countryId: id, country: countries.find((o) => o.value === id)?.label ?? "" }));

  // Salesmen: the team's salesmen, plus whoever logged this lead if they're no longer one.
  const salesmen = useMemo(() => {
    const list = me.salesmen.map((p) => ({ value: p.id, label: p.name }));
    if (existing?.salesmanId && !list.some((o) => o.value === existing.salesmanId)) {
      list.unshift({ value: existing.salesmanId, label: existing.salesmanName || "Salesman" });
    }
    return list;
  }, [me.salesmen, existing]);

  /** What's missing on a step, or null when it can move on. */
  const validate = (n: number): string | null => {
    if (n === 0 && (!form.name.trim() || !(form.countryId || form.country.trim()) || !form.location.trim())) return "Lead name, country and location are required.";
    if (n === 1 && form.phone.replace(/[^\d]/g, "").length < 7) return "Enter a phone number with country code.";
    if (n === 3 && !form.date) return "Choose the visit date.";
    if (n === 3 && isAdmin && !form.salesmanId && salesmen.length > 0) return "Choose the salesman.";
    return null;
  };

  const next = () => {
    const problem = validate(step);
    setError(problem);
    if (problem) return;
    if (step < STEP_TITLES.length - 1) return goTo(step + 1);
    void save();
  };

  const save = async () => {
    // Every step is checked again before saving: an edit can jump straight to the last one.
    for (let n = 0; n < STEP_TITLES.length; n++) {
      const problem = validate(n);
      if (problem) {
        goTo(n);
        return setError(problem);
      }
    }
    setError(null);
    const input = { ...form, salesmanId: isAdmin ? form.salesmanId : me.id, ...(id ? {} : { position: "Fresh Call" as const }) };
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
      {/* Step indicator, as on New booking: a bar per step; tap one to go back (any, when editing). */}
      <View style={{ paddingHorizontal: 20 }}>
        <View style={styles.steps}>
          {STEP_TITLES.map((title, i) => (
            <Pressable
              key={title}
              style={[styles.stepBar, { backgroundColor: i <= step ? t.primary : t.border }]}
              onPress={() => (i < step || id) && goTo(i)}
              hitSlop={8}
              accessibilityLabel={`Step ${i + 1}: ${title}`}
            />
          ))}
        </View>
        <View style={styles.stepLabel}>
          <Txt size={12.5} muted>
            Step {step + 1} of {STEP_TITLES.length}
          </Txt>
          <Txt size={12.5} weight="bold">
            {STEP_TITLES[step]}
          </Txt>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView ref={scrollRef} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {error && <Notice message={error} tone="danger" />}

          <Panel style={{ marginBottom: 14 }}>
            {step === 0 && (
              <>
                <TextField label="Lead name *" placeholder="Company / contact" value={form.name} onChangeText={set("name")} />
                <SelectField
                  label="Country *"
                  placeholder="Choose the country"
                  value={form.countryId}
                  onChange={pickCountry}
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
              </>
            )}

            {step === 1 && (
              <>
                <TextField label="Contact person" placeholder="Name" value={form.contactPerson} onChangeText={set("contactPerson")} />
                <TextField label="Phone *" placeholder="+971 50 000 0000" keyboardType="phone-pad" value={form.phone} onChangeText={set("phone")} />
                <TextField label="WhatsApp (optional)" placeholder="With country code" keyboardType="phone-pad" value={form.whatsapp} onChangeText={set("whatsapp")} />
              </>
            )}

            {step === 2 && (
              <>
                <ChipPicker label="Shipment category" options={SHIPMENTS} value={form.shipment} onChange={set("shipment")} />
                {/* A new lead always starts as a Fresh Call; the position is changed when editing it. */}
                {id ? <ChipPicker label="Position" options={POSITIONS} value={form.position} onChange={set("position")} /> : null}
                <ChipPicker label="Follow-up priority" options={PRIORITIES} value={form.priority} onChange={set("priority")} />
              </>
            )}

            {step === 3 && (
              <>
                <DatePickerField label="Visit date *" value={form.date} onChange={set("date")} maxDate={todayISO()} />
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
              </>
            )}
          </Panel>

          {/* Last step: a review of everything, as New booking does before creating. */}
          {step === 3 && (
            <Panel title="Review">
              <ReviewRow label="Lead" value={form.name.trim()} />
              <ReviewRow label="Place" value={[form.location.trim(), form.country].filter(Boolean).join(", ")} />
              <ReviewRow label="Category" value={form.category} />
              <ReviewRow label="Contact" value={[form.contactPerson.trim(), form.phone.trim()].filter(Boolean).join(" · ")} />
              <ReviewRow label="Shipment" value={form.shipment} />
              <ReviewRow label="Position" value={id ? form.position : "Fresh Call"} />
              <ReviewRow label="Priority" value={form.priority} />
              <ReviewRow label="Visit" value={form.date ? fullDate(form.date) : ""} />
              <ReviewRow label="Revisit" value={form.revisitDate ? fullDate(form.revisitDate) : "Not planned"} />
            </Panel>
          )}
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
          {step > 0 && <Button title="Back" variant="secondary" onPress={() => goTo(step - 1)} style={{ width: 96 }} />}
          <Button
            title={step < STEP_TITLES.length - 1 ? "Continue" : id ? "Save changes" : "Save lead"}
            icon={step < STEP_TITLES.length - 1 ? ArrowRight : undefined}
            onPress={next}
            loading={saving}
            style={{ flex: 1 }}
          />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const STEP_TITLES = ["Customer details", "Contact details", "Enquiry details", "Visit & review"] as const;

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.reviewRow}>
      <Txt size={13} muted>
        {label}
      </Txt>
      <Txt size={13.5} weight="semibold" style={{ flex: 1, textAlign: "right", marginLeft: 16 }} numberOfLines={2}>
        {value || "—"}
      </Txt>
    </View>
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
  body: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 30 },
  steps: { flexDirection: "row", gap: 6 },
  stepBar: { flex: 1, height: 4, borderRadius: 2 },
  stepLabel: { flexDirection: "row", justifyContent: "space-between", marginTop: 10, marginBottom: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", rowGap: 8 },
  reviewRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 6 },
  footer: { flexDirection: "row", gap: 10, paddingHorizontal: 20, paddingTop: 10 },
});
