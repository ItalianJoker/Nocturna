/**
 * @fileoverview Every ack error code must be translated in both client locales.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ERROR_CODES, fail, isErrorCode } from './errors.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const localesDir = path.resolve(here, '../../../client/src/locales');

describe('error codes', () => {
  for (const lng of ['it', 'en']) {
    it(`are all translated in ${lng}.json`, () => {
      const locale = JSON.parse(
        fs.readFileSync(path.join(localesDir, `${lng}.json`), 'utf8'),
      ) as { errors: Record<string, string> };
      for (const code of ERROR_CODES) {
        assert.ok(locale.errors?.[code], `${lng}: errors.${code}`);
      }
    });
  }

  it('fail() builds a typed ack and isErrorCode guards strings', () => {
    assert.deepEqual(fail('roomNotFound'), { ok: false, error: 'roomNotFound' });
    assert.deepEqual(fail('notEnoughCards', { seats: 3, players: 5 }), {
      ok: false,
      error: 'notEnoughCards',
      errorParams: { seats: 3, players: 5 },
    });
    assert.equal(isErrorCode('roomNotFound'), true);
    assert.equal(isErrorCode('Stanza non trovata.'), false);
  });
});
