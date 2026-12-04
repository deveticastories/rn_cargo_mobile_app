/** Generic create/edit form for any master/operations module, driven by `MASTERS` config. */
import React, { useEffect, useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Trash2, Wallet, X } from "lucide-react-native";
import { showAlert } from "@/components/AppAlert";
import { showErrorToast } from "@/components/AppToast";
import { Button } from "@/components/Button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Chip, IconButton } from "@/components/primitives";
import { NavHeader, Notice, Screen } from "@/components/Screen";
import { Segmented } from "@/components/Segmented";
import { SelectField } from "@/components/SelectSheet";
import { TextField } from "@/components/TextField";
import { Txt } from "@/components/Txt";
import { MASTERS, docToFormValues, validateForm, type FieldDef, type FormContext, type FormPick } from "@/features/masters/config";
import type { RootScreenProps } from "@/navigation/types";
import { refField, str } from "@/services/mappers";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { selectPickupMode } from "@/store/slices/authSlice";
import { deleteMaster, fetchMaster, fetchMasterItem, saveMaster } from "@/store/slices/mastersSlice";
import { ensureMaster } from "@/store/ensure";
import type { RootState } from "@/store";
import { useTheme } from "@/theme/ThemeProvider";
import { todayISO } from "@/utils/format";

export function MasterFormScreen({ navigation, route }: RootScreenProps<"MasterForm">) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const dispatch = useAppDispatch();
  const def = MASTERS[route.params.masterKey];
  const isEdit = Boolean(route.params.id);
  const doc = useAppSelector((s) => s.masters[def.key].items.find((d) => d._id === route.params.id));
  const masters = useAppSelector((s: RootState) => s.masters);

  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial = docToFormValues(def, doc);
    if (!isEdit) {
      for (const f of def.fields) {
        if (f.type === "date" && !initial[f.key]) initial[f.key] = todayISO();
        if (f.type === "select" && f.options && !initial[f.key] && f.required) initial[f.key] = f.options[0];
      }
    }
    return initial;
  });
  // The record as loaded, so locked fields are decided by what's saved, not what's typed.
  const pickupMode = useAppSelector(selectPickupMode);
  const records = masters[def.key].items;
  const ctx = useMemo<FormContext>(
    () => ({ isEdit, initial: docToFormValues(def, doc), doc, pickupMode, records }),
    [isEdit, def, doc, pickupMode, records]
  );
  const locked = def.locked?.(ctx) ?? null;
  const notice = locked ?? def.notice?.(ctx) ?? null;
  // An option change waiting for the user to confirm it.
  const [pending, setPending] = useState<{ key: string; value: string; title: string; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  // Waiting for the record's latest copy from the server (modules with `loadOnEdit`).
  const [loadingDoc, setLoadingDoc] = useState(isEdit && Boolean(def.loadOnEdit));

  useEffect(() => {
    if (!isEdit || !def.loadOnEdit) return;
    let live = true;
    dispatch(fetchMasterItem({ key: def.key, id: route.params.id! })).then((res) => {
      if (!live) return;
      setLoadingDoc(false);
      if (fetchMasterItem.fulfilled.match(res) && res.payload.doc) setValues(docToFormValues(def, res.payload.doc));
      else if (fetchMasterItem.rejected.match(res)) showErrorToast(`Couldn't load the latest ${def.singular}`, res.payload ?? "Showing the saved copy.");
    });
    return () => {
      live = false;
    };
  }, [dispatch, def, isEdit, route.params.id]);

  useEffect(() => {
    def.dependsOn?.forEach((k) => dispatch(def.refreshOnOpen?.includes(k) ? fetchMaster(k) : ensureMaster(k)));
    // Rules across this module's records (e.g. unique LR numbers) need its list too.
    dispatch(ensureMaster(def.key));
  }, [dispatch, def]);

  // Ref defaults need their master's records, which may still be loading when the form opens.
  useEffect(() => {
    if (isEdit) return;
    setValues((v) => {
      let next = v;
      for (const f of def.fields) {
        if (!f.defaultRef || !f.ref || v[f.key]) continue;
        const match = masters[f.ref.master].items.find((d) => d.status !== false && f.defaultRef!(d));
        if (match) next = { ...next, [f.key]: match._id };
      }
      return next;
    });
  }, [isEdit, def, masters]);

  /** The options of a field whose list comes from the record picked in another field (Location ← Country). */
  const childOptions = (f: FieldDef, vals: Record<string, string>): string[] | null => {
    const src = f.optionsFrom;
    if (!src) return null;
    const parent = masters[src.master].items.find((d) => d._id === vals[src.parent]);
    const list = parent?.[src.listKey];
    return Array.isArray(list) ? list.map((x) => str(x).trim()).filter(Boolean) : [];
  };
  /** Current values plus record lookups, for ref filters that depend on another field. */
  const pickFor = (vals: Record<string, string>): FormPick => ({
    values: vals,
    lookup: (master, id) => (id ? masters[master].items.find((d) => d._id === id) : undefined),
  });
  /** The records a ref field can offer right now. */
  const refSource = (f: FieldDef, vals: Record<string, string>) => {
    const ref = f.ref!;
    if (ref.after && !vals[ref.after]) return [];
    return masters[ref.master].items.filter((d) => d.status !== false && (!ref.filter || ref.filter(d, ctx, pickFor(vals))));
  };
  const set = (key: string, value: string) =>
    setValues((v) => {
      const next = { ...v, [key]: value };
      // A new booking (say) clears a delivery partner that doesn't fit it — or, with autoPick, fills in one that does.
      for (const g of def.fields) {
        if (g.ref?.after !== key) continue;
        const fits = refSource(g, next);
        if (next[g.key] && !fits.some((d) => d._id === next[g.key])) next[g.key] = "";
        if (!next[g.key] && g.ref.autoPick && fits.length) next[g.key] = fits[0]._id;
      }
      // A new Country clears a Location that isn't one of its locations.
      for (const g of def.fields) {
        if (g.optionsFrom?.parent !== key || !next[g.key]) continue;
        if (!(childOptions(g, next) ?? []).includes(next[g.key])) next[g.key] = "";
      }
      return next;
    });
  /** Picks an option, asking first when the field wants a confirmation. */
  const choose = (f: FieldDef, value: string) => {
    const ask = value !== values[f.key] ? f.confirmChange?.(value, ctx) : null;
    if (ask) setPending({ key: f.key, value, ...ask });
    else set(f.key, value);
  };
  // autoPick fields whose records arrived after their parent was chosen: fill them in now.
  useEffect(() => {
    if (locked) return;
    for (const f of def.fields) {
      const ref = f.ref;
      if (!ref?.autoPick || !ref.after || !values[ref.after] || values[f.key]) continue;
      const first = refSource(f, values)[0];
      if (first) set(f.key, first._id);
    }
    // refSource reads the masters; re-check when they load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [masters, values, def, locked]);

  const visibleFields = useMemo(
    () => def.fields.filter((f) => (!f.visibleWhen || f.visibleWhen(values)) && !f.hidden?.(ctx)),
    [def, values, ctx]
  );

  const save = async () => {
    if (locked || loadingDoc) return;
    const problem = validateForm(def, values, ctx);
    if (problem) return showErrorToast(`Can't save the ${def.singular}`, problem);
    setSaving(true);
    const res = await dispatch(saveMaster({ key: def.key, id: route.params.id, values }));
    setSaving(false);
    if (saveMaster.fulfilled.match(res)) navigation.goBack();
    else showErrorToast(`Couldn't save the ${def.singular}`, res.payload ?? "Please try again.");
  };

  const remove = () =>
    showAlert(`Delete ${def.singular}?`, "This can't be undone.", {
      confirmLabel: "Delete",
      cancelLabel: "Cancel",
      destructive: true,
      onConfirm: async () => {
        const res = await dispatch(deleteMaster({ key: def.key, id: route.params.id! }));
        if (deleteMaster.fulfilled.match(res)) navigation.goBack();
        else showErrorToast(`Couldn't delete the ${def.singular}`, res.payload ?? "Please try again.");
      },
    });

  const renderField = (f: FieldDef) => {
    const label = f.required ? f.label : `${f.label} (optional)`;
    const value = values[f.key] ?? "";
    if (f.fixedValue !== undefined) {
      return <TextField key={f.key} label={f.label} value={f.fixedValue} editable={false} />;
    }
    if (locked || f.readOnly?.(ctx)) {
      const ref = f.ref;
      const found = ref ? masters[ref.master].items.find((d) => d._id === value) : undefined;
      const shown =
        f.type === "ref" && ref
          ? (found ? (ref.label ? ref.label(found) : str(found[ref.labelKey])) : "") || str(refField(doc?.[f.key], ref.labelKey))
          : value;
      return <TextField key={f.key} label={f.label} value={shown || "—"} editable={false} hint={locked ? undefined : "Can't be changed here."} />;
    }
    if (f.finalValue && value === f.finalValue) {
      return <TextField key={f.key} label={f.label} value={value} editable={false} hint="Can't be changed back once confirmed." />;
    }
    if (f.type === "select" && f.optionsFrom) {
      const parentField = def.fields.find((g) => g.key === f.optionsFrom!.parent);
      const parentChosen = Boolean(values[f.optionsFrom.parent]);
      const names = [...new Set(childOptions(f, values) ?? [])];
      // A value saved before (e.g. typed in by hand) still shows until it's changed.
      if (value && !names.includes(value)) names.unshift(value);
      return (
        <SelectField
          key={f.key}
          label={label}
          placeholder={parentChosen ? `Choose ${f.label.toLowerCase()}` : `Choose ${parentField?.label.toLowerCase() ?? "the field above"} first`}
          value={value}
          onChange={(v) => choose(f, v)}
          options={parentChosen ? names.map((n) => ({ value: n, label: n })) : []}
          emptyText={parentChosen ? f.optionsFrom.emptyText ?? "Nothing to choose yet." : `Choose a ${parentField?.label.toLowerCase() ?? "value above"} first.`}
        />
      );
    }
    if (f.type === "select" && f.choicesFrom) {
      const src = f.choicesFrom;
      const names = masters[src.master].items.filter((d) => d.status !== false).map((d) => str(d[src.labelKey]).trim()).filter(Boolean);
      // A value saved before it was picked from the list still shows (and stays selectable).
      if (value && !names.includes(value)) names.unshift(value);
      return (
        <SelectField
          key={f.key}
          label={label}
          placeholder={`Choose ${f.label.toLowerCase()}`}
          value={value}
          onChange={(v) => choose(f, v)}
          options={[...new Set(names)].map((n) => ({ value: n, label: n }))}
          emptyText={`No ${MASTERS[src.master].title.toLowerCase()} yet — add one under More first.`}
        />
      );
    }
    if (f.type === "select" && f.options) {
      if (f.options.length <= 3) {
        return (
          <View key={f.key} style={{ marginBottom: 14 }}>
            <Txt size={13} weight="semibold" style={{ marginBottom: 7 }}>
              {label}
            </Txt>
            <Segmented options={f.options} value={value} onChange={(v) => choose(f, v)} />
          </View>
        );
      }
      if (f.options.length <= 5) {
        return (
          <View key={f.key} style={{ marginBottom: 14 }}>
            <Txt size={13} weight="semibold" style={{ marginBottom: 7 }}>
              {label}
            </Txt>
            <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 8 }}>
              {f.options.map((o) => (
                <Chip key={o} label={o} active={value === o} onPress={() => choose(f, value === o && !f.required ? "" : o)} />
              ))}
            </View>
          </View>
        );
      }
      return (
        <SelectField key={f.key} label={label} value={value} onChange={(v) => choose(f, v)} options={f.options.map((o) => ({ value: o, label: o }))} />
      );
    }
    if (f.type === "ref" && f.ref) {
      const ref = f.ref;
      const waiting = Boolean(ref.after && !values[ref.after]);
      const parentLabel = def.fields.find((g) => g.key === ref.after)?.label.toLowerCase() ?? "the field above";
      const source = refSource(f, values);
      const options = source.map((d) => ({ value: d._id, label: ref.label ? ref.label(d) : str(d[ref.labelKey]) }));
      // A saved choice that's no longer in the list (e.g. a booking that has moved on) still shows, from the record itself.
      if (value && !options.some((o) => o.value === value)) {
        options.unshift({ value, label: str(refField(doc?.[f.key], ref.labelKey)) || value });
      }
      return (
        <SelectField
          key={f.key}
          label={label}
          value={value}
          onChange={(v) => set(f.key, v)}
          options={options}
          placeholder={waiting ? `Choose ${parentLabel} first` : undefined}
          emptyText={waiting ? `Choose ${parentLabel} first.` : ref.emptyText ?? `No ${MASTERS[ref.master].title.toLowerCase()} yet — add one under More first.`}
        />
      );
    }
    return (
      <TextField
        key={f.key}
        label={label}
        value={value}
        onChangeText={(v) => set(f.key, f.sanitize ? f.sanitize(v) : v)}
        placeholder={f.placeholder ?? (f.type === "date" ? "YYYY-MM-DD" : undefined)}
        keyboardType={f.type === "number" ? "numeric" : f.type === "phone" ? "phone-pad" : f.type === "email" ? "email-address" : "default"}
        autoCapitalize={f.type === "email" || f.type === "password" ? "none" : f.sanitize ? "characters" : "sentences"}
        secureToggle={f.type === "password"}
        hint={f.type === "password" && isEdit ? "Leave blank to keep the current password." : f.hint}
      />
    );
  };

  return (
    <Screen edges={Platform.OS === "ios" ? [] : ["top"]}>
      <NavHeader
        left={<IconButton icon={X} onPress={() => navigation.goBack()} accessibilityLabel="Close" />}
        title={`${isEdit ? "Edit" : "New"} ${def.singular}`}
        right={isEdit && (!doc || !def.canDelete || def.canDelete(doc)) ? <IconButton icon={Trash2} onPress={remove} accessibilityLabel={`Delete ${def.singular}`} /> : undefined}
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {isEdit && !doc && <Notice message="This record is no longer in the list — it may have been deleted." />}
          {notice && <Notice message={notice} />}
          {def.autoCode && !isEdit && (
            <Txt size={12.5} muted style={{ marginBottom: 12 }}>
              A {def.autoCode.prefix}- code is generated automatically when you save.
            </Txt>
          )}
          {visibleFields.map(renderField)}
        </ScrollView>
        {!locked && (
          <View style={[styles.footer, { backgroundColor: t.bg, paddingBottom: insets.bottom + 12 }]}>
            <Button title={isEdit ? "Save changes" : `Create ${def.singular}`} onPress={save} loading={saving || loadingDoc} />
          </View>
        )}
      </KeyboardAvoidingView>

      <ConfirmDialog
        visible={pending !== null}
        icon={Wallet}
        tone="warning"
        title={pending?.title ?? ""}
        message={pending?.message}
        confirmLabel="Confirm"
        onConfirm={() => {
          if (pending) set(pending.key, pending.value);
          setPending(null);
        }}
        onCancel={() => setPending(null)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 30 },
  footer: { paddingHorizontal: 20, paddingTop: 10 },
});
