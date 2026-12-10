import * as assert from 'node:assert';
import { mergeArgs, mergeAsk, mergingWord } from '../pullMerge';

describe('pullMerge', () => {
    const plan = { method: 'squash', methods: ['squash', 'rebase'], base: 'main', branch: 'fix/x', waits: true, deletesBranch: true };
    it('asks with the way the repository picks first', () => {
        const ask = mergeAsk(plan, 'acme/api#1');
        assert.strictEqual(ask.message, 'Squash & merge acme/api#1?');
        assert.strictEqual(ask.detail, 'main ← fix/x. The branch is deleted after the merge.');
        assert.deepStrictEqual(ask.choices.map((c) => c.label), ['Squash & merge', 'Rebase & merge']);
    });
    it('offers to merge when the checks pass while something is in the way', () => {
        const ask = mergeAsk({ ...plan, blockers: ['checks are running'] }, 'acme/api#1');
        assert.deepStrictEqual(ask.choices, [{ label: 'Merge when checks pass', method: 'squash', whenGreen: true }]);
        assert.ok(ask.detail.includes('In the way: checks are running.'));
        assert.deepStrictEqual(mergeAsk({ ...plan, waits: false, blockers: ['conflicts with main'] }, 'r').choices, []);
    });
    it('offers nothing for one already merged or already waiting', () => {
        assert.deepStrictEqual(mergeAsk({ ...plan, state: 'merged' }, 'r').choices, []);
        assert.deepStrictEqual(mergeAsk({ ...plan, queued: true }, 'r').choices, []);
    });
    it('builds the command', () => {
        assert.deepStrictEqual(mergeArgs('https://f/p/1', { label: '', method: 'squash', whenGreen: true }), ['agent', 'reviews', 'merge', 'https://f/p/1', '--method', 'squash', '--from', 'vscode', '--json', '--when-green']);
        assert.strictEqual(mergingWord('squash'), 'Squashing');
    });
});

describe('pull request autopilot', () => {
    it('names the steps, or turns it off when none is picked', () => {
        const { autopilotArgs, PILOT_STEPS } = require('../pullMerge');
        assert.deepStrictEqual(autopilotArgs('https://f/p/1', ['checks', 'merge']), ['agent', 'reviews', 'autopilot', 'https://f/p/1', '--steps', 'checks,merge', '--from', 'vscode']);
        assert.ok(autopilotArgs('https://f/p/1', []).includes('--off'));
        assert.strictEqual(PILOT_STEPS.find((s: { key: string }) => s.key === 'merge').picked, false);
    });
});
