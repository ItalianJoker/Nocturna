/**
 * Shown to players who joined after the deal: they wait for the next match.
 * Uses the stealth night styling while it is night so a queued phone never
 * glows brighter than the sleeping players' screens.
 */

import { Hourglass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SanitizedGameState } from '@nocturna/shared';
import { LanguageSwitcher } from './LanguageSwitcher';

export function QueuedScreen({ view }: { view: SanitizedGameState }) {
  const { t } = useTranslation();
  const isNight = view.phase === 'NIGHT';
  return (
    <div
      className={isNight ? 'night-stealth flex flex-col' : 'page-shell'}
      data-testid="queued-screen"
    >
      {!isNight && (
        <div className="flex justify-end">
          <LanguageSwitcher />
        </div>
      )}
      <div className="flex flex-1 flex-col items-center justify-center px-2 text-center">
        <Hourglass
          className={`mb-6 h-10 w-10 ${isNight ? 'text-zinc-800' : 'text-stone-500'}`}
          aria-hidden
        />
        <h1
          className={`font-display fluid-title ${isNight ? 'text-zinc-800' : 'text-[var(--nocturna-paper)]'}`}
        >
          {t('queue.title')}
        </h1>
        <p
          className={`mt-4 max-w-prose fluid-body ${isNight ? 'night-active-text' : 'text-stone-400'}`}
        >
          {t('queue.body')}
        </p>
        <p className={`mt-4 fluid-label ${isNight ? 'text-zinc-800' : 'text-stone-600'}`}>
          {t('queue.phase', { phase: t(`phases.${view.phase}`) })}
        </p>
      </div>
    </div>
  );
}
