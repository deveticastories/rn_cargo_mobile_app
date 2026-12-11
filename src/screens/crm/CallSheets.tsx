/**
 * The CRM's two call sheets:
 *   AssignCallSheet  — an admin hands a lead or an inactive customer to a tele caller, with a call date and instruction.
 *   LogResponseSheet — the tele caller records how the call went, or schedules a retry after no answer;
 *                      for a lead, they can also book the salesman a revisit (e.g. the customer asked for a visit).
 *   RevisitSheet     — schedule or reschedule a salesman's revisit of a lead, mark it visited, or remove it.
 */
import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { BottomSheet } from "@/components/ActionSheet";
import { showToast } from "@/components/AppToast";
import { Button } from "@/components/Button";
import { DatePickerField } from "@/components/DatePickerField";
import { Chip } from "@/components/primitives";
import { Notice } from "@/components/Screen";
import { TextField } from "@/components/TextField";
import { Txt } from "@/components/Txt";
import { daysAhead, type Person } from "@/features/crm/crm";
import { OUTCOMES, RETRY, type FollowUp, type Lead } from "@/services/crmService";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { assignCall, saveRevisit, updateCall } from "@/store/slices/crmSlice";
import { useTheme } from "@/theme/ThemeProvider";
import { fullDate, todayISO } from "@/utils/format";

/** Who a call is about. */
export interface CallTarget {
  type: "Lead" | "Customer";
  id: string;
  name: string;
  country: string;
  contact: string;
}

const WHEN = [
  ["Today", 0],
  ["Tomorrow", 1],
  ["In 3 days", 3],
  ["Next week", 7],
] as const;
const RETRY_WHEN = [
  ["Later today", 0],
  ["Tomorrow", 1],
  ["In 3 days", 3],
] as const;

export function AssignCallSheet({ target, teleCallers, onClose }: { target: CallTarget | null; teleCallers: Person[]; onClose: () => void }) {
  const dispatch = useAppDispatch();
  const saving = useAppSelector((s) => s.crm.saving);
  const [tele, setTele] = useState("");
  const [due, setDue] = useState(todayISO());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setTele(teleCallers[0]?.id ?? "");
    setDue(todayISO());
    setNote("");
    setError(null);
  }, [target, teleCallers]);

  const save = async () => {
    if (!target) return;
    if (!tele) return setError("Choose who should call.");
    if (!due || due < todayISO()) return setError("Choose today or a later date.");
    const result = await dispatch(
      assignCall({
        type: target.type,
        refId: target.id,
        name: target.name,
        country: target.country,
        contact: target.contact,
        teleCallerId: tele,
        instruction: note.trim() || "Follow up call",
        status: "Pending",
        dueDate: due,
        outcome: "",
        response: "",
        tries: 0,
        lastTriedOn: "",
        tryNote: "",
        completedOn: "",
      })
    );
    if (assignCall.rejected.match(result)) return setError(result.payload ?? "Couldn't assign the call.");
    showToast("Follow-up assigned", undefined, "success");
    onClose();
  };

  return (
    <BottomSheet visible={!!target} title="Assign follow-up call" subtitle={target ? `${target.name}${target.country ? ` · ${target.country}` : ""}` : ""} onClose={onClose}>
      <ScrollView style={{ maxHeight: 560 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Label text="Assign to" />
        {teleCallers.length ? (
          <View style={styles.chips}>
            {teleCallers.map((p) => (
              <Chip key={p.id} label={p.name} active={tele === p.id} onPress={() => setTele(p.id)} />
            ))}
          </View>
        ) : (
          <Txt size={13} muted style={{ marginBottom: 14 }}>
            No tele callers found. Assign the Tele Caller role to team members in the web console.
          </Txt>
        )}
        <Label text="Call date" />
        <View style={styles.chips}>
          {WHEN.map(([l, n]) => (
            <Chip key={l} label={l} active={due === daysAhead(n)} onPress={() => setDue(daysAhead(n))} />
          ))}
        </View>
        <DatePickerField label="Call date *" value={due} onChange={setDue} minDate={todayISO()} />
        <View style={{ height: 14 }} />
        <TextField label="Instruction note" placeholder="e.g. Ask about upcoming shipments, offer new sea rates" value={note} onChangeText={setNote} multiline />
        {error && <Notice message={error} tone="danger" />}
        <Button title="Assign" onPress={save} loading={saving} disabled={!teleCallers.length} />
      </ScrollView>
    </BottomSheet>
  );
}

export function LogResponseSheet({ call, lead, onClose }: { call: FollowUp | null; lead?: Lead; onClose: () => void }) {
  const dispatch = useAppDispatch();
  const saving = useAppSelector((s) => s.crm.saving);
  const [outcome, setOutcome] = useState<string>(OUTCOMES[0]);
  const [next, setNext] = useState(daysAhead(1));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [wantRevisit, setWantRevisit] = useState(false);
  const [revisit, setRevisit] = useState(daysAhead(1));
  const retry = outcome === RETRY;
  // A lead whose revisit isn't already booked can get one with the response.
  const canRevisit = !!lead && !retry;

  useEffect(() => {
    if (!call) return;
    setOutcome(OUTCOMES[0]);
    setNext(daysAhead(1));
    setNote("");
    setError(null);
    setWantRevisit(false);
    setRevisit(daysAhead(1));
  }, [call]);

  const save = async () => {
    if (!call) return;
    const today = todayISO();
    const text = note.trim();
    if (retry) {
      if (!next || next < today) return setError("Choose today or a later date.");
      const result = await dispatch(
        updateCall({ id: call.id, changes: { dueDate: next, tries: call.tries + 1, lastTriedOn: today, tryNote: text || call.tryNote } })
      );
      if (updateCall.rejected.match(result)) return setError(result.payload ?? "Couldn't schedule the retry.");
      showToast("Retry scheduled", undefined, "success");
      return onClose();
    }
    if (!text) return setError("Please add a response note.");
    const booking = canRevisit && wantRevisit;
    if (booking && (!revisit || revisit < today)) return setError("Choose today or a later revisit date.");
    const result = await dispatch(updateCall({ id: call.id, changes: { status: "Done", outcome, response: text, completedOn: today } }));
    if (updateCall.rejected.match(result)) return setError(result.payload ?? "Couldn't save the response.");
    if (booking && lead) {
      const r = await dispatch(saveRevisit({ id: lead.id, change: { revisitDate: revisit, revisitNote: text, revisitDone: false, revisitDoneOn: "" } }));
      if (saveRevisit.rejected.match(r)) {
        showToast("Response saved; the revisit could not be scheduled", r.payload ?? "Schedule it from the Revisit button.", "warning");
        return onClose();
      }
      showToast("Response saved", `Revisit scheduled for ${fullDate(revisit)}`, "success");
      return onClose();
    }
    showToast("Response saved", undefined, "success");
    onClose();
  };

  return (
    <BottomSheet visible={!!call} title="Call response" subtitle={call ? `${call.name} · ${call.instruction}` : ""} onClose={onClose}>
      <ScrollView style={{ maxHeight: 560 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Label text="Call outcome" />
        <View style={styles.chips}>
          {OUTCOMES.map((o) => (
            <Chip key={o} label={o} active={outcome === o} onPress={() => setOutcome(o)} />
          ))}
        </View>
        {retry && (
          <>
            <Label text="Next attempt" />
            <View style={styles.chips}>
              {RETRY_WHEN.map(([l, n]) => (
                <Chip key={l} label={l} active={next === daysAhead(n)} onPress={() => setNext(daysAhead(n))} />
              ))}
            </View>
            <DatePickerField label="Next call date *" value={next} onChange={setNext} minDate={todayISO()} />
            <View style={{ height: 14 }} />
          </>
        )}
        {canRevisit && (
          <>
            <Label text="Salesman visit" />
            <View style={styles.chips}>
              <Chip label="No visit" active={!wantRevisit} onPress={() => setWantRevisit(false)} />
              <Chip label="Schedule a revisit" active={wantRevisit} onPress={() => setWantRevisit(true)} />
            </View>
            {wantRevisit && (
              <>
                <View style={styles.chips}>
                  {REVISIT_WHEN.map(([l, n]) => (
                    <Chip key={l} label={l} active={revisit === daysAhead(n)} onPress={() => setRevisit(daysAhead(n))} />
                  ))}
                </View>
                <DatePickerField label="Revisit date *" value={revisit} onChange={setRevisit} minDate={todayISO()} />
                <View style={{ height: 14 }} />
              </>
            )}
          </>
        )}
        <TextField
          label={retry ? "Response note (optional)" : "Response note *"}
          placeholder="Customer response"
          value={note}
          onChangeText={setNote}
          multiline
        />
        {error && <Notice message={error} tone="danger" />}
        <Button title={retry ? "Schedule retry" : "Save and mark done"} onPress={save} loading={saving} />
      </ScrollView>
    </BottomSheet>
  );
}

const REVISIT_WHEN = [
  ["Tomorrow", 1],
  ["In 3 days", 3],
  ["Next week", 7],
  ["In 2 weeks", 14],
] as const;

/** `canMarkVisited`: only whoever makes the visit (salesman, or an admin for them) — not a tele caller. */
export function RevisitSheet({ lead, onClose, canMarkVisited = true }: { lead: Lead | null; onClose: () => void; canMarkVisited?: boolean }) {
  const dispatch = useAppDispatch();
  const saving = useAppSelector((s) => s.crm.saving);
  const [date, setDate] = useState(daysAhead(7));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const pending = !!lead?.revisitDate && !lead.revisitDone;

  useEffect(() => {
    if (!lead) return;
    setDate(pending ? lead.revisitDate : daysAhead(7));
    setNote(pending ? lead.revisitNote : "");
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead]);

  const run = async (change: Parameters<typeof saveRevisit>[0]["change"], done: string) => {
    if (!lead) return;
    const result = await dispatch(saveRevisit({ id: lead.id, change }));
    if (saveRevisit.rejected.match(result)) return setError(result.payload ?? "Couldn't save the revisit.");
    showToast(done, undefined, "success");
    onClose();
  };
  const schedule = () => {
    if (!date || date < todayISO()) return setError("Choose today or a later date.");
    void run({ revisitDate: date, revisitNote: note.trim(), revisitDone: false, revisitDoneOn: "" }, `Revisit scheduled for ${fullDate(date)}`);
  };

  return (
    <BottomSheet
      visible={!!lead}
      title={pending ? "Revisit" : "Schedule a revisit"}
      subtitle={lead ? `${lead.name}${lead.location ? ` · ${lead.location}` : ""}` : ""}
      onClose={onClose}
    >
      <ScrollView style={{ maxHeight: 560 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {pending && lead && (
          <View style={{ marginBottom: 16 }}>
            <Txt size={13} muted style={{ marginBottom: 10 }}>
              Due {fullDate(lead.revisitDate)}
              {lead.revisitNote ? ` · ${lead.revisitNote}` : ""}
            </Txt>
            {canMarkVisited && (
              <Button
                title="Mark as visited"
                loading={saving}
                onPress={() => run({ revisitDone: true, revisitDoneOn: todayISO() }, "Revisit completed")}
              />
            )}
          </View>
        )}
        <Label text={pending ? "Reschedule to" : "Revisit date"} />
        <View style={styles.chips}>
          {REVISIT_WHEN.map(([l, n]) => (
            <Chip key={l} label={l} active={date === daysAhead(n)} onPress={() => setDate(daysAhead(n))} />
          ))}
        </View>
        <DatePickerField label="Revisit date *" value={date} onChange={setDate} minDate={todayISO()} />
        <View style={{ height: 14 }} />
        <TextField label="Note" placeholder="e.g. Bring the sea rate card" value={note} onChangeText={setNote} multiline />
        {error && <Notice message={error} tone="danger" />}
        <Button title={pending ? "Reschedule" : "Schedule revisit"} variant={pending ? "secondary" : "primary"} onPress={schedule} loading={saving && !pending} />
        {pending && (
          <Button
            title="Remove revisit"
            variant="ghost"
            style={{ marginTop: 6 }}
            onPress={() => run({ revisitDate: "", revisitNote: "", revisitDone: false }, "Revisit removed")}
          />
        )}
      </ScrollView>
    </BottomSheet>
  );
}

function Label({ text }: { text: string }) {
  const t = useTheme();
  return (
    <Txt size={13} weight="semibold" color={t.text} style={{ marginBottom: 8 }}>
      {text}
    </Txt>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", rowGap: 8, marginBottom: 14 },
});
