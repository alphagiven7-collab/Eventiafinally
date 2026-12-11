import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (loadedModule, filename) => {
  const output = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  loadedModule._compile(output, filename);
};
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { getPlanningPreview } = require(resolve(root, 'src/lib/acquisition/planning.ts'));

const allReady = {
  budgetStatus: 'defined', venueStatus: 'reserved', providerStatus: 'all_reserved',
  guestListStatus: 'ready', seatingStatus: 'assigned',
};

test('unanswered preparation questions remain unknown and create no problems', () => {
  const preview = getPlanningPreview({});
  assert.deepEqual(preview.priorities, []);
  assert.deepEqual(preview.readinessCounts, { ready: 0, inProgress: 0, toPrepare: 0, unknown: 5 });
});

test('ready answers do not become problems because the person declared a concern', () => {
  for (const biggestConcern of ['budget', 'guest_list', 'seating', 'confirmations']) {
    const preview = getPlanningPreview({ ...allReady, invitationMethod: 'whatsapp', rsvpMethod: 'notebook', biggestConcern });
    assert.deepEqual(preview.priorities, []);
    assert.deepEqual(preview.readinessCounts, { ready: 5, inProgress: 0, toPrepare: 0, unknown: 0 });
  }
  assert.deepEqual(getPlanningPreview({ biggestConcern: 'budget' }).priorities, []);
});

test('the declared concern comes first among real gaps, even when already in progress', () => {
  const preview = getPlanningPreview({
    budgetStatus: 'not_defined', venueStatus: 'not_selected', providerStatus: 'not_reserved',
    guestListStatus: 'in_progress', seatingStatus: 'not_started', biggestConcern: 'guest_list',
  });
  assert.equal(preview.priorities.length, 3);
  assert.equal(preview.priorities[0].id, 'guest_list');
  assert.equal(preview.priorities[0].status, 'in_progress');
  assert.match(preview.priorities[0].why, /en cours/);
  assert.deepEqual(preview.readinessCounts, { ready: 0, inProgress: 1, toPrepare: 4, unknown: 0 });
});

test('a ready concern does not displace gaps in other preparation topics', () => {
  const preview = getPlanningPreview({ guestListStatus: 'ready', budgetStatus: 'not_defined', biggestConcern: 'guest_list' });
  assert.deepEqual(preview.priorities.map((priority) => priority.id), ['budget']);
});

test('counts distinguish ready, in progress, to prepare and unknown across only five repères', () => {
  const preview = getPlanningPreview({ budgetStatus: 'defined', venueStatus: 'searching', providerStatus: 'some_reserved', guestListStatus: 'not_started' });
  assert.deepEqual(preview.readinessCounts, { ready: 1, inProgress: 2, toPrepare: 1, unknown: 1 });
  assert.equal(preview.priorities[0].id, 'guest_list');
  assert.equal(preview.priorities.find((priority) => priority.id === 'providers').status, 'in_progress');
});

test('invitations and confirmations require explicit answers indicating a need', () => {
  const preview = getPlanningPreview({ invitationMethod: 'not_yet', rsvpMethod: 'no_follow_up', biggestConcern: 'confirmations' });
  assert.deepEqual(preview.priorities.map((priority) => priority.id), ['confirmations', 'invitations']);
  for (const invitationMethod of ['paper', 'whatsapp']) {
    for (const rsvpMethod of ['notebook', 'calls']) {
      assert.deepEqual(getPlanningPreview({ invitationMethod, rsvpMethod }).priorities, []);
    }
  }
});

test('out-of-town guests receive practical advice without being counted as unprepared', () => {
  const preview = getPlanningPreview({ ...allReady, outOfTownGuests: true });
  assert.equal(preview.priorities.length, 1);
  assert.equal(preview.priorities[0].id, 'travel_information');
  assert.equal(preview.priorities[0].status, 'practical');
  assert.deepEqual(preview.readinessCounts, { ready: 5, inProgress: 0, toPrepare: 0, unknown: 0 });
  assert.deepEqual(getPlanningPreview({ outOfTownGuests: false }).priorities, []);
});

test('skipped questions and older grouped sections cannot revive stale gaps', () => {
  const preview = getPlanningPreview({
    budgetStatus: 'not_defined', venueStatus: 'not_selected', providerStatus: 'not_reserved',
    guestListStatus: 'not_started', seatingStatus: 'not_started', invitationMethod: 'not_yet',
    rsvpMethod: 'no_follow_up', outOfTownGuests: true,
    skippedSteps: ['preparations', 'guestPreparation', 'invitationMethod', 'rsvpMethod', 'outOfTownGuests'],
  });
  assert.deepEqual(preview.priorities, []);
  assert.equal(preview.readinessCounts.unknown, 5);
});

test('each selected priority explains its reason and provides two or three concrete tasks', () => {
  for (const answers of [
    { budgetStatus: 'not_defined' }, { budgetStatus: 'in_progress' },
    { venueStatus: 'not_selected' }, { venueStatus: 'searching' },
    { providerStatus: 'not_reserved' }, { providerStatus: 'some_reserved' },
    { guestListStatus: 'not_started' }, { guestListStatus: 'in_progress' },
    { seatingStatus: 'not_started' }, { seatingStatus: 'in_progress' },
    { invitationMethod: 'not_yet' }, { rsvpMethod: 'no_follow_up' }, { outOfTownGuests: true },
  ]) {
    const [priority] = getPlanningPreview(answers).priorities;
    assert.ok(priority.title.trim());
    assert.ok(priority.why.trim());
    assert.ok(priority.nextAction.trim());
    assert.ok(priority.tasks.length >= 2 && priority.tasks.length <= 3);
    assert.ok(priority.tasks.every((task) => typeof task === 'string' && task.trim()));
  }
});

test('previews are deterministic, do not mutate answers and do not share mutable tasks', () => {
  const answers = Object.freeze({ budgetStatus: 'not_defined', venueStatus: 'not_selected', invitationMethod: 'not_yet', rsvpMethod: 'no_follow_up', biggestConcern: 'confirmations' });
  const first = getPlanningPreview(answers);
  const second = getPlanningPreview(answers);
  assert.deepEqual(first, second);
  assert.equal(new Set(first.priorities.map((priority) => priority.id)).size, first.priorities.length);
  first.priorities.find((priority) => priority.id === 'budget').tasks[0] = 'Modified outside the model';
  assert.notDeepEqual(first, getPlanningPreview(answers));
});
