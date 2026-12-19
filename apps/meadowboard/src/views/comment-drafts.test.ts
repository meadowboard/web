import { afterEach, describe, expect, it } from 'vite-plus/test';
import { commentDraft, keepCommentDraft } from './comment-drafts.ts';

afterEach(() => localStorage.clear());

describe('comment drafts', () => {
  it('keeps a draft per item, and forgets an empty one', () => {
    keepCommentDraft('i1', 'First');
    keepCommentDraft('i2', 'Second');
    expect(commentDraft('i1')).toBe('First');
    expect(commentDraft('i2')).toBe('Second');
    keepCommentDraft('i1', '  ');
    expect(commentDraft('i1')).toBe('');
    keepCommentDraft('i2', '');
    expect(localStorage.getItem('meadowboard.commentDrafts')).toBeNull();
  });

  it('keeps the newest fifty', () => {
    for (let n = 0; n < 55; n++) keepCommentDraft(`i${n}`, `Draft ${n}`);
    expect(commentDraft('i4')).toBe('');
    expect(commentDraft('i5')).toBe('Draft 5');
    expect(commentDraft('i54')).toBe('Draft 54');
  });

  it('ignores what it cannot read', () => {
    localStorage.setItem('meadowboard.commentDrafts', '[1, 2]');
    expect(commentDraft('i1')).toBe('');
    localStorage.setItem('meadowboard.commentDrafts', '{"i1": 3, "i2": "Fine"}');
    expect(commentDraft('i1')).toBe('');
    expect(commentDraft('i2')).toBe('Fine');
  });
});
