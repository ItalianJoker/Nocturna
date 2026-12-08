/**
 * @fileoverview OLED-black stealth night screen — mobile-first + i18n.
 */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SanitizedGameState } from '@nocturna/shared';
import { getSocket } from '../lib/socket';
import { errorText } from '../lib/errors';
import { roleText } from '../lib/roleText';
import { useAppStore } from '../store/appStore';
import { formatMs, useServerCountdown } from '../hooks/useServerCountdown';

interface NightScreenProps {
  view: SanitizedGameState;
}

export function NightScreen({ view }: NightScreenProps) {
  const { t } = useTranslation();
  const night = view.night;
  const remaining = useServerCountdown(view.phaseEndsAt, view.serverNow);
  const setToast = useAppStore((s) => s.setToast);
  const turnId = night?.currentTurn?.turnId ?? null;
  const [selection, setSelection] = useState<{ turnId: string | null; id: string | null }>({
    turnId: null,
    id: null,
  });
  const selected = selection.turnId === turnId ? selection.id : null;
  const setSelected = (id: string) => setSelection({ turnId, id });
  const [busy, setBusy] = useState(false);

  const isAwake = night?.isAwake && night.currentTurn;
  const turn = night?.currentTurn ?? null;
  const roleName = turn ? roleText(t, turn.roleId, 'name', turn.roleName) : '';
  const wakePrompt = turn
    ? roleText(t, turn.roleId, 'wakePrompt', turn.wakePrompt) ||
      t('night.defaultPrompt', { role: roleName })
    : '';
  const passiveInfo = turn
    ? roleText(t, turn.roleId, 'passiveInfoText', turn.passiveInfoText)
    : '';

  const submit = (targetPlayerId?: string | null, confirm?: boolean) => {
    if (!night?.currentTurn || busy || night.currentTurn.hasSubmitted) return;
    setBusy(true);
    getSocket().emit(
      'night:submitAction',
      {
        turnId: night.currentTurn.turnId,
        targetPlayerId: targetPlayerId ?? undefined,
        confirm,
      },
      (res) => {
        setBusy(false);
        // Errors are shown only to this (awake) player and never at full brightness.
        if (!res?.ok) setToast({ level: 'warn', message: errorText(res, t) });
      },
    );
  };

  return (
    <div className="night-stealth flex flex-col">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-2 fluid-label text-zinc-700">
        <span>{t('night.brand')}</span>
        <span>{t('night.nightLabel', { n: view.nightNumber })}</span>
        {view.phaseEndsAt ? (
          <span className="tabular-nums">{formatMs(remaining)}</span>
        ) : (
          <span>—</span>
        )}
      </header>

      {!isAwake ? (
        <div className="flex flex-1 flex-col items-center justify-center px-1 text-center">
          <div className="relative mb-8 h-20 w-20 sm:h-24 sm:w-24">
            <div className="animate-pulse-ring absolute inset-0 rounded-full border border-zinc-900" />
            <div className="absolute inset-3 rounded-full border border-zinc-900/80" />
          </div>
          <p className="font-display animate-breathe fluid-title tracking-wide text-zinc-800">
            {t('night.villageSleeps')}
          </p>
          <p className="night-active-text mt-4 max-w-[18rem] fluid-body leading-relaxed">
            {t('night.sleepHint')}
          </p>
        </div>
      ) : (
        <div className="animate-rise flex min-h-0 flex-1 flex-col">
          <p className="fluid-label text-zinc-700">
            {t('night.awake', { role: roleName })}
          </p>
          <h1 className="font-display night-active-text mt-3 fluid-title leading-tight">
            {wakePrompt}
          </h1>
          {passiveInfo && (
            <p className="mt-4 fluid-body text-zinc-700">{passiveInfo}</p>
          )}

          {night!.currentTurn!.hasSubmitted ? (
            <p className="mt-10 fluid-body text-zinc-700">
              {t('night.submitted')}
            </p>
          ) : (
            <>
              {(night!.currentTurn!.actionType === 'SINGLE_TARGET' ||
                night!.currentTurn!.actionType === 'INSPECT_TARGET' ||
                night!.currentTurn!.actionType === 'FACTION_VOTE') && (
                <ul className="list-pane mt-6 flex flex-col gap-2">
                  {night!.currentTurn!.eligibleTargets.map((tgt) => {
                    const tally =
                      night!.currentTurn!.factionVoteTally[tgt.id] ?? 0;
                    const isSelected = selected === tgt.id;
                    return (
                      <li key={tgt.id}>
                        <button
                          type="button"
                          className={`night-control touch-target flex w-full items-center justify-between rounded-lg border px-4 py-3 text-left fluid-body transition ${
                            isSelected ? 'selected' : ''
                          }`}
                          onClick={() => setSelected(tgt.id)}
                        >
                          <span className="truncate pr-2">
                            {tgt.displayName}
                            {tgt.id === view.you.playerId ? ` ${t('night.youSuffix')}` : ''}
                          </span>
                          {night!.currentTurn!.actionType === 'FACTION_VOTE' &&
                            tally > 0 && (
                              <span className="shrink-0 text-xs text-zinc-600">
                                {tally}
                              </span>
                            )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="mt-auto pt-6">
                {night!.currentTurn!.actionType === 'PASSIVE_INFO' ? (
                  <button
                    type="button"
                    disabled={busy}
                    className="night-control touch-target w-full rounded-lg border py-3 fluid-body"
                    onClick={() => submit(null, true)}
                  >
                    {t('night.understood')}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!selected || busy}
                    className="night-control touch-target w-full rounded-lg border py-3 fluid-body disabled:opacity-40"
                    onClick={() => submit(selected)}
                  >
                    {t('night.confirm')}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
