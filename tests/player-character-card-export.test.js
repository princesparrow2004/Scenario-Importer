'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const html = fs.readFileSync(path.join(__dirname, '..', 'ST_Card_Nexus_Builder_v3.30.html'), 'utf8');

function extractFunction(name) {
  const start = html.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing function: ${name}`);
  const open = html.indexOf('{', start);
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let i = open; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return html.slice(start, i + 1);
  }
  throw new Error(`unterminated function: ${name}`);
}

const source = [
  extractFunction('parsePlayerSheetToState'),
  extractFunction('buildPlayerCharacterCardDescription')
].join('\\n');
const context = {};
vm.runInNewContext(source + '\\nglobalThis.buildPlayerCharacterCardDescription = buildPlayerCharacterCardDescription;', context);

test('player sheet is embedded in standard and master card descriptions when absent from lorebook', () => {
  const sheet = 'Name: Julian Cross\\nAge: 18\\nAppearance: 175 cm, lean and athletic.';
  const description = context.buildPlayerCharacterCardDescription('Scenario overview', sheet, []);
  assert.match(description, /Scenario overview/);
  assert.match(description, /Julian Cross/);
  assert.match(description, /175 cm, lean and athletic/);
});

test('same-name lorebook entry prevents duplicate player-sheet embedding', () => {
  const sheet = 'Name: Julian Cross\\nAppearance: 175 cm, lean and athletic.';
  const description = context.buildPlayerCharacterCardDescription('Scenario overview', sheet, [
    { entryName: 'Julian Cross', category: 'Character', content: 'Existing player profile.' }
  ]);
  assert.equal(description, 'Scenario overview');
});

test('different lorebook entries do not suppress the player profile', () => {
  const sheet = 'Name: Julian Cross\\nAppearance: 175 cm, lean and athletic.';
  const description = context.buildPlayerCharacterCardDescription('Scenario overview', sheet, [
    { entryName: 'Hana', category: 'Character', content: 'NPC profile.' }
  ]);
  assert.match(description, /Julian Cross/);
});

test('empty player sheet leaves the scenario description unchanged', () => {
  assert.equal(context.buildPlayerCharacterCardDescription('Scenario overview', '', []), 'Scenario overview');
});
