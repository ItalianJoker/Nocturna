/**
 * @fileoverview Press-and-hold role reveal — i18n.
 */

import { useRef, useState } from 'react';
import {
  Axe,
  Bell,
  Bird,
  Drama,
  Ear,
  Eye,
  Fingerprint,
  Flame,
  Gavel,
  GitBranch,
  Moon,
  ScanSearch,
  Shield,
  ShieldCheck,
  Sparkles,
  Split,
  Sword,
  UserX,
  Users,
  Wand2,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SanitizedGameState } from '@nocturna/shared';
import { getSocket } from '../lib/socket';
import { errorText } from '../lib/errors';
import { roleText } from '../lib/roleText';
import { selectIsMasterView, useAppStore } from '../store/appStore';
import { MasterDashboard } from './MasterDashboard';
import { LanguageSwitcher } from './LanguageSwitcher';

const ICONS: Record<string, LucideIcon> = {
  Users,
  Shield,
  ShieldCheck,
  Eye,
  ScanSearch,
  Bell,
  Moon,
  UserX,
  Sword,
  Drama,
  Sparkles,
  GitBranch,
  Ear,
  Wand2,
  Gavel,
  Axe,
  Split,
  Fingerprint,
  Bird,
  Flame,
};

interface RoleRevealProps {
  view: SanitizedGameState;
}

export function RoleReveal({ view }: RoleRevealProps) {
  const { t } = useTranslation();
  const storeView = useAppStore((s) => s.view);
  const isHost = view.players.some(
    (p) => p.id === view.you.playerId && p.isHost,
  );

  if (storeView && selectIsMasterView(storeView)) {
    return <MasterDashboard view={storeView} />;
  }

  const roleId = view.you.roleId;
  // Host-edited deck text wins; stock catalog text follows the viewer's locale.
  const roleName = roleText(t, roleId, 'name', view.you.roleName);
  const roleDesc = roleText(t, roleId, 'description', view.you.roleDescription);
  const factionLabel = view.you.faction
    ? t(`factions.${view.you.faction}`)
    : '';
  const winsWithLabel = view.you.winsWith
    ? t('reveal.winsWith', { side: t(`factions.${view.you.winsWith}`) })
    : roleId
      ? t('reveal.independent')
      : '';

  return (
    <div className="page-shell">
      <div className="flex justify-end">
        <LanguageSwitcher />
      </div>
      <p className="fluid-label text-stone-500">{t('phases.ROLE_REVEAL')}</p>
      <h1 className="font-display fluid-title mt-2">{t('reveal.title')}</h1>
      <p className="mt-2 fluid-body text-stone-400">{t('reveal.hint')}</p>
      <HoldToReveal
        colorHex={view.you.colorHex}
        iconName={view.you.iconName}
        roleName={roleName}
        roleDesc={roleDesc}
        factionLabel={factionLabel}
        winsWithLabel={winsWithLabel}
        holdLabel={t('reveal.hold')}
      />
      {isHost && (
        <button
          type="button"
          className="btn-primary mt-auto"
          onClick={() =>
            getSocket().emit('game:beginNight', {}, (res) => {
              if (!res?.ok) {
                useAppStore
                  .getState()
                  .setToast({ level: 'error', message: errorText(res, t) });
              }
            })
          }
        >
          {t('reveal.beginNight')}
        </button>
      )}
      {!isHost && (
        <p className="mt-auto text-center fluid-body text-stone-500">
          {t('reveal.waitingHost')}
        </p>
      )}
    </div>
  );
}

function HoldToReveal({
  colorHex,
  iconName,
  roleName,
  roleDesc,
  factionLabel,
  winsWithLabel,
  holdLabel,
}: {
  colorHex: string | null;
  iconName: string | null;
  roleName: string | null;
  roleDesc: string | null;
  factionLabel: string;
  winsWithLabel: string;
  holdLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | null>(null);
  const Icon = ICONS[iconName ?? 'Users'] ?? Users;

  const start = () => {
    timer.current = window.setTimeout(() => setOpen(true), 280);
  };
  const end = () => {
    if (timer.current) window.clearTimeout(timer.current);
    setOpen(false);
  };

  return (
    <button
      type="button"
      className="animate-rise relative mt-8 flex min-h-[min(58vw,16rem)] w-full select-none flex-col items-center justify-center rounded-3xl border border-white/10 bg-gradient-to-b from-[#1a1014] to-black p-5 touch-none sm:min-h-64"
      onPointerDown={start}
      onPointerUp={end}
      onPointerLeave={end}
      onPointerCancel={end}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={holdLabel}
    >
      {!open ? (
        <>
          <div className="animate-breathe rounded-full border border-white/10 p-5 sm:p-6">
            <Moon className="h-9 w-9 text-stone-600 sm:h-10 sm:w-10" />
          </div>
          <p className="mt-5 fluid-body text-stone-500">{holdLabel}</p>
        </>
      ) : (
        <div className="animate-rise max-w-full px-1 text-center">
          <Icon
            className="mx-auto h-10 w-10 sm:h-12 sm:w-12"
            style={{ color: colorHex ?? '#aaa' }}
          />
          <p
            className="font-display fluid-title mt-3 break-words"
            style={{ color: colorHex ?? undefined }}
          >
            {roleName}
          </p>
          <p className="mt-1 fluid-label text-stone-500">{factionLabel}</p>
          {winsWithLabel && (
            <p className="mt-1 text-xs text-stone-400">{winsWithLabel}</p>
          )}
          <p className="mt-3 fluid-body leading-relaxed text-stone-400">
            {roleDesc}
          </p>
        </div>
      )}
    </button>
  );
}
