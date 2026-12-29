import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TARGET_FORMATTER,
  REPLACEMENT_FORMATTER,
  TARGET_QUOTA_RENDER,
  REPLACEMENT_QUOTA_RENDER,
  patchBundleContent,
} from '../scripts/patch_client_bundle.js';

describe('patchBundleContent', () => {
  it('replaces both token formatter and quota render snippets', () => {
    const sample = `/* header */\n${TARGET_FORMATTER}\nconst x = {${TARGET_QUOTA_RENDER}};\n`;
    const patched = patchBundleContent(sample);
    assert.ok(patched.includes(REPLACEMENT_FORMATTER));
    assert.ok(patched.includes(REPLACEMENT_QUOTA_RENDER));
    assert.equal(patched.includes(TARGET_FORMATTER), false);
    assert.equal(patched.includes(TARGET_QUOTA_RENDER), false);
  });

  it('throws when expected snippets are missing', () => {
    assert.throws(() => patchBundleContent('console.log("unmatched")'), /Target formatter snippet not found/);
    assert.throws(() => patchBundleContent(TARGET_FORMATTER), /Target quota render snippet not found/);
  });
});
