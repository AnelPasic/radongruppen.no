import { spawnSync } from 'node:child_process';

// The neutral exporter and its demo copy/theme assertions are tested upstream.
// This site retains the component contracts and tests the actual migrated data.
const suites = [
  'badge-presentation', 'card-decorations', 'card-description', 'copy-style',
  'data-comparison', 'favicon', 'header-cta-icon', 'hero-defaults', 'hero-empty-action',
  'hero-highlights', 'optional-links', 'oslo-blueprint-cta', 'oslo-exact-baseline',
  'oslo-footer-source', 'oslo-header-nav-parity', 'oslo-hero-faq-parity',
  'oslo-pagelist-source', 'migration', 'shop',
];
const result = spawnSync(process.execPath, ['--test', ...suites.map(file => 'tests/' + file + '.test.mjs')],
  { stdio: 'inherit' });
process.exitCode = result.status ?? 1;
