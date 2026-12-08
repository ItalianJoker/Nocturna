/**
 * @fileoverview Host panel to reorder night call sequence and edit frequencies.
 *
 * Edits operate on a local draft deck; persistence goes through
 * `lobby:updateDeck` so the server remains authoritative. Changing the
 * action re-derives the resolution band and effect flags, so a role can
 * never end up "inspecting" with a protection band.
 */

import {
  ArrowDown,
  ArrowUp,
  Moon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  effectsForAction,
  roleEffect,
  withRoleEffect,
  type ActionType,
  type RoleDefinition,
  type RoleEffect,
  type WakeFrequency,
} from '@nocturna/shared';
import { FieldHelp } from './FieldHelp';
import { CommitNumberInput } from './CommitInput';
import { roleText } from '../lib/roleText';

const FREQUENCIES: WakeFrequency[] = [
  'EVERY_NIGHT',
  'FIRST_NIGHT_ONLY',
  'ODD_NIGHTS',
  'EVEN_NIGHTS',
];

const ACTIONS: ActionType[] = [
  'NONE',
  'SINGLE_TARGET',
  'FACTION_VOTE',
  'INSPECT_TARGET',
  'PASSIVE_INFO',
];

interface RoleScheduleEditorProps {
  deck: RoleDefinition[];
  onChange: (deck: RoleDefinition[]) => void;
  disabled?: boolean;
}

export function RoleScheduleEditor({
  deck,
  onChange,
  disabled,
}: RoleScheduleEditorProps) {
  const { t } = useTranslation();
  const sorted = [...deck].sort(
    (a, b) => a.wakeSchedule.priority - b.wakeSchedule.priority,
  );

  const replace = (id: string, fn: (role: RoleDefinition) => RoleDefinition) => {
    onChange(deck.map((r) => (r.id === id ? fn(r) : r)));
  };

  const update = (id: string, patch: Partial<RoleDefinition['wakeSchedule']> & { count?: number }) => {
    if (patch.count !== undefined && patch.count <= 0) {
      // Leave the party deck — Host can re-add via Partita Personalizzata.
      onChange(deck.filter((r) => r.id !== id));
      return;
    }
    replace(id, (r) => {
      const { count, ...wake } = patch;
      return {
        ...r,
        count: count ?? r.count,
        wakeSchedule: { ...r.wakeSchedule, ...wake },
      };
    });
  };

  const setAction = (id: string, actionType: ActionType) =>
    replace(id, (r) => withRoleEffect(r, actionType));

  const setEffect = (id: string, effect: RoleEffect) =>
    replace(id, (r) => withRoleEffect(r, r.wakeSchedule.actionType, effect));

  const move = (id: string, dir: -1 | 1) => {
    const order = sorted.map((r) => r.id);
    const idx = order.indexOf(id);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= order.length) return;
    const a = sorted[idx]!;
    const b = sorted[swap]!;
    onChange(
      deck.map((r) => {
        if (r.id === a.id) {
          return {
            ...r,
            wakeSchedule: { ...r.wakeSchedule, priority: b.wakeSchedule.priority },
          };
        }
        if (r.id === b.id) {
          return {
            ...r,
            wakeSchedule: { ...r.wakeSchedule, priority: a.wakeSchedule.priority },
          };
        }
        return r;
      }),
    );
  };

  return (
    <section className="animate-rise rounded-2xl border border-white/10 bg-[var(--nocturna-panel)]/80 p-3 sm:p-4">
      <header className="mb-3 flex items-center gap-2">
        <Moon className="h-4 w-4 shrink-0 text-[var(--nocturna-amber)]" />
        <h2 className="font-display fluid-h2 text-[var(--nocturna-paper)]">
          {t('roles.editorTitle')}
        </h2>
      </header>
      <p className="mb-4 fluid-body text-[var(--nocturna-mist)]">
        {t('roles.editorHelp')}
      </p>
      <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {sorted.map((role) => {
          const freqHelpId = `freq-help-${role.id}`;
          const actionHelpId = `action-help-${role.id}`;
          const effectHelpId = `effect-help-${role.id}`;
          const maskHelpId = `mask-help-${role.id}`;
          const copiesHelpId = `copies-help-${role.id}`;
          const effects = effectsForAction(role.wakeSchedule.actionType);
          // Legacy decks may still carry ON_TRIGGER; keep it visible only for them.
          const frequencies = FREQUENCIES.includes(role.wakeSchedule.frequency)
            ? FREQUENCIES
            : [...FREQUENCIES, role.wakeSchedule.frequency];
          return (
            <li
              key={role.id}
              className="rounded-xl border border-white/5 bg-black/30 p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p
                    className="truncate font-medium"
                    style={{ color: role.colorHex }}
                  >
                    {roleText(t, role.id, 'name', role.name)}
                  </p>
                  <p className="text-xs text-stone-500">
                    {t(`factions.${role.faction}`, { defaultValue: role.faction })} ·{' '}
                    {t('roles.callOrderShort', {
                      n: role.wakeSchedule.priority,
                    })}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    disabled={disabled}
                    className="touch-target rounded-lg border border-white/10 p-2 text-stone-400"
                    onClick={() => move(role.id, -1)}
                    aria-label={t('roles.raisePriority')}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    className="touch-target rounded-lg border border-white/10 p-2 text-stone-400"
                    onClick={() => move(role.id, 1)}
                    aria-label={t('roles.lowerPriority')}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <FieldHelp label={t('roles.callOrderHelpLabel')}>
                {t('roles.raisePriorityHelp')}
              </FieldHelp>
              <div className="mt-3 grid grid-cols-1 gap-2 text-xs min-[380px]:grid-cols-2 xl:grid-cols-4">
                <label className="flex flex-col gap-1 text-stone-400">
                  {t('roles.frequency')}
                  <select
                    disabled={disabled}
                    className="field-input"
                    value={role.wakeSchedule.frequency}
                    aria-describedby={freqHelpId}
                    onChange={(e) =>
                      update(role.id, {
                        frequency: e.target.value as WakeFrequency,
                      })
                    }
                  >
                    {frequencies.map((f) => (
                      <option key={f} value={f}>
                        {t(`roles.frequencyLabel.${f}`)}
                      </option>
                    ))}
                  </select>
                  <FieldHelp id={freqHelpId} label={t('help.aboutOption')}>
                    {t(`roles.frequencyHelp.${role.wakeSchedule.frequency}`)}
                  </FieldHelp>
                </label>
                <label className="flex flex-col gap-1 text-stone-400">
                  {t('roles.action')}
                  <select
                    disabled={disabled}
                    className="field-input"
                    value={role.wakeSchedule.actionType}
                    aria-describedby={actionHelpId}
                    onChange={(e) =>
                      setAction(role.id, e.target.value as ActionType)
                    }
                  >
                    {ACTIONS.map((a) => (
                      <option key={a} value={a}>
                        {t(`roles.actionLabel.${a}`)}
                      </option>
                    ))}
                  </select>
                  <FieldHelp id={actionHelpId} label={t('help.aboutOption')}>
                    {t(`roles.actionHelp.${role.wakeSchedule.actionType}`)}
                  </FieldHelp>
                </label>
                {effects.length > 1 && (
                  <label className="flex flex-col gap-1 text-stone-400">
                    {t('roles.effect')}
                    <select
                      disabled={disabled}
                      className="field-input"
                      value={roleEffect(role)}
                      aria-describedby={effectHelpId}
                      onChange={(e) =>
                        setEffect(role.id, e.target.value as RoleEffect)
                      }
                    >
                      {effects.map((effect) => (
                        <option key={effect} value={effect}>
                          {t(`roles.effectLabel.${effect}`)}
                        </option>
                      ))}
                    </select>
                    <FieldHelp id={effectHelpId} label={t('help.aboutOption')}>
                      {t('roles.effectHelp')}
                    </FieldHelp>
                  </label>
                )}
                <label className="flex flex-col gap-1 text-stone-400">
                  {t('roles.copies')}
                  <CommitNumberInput
                    min={0}
                    max={20}
                    disabled={disabled}
                    className="field-input"
                    value={role.count}
                    aria-describedby={copiesHelpId}
                    onCommit={(n) => update(role.id, { count: Math.round(n) })}
                  />
                  <FieldHelp id={copiesHelpId} label={t('help.aboutOption')}>
                    {t('roles.copiesHelp')}
                  </FieldHelp>
                </label>
                <label className="flex flex-col gap-1 text-stone-400">
                  {t('roles.maskingMs')}
                  <CommitNumberInput
                    min={0}
                    max={600_000}
                    step={1000}
                    disabled={disabled}
                    className="field-input"
                    value={role.wakeSchedule.timeMaskingDuration}
                    aria-describedby={maskHelpId}
                    onCommit={(n) =>
                      update(role.id, { timeMaskingDuration: Math.round(n) })
                    }
                  />
                  <FieldHelp id={maskHelpId} label={t('help.aboutOption')}>
                    {t('roles.maskingHelp')}
                  </FieldHelp>
                </label>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
