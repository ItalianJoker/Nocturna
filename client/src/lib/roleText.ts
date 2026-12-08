/**
 * @fileoverview Localises catalog role text without overriding Host edits.
 *
 * Decks carry role text in the language the Host had when the deck was
 * built. For catalog roles whose text is still the stock wording (in any
 * supported language), we render the viewer's locale instead; anything the
 * Host actually rewrote is shown verbatim.
 */

import type { TFunction } from 'i18next';
import { DEFAULT_ROLE_DECK, type RoleDefinition } from '@nocturna/shared';
import i18n from '../i18n';

export type RoleTextField = 'name' | 'description' | 'wakePrompt' | 'passiveInfoText';

const CATALOG = new Map(DEFAULT_ROLE_DECK.map((r) => [r.id, r]));
const LANGUAGES = ['it', 'en'] as const;

function catalogValue(role: RoleDefinition, field: RoleTextField): string | undefined {
  if (field === 'name' || field === 'description') return role[field];
  return role.wakeSchedule[field];
}

/** True when `value` is the stock catalog text for this role and field. */
export function isStockRoleText(
  roleId: string,
  field: RoleTextField,
  value: string | null | undefined,
): boolean {
  const role = CATALOG.get(roleId);
  if (!role) return false;
  const v = value?.trim() ?? '';
  if (!v) return true;
  if (v === catalogValue(role, field)) return true;
  return LANGUAGES.some(
    (lng) => i18n.getFixedT(lng)(`roles.${roleId}.${field}`, { defaultValue: '' }) === v,
  );
}

/**
 * Text to display for a role field: the viewer's translation for untouched
 * catalog text, otherwise the deck text as-is.
 */
export function roleText(
  t: TFunction,
  roleId: string | null | undefined,
  field: RoleTextField,
  value: string | null | undefined,
): string {
  const v = value ?? '';
  if (!roleId || !isStockRoleText(roleId, field, v)) return v;
  return t(`roles.${roleId}.${field}`, { defaultValue: v });
}

/** Rewrites untouched catalog name / description into the current locale. */
export function localizeStockRoles(
  deck: RoleDefinition[],
  t: TFunction,
): RoleDefinition[] {
  return deck.map((r) => ({
    ...r,
    name: roleText(t, r.id, 'name', r.name),
    description: roleText(t, r.id, 'description', r.description),
    wakeSchedule: { ...r.wakeSchedule },
  }));
}
