#!/usr/bin/env node
// Patches upstream dashboard token-quota display formatting to show higher
// precision (3 decimals for B/M) and explicit used/total (remaining) layout.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const TARGET_FORMATTER =
  'function Hx(e){return e>=1e9?`${(e/1e9).toFixed(1)}B`:e>=1e6?`${(e/1e6).toFixed(1)}M`:e>=1e3?`${(e/1e3).toFixed(1)}K`:String(e)}';

export const REPLACEMENT_FORMATTER =
  'function Hx(e){return e>=1e9?`${(e/1e9).toFixed(3)}B`:e>=1e6?`${(e/1e6).toFixed(3)}M`:e>=1e3?`${(e/1e3).toFixed(1)}K`:String(e)}';

export const TARGET_QUOTA_RENDER =
  'children:[(0,G.jsx)(`span`,{className:`text-foreground font-medium`,children:Hx(a)}),` `,t(`models.remaining`),(0,G.jsx)(`span`,{className:`mx-1.5`,children:`·`}),o,` `,t(`models.of`),` `,Hx(n),r>0&&(0,G.jsxs)(G.Fragment,{children:[(0,G.jsx)(`span`,{className:`mx-1.5`,children:`·`}),(0,G.jsxs)(`span`,{className:`cursor-help underline decoration-dotted underline-offset-2`,title:t(`models.usedScopeHint`),children:[(0,G.jsx)(`span`,{className:`text-foreground font-medium`,children:Hx(r)}),` `,t(`models.used`)]})]})]';

export const REPLACEMENT_QUOTA_RENDER =
  'children:[(0,G.jsx)(`span`,{className:`text-foreground font-medium`,children:`${Hx(r)} / ${Hx(n)}`}),` `,`(${Hx(a)} remaining)`]';

export function patchBundleContent(content) {
  if (!content.includes(TARGET_FORMATTER)) {
    throw new Error('Target formatter snippet not found in bundle');
  }
  if (!content.includes(TARGET_QUOTA_RENDER)) {
    throw new Error('Target quota render snippet not found in bundle');
  }
  return content
    .replace(TARGET_FORMATTER, REPLACEMENT_FORMATTER)
    .replace(TARGET_QUOTA_RENDER, REPLACEMENT_QUOTA_RENDER);
}

function main() {
  const inputPath = process.argv[2] || process.env.BUNDLE_INPUT_PATH;
  const outputPath = process.argv[3] || process.env.BUNDLE_OUTPUT_PATH || inputPath;

  if (!inputPath) {
    console.error('Usage: node scripts/patch_client_bundle.js <input-bundle.js> [output-bundle.js]');
    process.exit(1);
  }

  const source = fs.readFileSync(path.resolve(inputPath), 'utf8');
  const patched = patchBundleContent(source);
  fs.writeFileSync(path.resolve(outputPath), patched, 'utf8');
  console.log(`Patched bundle written to ${outputPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
