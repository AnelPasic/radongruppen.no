import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('Full-Hero clarity allows a memorable indirect H1 when service context is explicit',()=>{
 const h1=read('coordination/H1-LAB.md');
 const voice=read('coordination/AGENT-VOICE-INSTRUCTIONS.md');
 assert.match(h1,/complete Hero/);
 assert.match(voice,/H1, eyebrow, support, SEO title and page together/);
 assert.doesNotMatch(h1,/Read the H1 \*\*alone\*\*/);
 assert.doesNotMatch(voice,/restrained wit|humor rare/);
 assert.match(h1,/no fixed quota/);
 assert.doesNotMatch(h1,/6–10/);
});

test('Creative authority, profit-first copy, copy QA and preserved brand scope stay wired',()=>{
 const agents=read('AGENTS.md');
 const voice=read('coordination/AGENT-VOICE-INSTRUCTIONS.md');
 const dna=read('coordination/CREATIVE-DNA.md');
 const style=read('coordination/COPY-STYLE.md');
 const pkg=JSON.parse(read('package.json'));
 assert.match(agents,/AGENT-VOICE-INSTRUCTIONS\.md/);
 assert.match(voice,/Creative Preservation Gate/);
 assert.match(voice,/Creative Concept Gate/);
 assert.match(voice,/buyer make more money/);
 assert.match(voice,/prices, contracts, proof\/results/);
 assert.match(dna,/OWNER-liked wording/);
 assert.match(style,/Hard punctuation rules/);
 assert.match(pkg.scripts.verify,/qa:copy/);
});

test('Presets stay configurable and starter remains brand-neutral',()=>{
 const cfg=JSON.parse(read('coordination/CONTENT-TONE.json'));
 const profile=read('coordination/CONTENT-VOICE-PROFILE.md');
 assert.equal(cfg.defaultPreset,'balansert');
 assert.equal(cfg.heroPreset,'inherit');
 assert.match(profile,/spisspluskomiskplus/);
 assert.match(profile,/spissplushysterisk/);
 assert.match(read('coordination/CREATIVE-DNA.md'),/Never transplant Optimalisering Oslo/);
});
