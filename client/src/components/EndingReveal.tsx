/**
 * End-of-match reveal shared by players (DayFlow) and the Master dashboard:
 * localised outcome, every role, and who won with their team.
 */

import { Crown } from 'lucide-react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { SanitizedGameState } from '@nocturna/shared';
import { roleText } from '../lib/roleText';

type Ending = NonNullable<SanitizedGameState['ending']>;

export function endingSummaryText(t: TFunction, ending: Ending | null): string {
  if (!ending) return t('day.endedFallback');
  const faction = ending.winningFaction;
  if (faction === 'VILLAGE' || faction === 'IMPOSTORS' || faction === 'NONE') {
    return t(`ending.${faction}`);
  }
  if (faction) {
    const names = ending.reveal
      .filter((r) => ending.winningPlayerIds.includes(r.playerId))
      .map((r) => r.displayName)
      .join(', ');
    return t('ending.independent', { names });
  }
  return t('day.endedFallback');
}

export function EndingReveal({ ending }: { ending: Ending | null }) {
  const { t } = useTranslation();
  const rows = [...(ending?.reveal ?? [])].sort(
    (a, b) => Number(b.isWinner) - Number(a.isWinner),
  );
  return (
    <ul className="scroll-stack space-y-2" data-testid="ending-reveal">
      {rows.map((r) => (
        <li
          key={r.playerId}
          className={`flex min-h-[var(--touch-min)] items-center justify-between gap-2 rounded-xl border px-4 py-3 fluid-body ${
            r.isWinner
              ? 'border-[var(--nocturna-amber)]/40 bg-[var(--nocturna-amber)]/10'
              : 'border-white/10 bg-black/30'
          }`}
        >
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 truncate">
              {r.isWinner && (
                <Crown
                  className="h-3.5 w-3.5 shrink-0 text-[var(--nocturna-amber)]"
                  aria-label={t('day.winner')}
                />
              )}
              <span className="truncate">{r.displayName}</span>
            </span>
            <span className="mt-0.5 block truncate text-xs text-stone-500">
              {roleText(t, r.roleId, 'name', r.roleName)} ·{' '}
              {t(`factions.${r.faction}`, { defaultValue: r.faction })}
              {r.winsWith && r.winsWith !== r.faction
                ? ` · ${t('lobby.customWinsWith')}: ${t(`factions.${r.winsWith}`)}`
                : ''}
            </span>
          </span>
          <span className="flex shrink-0 flex-col items-end text-xs">
            {r.isWinner && (
              <span className="text-[var(--nocturna-amber)]">{t('day.winner')}</span>
            )}
            <span className={r.survived ? 'text-emerald-500' : 'text-stone-600'}>
              {r.survived ? t('day.alive') : t('day.dead')}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
