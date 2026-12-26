import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';

const html = readFileSync(new URL('../ST_Card_Nexus_Builder_v3.30.html', import.meta.url), 'utf8');
const scriptStart = html.indexOf('<script>');
const scriptEnd = html.lastIndexOf('</script>');
const script = scriptStart >= 0 && scriptEnd > scriptStart ? html.slice(scriptStart + 8, scriptEnd) : '';
assert.ok(script, 'inline application script exists');

function element() {
  return {
    value: '', checked: false, disabled: false, files: [], style: {}, dataset: {},
    classList: { add() {}, remove() {}, contains() { return false; } },
    addEventListener() {}, appendChild() {}, removeChild() {}, setAttribute() {}, getAttribute() { return null; },
    closest() { return null; }, focus() {}, click() {}, remove() {}, innerHTML: '', textContent: ''
  };
}
function createHarness() {
  const elements = new Map();
  const document = {
    getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
    createElement() { return element(); },
    querySelectorAll() { return []; },
    body: element()
  };
  const context = {
    document, console, URL, Blob, TextEncoder, Uint8Array, DataView, ArrayBuffer,
    AbortController, setTimeout, clearTimeout,
    fetch: async () => ({ ok: false, status: 404, headers: { get: () => '' }, arrayBuffer: async () => new ArrayBuffer(0) }),
    Date, Math, JSON, Map, Set, WeakSet, Array, Object, String, Number, RegExp, Promise, Error,
    encodeURIComponent, decodeURIComponent, parseInt, btoa: value => Buffer.from(value, 'binary').toString('base64'), Image: function Image() {},
    MutationObserver: class { observe() {} disconnect() {} }
  };
  context.window = context;
  const exposed = `
    globalThis.__api = {
      setup(scenario, chat, persona) {
        loadedJson = scenario; loadedChatJson = chat || null; detectedApiMain = {};
        nameInput.value = scenario.exportMeta?.title || 'Test Scenario';
        firstMesInput.value = ''; descInput.value = ''; personalityInput.value = ''; scenarioInput.value = '';
        mesExampleInput.value = ''; systemPromptInput.value = ''; postHistoryInput.value = '';
        personaSheetInput.value = persona || ''; creatorNotesInput.value = ''; embedAutoAvatarRegexChk.checked = false;
      },
      loadScenario(scenario) {
        loadedJson = scenario; loadedChatJson = null; loadedFileName = 'Harness_Scenario';
        nameInput.value = scenario.exportMeta?.title || 'Harness Scenario';
        updateCombinedPreview();
      },
      isDisabled(id) { return document.getElementById(id).disabled; },
      buildNif(options) { return buildNexusMemoryV2Nif(options || {}); },
      buildCard(options) { return buildStV2CardData(options || {}); },
      populateEditorFields(name) { populateEditorFields(name); },
      getDescription() { return descInput.value; },
      setCardFields(fields = {}) {
        if ('description' in fields) descInput.value = fields.description;
        if ('firstMes' in fields) firstMesInput.value = fields.firstMes;
        if ('personality' in fields) personalityInput.value = fields.personality;
        if ('scenario' in fields) scenarioInput.value = fields.scenario;
        if ('example' in fields) mesExampleInput.value = fields.example;
        if ('systemPrompt' in fields) systemPromptInput.value = fields.systemPrompt;
        if ('postHistory' in fields) postHistoryInput.value = fields.postHistory;
        if ('creatorNotes' in fields) creatorNotesInput.value = fields.creatorNotes;
      },
      checksum: computeScenarioNifChecksum,
      buildZip: buildStoredZip,
      buildIcaManifest: buildIcaPackageManifest,
      validateIcaFiles: validateIcaPackageFiles,
      buildRisuScripts: buildRisuAICustomScripts,
      buildAutoScopedRegexes,
      toWorldInfo: toStandaloneWorldInfo,
      buildAventura(options) { return buildAventuraStoryExport(options || {}); },
      buildRisuCard(card, assets) { return buildRisuAICharacterCardV3(card, assets); },
      buildRisuCharXFiles(card, cover, assets) { return buildRisuAICharXFiles(card, cover, assets); },
      buildRisuPngCard(card, cover, assets) { return buildRisuAIPngCardBytes(card, cover, assets); },
      bytesToBase64: aventuraBytesToBase64
    };
  `;
  new Script(script + exposed).runInNewContext(context);
  return context.__api;
}

test('application script parses and legacy memory output is absent', () => {
  assert.doesNotThrow(() => new Script(script));
  for (const legacyToken of ['buildNexusMemoryData', 'classifyNexusTier', 'chatMemory.tiers', '_NexusMemory.json']) {
    assert.equal(script.includes(legacyToken), false, `legacy token removed: ${legacyToken}`);
  }
  assert.ok(script.includes("format: 'nexus-interchange'"));
  assert.ok(script.includes('ica/manifest.json'));
  assert.ok(script.includes('Download Complete ICA Package'));
  assert.ok(html.includes('id="aventuraBtn"'));
  assert.ok(script.includes("zipOutputMode = 'aventura'"));
  assert.ok(script.includes("version: '1.12.0'"));
});


test('loading a scenario enables every export button, including the ICA-only ZIP button', () => {
  const api = createHarness();
  const scenario = {
    exportMeta: { title: 'Harness Scenario', site: 'FixtureSite', url: 'https://fixture.invalid/scenario/1' },
    scenarioRoot: { title: 'Harness Scenario', description: 'A minimal scenario loaded through the application harness.' },
    fullLoreAndCharacters: []
  };
  api.loadScenario(scenario);
  for (const id of [
    'convertBtn', 'jsonCardBtn', 'masterPngBtn', 'masterJsonBtn',
    'nexusBtn', 'zipBtn', 'aventuraBtn', 'risuCharxBtn', 'risuPngBtn', 'icaOnlyZipBtn'
  ]) {
    assert.equal(api.isDisabled(id), false, `${id} is enabled after a scenario loads`);
  }
});

test('ZIP image capture processes entries in batches of 20 with bounded concurrency', () => {
  assert.ok(script.includes('const ZIP_IMAGE_BATCH_SIZE = 20;'));
  assert.ok(script.includes('const ZIP_IMAGE_WORKERS = 3;'));
  assert.ok(script.includes('entriesSnapshot.slice(batchStart, batchStart + ZIP_IMAGE_BATCH_SIZE)'));
  assert.ok(script.includes('batchStart += ZIP_IMAGE_BATCH_SIZE'));
  assert.ok(script.includes('Math.min(ZIP_IMAGE_WORKERS, batchEntries.length)'));
  assert.ok(script.includes('results[resultIndex] = { entry, res }'));
});

test('player sheet is not duplicated when the same player already exists in the Lorebook', () => {
  const api = createHarness();
  const scenario = {
    exportMeta: { site: 'FixtureSite' },
    fullLoreAndCharacters: [
      { name: 'Rowan', category: 'character', content: 'Rowan is the player character. Age: 18.', keys: ['Rowan'] }
    ]
  };
  api.setup(scenario, null, 'Name: Rowan\nAge: 18\nAppearance: Tall and lean.');
  api.setCardFields({ description: 'A compact public-facing scenario description.' });
  const standard = api.buildCard({ includeLorebook: false });
  const master = api.buildCard({ includeLorebook: true });
  assert.equal(standard.data.description, 'A compact public-facing scenario description.');
  assert.equal(master.data.description, 'A compact public-facing scenario description.');
});

test('NIF output uses canonical v2 records, stable IDs, provenance and no legacy payload', () => {
  const api = createHarness();
  const scenario = {
    exportMeta: { site: 'FixtureSite', url: 'https://fixture.invalid/scenario/1', version: '6.1', exportedAt: '2026-12-17T00:00:00.000Z' },
    fullLoreAndCharacters: [
      { id: 'char-1', name: 'Mira', category: 'character', content: 'Mira is the keeper of the northern archive.', keys: ['Mira'], enabled: true },
      { id: 'kaito-1', name: 'Kaito Ogasawara', category: 'character', content: 'Lunar Hall third-year Gale mage and dueling champion, arrogant and cruel in public, who keeps Elias Pemberton as his secret confidant.', keys: ['Kaito Ogasawara', 'Kaito', 'Elias Pemberton'], enabled: true },
      { id: 'loc-1', name: 'North Gate', category: 'location', content: 'The North Gate connects the old city to the river road.' },
      { id: 'rule-1', name: 'Oath Law', category: 'rule', content: 'Every sworn oath is binding under the city charter.' },
      { id: 'secret-1', name: 'Hidden Heir', category: 'secret', content: 'The archivist is secretly the lost heir.' },
      { id: 'event-1', name: 'Founding', category: 'event', content: 'The city was founded after the river treaty.' },
      { id: 'short-1', name: 'Motto', category: 'lore', content: 'Keep faith.' },
      { id: 'hidden-1', name: 'Hidden Archive', category: 'hidden', content: 'The archive is sealed.' },
      { id: 'clue-1', name: 'Silver Clue', category: 'clue', content: 'A silver mark identifies the courier.' },
      { id: 'mystery-1', name: 'Old Mystery', category: 'mystery', content: 'The bell rings without a keeper.' },
      { id: 'classified-1', name: 'Classified Note', category: 'classified', content: 'The council meets at dawn.' },
      { id: 'spoiler-1', name: 'Spoiler Note', category: 'spoiler', content: 'The map was drawn by the founder.' },
      { id: 'cast-1', name: 'Tarin', category: 'cast', content: 'Tarin guards the eastern road.' },
      { id: 'history-1', name: 'Treaty', category: 'history', content: 'The river treaty ended the dispute.' },
      { id: 'status-1', name: 'Current Status', category: 'status', content: 'The northern gate is closed.' }
    ],
    scenarioRoot: { tagline: 'A compact test scenario.' }
  };
  api.setup(scenario, null, ['Name: Rowan', 'Location: North Gate', 'Mood: Calm'].join('\n'));
  api.setCardFields({
    description: 'A compact public-facing scenario description.',
    firstMes: 'Welcome to the North Gate.',
    personality: 'This must stay in the Master card only.',
    scenario: 'Surface-level plot memory must stay in the Master card only.',
    example: 'Example dialogue must stay in the Master card only.',
    systemPrompt: 'System prompt must stay in the Master card only.',
    postHistory: 'Author notes must stay in the Master card only.',
    creatorNotes: 'Creator notes must stay in the Master card only.'
  });
  const standardCard = api.buildCard({ includeLorebook: false });
  const masterCard = api.buildCard({ includeLorebook: true });
  assert.deepEqual(Object.keys(standardCard.data).sort(), ['description', 'extensions', 'first_mes', 'name'],
    'standard PNG/JSON card contains only name, description, first message and empty extensions');
  assert.deepEqual(Object.keys(standardCard).sort(), ['data', 'description', 'first_mes', 'name', 'spec', 'spec_version'],
    'standard card top-level payload contains no auxiliary scenario fields');
  assert.ok(standardCard.data.description.includes('A compact public-facing scenario description.'));
  assert.ok(standardCard.data.description.includes('[Player Character Sheet]'));
  assert.ok(standardCard.data.description.includes('Name: Rowan'));
  assert.ok(standardCard.data.description.includes('Location: North Gate'));
  assert.ok(standardCard.data.description.includes('Mood: Calm'),
    'standard card preserves the complete player sheet when it is absent from the Lorebook');
  assert.equal(standardCard.data.first_mes, 'Welcome to the North Gate.', 'standard card keeps the opening message');
  assert.equal(Object.hasOwn(standardCard.data, 'character_book'), false, 'standard card omits embedded Lorebook');
  const standardSerialized = JSON.stringify(standardCard);
  assert.equal(standardSerialized.includes('Kaito Ogasawara'), false,
    'standard card excludes surface-level character directory entries such as Kaito');
  assert.equal(standardSerialized.includes('Elias Pemberton'), false,
    'standard card excludes character relationship summaries');
  assert.ok(masterCard.data.character_book?.entries?.length, 'Master card retains Lorebook entries');
  const kaitoEntry = masterCard.data.character_book.entries.find(entry =>
    String(entry.comment || entry.name || '').includes('Kaito Ogasawara') ||
    String(entry.content || '').includes('Kaito Ogasawara')
  );
  assert.ok(kaitoEntry, 'Master card preserves Kaito character entry');
  assert.ok(JSON.stringify(kaitoEntry).includes('Elias Pemberton'),
    'Master card preserves Kaito relationship details');
  assert.ok(masterCard.data.personality.includes('Master card only'), 'Master card retains personality');
  assert.ok(masterCard.data.scenario.includes('Surface-level plot memory'), 'Master card retains scenario memory');
  assert.ok(masterCard.data.system_prompt.includes('Master card only'), 'Master card retains system prompt');
  assert.ok(masterCard.data.description.includes('[Player Character Sheet]'), 'Master card retains the player sheet');
  assert.equal(masterCard.data.first_mes, standardCard.data.first_mes, 'opening message remains unchanged between card variants');
  const nif = api.buildNif({ cardData: masterCard });
  assert.ok(nif.document.extensions.scenarioImporter.characterCard.data.character_book?.entries?.length,
    'NIF preserves the full Master character-card payload');
  const records = nif.document.records;
  const types = records.map(record => record.type);
  assert.equal(nif.format, 'nexus-interchange');
  assert.equal(nif.formatVersion, 1);
  assert.equal(nif.generator.version, '2.0.0');
  assert.equal(Object.hasOwn(nif, 'v1'), false);
  assert.equal(Object.hasOwn(nif, 'chatMemory'), false);
  for (const type of ['entity', 'rule', 'event', 'fact', 'state']) assert.ok(types.includes(type), `contains canonical ${type} records`);
  assert.ok(records.some(record => record.statement === 'Keep faith.'), 'short source content is retained');
  const secret = records.find(record => record.metadata.sourceEntryId === 'secret-1');
  assert.equal(secret.protection.level, 'secret');
  assert.equal(secret.truthStatus, undefined, 'secrecy does not invent epistemic certainty');
  for (const id of ['hidden-1', 'clue-1', 'mystery-1', 'classified-1', 'spoiler-1']) {
    const protectedRecord = records.find(record => record.metadata.sourceEntryId === id);
    assert.ok(protectedRecord, `preserves ${id}`);
    assert.equal(protectedRecord.protection.level, 'secret', `${id} remains protected`);
  }
  assert.equal(records.find(record => record.metadata.sourceEntryId === 'cast-1').type, 'entity');
  assert.equal(records.find(record => record.metadata.sourceEntryId === 'history-1').type, 'event');
  assert.equal(records.find(record => record.metadata.sourceEntryId === 'status-1').type, 'state');
  assert.ok(records.filter(record => record.type === 'rule').every(record => record.protection.level !== 'canon'), 'rules are not automatically pinned');
  const player = records.find(record => record.type === 'entity' && record.attributes?.role === 'player');
  assert.ok(player);
  assert.ok(records.some(record => record.type === 'state' && record.subjectId === player.id), 'persona-sheet states remain linked to their player entity');
  assert.equal(records.find(record => record.metadata.sourceEntryId === 'status-1').type, 'state');
  assert.equal(nif.document.extensions.scenarioImporter.sourcePayload.exportMeta.site, 'FixtureSite');
  assert.equal(typeof nif.lorebook.entries, 'object');
  assert.equal(nif.checksum, api.checksum(nif), 'NIF checksum matches Nexus Memory v2 algorithm');
  const second = api.buildNif();
  assert.deepEqual(records.map(record => record.id), second.document.records.map(record => record.id), 'record IDs are deterministic across repeated exports');
});

test('ICA package manifest and ZIP preserve package files and image assets', async () => {
  const api = createHarness();
  const manifest = api.buildIcaManifest({
    scenarioName: 'Test Scenario',
    sourceMeta: { site: 'FixtureSite', url: 'https://fixture.invalid/scenario/1' },
    files: { characterCardPng: 'scenario/card.png', nexusMemoryNif: 'scenario/memory.nif.json' },
    assets: [{ id: 'asset-a', path: 'ica/assets/characters/mira.webp', assetType: 'character_avatar', mimeType: 'image/webp' }]
  });
  assert.equal(manifest.format, 'nexus-memory-ica-package');
  assert.equal(manifest.formatVersion, 2);
  assert.equal(manifest.assets[0].path, 'ica/assets/characters/mira.webp');
  const blob = api.buildZip([
    { name: 'manifest.json', data: new TextEncoder().encode(JSON.stringify(manifest)) },
    { name: 'ica/assets/characters/mira.webp', data: new Uint8Array([1, 2, 3, 4]) }
  ]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  const eocd = bytes.length - 22;
  assert.equal(view.getUint32(eocd, true), 0x06054b50);
  assert.equal(view.getUint16(eocd + 10, true), 2, 'ZIP contains both manifest and asset');
});


test('scenario-card description is selected instead of the Details title textarea', () => {
  const api = createHarness();
  const description = '1912. Monsters are devouring the world, and Lunmere trains mages to fight them. Here, magic is everything: the Bright rule, the Common climb, and the Dim are owned. Where will you stand?';
  const scenario = {
    exportMeta: { title: 'Lunmere Magic Academy (Modified)' },
    tabsData: {
      Details: {
        textareas: [
          { label: 'Scenario Title. ex. A Forbidden Spell', value: 'Lunmere Magic Academy (Modified)' },
          { label: "This will be shown in the scenario card. It won't affect how the AI replies but informs users on what the scenario is about.", value: description },
          { label: "Write the scenario's backstory here.", value: 'Long-form setting and backstory text.' }
        ]
      }
    },
    scenarioRoot: { description: 'This is a lower-priority fallback and must not override the labelled card description.' }
  };
  api.setup(scenario);
  api.populateEditorFields('Lunmere Magic Academy (Modified)');
  assert.equal(api.getDescription(), description,
    'PNG card description comes from the labelled public description field, not the title or backstory');
});

test('description extraction falls back to scenarioRoot when no labelled tab description exists', () => {
  const api = createHarness();
  const description = 'A reliable API-level description for this scenario.';
  api.setup({
    tabsData: { Details: { textareas: [{ label: 'Scenario Title', value: 'Example' }] } },
    scenarioRoot: { description }
  });
  api.populateEditorFields('Example');
  assert.equal(api.getDescription(), description);
});


test('ICA-only ZIP is a standalone portrait pack and leaves the complete scenario package intact', () => {
  assert.ok(html.includes('id="icaOnlyZipBtn"'));
  assert.ok(script.includes("zipOutputMode = 'ica-only'"));
  assert.ok(script.includes("format: 'nexus-memory-ica-assets'"));
  assert.ok(script.includes("asset.assetType === 'character_avatar' || asset.assetType === 'intimacy_portrait'"));
  assert.ok(script.includes("name: 'ica/manifest.json'"));
  assert.ok(script.includes('_ICA_Only_v1.zip'));
  assert.ok(script.includes('Lore images, covers, cards, NIF and World Info: excluded'));
  assert.ok(script.includes('const zipBlob = buildStoredZip(zipFiles)'));
  assert.ok(script.includes('_ICA_Scenario_Package_v2.zip'));
});

test('Aventura .avt export embeds ICA portraits and links them to native character lorebook entries', () => {
  const api = createHarness();
  const scenario = {
    exportMeta: { site: 'FixtureSite', url: 'https://fixture.invalid/scenario/avt' },
    fullLoreAndCharacters: [
      { id: 'mira', name: 'Mira', category: 'character', content: 'Mira guards the northern archive.', keys: ['Mira'], enabled: true },
      { id: 'gate', name: 'North Gate', category: 'location', content: 'The city entrance.', keys: ['North Gate'], enabled: true }
    ]
  };
  api.setup(scenario);
  api.setCardFields({ description: 'Scenario description.', firstMes: 'Welcome to the adventure.' });
  const card = api.buildCard({ includeLorebook: true });
  const avt = api.buildAventura({
    cardData: card,
    sourceMeta: scenario.exportMeta,
    portraitAssets: [{
      id: 'asset-mira', characterName: 'Mira', assetType: 'character_avatar',
      mimeType: 'image/webp', data: new Uint8Array([1, 2, 3, 4])
    }]
  });
  assert.equal(avt.version, '1.12.0');
  assert.equal(avt.story.title, 'Test Scenario');
  assert.equal(avt.entries.length, 1);
  assert.equal(avt.entries[0].content, 'Welcome to the adventure.');
  assert.equal(avt.characters.length, 1);
  assert.equal(avt.characters[0].portrait, 'data:image/webp;base64,AQIDBA==');
  const miraEntry = avt.lorebookEntries.find(entry => entry.name === 'Mira');
  assert.ok(miraEntry);
  assert.equal(miraEntry.type, 'character');
  assert.equal(avt.characters[0].metadata.lorebookEntryId, miraEntry.id);
  assert.ok(avt.lorebookEntries.some(entry => entry.name === 'North Gate' && entry.type === 'location'));
  assert.ok(Array.isArray(avt.embeddedImages));
});

test('Aventura .avt export includes 70+ uniquely matched character portraits', () => {
  const api = createHarness();
  api.setup({ exportMeta: { site: 'FixtureSite' }, fullLoreAndCharacters: [] });
  const card = api.buildCard({ includeLorebook: true });
  const portraits = Array.from({ length: 72 }, (_, i) => ({
    id: `asset-${i}`, characterName: `Character ${i + 1}`,
    assetType: 'character_avatar', mimeType: 'image/webp',
    data: new Uint8Array([i & 255, 2, 3])
  }));
  const avt = api.buildAventura({ cardData: card, portraitAssets: portraits });
  assert.equal(avt.characters.length, 72);
  assert.equal(avt.lorebookEntries.filter(entry => entry.type === 'character').length, 72);
  for (const character of avt.characters) {
    const linked = avt.lorebookEntries.find(entry => entry.id === character.metadata.lorebookEntryId);
    assert.equal(linked.name, character.name);
    assert.ok(character.portrait.startsWith('data:image/webp;base64,'));
  }
});

test('Aventura portrait selection prefers the default avatar over intimacy alternates', () => {
  const api = createHarness();
  api.setup({ exportMeta: { site: 'FixtureSite' }, fullLoreAndCharacters: [] });
  const card = api.buildCard({ includeLorebook: true });
  const avt = api.buildAventura({
    cardData: card,
    portraitAssets: [
      { characterName: 'Mira', assetType: 'intimacy_portrait', mimeType: 'image/jpeg', data: new Uint8Array([9]) },
      { characterName: 'Mira', assetType: 'character_avatar', mimeType: 'image/webp', data: new Uint8Array([1]) }
    ]
  });
  assert.equal(avt.characters.length, 1);
  assert.equal(avt.characters[0].portrait, 'data:image/webp;base64,AQ==');
});

test('Aventura marks global rules, headers, scenario and other static categories as always injected', () => {
  const api = createHarness();
  const staticCategories = [
    'Rule', 'Rules', 'System', 'Mechanics', 'Guidelines', 'World Rule',
    'Header', 'Format', 'Formatting', 'Scenario', 'Plot', 'Premise',
    'Setting', 'World Setting', 'Author Note', 'Post-History Instructions'
  ];
  const scenario = {
    exportMeta: { site: 'FixtureSite' },
    fullLoreAndCharacters: [
      ...staticCategories.map((category, index) => ({
        id: `static-${index}`, name: `${category} Context`, category,
        content: `Always available ${category.toLowerCase()} context.`,
        keys: [`trigger-${index}`], enabled: true, constant: false
      })),
      { id: 'dynamic-location', name: 'North Gate', category: 'location',
        content: 'A location-specific entry.', keys: ['North Gate'], enabled: true, constant: false },
      { id: 'disabled-rule', name: 'Disabled Rule', category: 'rule',
        content: 'Explicitly disabled source entry.', keys: ['disabled'], enabled: false, constant: false }
    ]
  };
  api.setup(scenario);
  const card = api.buildCard({ includeLorebook: true });
  const avt = api.buildAventura({ cardData: card });
  for (const category of staticCategories) {
    const entry = avt.lorebookEntries.find(item => item.name === `${category} Context`);
    assert.ok(entry, `Aventura includes ${category}`);
    assert.equal(entry.injection.mode, 'always', `${category} is always injected`);
  }
  assert.equal(avt.lorebookEntries.find(item => item.name === 'North Gate').injection.mode, 'keyword');
  assert.equal(avt.lorebookEntries.find(item => item.name === 'Disabled Rule').injection.mode, 'never');
});

test('RisuAI export converts Tavern data to CCv3 and preserves Lorebook semantics',()=>{
 const api=createHarness(),source={name:'Risu Test',data:{name:'Risu Test',description:'Description',personality:'Personality',scenario:'Scenario',
 first_mes:'Hello',mes_example:'Example',creator_notes:'Notes',system_prompt:'System',post_history_instructions:'Post history',
 alternate_greetings:['Hi again'],tags:['test'],character_book:{name:'Test Lore',scan_depth:33,token_budget:777,recursive_scanning:true,
 entries:[{name:'Hidden door',comment:'[Location] Hidden door',keys:['door','gate'],secondary_keys:['secret'],content:'A hidden entrance.',
 enabled:true,constant:true,selective:true,insertion_order:143,case_sensitive:true,extensions:{custom:'kept'}}]},
 extensions:{custom_extension:{preserved:true}}}};
 const card=api.buildRisuCard(source,[{type:'icon',uri:'ccdefault:',name:'main',ext:'png'}]);
 assert.equal(card.spec,'chara_card_v3');assert.equal(card.spec_version,'3.0');assert.equal(card.data.character_book.entries.length,1);
 const lore=card.data.character_book.entries[0];assert.deepEqual(Array.from(lore.keys),['door','gate']);assert.deepEqual(Array.from(lore.secondary_keys),['secret']);
 assert.equal(lore.enabled,true);assert.equal(lore.constant,true);assert.equal(lore.insertion_order,143);assert.equal(lore.case_sensitive,true);
 assert.equal(lore.extensions.custom,'kept');assert.equal(card.data.extensions.custom_extension.preserved,true);
 assert.equal(card.data.first_mes,'Hello');assert.equal(card.data.assets[0].uri,'ccdefault:');
});
test('RisuAI CharX downloads use octet-stream MIME and preserve the .charx extension', () => {
  const handler = script.slice(script.indexOf("risuCharxBtn.addEventListener('click'"), script.indexOf("risuPngBtn.addEventListener('click'"));
  assert.match(handler, /new Blob\(\[blob\],\s*\{\s*type:\s*'application\/octet-stream'\s*\}\)/);
  assert.ok(handler.includes("const blob=buildStoredZip(built.files),safeName=`${risuSafeAssetName(cardV2.name,'Imported_Scenario')}_RisuAI`;"));
  assert.match(handler, /filename=\`\$\{safeName\}\.charx\`/);
  assert.match(handler, /triggerDownload\(charxBlob,filename\)/);
  assert.match(script, /a\.download\s*=\s*filename/);
});

test('RisuAI CharX package includes CCv3 card, embedded Lorebook, cover and captured ICA assets',()=>{
 const api=createHarness(),source={name:'CharX Test',data:{name:'CharX Test',first_mes:'Start',character_book:{entries:[{name:'Entry',keys:['key'],content:'Lore',enabled:true}]}}};
 const cover=new Uint8Array(45);cover.set([137,80,78,71,13,10,26,10],0);new DataView(cover.buffer).setUint32(8,13,false);cover.set([73,72,68,82],12);cover.set([73,69,78,68],37);
 const captured=[{entry:{label:'[Character] Mira'},res:{data:new Uint8Array([1,2,3]),ext:'webp'}}];
 const built=api.buildRisuCharXFiles(source,cover,captured),names=built.files.map(file=>file.name);
 assert.ok(names.includes('card.json'));assert.ok(names.includes('assets/icon/image/main.png'));assert.ok(names.includes('assets/other/image/Mira.webp'));
 assert.ok(names.includes('x_meta/Mira.json'));assert.ok(names.includes('lorebook.json'));assert.ok(names.includes('manifest.json'));
 const card=JSON.parse(new TextDecoder().decode(built.files.find(file=>file.name==='card.json').data));
 assert.equal(card.spec,'chara_card_v3');assert.equal(card.data.character_book.entries[0].content,'@@depth 0\nLore');
 assert.equal(card.data.assets[1].uri,'embeded://assets/other/image/Mira.webp');assert.equal(built.assetCount,2);
});
test('RisuAI PNG export emits CCv3 metadata and separately indexed embedded assets',()=>{
 const api=createHarness(),source={name:'PNG Test',data:{name:'PNG Test',character_book:{entries:[]}}};
 const png=new Uint8Array(45);png.set([137,80,78,71,13,10,26,10],0);new DataView(png.buffer).setUint32(8,13,false);png.set([73,72,68,82],12);png.set([73,69,78,68],37);
 const built=api.buildRisuPngCard(source,png,[{entry:{label:'[Character] Mira Vale',category:'Character'},res:{data:new Uint8Array([4,5,6]),ext:'png'}}]);
 const text=new TextDecoder().decode(built.bytes);assert.ok(text.includes('ccv3'));assert.ok(built.bytes.length>png.length);assert.equal(built.assetCount,2);
 assert.equal(built.card.data.assets[1].uri,'__asset:1');
});

test('RisuAI CharX and PNG exports match character mentions throughout text and exclude box blocks',()=>{
 const api=createHarness(),source={name:'Portrait Test',data:{name:'Portrait Test',character_book:{entries:[]}}};
 const cover=new Uint8Array(45);cover.set([137,80,78,71,13,10,26,10],0);new DataView(cover.buffer).setUint32(8,13,false);cover.set([73,72,68,82],12);cover.set([73,69,78,68],37);
 const captured=[
  {entry:{label:'[Character] Adrian von Hohenau',category:'Character'},res:{data:new Uint8Array([1]),ext:'webp'}},
  {entry:{label:'[Character] Adrian von Hohenau',category:'Character'},res:{data:new Uint8Array([2]),ext:'png'}},
  {entry:{label:'[Location] Hohenau',category:'Location'},res:{data:new Uint8Array([3]),ext:'png'}},
  {entry:{label:'[Character] Al Smith',category:'Character'},res:{data:new Uint8Array([4]),ext:'png'}},
  {entry:{label:'[Character] The Warden',category:'Character'},res:{data:new Uint8Array([5]),ext:'png'}}
 ];
 const charx=api.buildRisuCharXFiles(source,cover,captured),charxCard=JSON.parse(new TextDecoder().decode(charx.files.find(f=>f.name==='card.json').data));
 const png=api.buildRisuPngCard(source,cover,captured);
 for(const card of [charxCard,png.card]){
  const scripts=card.data.extensions.risuai.customScripts;assert.equal(scripts.length,3);
  assert.ok(scripts.every(s=>s.type==='editdisplay'&&s.flag==='g'&&s.ableFlag===false));
  const adrian=scripts.find(s=>s.in.includes('Adrian von Hohenau'));assert.ok(adrian);
  assert.equal(adrian.out,'![avatar]({{raw::Adrian_von_Hohenau}}) $&');
  const regex=new RegExp(adrian.in,adrian.flag);
  for(const sample of ['[Adrian von Hohenau]','Adrian von Hohenau entered.','Adrian smiled.','Dialogue: "Adrian spoke."','**Adrian von Hohenau**','Adrian, then Adrian again.']){
   regex.lastIndex=0;assert.ok(regex.test(sample),sample);
  }
  for(const sample of ['Hohenau entered.','Adrianna entered.','TheAdrian entered.','[box]Adrian von Hohenau[/box]','A<em>Adrian</em>']){
   regex.lastIndex=0;assert.equal(regex.test(sample),false,sample);
  }
  regex.lastIndex=0;assert.equal(regex.test('[box]Adrian[/box] and Adrian walked.'),true);
  const al=scripts.find(s=>s.out.includes('{{raw::Al_Smith}}'));assert.ok(al);
  assert.equal(new RegExp(al.in,'g').test('Al arrived.'),true);
  assert.equal(new RegExp(al.in,'g').test('Alice arrived.'),false);
  assert.ok(scripts.every((rule,i)=>i===0||scripts[i-1].in.length>=rule.in.length));
 }
});
test('ICA manifest declares compatibility hints and verifies asset integrity',()=>{
 const api=createHarness(),bytes=new Uint8Array([1,2,3,4]),path='ica/assets/characters/Mira.webp';
 const valid=api.validateIcaFiles([{name:path,data:bytes}],[{path,byteLength:4}]);
 assert.equal(valid.verified,true);assert.equal(valid.assetCount,1);
 const manifest=api.buildIcaManifest({scenarioName:'Test',assets:[{id:'asset_1',path,byteLength:4}]});
 assert.equal(manifest.manifestVersion,1);assert.equal(manifest.compatibility.risuai.characterCard,'CCv3');
 assert.equal(manifest.compatibility.risuai.displayScripts,'data.extensions.risuai.customScripts');
 assert.equal(manifest.lorebook.preservesSecondaryKeys,true);
});
test('ICA integrity validation rejects duplicate, missing, truncated and corrupted assets',()=>{
 const api=createHarness(),bytes=new Uint8Array([1,2,3,4]),path='ica/assets/Mira.webp';
 assert.throws(()=>api.validateIcaFiles([{name:path,data:bytes},{name:path,data:bytes}],[]),/duplicate package path/i);
 assert.throws(()=>api.validateIcaFiles([], [{path,byteLength:4}]),/missing asset/i);
 assert.throws(()=>api.validateIcaFiles([{name:path,data:new Uint8Array([1,2])}],[{path,byteLength:4}]),/size mismatch/i);
 assert.throws(()=>api.validateIcaFiles([{name:path,data:bytes}],[{path,checksum:{algorithm:'CRC-32/ISO-HDLC',value:'00000000'}}]),/checksum mismatch/i);
});
test('RisuAI display rules use one combined Full Name and First Name matcher per character',()=>{
 const api=createHarness(),captured=[
  {entry:{label:'[Character] Adrian von Hohenau',category:'Character'},res:{data:new Uint8Array([1])}},
  {entry:{label:'[Character] Mary Jane Watson',category:'Character'},res:{data:new Uint8Array([2])}}
 ];
 const scripts=api.buildRisuScripts(captured,['Adrian_von_Hohenau','Mary_Jane_Watson']);assert.equal(scripts.length,2);
 for(const rule of scripts){
  assert.equal(rule.in.split('|').length,2);assert.equal(rule.flag,'g');assert.equal(rule.ableFlag,false);
  const first=rule.in.includes('Adrian')?'Adrian':'Mary',full=rule.in.includes('Adrian')?'Adrian von Hohenau':'Mary Jane Watson';
  assert.equal(new RegExp(rule.in,'g').test(full),true);assert.equal(new RegExp(rule.in,'g').test(first),true);
  assert.equal(new RegExp(rule.in,'g').test('Hohenau'),false);assert.equal(new RegExp(rule.in,'g').test('Watson'),false);
 }
});
test('RisuAI inline avatar rules use Markdown replacement and exclude protected box content',()=>{
 const api=createHarness();
 const rule=api.buildRisuScripts([{entry:{label:'[Character] Adrian von Hohenau',category:'Character'},res:{data:new Uint8Array([1])}}],['Adrian_von_Hohenau'])[0];
 assert.equal(rule.flag,'g');assert.equal(rule.type,'editdisplay');assert.equal(rule.ableFlag,false);
 assert.equal(rule.out,'![avatar]({{raw::Adrian_von_Hohenau}}) $&');assert.equal(rule.out.includes('\n'),false);
 const regex=new RegExp(rule.in,'g');
 assert.deepEqual('Adrian entered. "Adrian spoke."'.match(regex),['Adrian','Adrian']);
 assert.equal('[box]Adrian[/box]'.match(regex),null);
 assert.deepEqual('[box]Adrian[/box] Adrian'.match(regex),['Adrian']);
 assert.equal('Hohenau'.match(regex),null);assert.equal('Alice'.match(regex),null);
 assert.equal('<img alt="Adrian">'.match(regex),null);
});
test('Lorebook portability retains source-specific World Info metadata',()=>{
 const api=createHarness(),card={spec:'chara_card_v3',data:{name:'Lore',character_book:{entries:[{
  name:'Vault',comment:'Vault',keys:['vault'],secondary_keys:['hidden'],content:'A hidden vault.',enabled:true,constant:false,selective:true,insertion_order:7,
  extensions:{source_entry:{probability:42,useProbability:false,depth:9,group:'secrets',groupOverride:true,groupWeight:77,preventRecursion:true,delayUntilRecursion:true,selectiveLogic:1,scanDepth:12,automationId:'auto-7'}}
 }]}}};
 const book=api.buildRisuCard(card,[]).data.character_book;
 const world=api.toWorldInfo(book).entries['0'];
 assert.deepEqual(world.key,['vault']);assert.deepEqual(world.keysecondary,['hidden']);
 assert.equal(world.order,7);assert.equal(world.probability,42);assert.equal(world.useProbability,false);
 assert.equal(world.depth,9);assert.equal(world.group,'secrets');assert.equal(world.groupOverride,true);
 assert.equal(world.groupWeight,77);assert.equal(world.preventRecursion,true);assert.equal(world.delayUntilRecursion,true);
 assert.equal(world.selectiveLogic,1);assert.equal(world.scanDepth,12);assert.equal(world.automationId,'auto-7');
});

test('RisuAI CharX and PNG exports use 40x40 Markdown avatars and preserve customCSS',()=>{
 const api=createHarness(),source={spec:'chara_card_v3',name:'Schema Test',data:{name:'Schema Test',post_history_instructions:'Keep the existing style.',character_book:{entries:[]}}};
 const cover=new Uint8Array(45);cover.set([137,80,78,71,13,10,26,10],0);new DataView(cover.buffer).setUint32(8,13,false);cover.set([73,72,68,82],12);cover.set([73,69,78,68],37);
 const captured=[{entry:{label:'[Character] Adrian von Hohenau',category:'Character'},res:{data:new Uint8Array([1]),ext:'png'}}];
 const charx=api.buildRisuCharXFiles(source,cover,captured),charxCard=JSON.parse(new TextDecoder().decode(charx.files.find(f=>f.name==='card.json').data)),png=api.buildRisuPngCard(source,cover,captured);
 const expectedCss='img[alt="avatar"] { display: inline-block !important; width: 40px !important; height: 40px !important; object-fit: cover !important; vertical-align: middle !important; margin: 0 5px 0 2px !important; border-radius: 6px !important; }';
 for(const card of [charxCard,png.card]){
  const risuai=card.data.extensions.risuai;assert.ok(Array.isArray(risuai.customScripts));assert.ok(Array.isArray(risuai.triggerscript));
  const rule=risuai.customScripts[0];assert.equal(rule.type,'editdisplay');assert.equal(rule.flag,'g');assert.equal(rule.ableFlag,false);
  assert.equal(rule.out,'![avatar]({{raw::Adrian_von_Hohenau}}) $&');assert.equal(rule.out.includes('\n'),false);
  assert.ok(!/<\/?(?:span|img)\b/i.test(rule.out));assert.equal(risuai.customCSS,expectedCss);
  assert.equal(card.data.post_history_instructions,'Keep the existing style.\n\n[Formatting Rule: Inline portraits are inserted automatically before recognized full-name and first-name character mentions throughout dialogue, narration, and speaker labels, except inside [box]...[/box] blocks. Never output avatar markup yourself.]');
 }
 const existing=api.buildRisuCard({name:'Existing CSS',data:{name:'Existing CSS',extensions:{risuai:{customCSS:'.existing-rule { color: red; }'}}}},[]);
 assert.equal(existing.data.extensions.risuai.customCSS,'.existing-rule { color: red; }\n'+expectedCss);
 const noScripts=api.buildRisuCard({name:'No scripts',data:{name:'No scripts',post_history_instructions:'Keep this.',character_book:{entries:[]}}},[]);
 assert.equal(noScripts.data.post_history_instructions,'Keep this.');
 const empty=api.buildRisuCard({name:'Empty',data:{name:'Empty',extensions:{risuai:{}}}},[]);
 assert.deepEqual(Array.from(empty.data.extensions.risuai.customScripts),[]);assert.equal(empty.data.extensions.risuai.customCSS,expectedCss);
});
test('RisuAI CharX and PNG exports bundle only primary mapped character portraits plus main cover',()=>{
 const api=createHarness(),source={name:'Primary Filter',data:{name:'Primary Filter',character_book:{entries:[]}}};
 const cover=new Uint8Array(45);cover.set([137,80,78,71,13,10,26,10],0);new DataView(cover.buffer).setUint32(8,13,false);cover.set([73,72,68,82],12);cover.set([73,69,78,68],37);
 const asset=(label,category,byte)=>({entry:{label,category},res:{data:new Uint8Array([byte]),ext:'png'}});
 const captured=[
  asset('[Character] Seraphine Rothwell','Character',1),
  asset('[Character] Seraphine_Rothwell_2','Character',2),
  asset('[Character] Seraphine Rothwell_3','Character',3),
  asset('[Character] Lunmere Magic Academy_2','Character',4),
  asset('[Character] Lunmere Magic Academy_4','Character',5),
  asset('[Character] DOM_Image','Character',6),
  asset('[Location] Old Keep','Location',7),
  asset('unmapped fallback','',8),
  asset('[Character] Mira Vale','Character',9)
 ];
 const charx=api.buildRisuCharXFiles(source,cover,captured),charxCard=JSON.parse(new TextDecoder().decode(charx.files.find(f=>f.name==='card.json').data));
 const png=api.buildRisuPngCard(source,cover,captured);
 for(const [card,assetNames] of [[charxCard,charxCard.data.assets.map(a=>a.name)],[png.card,png.card.data.assets.map(a=>a.name)]]){
  assert.deepEqual(assetNames,['main','Seraphine_Rothwell','Seraphine_Rothwell_2','Seraphine_Rothwell_3','Lunmere_Magic_Academy_2','Lunmere_Magic_Academy_4','Mira_Vale']);
  const scripts=card.data.extensions.risuai.customScripts;
  assert.deepEqual(Array.from(scripts,s=>s.comment).sort(),['Lunmere Magic Academy_2 Inline Avatar','Lunmere Magic Academy_4 Inline Avatar','Mira Vale Inline Avatar','Seraphine Rothwell Inline Avatar','Seraphine_Rothwell_2 Inline Avatar','Seraphine Rothwell_3 Inline Avatar'].sort());
  assert.ok(scripts.every(s=>s.out.includes('{{raw::')));
 }
 assert.equal(charx.assetCount,7);assert.equal(png.assetCount,7);
});


test('normalized lore keeps rule and header entries constant even with explicit keys and avoids duplicating card root fields',()=>{
 const api=createHarness();
 api.setup({name:'Root scenario',lorebook:{recursive_scanning:false},scenarioRoot:{description:'Root description already on card.',scenario:'Root scenario already on card.',personality:'Root personality already on card.',systemPrompt:'Root system prompt already on card.'},
  fullLoreAndCharacters:[
   {name:'Formatting',category:'Rule',keys:['format'],content:'Formatting rule content.',constant:false},
   {name:'Header',category:'Header',keys:['status'],content:'Generic status format.',constant:false},
   {name:'Mechanics',category:'Mechanic',keys:['magic'],content:'Magic rules.',constant:false},
   {name:'Formatting Category',category:'formatting',keys:['formatting'],content:'Formatting category instructions.',constant:false},
   {name:'Selective',category:'Lore',keys:['selective'],secondary_keys:['secret'],selective:false,content:'Selective metadata must remain false.'}
  ]});
 const card=api.buildCard({includeLorebook:true}),entries=card.data.character_book.entries;
 assert.equal(card.data.character_book.recursive_scanning,false);
 for(const name of ['Formatting','Header','Mechanics','Formatting Category'])assert.equal(entries.find(e=>e.name===name).constant,true);
 assert.equal(entries.find(e=>e.name==='Selective').selective,false);
 for(const duplicate of ['Root description already on card.','Root scenario already on card.','Root personality already on card.','Root system prompt already on card.'])
  assert.equal(entries.some(e=>e.content.includes(duplicate)),false);
});

test('RisuAI CCv3 keeps global lore static and normalizes every keyword entry to depth zero',()=>{
 const api=createHarness(),source={spec:'chara_card_v2',data:{name:'Risu Lore',character_book:{
  scan_depth:37,token_budget:2048,recursive_scanning:false,entries:[
   {name:'Disabled',comment:'[Character] Disabled',keys:['disabled'],content:'Must not import.',enabled:false},
   {name:'Secondary but not selective',comment:'Secondary but not selective',keys:['alpha'],secondary_keys:['beta'],content:'Keep selective false.\n@@depth 4\nMore text.',enabled:true,selective:false,constant:false,extensions:{source_entry:{}}},
   {name:'Selective without secondary',comment:'Selective without secondary',keys:['gamma'],content:'Keep selective true.',enabled:true,selective:true,constant:false,extensions:{source_entry:{}}},
   {name:'Header Rule',comment:'[Header] Header Rule',keys:['header'],content:'@@depth 6\nGeneric header rule.',enabled:true,selective:false,constant:true,extensions:{source_entry:{}}},
   {name:'Rules',comment:'[Rules] Rules',keys:['rules'],content:'@@depth 2\nGlobal rules.',enabled:true,constant:false},
   {name:'System',comment:'[System] System',keys:['system'],content:'System instructions.',enabled:true,constant:false},
   {name:'Scenario',comment:'[Scenario] Scenario',keys:['scenario'],content:'Scenario context.',enabled:true,constant:false},
   {name:'Plot',comment:'[Plot/Premise] Plot',keys:['plot'],content:'Plot premise.',enabled:true,constant:false},
   {name:'Setting',comment:'[Setting] Setting',keys:['setting'],content:'Setting details.',enabled:true,constant:false},
   {name:'Formatting Rule',comment:'[Formatting] Formatting Rule',keys:['formatting'],content:'Formatting instructions.',enabled:true,selective:false,constant:false,extensions:{source_entry:{}}},
   {name:'Guidelines',comment:'[Guidelines] Guidelines',keys:['guidelines'],content:'Guidelines.',enabled:true,constant:false},
   {name:'Author Notes',comment:'[Author Notes] Author Notes',keys:['notes'],content:'Author notes.',enabled:true,constant:false},
   {name:'Explicit Constant',comment:'[Character] Explicit Constant',keys:['constant'],content:'@@depth 8\nAlways active.',enabled:true,constant:true},
   {name:'Always Active',comment:'[Location] Always Active',keys:['always'],content:'Always active via source flag.',enabled:true,alwaysActive:true,constant:false},
   {name:'Explicit Depth',comment:'[Location] Explicit Depth',keys:['depth'],secondary_keys:['depth-alt'],content:'First paragraph.\n@@depth 7\nSecond paragraph.\n@@depth 12\nThird paragraph.',enabled:true,selective:true,constant:false,insertion_order:23,extensions:{position:4,depth:9,role:0,source_entry:{depth:7,extensions:{depth:11},custom:'keep'}}}
  ]}}};
 const card=api.buildRisuCard(source,[]),book=card.data.character_book;
 assert.equal(book.entries.length,14);
 assert.equal(book.entries.some(e=>e.name==='Disabled'),false);
 assert.equal(book.entries.find(e=>e.name==='Secondary but not selective').selective,false);
 assert.equal(book.entries.find(e=>e.name==='Selective without secondary').selective,true);
 const staticNames=['Header Rule','Rules','System','Scenario','Plot','Setting','Formatting Rule','Guidelines','Author Notes','Explicit Constant','Always Active'];
 for(const name of staticNames){
  const entry=book.entries.find(e=>e.name===name);
  assert.ok(entry, name);
  assert.equal(entry.constant,true,name);
  assert.doesNotMatch(entry.content,/^\s*@@depth\b/im,name);
  assert.equal(entry.extensions.position,undefined,name);
  assert.equal(entry.extensions.depth,undefined,name);
  assert.equal(entry.extensions.role,undefined,name);
 }
 const header=book.entries.find(e=>e.name==='Header Rule');
 assert.equal(header.content,'Generic header rule.');
 const dynamic=book.entries.find(e=>e.name==='Explicit Depth');
 assert.equal(dynamic.constant,false);
 assert.equal(dynamic.content,'@@depth 0\nFirst paragraph.\nSecond paragraph.\nThird paragraph.');
 assert.equal((dynamic.content.match(/^@@depth 0$/gm)||[]).length,1);
 assert.equal(dynamic.extensions.position,undefined);
 assert.equal(dynamic.extensions.depth,undefined);
 assert.equal(dynamic.extensions.role,undefined);
 assert.equal(dynamic.extensions.source_entry.depth,7);
 assert.equal(dynamic.extensions.source_entry.extensions.depth,11);
 assert.equal(dynamic.extensions.source_entry.custom,'keep');
 assert.deepEqual(Array.from(dynamic.secondary_keys),['depth-alt']);
 assert.equal(dynamic.selective,true);
 assert.equal(dynamic.insertion_order,23);
 const secondary=book.entries.find(e=>e.name==='Secondary but not selective');
 assert.equal(secondary.content,'@@depth 0\nKeep selective false.\nMore text.');
 assert.equal(book.entries.find(e=>e.name==='Selective without secondary').content,'@@depth 0\nKeep selective true.');
 assert.equal(book.token_budget,8192);assert.equal(book.recursive_scanning,false);
 const defaulted=api.buildRisuCard({data:{name:'Defaults',character_book:{entries:[]}}},[]);
 assert.equal(defaulted.data.character_book.token_budget,8192);
 assert.equal(defaulted.data.character_book.recursive_scanning,true);
});

test('RisuAI CharX and PNG carry identical normalized Lorebook placement and retain portrait scripts',()=>{
 const api=createHarness(),source={data:{name:'Cache Safe',character_book:{entries:[
  {name:'Global',comment:'[Author Notes] Global',keys:['global'],content:'Static rules.',enabled:true,constant:false},
  {name:'Dynamic',comment:'[Character] Dynamic',keys:['dynamic'],content:'Dynamic lore.\n@@depth 5',enabled:true,constant:false}
 ]}}};
 const cover=new Uint8Array(45);cover.set([137,80,78,71,13,10,26,10],0);new DataView(cover.buffer).setUint32(8,13,false);cover.set([73,72,68,82],12);cover.set([73,69,78,68],37);
 const captured=[{entry:{label:'[Character] Mira Vale',category:'Character'},res:{data:new Uint8Array([4,5,6]),ext:'png'}}];
 const charx=api.buildRisuCharXFiles(source,cover,captured);
 const charxCard=JSON.parse(new TextDecoder().decode(charx.files.find(file=>file.name==='card.json').data));
 const png=api.buildRisuPngCard(source,cover,captured);
 for(const card of [charxCard,png.card]){
  const entries=card.data.character_book.entries;
  assert.equal(entries.find(e=>e.name==='Global').constant,true);
  assert.equal(entries.find(e=>e.name==='Global').content,'Static rules.');
  assert.equal(entries.find(e=>e.name==='Dynamic').constant,false);
  assert.equal(entries.find(e=>e.name==='Dynamic').content,'@@depth 0\nDynamic lore.');
  const scripts=card.data.extensions.risuai.customScripts;
  assert.equal(scripts.length,1);
  assert.equal(scripts[0].out,'![avatar]({{raw::Mira_Vale}}) $&');
 }
});
test('numbered RisuAI character names remain eligible portrait assets',()=>{
 const api=createHarness(),cover=new Uint8Array(45);
 cover.set([137,80,78,71,13,10,26,10],0);new DataView(cover.buffer).setUint32(8,13,false);cover.set([73,72,68,82],12);cover.set([73,69,78,68],37);
 const captured=[{entry:{label:'[Character] Unit 02',category:'Character'},res:{data:new Uint8Array([2]),ext:'png'}}];
 const charx=api.buildRisuCharXFiles({data:{name:'Units',character_book:{entries:[]}}},cover,captured);
 const card=JSON.parse(new TextDecoder().decode(charx.files.find(f=>f.name==='card.json').data));
 assert.ok(card.data.assets.some(a=>a.name==='Unit_02'));
});

test('CharX status reports actual embedded lore count and ZIP/ICA text uses newline escapes rather than literal slash-n',()=>{
 const charxHandler=script.slice(script.indexOf("risuCharxBtn.addEventListener('click'"),script.indexOf("risuPngBtn.addEventListener('click'"));
 assert.ok(charxHandler.includes('built.card.data.character_book.entries.length'));
 assert.equal(charxHandler.includes('built.loreCount'),false);
 const zipHandler=script.slice(script.indexOf("zipBtn.addEventListener('click'"),script.indexOf("risuCharxBtn.addEventListener('click'"));
 const icaSection=zipHandler.slice(zipHandler.indexOf("const icaOnlyFiles"),zipHandler.indexOf("const icaOnlyBlob"));
 assert.equal(icaSection.includes('\\\\n'),false);
 assert.ok(icaSection.includes('\\n'));
});

test('intimacy portrait replacement uses clean filenames for two-part and three-part names',()=>{
 const api=createHarness(),built=api.buildAutoScopedRegexes('Example',{},{}),two=built.scripts[0],three=built.scripts[1];
 assert.ok(two.replaceString.includes('intimacy_$1_$2.webp'));
 assert.ok(three.replaceString.includes('intimacy_$1_$2_$3.webp'));
 assert.ok(two.findRegex.includes('[intimacy'));
 assert.ok(three.findRegex.includes('([a-z]+)'));
});


test('SillyTavern V2 and World Info exports keep static lore in a deterministic cache-safe prefix',()=>{
 const api=createHarness();
 const categories=['Rules','System','Header','Scenario','Plot','Premise','Plot/Premise','Setting','Formatting','Format','Guidelines','Author Notes',"Author's Note",'Mechanics','World Rule'];
 const lore=categories.map((category,index)=>({
  id:'static-'+index,name:'Static '+category,category,keys:['static-'+index],
  content:(index===0?'@@depth 9\n':'')+'Stable instruction '+category+'.',constant:false,
  position:index%2?'after_char':'before_char',insertion_order:index
 }));
 lore.push({id:'explicit-static',name:'Explicit Static',category:'Character',keys:['explicit'],content:'@@depth 5\nExplicitly constant.',constant:true,position:'after_char',insertion_order:30});
 lore.push({id:'dynamic',name:'Dynamic Character',category:'Character',keys:['Mira','Mira Vale'],secondary_keys:['secret'],content:'Dynamic character detail.\n@@depth 8',constant:false,selective:false,position:'after_char',insertion_order:31,extensions:{depth:17,role:2,position:1,customFlag:'preserve'}});
 lore.push({id:'disabled',name:'Disabled Lore',category:'Location',keys:['disabled'],content:'Disabled but preserved.',constant:false,enabled:false,disable:true,insertion_order:32});
 const scenario={name:'Prefix Contract',lorebook:{recursive_scanning:false,scan_depth:23,token_budget:4096},fullLoreAndCharacters:lore};
 api.setup(scenario);
 const card=api.buildCard({includeLorebook:true}),entries=card.data.character_book.entries;
 const staticNames=categories.map(category=>'Static '+category).concat('Explicit Static');
 for(const name of staticNames){
  const entry=entries.find(item=>item.name===name);
  assert.ok(entry,name);
  assert.equal(entry.constant,true,name);
  assert.doesNotMatch(entry.content,/^\s*@@depth\b/im,name);
  assert.ok([0,1].includes(entry.extensions.position),name);
  assert.equal(entry.extensions.depth,0,name);
 }
 assert.equal(entries.find(item=>item.name==='Static Rules').content,'Stable instruction Rules.');
 assert.equal(card.data.character_book.recursive_scanning,false);
 assert.equal(card.data.character_book.scan_depth,23);
 assert.equal(card.data.character_book.token_budget,4096);
 assert.deepEqual(Array.from(entries,item=>item.name),[...staticNames,'Dynamic Character','Disabled Lore']);
 const dynamic=entries.find(item=>item.name==='Dynamic Character');
 assert.equal(dynamic.constant,false);
 assert.equal(dynamic.content,'Dynamic character detail.');
 assert.equal(dynamic.extensions.position,4);
 assert.equal(dynamic.extensions.depth,2);
 assert.equal(dynamic.extensions.role,0);
 assert.deepEqual(Array.from(dynamic.keys),['Mira','Mira Vale']);
 assert.deepEqual(dynamic.secondary_keys,['secret']);
 assert.equal(dynamic.selective,false);
 assert.equal(dynamic.insertion_order,31);
 assert.equal(dynamic.extensions.source_entry.extensions.customFlag,'preserve');
 assert.equal(entries.find(item=>item.name==='Disabled Lore').enabled,false);
 const world=api.toWorldInfo(card.data.character_book).entries;
 const worldStatic=world[String(staticNames.length-1)];
 assert.equal(worldStatic.position,1,'static after-character preference is mapped to top position 1');
 const worldDynamic=world[String(staticNames.length)];
 assert.equal(worldDynamic.position,4);
 assert.equal(worldDynamic.depth,2);
 assert.equal(worldDynamic.role,0);
 assert.deepEqual(Array.from(worldDynamic.key),['Mira','Mira Vale']);
 assert.deepEqual(Array.from(worldDynamic.keysecondary),['secret']);
 assert.equal(worldDynamic.selective,false);
 assert.equal(worldDynamic.order,31);
 assert.equal(worldDynamic.disable,false);
 assert.equal(world[String(staticNames.length+1)].disable,true);
 const repeated=api.buildCard({includeLorebook:true});
 assert.equal(JSON.stringify(card.data.character_book.entries.filter(entry=>entry.constant).map(entry=>entry.content)),
  JSON.stringify(repeated.data.character_book.entries.filter(entry=>entry.constant).map(entry=>entry.content)),
  'static prefix content and order remain byte-identical across repeated exports');
});

test('embedded card and standalone World Info use identical numeric positions and order for every Lorebook entry',()=>{
 const api=createHarness();
 api.setup({fullLoreAndCharacters:[
  {name:'[Opening]',category:'Opening',keys:['opening'],content:'Opening scene trigger.',constant:false,position:'before_char',insertion_order:12},
  {name:'[lore] News: June',category:'Lore',keys:['news'],content:'June news trigger.',constant:false,position:'after_char',insertion_order:23},
  {name:'Global Rules',category:'Rules',keys:['rules'],content:'Always-active rules.',constant:true,position:'after_char',insertion_order:34},
  {name:'Hana',category:'Character',keys:['Hana'],content:'Character details.',constant:false,position:'before_char',insertion_order:45}
 ]});
 const card=api.buildCard({includeLorebook:true});
 const embedded=card.data.character_book.entries;
 const standalone=api.toWorldInfo(card.data.character_book).entries;
 assert.equal(embedded.length,4);
 for(let index=0;index<embedded.length;index++){
  const cardEntry=embedded[index],worldEntry=standalone[String(index)];
  assert.ok(worldEntry,cardEntry.name);
  assert.equal(cardEntry.position,worldEntry.position,cardEntry.name+' top-level position matches standalone JSON');
  assert.equal(cardEntry.extensions.position,worldEntry.position,cardEntry.name+' extension position matches standalone JSON');
  assert.equal(cardEntry.insertion_order,worldEntry.order,cardEntry.name+' order matches standalone JSON');
  assert.equal(cardEntry.position,cardEntry.extensions.position,cardEntry.name+' top-level and extension positions agree');
 }
 const opening=embedded.find(item=>item.name==='[Opening]');
 assert.equal(opening.position,4);
 assert.equal(opening.depth,2);
 const news=embedded.find(item=>item.name==='[lore] News: June');
 assert.equal(news.position,4);
 assert.equal(news.depth,2);
 const rules=embedded.find(item=>item.name==='Global Rules');
 assert.equal(rules.position,1);
 assert.equal(rules.extensions.position,1);
 assert.equal(rules.depth,0);
 const hana=embedded.find(item=>item.name==='Hana');
 assert.equal(hana.position,4);
 assert.equal(hana.depth,2);
 for (let index=0; index<embedded.length; index++) {
  const cardEntry=embedded[index], worldEntry=standalone[String(index)];
  assert.equal(cardEntry.constant, worldEntry.constant, cardEntry.name+' constant matches');
  assert.equal(cardEntry.position, worldEntry.position, cardEntry.name+' position matches');
  assert.equal(cardEntry.depth, worldEntry.depth, cardEntry.name+' depth matches');
  assert.equal(cardEntry.insertion_order, worldEntry.order, cardEntry.name+' order matches');
  assert.equal(cardEntry.role, worldEntry.role, cardEntry.name+' role matches');
 }
});
 
test('static category classification overrides explicit false while ordinary lore stays keyword-triggered',()=>{
 const api=createHarness();
 api.setup({fullLoreAndCharacters:[
  {name:'Plot Instructions',category:'Plot/Premise',keys:['plot'],content:'@@depth 2\nThe premise.',constant:false},
  {name:'Setting Notes',category:'Setting',keys:['setting'],content:'The setting.',constant:false},
  {name:'Ordinary Secret',category:'Secret',keys:['secret'],content:'A hidden fact.',constant:false}
 ]});
 const entries=api.buildCard({includeLorebook:true}).data.character_book.entries;
 assert.equal(entries.find(entry=>entry.name==='Plot Instructions').constant,true);
 assert.equal(entries.find(entry=>entry.name==='Setting Notes').constant,true);
 assert.equal(entries.find(entry=>entry.name==='Ordinary Secret').constant,false);
 assert.equal(entries.find(entry=>entry.name==='Plot Instructions').content,'The premise.');
 assert.equal(entries.find(entry=>entry.name==='Ordinary Secret').extensions.position,4);
});


test('Lorebook placement defaults are cache-safe and explicit custom position/depth/role are preserved identically',()=>{
 const api=createHarness();
 api.setup({fullLoreAndCharacters:[
  {name:'Static Default',category:'Rules',keys:['rules'],content:'Static.',constant:true,insertion_order:11},
  {name:'Dynamic Default',category:'Character',keys:['Mira'],content:'Dynamic.',constant:false,insertion_order:22},
  {name:'Custom Static',category:'Rules',keys:['custom-static'],content:'Custom static.',constant:true,position:7,depth:3,role:2,order:33},
  {name:'Custom Dynamic',category:'Character',keys:['custom-dynamic'],content:'Custom dynamic.',constant:false,extensions:{position:6,depth:9,role:1},insertion_order:44}
 ]});
 const card=api.buildCard({includeLorebook:true});
 const embedded=card.data.character_book.entries;
 const standalone=api.toWorldInfo(card.data.character_book).entries;
 const expected=[
  {name:'Static Default',constant:true,position:1,depth:0,order:11,role:0},
  {name:'Dynamic Default',constant:false,position:4,depth:2,order:22,role:0},
  {name:'Custom Static',constant:true,position:7,depth:3,order:33,role:2},
  {name:'Custom Dynamic',constant:false,position:6,depth:9,order:44,role:1}
 ];
 for(let i=0;i<expected.length;i++){
  const e=embedded[i],w=standalone[String(i)],x=expected[i];
  assert.equal(e.name,x.name);
  for(const field of ['constant','position','depth','role']) {
   assert.equal(e[field],x[field],e.name+' embedded '+field);
   assert.equal(w[field],x[field],e.name+' standalone '+field);
   if(field!=='constant') assert.equal(e.extensions[field],x[field],e.name+' extension '+field);
  }
  assert.equal(e.insertion_order,x.order);
  assert.equal(w.order,x.order);
 }
});
