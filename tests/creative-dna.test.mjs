import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Creative DNA ships in exported starter and is wired to both agent entrypoints', () => {
  const dna = source('coordination/CREATIVE-DNA.md');
  const agents = source('AGENTS.md');
  const voice = source('coordination/AGENT-VOICE-INSTRUCTIONS.md');
  const exporter = source('scripts/create-site.mjs');

  assert.match(dna, /OWNER-liked wording/);
  assert.match(dna, /smallest correction/);
  assert.match(dna, /do not automatically rewrite/i);
  assert.match(agents, /coordination\/CREATIVE-DNA\.md/);
  assert.match(voice, /coordination\/CREATIVE-DNA\.md/);
  assert.match(voice, /Creative Preservation Gate/);
  assert.match(exporter, /coordination\/CREATIVE-DNA\.md/);
});

test('Creative DNA cannot silently override safety or project brand authority', () => {
  const dna = source('coordination/CREATIVE-DNA.md');
  const voice = source('coordination/AGENT-VOICE-INSTRUCTIONS.md');
  assert.match(dna, /Never transplant Optimalisering Oslo/);
  assert.match(dna, /invent results, prices, credentials, urgency or guarantees/);
  assert.match(voice, /prices, contracts, proof\/results/);
});
