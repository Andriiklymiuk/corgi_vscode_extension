import * as assert from 'node:assert';
import { cleanRoomName, roomHtml } from '../agentRoomsHtml';

describe('agentRooms html', () => {
  it('keeps a hostile room name inside its strings', () => {
    const page = roomHtml('x"></textarea><script>alert(1)</script>');
    assert.ok(!page.includes('<script>alert'));
  });
  it('carries a content security policy', () => {
    assert.ok(roomHtml('plans/search').includes('Content-Security-Policy'));
  });
  it('cleans a room name the way corgi reads it', () => {
    assert.strictEqual(cleanRoomName('#Plans / Search'), 'plans/search');
    assert.strictEqual(cleanRoomName('--json'), 'json');
    assert.strictEqual(cleanRoomName('///'), undefined);
  });
});
