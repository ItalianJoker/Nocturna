/**
 * Host “Partita Personalizzata” — manual deck composition, add missing catalog
 * roles, and create custom RoleDefinitions before kickoff.
 */

import { useMemo, useState } from 'react';
import { Minus, Plus, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  DEFAULT_ROLE_DECK,
  MIN_PLAYERS,
  ROLE_ENUMS,
  checkDealReadiness,
  effectsForAction,
  roleWinSide,
  winConditionForSide,
  withRoleEffect,
  type ActionType,
  type Faction,
  type RoleDefinition,
  type RoleEffect,
  type WakeFrequency,
  type WinSide,
} from '@nocturna/shared';
import { FieldHelp } from './FieldHelp';
import { CommitNumberInput } from './CommitInput';
import { roleText } from '../lib/roleText';

/** Factions offered for custom roles (how they look to investigations). */
const CUSTOM_FACTIONS: Faction[] = ['VILLAGE', 'IMPOSTORS', 'NEUTRAL'];

/** ON_TRIGGER needs a Master call that the engine does not expose yet. */
const CUSTOM_FREQUENCIES = ROLE_ENUMS.frequencies.filter((f) => f !== 'ON_TRIGGER');

interface CustomGamePanelProps {
  deck: RoleDefinition[];
  playerCount: number;
  onChange: (deck: RoleDefinition[]) => void;
  disabled?: boolean;
}

const DEFAULT_COLORS = [
  '#C4B5A0',
  '#3D8B7A',
  '#6B8E9F',
  '#8B6B7A',
  '#A67C52',
  '#7A8B6B',
  '#9F6B6B',
  '#6B7A9F',
];

function slugifyRoleId(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const stem = base && /^[a-z]/.test(base) ? base : `custom_${base || 'role'}`;
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${stem}_${suffix}`.slice(0, 64);
}

function defaultSideFor(faction: Faction): WinSide {
  return faction === 'IMPOSTORS' ? 'IMPOSTORS' : 'VILLAGE';
}

export function CustomGamePanel({
  deck,
  playerCount,
  onChange,
  disabled,
}: CustomGamePanelProps) {
  const { t } = useTranslation();
  const readiness = checkDealReadiness(deck, playerCount);
  const seatTotal = readiness.seats;
  const match = !readiness.ok
    ? readiness.error === 'notEnoughCards'
      ? 'short'
      : 'blocked'
    : readiness.willTrim
      ? 'over'
      : 'ok';

  const missingCatalog = useMemo(() => {
    const present = new Set(deck.map((r) => r.id));
    return DEFAULT_ROLE_DECK.filter((r) => !present.has(r.id));
  }, [deck]);

  const [addRoleId, setAddRoleId] = useState('');
  const [showCreator, setShowCreator] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customFaction, setCustomFaction] = useState<Faction>('VILLAGE');
  const [customWinsWith, setCustomWinsWith] = useState<WinSide>('VILLAGE');
  const [customDesc, setCustomDesc] = useState('');
  const [customFreq, setCustomFreq] = useState<WakeFrequency>('EVERY_NIGHT');
  const [customAction, setCustomAction] = useState<ActionType>('NONE');
  const [customEffect, setCustomEffect] = useState<RoleEffect>('NONE');
  const [customPriority, setCustomPriority] = useState(50);
  const [customCount, setCustomCount] = useState(1);
  const [customIcon, setCustomIcon] = useState('Sparkles');
  const [creatorError, setCreatorError] = useState<string | null>(null);

  const setCount = (id: string, count: number) => {
    const next = Math.max(0, Math.min(20, Math.floor(count)));
    // Count 0 leaves the party deck so the catalog role reappears in “add missing”.
    if (next <= 0) {
      onChange(deck.filter((r) => r.id !== id));
      return;
    }
    onChange(deck.map((r) => (r.id === id ? { ...r, count: next } : r)));
  };

  const removeRole = (id: string) => {
    onChange(deck.filter((r) => r.id !== id));
  };

  const addCatalogRole = () => {
    if (!addRoleId) return;
    const template = DEFAULT_ROLE_DECK.find((r) => r.id === addRoleId);
    if (!template) return;
    if (deck.some((r) => r.id === addRoleId)) return;
    const localizedName = t(`roles.${template.id}.name`, {
      defaultValue: template.name,
    });
    const localizedDesc = t(`roles.${template.id}.description`, {
      defaultValue: template.description,
    });
    onChange([
      ...deck,
      {
        ...template,
        name: localizedName,
        description: localizedDesc,
        count: Math.max(1, template.count || 1),
        wakeSchedule: { ...template.wakeSchedule },
      },
    ]);
    setAddRoleId('');
  };

  const createCustomRole = () => {
    setCreatorError(null);
    const name = customName.trim();
    if (!name) {
      setCreatorError(t('lobby.customRoleNameRequired'));
      return;
    }
    const id = slugifyRoleId(name);
    if (deck.some((r) => r.id === id)) {
      setCreatorError(t('lobby.customRoleIdClash'));
      return;
    }
    const colorHex =
      DEFAULT_COLORS[deck.length % DEFAULT_COLORS.length] ?? '#C4B5A0';
    const base: RoleDefinition = {
      id,
      name: name.slice(0, 48),
      faction: customFaction,
      description: customDesc.trim().slice(0, 500),
      colorHex,
      iconName: ROLE_ENUMS.iconNames.includes(customIcon)
        ? customIcon
        : 'Sparkles',
      winsWith: customWinsWith,
      winCondition: winConditionForSide(customWinsWith),
      count: Math.max(1, Math.min(20, customCount)),
      wakeSchedule: {
        frequency: customFreq,
        priority: Math.max(0, Math.min(999, customPriority)),
        actionType: customAction,
        timeMaskingDuration:
          customAction === 'NONE' || customAction === 'PASSIVE_INFO'
            ? 0
            : 20_000,
        ...(customAction === 'PASSIVE_INFO'
          ? { passiveInfoText: customDesc.trim().slice(0, 200) || name }
          : {}),
      },
    };
    onChange([...deck, withRoleEffect(base, customAction, customEffect)]);
    setCustomName('');
    setCustomDesc('');
    setCustomCount(1);
    setCustomPriority(50);
    setCustomAction('NONE');
    setCustomEffect('NONE');
    setCustomFreq('EVERY_NIGHT');
    setCustomFaction('VILLAGE');
    setCustomWinsWith('VILLAGE');
    setShowCreator(false);
  };

  const customEffects = effectsForAction(customAction);

  const matchClass =
    match === 'ok'
      ? 'border-[var(--nocturna-amber)]/40 bg-[var(--nocturna-amber)]/10 text-[var(--nocturna-amber)]'
      : match === 'short' || match === 'over'
        ? 'border-amber-700/40 bg-amber-950/30 text-amber-200'
        : 'border-rose-700/40 bg-rose-950/30 text-rose-200';

  return (
    <section className="animate-rise rounded-2xl border border-white/10 bg-[var(--nocturna-panel)]/80 p-3 sm:p-4">
      <header className="mb-2 flex items-center gap-2">
        <Wand2
          className="h-4 w-4 shrink-0 text-[var(--nocturna-amber)]"
          aria-hidden
        />
        <h2 className="font-display fluid-h2 text-[var(--nocturna-paper)]">
          {t('lobby.customGameTitle')}
        </h2>
      </header>
      <p className="mb-3 fluid-body text-[var(--nocturna-mist)]">
        {t('lobby.customGameHelp')}
      </p>

      <div
        className={`mb-4 rounded-xl border px-3 py-3 text-sm ${matchClass}`}
        role="status"
      >
        <p className="font-medium">
          {t('lobby.customComposition', {
            seats: seatTotal,
            players: playerCount,
          })}
        </p>
        <p className="mt-1 text-xs leading-snug opacity-90">
          {match === 'ok'
            ? t('lobby.customCompositionOk')
            : match === 'short'
              ? t('lobby.customCompositionShort')
              : match === 'over'
                ? t('lobby.customCompositionOver')
                : t(`errors.${readiness.error}`, {
                    min: MIN_PLAYERS,
                    seats: readiness.seats,
                    players: readiness.players,
                  })}
        </p>
        <FieldHelp id="help-custom-composition" label={t('help.aboutOption')}>
          {t('lobby.customCompositionHelp')}
        </FieldHelp>
      </div>

      <ul className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {deck.map((role) => {
          const displayName = roleText(t, role.id, 'name', role.name);
          const faction = t(`factions.${role.faction}`, {
            defaultValue: role.faction,
          });
          const isCustom = !DEFAULT_ROLE_DECK.some((c) => c.id === role.id);
          const side = roleWinSide(role);
          return (
            <li
              key={role.id}
              className="flex items-center gap-2 rounded-xl border border-white/5 bg-black/30 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p
                  className="truncate font-medium"
                  style={{ color: role.colorHex }}
                >
                  {displayName}
                  {isCustom ? (
                    <span className="ml-1 text-[0.65rem] uppercase tracking-wide text-stone-500">
                      {t('lobby.customBadge')}
                    </span>
                  ) : null}
                </p>
                <p className="truncate text-xs text-stone-500">
                  {faction}
                  {side && side !== role.faction
                    ? ` · ${t('lobby.customWinsWith')}: ${t(`lobby.winsWithLabel.${side}`)}`
                    : ''}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={disabled || role.count <= 0}
                  className="touch-target rounded-lg border border-white/10 p-2 text-stone-300"
                  aria-label={t('lobby.customDecrease')}
                  onClick={() => setCount(role.id, role.count - 1)}
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span
                  className="min-w-[2ch] text-center font-medium text-[var(--nocturna-paper)]"
                  aria-live="polite"
                >
                  {role.count}
                </span>
                <button
                  type="button"
                  disabled={disabled || role.count >= 20}
                  className="touch-target rounded-lg border border-white/10 p-2 text-stone-300"
                  aria-label={t('lobby.customIncrease')}
                  onClick={() => setCount(role.id, role.count + 1)}
                >
                  <Plus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  className="touch-target rounded-lg border border-white/10 p-2 text-stone-500"
                  aria-label={t('lobby.customRemove')}
                  title={t('lobby.customRemove')}
                  onClick={() => removeRole(role.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mb-4 rounded-xl border border-white/10 bg-black/20 p-3">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-stone-400">
          {t('lobby.customAddMissingTitle')}
        </p>
        <p className="mb-2 text-xs leading-snug text-stone-500">
          {t('lobby.customAddMissingHelp')}
        </p>
        {missingCatalog.length === 0 ? (
          <p className="text-sm text-stone-500">
            {t('lobby.customAddMissingEmpty')}
          </p>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-stone-400">
              {t('lobby.customAddMissingLabel')}
              <select
                disabled={disabled}
                className="field-input"
                value={addRoleId}
                onChange={(e) => setAddRoleId(e.target.value)}
              >
                <option value="">{t('lobby.customAddMissingPlaceholder')}</option>
                {missingCatalog.map((r) => (
                  <option key={r.id} value={r.id}>
                    {t(`roles.${r.id}.name`, { defaultValue: r.name })} ·{' '}
                    {t(`factions.${r.faction}`)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={disabled || !addRoleId}
              className="btn-ghost w-full sm:w-auto"
              onClick={addCatalogRole}
            >
              <Plus className="h-4 w-4" /> {t('lobby.customAddMissingAction')}
            </button>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-white/10 bg-black/20 p-3">
        <button
          type="button"
          disabled={disabled}
          className="flex w-full items-center gap-2 text-left"
          onClick={() => setShowCreator((v) => !v)}
          aria-expanded={showCreator}
        >
          <Sparkles className="h-4 w-4 shrink-0 text-[var(--nocturna-amber)]" />
          <span className="font-medium text-[var(--nocturna-paper)]">
            {t('lobby.customRoleTitle')}
          </span>
          <span className="ml-auto text-xs text-stone-500">
            {showCreator ? t('lobby.customRoleHide') : t('lobby.customRoleShow')}
          </span>
        </button>
        <p className="mt-1 text-xs leading-snug text-stone-500">
          {t('lobby.customRoleHelp')}
        </p>

        {showCreator && (
          <div className="mt-3 grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs text-stone-400 min-[380px]:col-span-2">
              {t('lobby.customRoleName')}
              <input
                className="field-input"
                value={customName}
                maxLength={48}
                disabled={disabled}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder={t('lobby.customRoleNamePlaceholder')}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-stone-400 min-[380px]:col-span-2">
              {t('lobby.customRoleDescription')}
              <textarea
                className="field-input min-h-[4.5rem] resize-y text-sm"
                value={customDesc}
                maxLength={500}
                disabled={disabled}
                onChange={(e) => setCustomDesc(e.target.value)}
                rows={3}
                placeholder={t('lobby.customRoleDescriptionPlaceholder')}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-stone-400">
              {t('lobby.customRoleFaction')}
              <select
                className="field-input"
                value={customFaction}
                disabled={disabled}
                onChange={(e) => {
                  const faction = e.target.value as Faction;
                  setCustomFaction(faction);
                  if (faction !== 'NEUTRAL') setCustomWinsWith(defaultSideFor(faction));
                }}
              >
                {CUSTOM_FACTIONS.map((f) => (
                  <option key={f} value={f}>
                    {t(`factions.${f}`)}
                  </option>
                ))}
              </select>
              <FieldHelp label={t('help.aboutOption')}>
                {t('lobby.customRoleFactionHelp')}
              </FieldHelp>
            </label>
            <label className="flex flex-col gap-1 text-xs text-stone-400">
              {t('lobby.customWinsWith')}
              <select
                className="field-input"
                data-testid="custom-wins-with"
                value={customWinsWith}
                disabled={disabled}
                onChange={(e) => setCustomWinsWith(e.target.value as WinSide)}
              >
                {ROLE_ENUMS.winSides.map((side) => (
                  <option key={side} value={side}>
                    {t(`lobby.winsWithLabel.${side}`)}
                  </option>
                ))}
              </select>
              <FieldHelp label={t('help.aboutOption')}>
                {t('lobby.customWinsWithHelp')}
              </FieldHelp>
            </label>
            <label className="flex flex-col gap-1 text-xs text-stone-400">
              {t('roles.frequency')}
              <select
                className="field-input"
                value={customFreq}
                disabled={disabled}
                onChange={(e) =>
                  setCustomFreq(e.target.value as WakeFrequency)
                }
              >
                {CUSTOM_FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {t(`roles.frequencyLabel.${f}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-stone-400">
              {t('roles.action')}
              <select
                className="field-input"
                data-testid="custom-action"
                value={customAction}
                disabled={disabled}
                onChange={(e) => {
                  const action = e.target.value as ActionType;
                  setCustomAction(action);
                  setCustomEffect(effectsForAction(action)[0]!);
                }}
              >
                {ROLE_ENUMS.actionTypes.map((a) => (
                  <option key={a} value={a}>
                    {t(`roles.actionLabel.${a}`)}
                  </option>
                ))}
              </select>
            </label>
            {customEffects.length > 1 && (
              <label className="flex flex-col gap-1 text-xs text-stone-400">
                {t('roles.effect')}
                <select
                  className="field-input"
                  data-testid="custom-effect"
                  value={customEffect}
                  disabled={disabled}
                  onChange={(e) => setCustomEffect(e.target.value as RoleEffect)}
                >
                  {customEffects.map((effect) => (
                    <option key={effect} value={effect}>
                      {t(`roles.effectLabel.${effect}`)}
                    </option>
                  ))}
                </select>
                <FieldHelp label={t('help.aboutOption')}>
                  {t('roles.effectHelp')}
                </FieldHelp>
              </label>
            )}
            <label className="flex flex-col gap-1 text-xs text-stone-400">
              {t('roles.callOrderHelpLabel')}
              <CommitNumberInput
                min={0}
                max={999}
                className="field-input"
                value={customPriority}
                disabled={disabled}
                onCommit={(n) => setCustomPriority(Math.round(n))}
              />
              <FieldHelp label={t('help.aboutOption')}>
                {t('lobby.customRolePriorityHelp')}
              </FieldHelp>
            </label>
            <label className="flex flex-col gap-1 text-xs text-stone-400">
              {t('roles.copies')}
              <CommitNumberInput
                min={1}
                max={20}
                className="field-input"
                value={customCount}
                disabled={disabled}
                onCommit={(n) => setCustomCount(Math.round(n))}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-stone-400 min-[380px]:col-span-2">
              {t('lobby.customRoleIcon')}
              <select
                className="field-input"
                value={customIcon}
                disabled={disabled}
                onChange={(e) => setCustomIcon(e.target.value)}
              >
                {ROLE_ENUMS.iconNames.map((icon) => (
                  <option key={icon} value={icon}>
                    {t(`lobby.iconLabel.${icon}`, { defaultValue: icon })}
                  </option>
                ))}
              </select>
            </label>
            {creatorError ? (
              <p className="text-sm text-rose-300 min-[380px]:col-span-2">
                {creatorError}
              </p>
            ) : null}
            <div className="min-[380px]:col-span-2">
              <button
                type="button"
                disabled={disabled}
                className="btn-primary w-full sm:w-auto"
                onClick={createCustomRole}
              >
                <Plus className="h-4 w-4" /> {t('lobby.customRoleCreate')}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
