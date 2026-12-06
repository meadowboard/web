import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { loadDraft, saveDraft } from './drafts.ts';

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('playbook drafts', () => {
  it('keeps the answers a change set was drafted from', () => {
    saveDraft('cs1', { playbookId: 'core.support_desk', answers: { project_key: 'HELP' } });
    expect(loadDraft('cs1')).toEqual({
      playbookId: 'core.support_desk',
      answers: { project_key: 'HELP' },
    });
    expect(loadDraft('cs2')).toBeUndefined();
  });

  it('ignores damaged entries and storage that fails', () => {
    sessionStorage.setItem('meadowboard.playbook-draft.cs1', '{not json');
    expect(loadDraft('cs1')).toBeUndefined();
    sessionStorage.setItem('meadowboard.playbook-draft.cs1', '{"answers":{}}');
    expect(loadDraft('cs1')).toBeUndefined();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(() => saveDraft('cs2', { playbookId: 'p', answers: {} })).not.toThrow();
  });
});
