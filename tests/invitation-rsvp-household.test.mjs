import assert from 'node:assert/strict';
import test from 'node:test';
import { guestRsvpParameters } from '../src/lib/guests/rsvp-request.ts';

test('a couple or family RSVP keeps the invited household sizes', () => {
  const input = { token: 'family', status: 'confirmed' };
  const params = guestRsvpParameters(input, { adults: 2, children: 3 });
  assert.equal(params.p_adults, 2);
  assert.equal(params.p_children, 3);
  assert.equal(params.p_status, 'confirmed');
});

test('explicit household changes including zero take precedence over saved sizes', () => {
  const params = guestRsvpParameters(
    { token: 'family', status: 'declined', adults: 0, children: 0 },
    { adults: 2, children: 3 },
  );
  assert.equal(params.p_adults, 0);
  assert.equal(params.p_children, 0);
});

test('omitted counts are null so the server preserves stored sizes rather than resetting them', () => {
  const params = guestRsvpParameters({ token: 'family', status: 'confirmed' });
  assert.equal(params.p_adults, null);
  assert.equal(params.p_children, null);
});
