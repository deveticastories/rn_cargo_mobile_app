/**
 * The CRM's cards and dashboard, drawn the way the rest of the app is: a gradient hero card for the
 * headline number, quiet grey tags for facts, one coloured status per card, small uppercase
 * eyebrows, and secondary actions as round icon buttons rather than rows of pills.
 */
import React from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import {
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Flag,
  MessageCircle,
  Phone,
  PhoneCall,
  UserRoundPlus,
  Users,
} from "lucide-react-native";
import { Avatar, Card, IconButton, IconTile, ProgressBar, Tag } from "@/components/primitives";
import { Bone, SkeletonGroup, SkeletonRow } from "@/components/Skeleton";
import { Notice } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { callPhone, daysAhead, hasPhone, isHot, openWhatsApp, revisitBadge, revisitPending, type InactiveCustomer } from "@/features/crm/crm";
import { POSITIONS, type FollowUp, type Lead } from "@/services/crmService";
import type { Tone } from "@/theme/palette";
import { useTheme } from "@/theme/ThemeProvider";
import { fullDate, greeting, longToday, shortDate, todayISO } from "@/utils/format";
import { ActionTile, Banner, crmCard, Panel, useSurface } from "./CrmUi";

type IconType = React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

/** One colour per stage, used by the position badge and the pipeline bar alike. */
export const STAGE_TONE: Record<string, Tone> = {
  "Fresh Call": "neutral",
  "Follow Up": "info",
  "Decision Call": "warning",
  "Conversion Call": "success",
  Revisit: "purple",
};

/** Small coloured text with a dot — a status without a pill. */
function Status({ label, tone, align = "right" }: { label: string; tone: Tone; align?: "left" | "right" }) {
  const t = useTheme();
  const c = tone === "neutral" ? t.textMuted : t.tones[tone].fg;
  return (
    <View style={[styles.status, align === "right" && { justifyContent: "flex-end" }]}>
      <View style={[styles.dot, { backgroundColor: c }]} />
      <Txt size={12} weight="semibold" color={c} numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}

/** Uppercase line above a card's title, like the booking card's "SENDER". */
function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <Txt size={11} weight="semibold" muted uppercase numberOfLines={1} style={{ flex: 1 }}>
      {children}
    </Txt>
  );
}

/** A note or instruction, set off by a rule on the left instead of a grey box. */
function Quote({ text }: { text: string }) {
  const t = useTheme();
  return (
    <View style={[styles.quote, { borderLeftColor: t.primary, backgroundColor: t.isDark ? "transparent" : "rgba(220,239,246,0.55)" }]}>
      <Txt size={13}>{text}</Txt>
    </View>
  );
}

const placeOf = (l: { location?: string; country?: string }) => [l.location, l.country].filter(Boolean).join(", ");

export function LeadCard({
  lead: l,
  salesman,
  onOpen,
  onRevisit,
  assign,
  onStatus,
}: {
  lead: Lead;
  /** Shown to admins, who see every salesman's leads. */
  salesman?: string;
  onOpen: () => void;
  onRevisit: () => void;
  /** Admin only: who already has the call, or how to hand it to one. */
  assign?: { withName?: string; onAssign: () => void };
  /** Tap the status to change the lead's position (Fresh Call, Follow Up, …). */
  onStatus?: () => void;
}) {
  const t = useTheme();
  const surface = useSurface();
  const rv = revisitBadge(l);
  const tone = STAGE_TONE[l.position] ?? "neutral";
  return (
    <Card onPress={onOpen} style={[styles.card, crmCard.card, surface]}>
      <View style={styles.rowBetween}>
        <Eyebrow>
          {l.shipment} · {fullDate(l.date)}
        </Eyebrow>
        {onStatus ? (
          <Pressable
            onPress={onStatus}
            hitSlop={10}
            style={({ pressed }) => [styles.statusBtn, pressed && { opacity: 0.6 }]}
            accessibilityRole="button"
            accessibilityLabel={`Status ${l.position}. Change`}
          >
            <View style={[styles.dot, { backgroundColor: tone === "neutral" ? t.textMuted : t.tones[tone].fg }]} />
            <Txt size={12} weight="semibold" color={tone === "neutral" ? t.textMuted : t.tones[tone].fg} numberOfLines={1}>
              {l.position}
            </Txt>
            <ChevronDown size={14} color={tone === "neutral" ? t.textMuted : t.tones[tone].fg} />
          </Pressable>
        ) : (
          <Status label={l.position} tone={tone} />
        )}
      </View>
      <View style={[styles.inline, { marginTop: 8 }]}>
        {l.priority === "High" && <Flag size={14} color={t.tones.danger.fg} strokeWidth={2} accessibilityLabel="High priority" />}
        <Txt size={14.5} weight="bold" numberOfLines={1} style={{ flex: 1 }}>
          {l.name}
        </Txt>
      </View>
      <Txt size={12} muted numberOfLines={1}>
        {placeOf(l) || "—"}
      </Txt>

      <View style={styles.tags}>
        {l.category ? <Tag label={l.category} /> : null}
        {l.contactPerson ? <Tag label={l.contactPerson} /> : null}
        <Tag label={`${l.priority} priority`} />
        {salesman ? <Tag label={salesman} /> : null}
      </View>

      {rv && !l.revisitDone && (
        <View style={styles.inline}>
          <CalendarClock size={14} color={rv.tone === "info" ? t.textMuted : t.tones[rv.tone].fg} />
          <Txt size={12} weight="semibold" color={rv.tone === "info" ? t.textMuted : t.tones[rv.tone].fg}>
            {rv.label}
          </Txt>
        </View>
      )}

      <View style={[styles.foot, { borderTopColor: t.border }]}>
        {assign ? (
          assign.withName ? (
            <Txt size={12} muted style={{ flex: 1 }} numberOfLines={1}>
              Assigned to {assign.withName}
            </Txt>
          ) : (
            <Pressable onPress={assign.onAssign} hitSlop={8} style={[styles.inline, { flex: 1, marginTop: 0 }]} accessibilityRole="button">
              <UserRoundPlus size={15} color={t.primary} />
              <Txt size={13} weight="semibold" color={t.primary}>
                Assign follow-up
              </Txt>
            </Pressable>
          )
        ) : (
          <Txt mono size={12} muted style={{ flex: 1 }} numberOfLines={1}>
            {l.phone || "No phone number"}
          </Txt>
        )}
        <IconButton icon={CalendarClock} size={36} onPress={onRevisit} accessibilityLabel="Revisit" />
        {hasPhone(l.phone) && <IconButton icon={Phone} size={36} onPress={() => callPhone(l.phone)} accessibilityLabel={`Call ${l.name}`} />}
      </View>
    </Card>
  );
}

export function RevisitCard({ lead: l, salesman, onOpen }: { lead: Lead; salesman?: string; onOpen: () => void }) {
  const t = useTheme();
  const surface = useSurface();
  const rv = revisitBadge(l)!;
  return (
    <Card onPress={onOpen} style={[styles.card, crmCard.card, surface]}>
      <View style={styles.rowBetween}>
        <Eyebrow>{placeOf(l) || "Revisit"}</Eyebrow>
        <Status label={rv.label} tone={rv.tone === "info" ? "neutral" : rv.tone} />
      </View>
      <Txt size={14.5} weight="bold" numberOfLines={1} style={{ marginTop: 8 }}>
        {l.name}
      </Txt>
      <Txt size={12} muted numberOfLines={1}>
        {l.position} · first visit {shortDate(l.date)}
        {salesman ? ` · ${salesman}` : ""}
      </Txt>
      {l.revisitNote ? <Quote text={l.revisitNote} /> : null}
      <View style={[styles.foot, { borderTopColor: t.border }]}>
        <Txt size={12} muted style={{ flex: 1 }} numberOfLines={1}>
          {[l.contactPerson, l.phone].filter(Boolean).join(" · ") || "No contact details"}
        </Txt>
        {hasPhone(l.phone) && <IconButton icon={Phone} size={36} onPress={() => callPhone(l.phone)} accessibilityLabel={`Call ${l.name}`} />}
      </View>
    </Card>
  );
}

export function CallCard({
  call: c,
  lead,
  due,
  teleName,
  onLog,
  onRevisit,
}: {
  call: FollowUp;
  lead?: Lead;
  due: { label: string; tone: Tone };
  /** Shown to admins; a tele caller knows the call is theirs. */
  teleName?: string;
  onLog?: () => void;
  onRevisit?: () => void;
}) {
  const t = useTheme();
  const surface = useSurface();
  const done = c.status === "Done";
  const phone = lead ? lead.phone : c.contact;
  const contact = lead ? [lead.contactPerson, lead.phone].filter(Boolean).join(" · ") : c.contact;
  const rv = lead ? revisitBadge(lead) : null;
  return (
    <Card style={[styles.card, crmCard.card, surface]}>
      <View style={styles.rowBetween}>
        <Eyebrow>
          {c.type}
          {c.country ? ` · ${c.country}` : ""}
        </Eyebrow>
        <Status label={due.label} tone={due.tone} />
      </View>
      <Txt size={14.5} weight="bold" numberOfLines={1} style={{ marginTop: 8 }}>
        {c.name || "—"}
      </Txt>
      <Txt size={12} muted numberOfLines={1}>
        {contact || "No contact details"}
      </Txt>

      {done ? (
        <View style={{ marginTop: 12 }}>
          <Txt size={14} weight="bold">
            {c.outcome || "Done"}
          </Txt>
          {c.response ? (
            <Txt size={14} style={{ marginTop: 2 }}>
              {c.response}
            </Txt>
          ) : null}
          <Txt size={12} muted style={{ marginTop: 6 }}>
            Instruction: {c.instruction}
          </Txt>
        </View>
      ) : (
        <Quote text={c.instruction} />
      )}

      {!done && c.tries > 0 && (
        <Txt size={12} color={t.tones.warning.fg} style={{ marginTop: 8 }}>
          No response · {c.tries} {c.tries === 1 ? "attempt" : "attempts"}{c.lastTriedOn ? ` · last ${shortDate(c.lastTriedOn)}` : ""}
          {c.tryNote ? ` — ${c.tryNote}` : ""}
        </Txt>
      )}
      {rv && !lead?.revisitDone && (
        <View style={styles.inline}>
          <CalendarClock size={14} color={t.textMuted} />
          <Txt size={12} muted>
            {rv.label}
          </Txt>
        </View>
      )}

      {!done && (
        <View style={[styles.foot, { borderTopColor: t.border }]}>
          <Txt size={12} muted style={{ flex: 1 }} numberOfLines={1}>
            {teleName ? `Assigned to ${teleName}` : c.createdAt ? `Assigned ${shortDate(c.createdAt)}` : ""}
          </Txt>
          {onRevisit && <IconButton icon={CalendarClock} size={36} onPress={onRevisit} accessibilityLabel="Revisit" />}
          {lead && hasPhone(lead.whatsapp) && <IconButton icon={MessageCircle} size={36} onPress={() => openWhatsApp(lead.whatsapp)} accessibilityLabel="WhatsApp" />}
          {hasPhone(phone) && <IconButton icon={Phone} size={36} onPress={() => callPhone(phone)} accessibilityLabel={`Call ${c.name}`} />}
        </View>
      )}
      {!done && onLog && (
        <Pressable
          onPress={onLog}
          style={({ pressed }) => [styles.logBtn, { backgroundColor: t.primarySoft, opacity: pressed ? 0.8 : 1 }]}
          accessibilityRole="button"
        >
          <Txt size={14} weight="bold" color={t.primary}>
            Log response
          </Txt>
        </Pressable>
      )}
    </Card>
  );
}

/** Inactive customers as one list, like the dashboard's recent rows — not a card each. */
export function InactiveRow({
  customer: c,
  withName,
  onAssign,
  last,
}: {
  customer: InactiveCustomer;
  withName?: string;
  onAssign: () => void;
  last?: boolean;
}) {
  const t = useTheme();
  const tone = c.days >= 90 ? t.tones.danger.fg : t.tones.warning.fg;
  return (
    <View style={[styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}>
      <View style={{ flex: 1 }}>
        <Txt size={14.5} weight="bold" numberOfLines={1}>
          {c.name}
        </Txt>
        <Txt size={12} muted numberOfLines={1}>
          {c.country ? `${c.country} · ` : ""}
          {c.jobs} booking{c.jobs === 1 ? "" : "s"}, last {shortDate(c.last)}
        </Txt>
        {withName ? (
          <Txt size={12} muted style={{ marginTop: 4 }}>
            Assigned to {withName}
          </Txt>
        ) : (
          <Pressable onPress={onAssign} hitSlop={8} style={[styles.inline, { marginTop: 6 }]} accessibilityRole="button">
            <UserRoundPlus size={15} color={t.primary} />
            <Txt size={13} weight="semibold" color={t.primary}>
              Assign follow-up
            </Txt>
          </Pressable>
        )}
      </View>
      <View style={{ alignItems: "flex-end", marginLeft: 12 }}>
        <Txt size={20} weight="bold" color={tone}>
          {c.days}
        </Txt>
        <Txt size={11} muted>
          days inactive
        </Txt>
      </View>
      {hasPhone(c.phone) && (
        <View style={{ marginLeft: 12 }}>
          <IconButton icon={Phone} size={36} onPress={() => callPhone(c.phone)} accessibilityLabel={`Call ${c.name}`} />
        </View>
      )}
    </View>
  );
}

export interface TodoItem {
  key: string;
  name: string;
  why: string;
  when: string;
  tone: Tone;
  icon: IconType;
  go: () => void;
}

export type Kpi = "all" | "today" | "hot" | "won" | "rev" | "dorm" | "calls" | "search" | "likely";

/** Dashboard-shaped placeholder while the CRM loads: search, greeting, three tiles, overview grid and to-do rows. */
export function CrmDashboardSkeleton() {
  const surface = useSurface();
  return (
    <SkeletonGroup label="Loading CRM" style={styles.dash}>
      <View style={styles.hello}>
        <Bone w={110} h={11} />
        <Bone w={190} h={20} r={8} style={{ marginTop: 8 }} />
      </View>
      <View style={styles.tiles}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={[styles.skTile, surface]}>
            <Bone w={36} h={36} r={10} />
            <Bone w="60%" h={11} style={{ marginTop: 12 }} />
          </View>
        ))}
      </View>
      <Panel style={{ marginTop: 18 }}>
        <Bone w={100} h={15} style={{ marginBottom: 16 }} />
        <View style={styles.grid}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={styles.skMini}>
              <Bone w={38} h={38} r={11} />
              <View style={{ flex: 1, marginLeft: 10, gap: 6 }}>
                <Bone w="45%" h={16} />
                <Bone w="80%" h={10} />
              </View>
            </View>
          ))}
        </View>
      </Panel>
      <Panel style={{ marginTop: 16 }}>
        <Bone w={70} h={15} style={{ marginBottom: 6 }} />
        {[0, 1, 2].map((i) => (
          <SkeletonRow key={i} card={false} />
        ))}
      </Panel>
    </SkeletonGroup>
  );
}

/**
 * CRM home, in the app's soft style: pill search, three glowing shortcuts, a deep-teal revisits
 * banner, then white panels — overview grid, to-dos, pipeline and (admins) each salesman's numbers.
 */
export function CrmDashboard({
  mine,
  leads,
  calls,
  inactive,
  isAdmin,
  name,
  people,
  error,
  refresh,
  onKpi,
  todo,
  profile,
  onStage,
  onOpenLead,
  onRevisit,
}: {
  mine: Lead[];
  leads: Lead[];
  calls: FollowUp[];
  inactive: InactiveCustomer[];
  isAdmin: boolean;
  name: string;
  people: { id: string; name: string }[];
  error: string | null;
  refresh: React.ReactElement<React.ComponentProps<typeof RefreshControl>>;
  onKpi: (k: Kpi) => void;
  todo: TodoItem[];
  /** Salesman's Home: the profile avatar, shown at the top left beside the greeting. */
  profile?: React.ReactNode;
  /** A pipeline stage was tapped: list the leads at that stage. */
  onStage?: (position: string) => void;
  onOpenLead?: (lead: Lead) => void;
  onRevisit?: (lead: Lead) => void;
}) {
  const t = useTheme();
  const today = todayISO();
  const revisitsDue = mine.filter((l) => revisitPending(l) && l.revisitDate <= today).length;
  const pendingCalls = calls.filter((c) => c.status === "Pending").length;
  const hot = mine.filter(isHot).length;
  const stageCounts = POSITIONS.map((p) => ({ p, n: mine.filter((l) => l.position === p).length }));
  // This week (Monday on): leads logged, revisits made, and leads at Conversion Call.
  const weekStart = (() => {
    const d = new Date();
    return daysAhead(-((d.getDay() + 6) % 7));
  })();
  const week = mine.filter((l) => l.date >= weekStart);
  const weekStats = [
    { label: "Leads added", value: week.length },
    { label: "Revisits made", value: mine.filter((l) => l.revisitDone && (l.revisitDoneOn || l.revisitDate) >= weekStart).length },
    { label: "Conversions", value: week.filter((l) => l.position === "Conversion Call").length },
  ];
  // Revisits in the next 7 days (today's and overdue ones are already in To do).
  const weekAhead = daysAhead(7);
  const upcoming = mine
    .filter((l) => revisitPending(l) && l.revisitDate > today && l.revisitDate <= weekAhead)
    .sort((a, b) => a.revisitDate.localeCompare(b.revisitDate));
  const recent = [...mine].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
  const stageColor = (p: string) => (STAGE_TONE[p] === "neutral" ? t.borderStrong : t.tones[STAGE_TONE[p]].fg);

  return (
    <ScrollView contentContainerStyle={styles.dash} refreshControl={refresh} showsVerticalScrollIndicator={false}>
      {error && (
        <View style={{ marginTop: 14 }}>
          <Notice message={error} />
        </View>
      )}

      <View style={[styles.hello, styles.helloRow]}>
        {profile}
        <View style={{ flex: 1, marginLeft: profile ? 12 : 0 }}>
          <Txt size={12} muted>
            {longToday()}
          </Txt>
          <Txt size={17} weight="bold" style={{ marginTop: 1 }} numberOfLines={1}>
            {greeting()}, {name.split(" ")[0]}
          </Txt>
        </View>
      </View>
      <View style={styles.tiles}>
        <ActionTile icon={Users} tone="info" label={isAdmin ? "Leads" : "My leads"} count={mine.length} onPress={() => onKpi("all")} />
        <ActionTile icon={CalendarClock} tone="info" label="Revisits" count={revisitsDue} onPress={() => onKpi("rev")} />
        {isAdmin ? (
          <ActionTile icon={PhoneCall} tone="info" label="Follow-ups" count={pendingCalls} onPress={() => onKpi("calls")} />
        ) : (
          <ActionTile icon={Flag} tone="info" label="High priority" count={hot} onPress={() => onKpi("hot")} />
        )}
      </View>

      {revisitsDue > 0 && (
        <View style={{ marginTop: 18 }}>
          <Banner
            icon={CalendarClock}
            title={`${revisitsDue} revisit${revisitsDue === 1 ? "" : "s"} due`}
            line="Scheduled for today or earlier"
            actionIcon={ChevronRight}
            onPress={() => onKpi("rev")}
          />
        </View>
      )}

      <Panel title="This week" style={{ marginTop: 18 }}>
        <View style={styles.weekRow}>
          {weekStats.map((w, i) => (
            <View key={w.label} style={[styles.weekCell, i > 0 && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: t.border }]}>
              <Txt size={20} weight="bold">
                {w.value}
              </Txt>
              <Txt size={11.5} muted numberOfLines={1} style={{ marginTop: 2 }}>
                {w.label}
              </Txt>
            </View>
          ))}
        </View>
      </Panel>

      <Panel title="Pipeline" onViewAll={() => onKpi("all")} style={{ marginTop: 16 }}>
        <View style={styles.pipe}>
          {stageCounts.map(({ p, n }) => (n > 0 ? <View key={p} style={{ flex: n, height: 10, borderRadius: 5, backgroundColor: stageColor(p) }} /> : null))}
          {mine.length === 0 && <View style={{ flex: 1, height: 10, borderRadius: 5, backgroundColor: t.surfaceAlt }} />}
        </View>
        <View style={styles.legend}>
          {stageCounts.map(({ p, n }) => (
            <Pressable
              key={p}
              onPress={onStage ? () => onStage(p) : undefined}
              disabled={!onStage}
              style={({ pressed }) => [styles.legendItem, pressed && { opacity: 0.6 }]}
              accessibilityRole="button"
              accessibilityLabel={`${p}: ${n} lead${n === 1 ? "" : "s"}`}
            >
              <View style={[styles.dot, { backgroundColor: stageColor(p) }]} />
              <Txt size={12} muted numberOfLines={1} style={{ flex: 1 }}>
                {p}
              </Txt>
              <Txt size={13} weight="bold">
                {n}
              </Txt>
              {mine.length > 0 && (
                <Txt size={11} soft style={{ marginLeft: 4, minWidth: 30, textAlign: "right" }}>
                  {Math.round((n / mine.length) * 100)}%
                </Txt>
              )}
            </Pressable>
          ))}
        </View>
      </Panel>

      <Panel title="To do" style={{ marginTop: 16 }}>
        {todo.length === 0 ? (
          <Txt size={13} muted>
            No pending actions.
          </Txt>
        ) : (
          todo.slice(0, 6).map((a, i) => (
            <Pressable
              key={a.key}
              onPress={a.go}
              style={({ pressed }) => [styles.todo, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }, pressed && { opacity: 0.7 }]}
            >
              <IconTile icon={a.icon} tone="neutral" size={40} />
              <View style={{ flex: 1, marginHorizontal: 12 }}>
                <Txt size={14.5} weight="bold" numberOfLines={1}>
                  {a.name}
                </Txt>
                <Txt size={12} muted numberOfLines={1} style={{ marginTop: 1 }}>
                  {a.why}
                </Txt>
              </View>
              <Txt size={12} weight="semibold" color={a.tone === "neutral" ? t.textMuted : t.tones[a.tone].fg}>
                {a.when}
              </Txt>
              <ChevronRight size={16} color={t.textMuted} style={{ marginLeft: 4 }} />
            </Pressable>
          ))
        )}
        {todo.length > 6 && (
          <Txt size={12} muted align="center" style={{ paddingTop: 10 }}>
            +{todo.length - 6} more
          </Txt>
        )}
      </Panel>

      <Panel title="Upcoming revisits" onViewAll={() => onKpi("rev")} style={{ marginTop: 16 }}>
        {upcoming.length === 0 ? (
          <Txt size={13} muted>
            No revisits in the next 7 days.
          </Txt>
        ) : (
          upcoming.slice(0, 4).map((l, i) => (
            <Pressable
              key={l.id}
              onPress={onRevisit ? () => onRevisit(l) : undefined}
              disabled={!onRevisit}
              style={({ pressed }) => [styles.todo, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }, pressed && { opacity: 0.7 }]}
            >
              <View style={[styles.dateBox, { backgroundColor: t.tones.info.bg }]}>
                <Txt size={15} weight="bold" color={t.tones.info.fg}>
                  {l.revisitDate.slice(8, 10)}
                </Txt>
                <Txt size={10} weight="semibold" color={t.tones.info.fg} uppercase>
                  {new Date(`${l.revisitDate}T00:00:00`).toLocaleString("en", { month: "short" })}
                </Txt>
              </View>
              <View style={{ flex: 1, marginHorizontal: 12 }}>
                <Txt size={14.5} weight="bold" numberOfLines={1}>
                  {l.name}
                </Txt>
                <Txt size={12} muted numberOfLines={1} style={{ marginTop: 1 }}>
                  {l.revisitNote || placeOf(l) || l.position}
                </Txt>
              </View>
              <ChevronRight size={16} color={t.textMuted} />
            </Pressable>
          ))
        )}
      </Panel>

      <Panel title="Recent leads" onViewAll={() => onKpi("all")} style={{ marginTop: 16 }}>
        {recent.length === 0 ? (
          <Txt size={13} muted>
            No leads yet. Use the + button to add one.
          </Txt>
        ) : (
          recent.map((l, i) => (
            <Pressable
              key={l.id}
              onPress={onOpenLead ? () => onOpenLead(l) : undefined}
              disabled={!onOpenLead}
              style={({ pressed }) => [styles.todo, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }, pressed && { opacity: 0.7 }]}
            >
              <Avatar name={l.name} size={40} tone="neutral" />
              <View style={{ flex: 1, marginHorizontal: 12 }}>
                <Txt size={14.5} weight="bold" numberOfLines={1}>
                  {l.name}
                </Txt>
                <Txt size={12} muted numberOfLines={1} style={{ marginTop: 1 }}>
                  {[shortDate(l.date), placeOf(l)].filter(Boolean).join(" · ")}
                </Txt>
              </View>
              <Status label={l.position} tone={STAGE_TONE[l.position] ?? "neutral"} />
            </Pressable>
          ))
        )}
      </Panel>

      {isAdmin && (
        <Panel title="Salesmen" style={{ marginTop: 16 }}>
          {people.length === 0 ? (
            <Txt size={13} muted>
              No salesmen found. Assign the Salesman role to team members in the web console.
            </Txt>
          ) : (
            people.map((p, i) => {
              const x = leads.filter((l) => l.salesmanId === p.id);
              const w = x.filter((l) => l.position === "Conversion Call").length;
              const pc = x.length ? Math.round((w / x.length) * 100) : 0;
              const air = x.filter((l) => l.shipment === "AIR").length;
              return (
                <View key={p.id} style={[styles.person, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }]}>
                  <Avatar name={p.name} size={40} />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <View style={styles.rowBetween}>
                      <Txt size={14.5} weight="bold" numberOfLines={1} style={{ flex: 1 }}>
                        {p.name}
                      </Txt>
                      <Txt size={13.5} weight="bold" color={t.primary}>
                        {pc}%
                      </Txt>
                    </View>
                    <Txt size={12} muted style={{ marginTop: 1, marginBottom: 7 }} numberOfLines={1}>
                      {x.length} leads · {w} conversion · {x.filter((l) => l.date === today).length} today · {air} air / {x.length - air} sea
                    </Txt>
                    <ProgressBar value={pc / 100} height={4} />
                  </View>
                </View>
              );
            })
          )}
        </Panel>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: 14 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  statusBtn: { flexDirection: "row", alignItems: "center", gap: 5, marginLeft: 10, flexShrink: 0 },
  status: { flexDirection: "row", alignItems: "center", gap: 6, marginLeft: 10, maxWidth: "60%" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 },
  inline: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10 },
  quote: { borderLeftWidth: 3, paddingLeft: 12, paddingRight: 10, paddingVertical: 8, marginTop: 12, borderRadius: 10 },
  foot: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  logBtn: { marginTop: 12, height: 46, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14 },
  dash: { paddingHorizontal: 20, paddingBottom: 40 },
  hello: { marginTop: 14, marginBottom: 32 },
  helloRow: { flexDirection: "row", alignItems: "center" },
  tiles: { flexDirection: "row", gap: 10 },
  skTile: { flex: 1, alignItems: "center", borderRadius: 18, paddingTop: 12, paddingBottom: 10 },
  skMini: { width: "48.5%", flexDirection: "row", alignItems: "center", paddingVertical: 6 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 },
  todo: { flexDirection: "row", alignItems: "center", paddingVertical: 12 },
  pipe: { flexDirection: "row", gap: 3 },
  weekRow: { flexDirection: "row" },
  weekCell: { flex: 1, alignItems: "center", paddingVertical: 2 },
  dateBox: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  legend: { flexDirection: "row", flexWrap: "wrap", marginTop: 16, rowGap: 10 },
  legendItem: { width: "50%", flexDirection: "row", alignItems: "center", gap: 7, paddingRight: 14 },
  person: { flexDirection: "row", alignItems: "center", paddingVertical: 12 },
});
