/**
 * @fileoverview Renders server ack error codes through i18n.
 */

import type { TFunction } from 'i18next';
import { isErrorCode, MIN_PLAYERS, type AckResponse } from '@nocturna/shared';
import i18n from '../i18n';

export function errorText(
  res: Pick<AckResponse, 'error' | 'errorParams'> | null | undefined,
  t: TFunction = i18n.t,
): string {
  const code = res?.error;
  if (isErrorCode(code)) {
    return t(`errors.${code}`, { min: MIN_PLAYERS, ...res?.errorParams });
  }
  return t('errors.fallback');
}
