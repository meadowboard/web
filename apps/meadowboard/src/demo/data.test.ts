import { describe, expect, it } from 'vite-plus/test';
import { DEMO_ACTOR_ID, demoSnapshot } from './data.ts';

const TODAY = new Date('2026-12-04T12:00:00Z');
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('demoSnapshot', () => {
  const snapshot = demoSnapshot(TODAY);
  const ids = (rows: { id: string }[]) => new Set(rows.map((row) => row.id));

  it('uses unique UUIDv7 ids', () => {
    const all = [
      ...snapshot.projects,
      ...snapshot.statuses,
      ...snapshot.labels,
      ...snapshot.cycles,
      ...snapshot.items,
      ...snapshot.comments,
      ...snapshot.actors,
    ].map((row) => row.id);
    expect(new Set(all).size).toBe(all.length);
    for (const id of all) expect(id).toMatch(UUID_V7);
  });

  it('plans items in a cycle inside that cycle, the due day never before the start day', () => {
    const cycles = new Map(snapshot.cycles.map((c) => [c.id, c]));
    const planned = snapshot.items.filter((item) => item.start_on);
    expect(planned.length).toBeGreaterThan(0);
    for (const item of planned) {
      const cycle = cycles.get(item.cycle_id as string)!;
      expect((item.start_on as string) >= (cycle.starts_on as string)).toBe(true);
      expect((item.due_on as string) <= (cycle.ends_on as string)).toBe(true);
      expect((item.due_on as string) > (item.start_on as string)).toBe(true);
    }
  });

  it('only refers to records it contains', () => {
    const projects = ids(snapshot.projects);
    const statuses = ids(snapshot.statuses);
    const labels = ids(snapshot.labels);
    const cycles = ids(snapshot.cycles);
    const actors = ids(snapshot.actors);
    const items = ids(snapshot.items);
    for (const item of snapshot.items) {
      expect(projects).toContain(item.project_id);
      expect(statuses).toContain(item.status_id);
      for (const label of item.label_ids as string[]) expect(labels).toContain(label);
      if (item.cycle_id) expect(cycles).toContain(item.cycle_id);
      if (item.assignee_actor_id) expect(actors).toContain(item.assignee_actor_id);
    }
    for (const link of snapshot.item_links) {
      expect(items).toContain(link.from_item_id);
      expect(items).toContain(link.to_item_id);
    }
    for (const comment of snapshot.comments) {
      expect(items).toContain(comment.item_id);
      expect(actors).toContain(comment.author_actor_id);
    }
    expect(actors).toContain(DEMO_ACTOR_ID);
  });

  it('has a cycle in progress today, three before and one after', () => {
    const today = TODAY.toISOString().slice(0, 10);
    const cycles = snapshot.cycles as unknown as { starts_on: string; ends_on: string }[];
    expect(cycles.filter((c) => c.starts_on <= today && today <= c.ends_on)).toHaveLength(1);
    // Three ended cycles, so velocity has an average to show.
    expect(cycles.filter((c) => c.ends_on < today)).toHaveLength(3);
    expect(cycles.filter((c) => c.starts_on > today)).toHaveLength(1);
  });

  it('leaves work open in the last ended cycle, so it can be moved on', () => {
    const today = TODAY.toISOString().slice(0, 10);
    const cycles = snapshot.cycles as unknown as { id: string; ends_on: string }[];
    const last = cycles
      .filter((c) => c.ends_on < today)
      .toSorted((a, b) => b.ends_on.localeCompare(a.ends_on))[0]!;
    const open = new Set(
      (snapshot.statuses as unknown as { id: string; category: string }[])
        .filter((s) => s.category !== 'done' && s.category !== 'cancelled')
        .map((s) => s.id),
    );
    expect(
      snapshot.items.some(
        (item) => item.cycle_id === last.id && open.has(item.status_id as string),
      ),
    ).toBe(true);
  });

  it('has assigned, unassigned and blocked items', () => {
    expect(snapshot.items.some((item) => item.assignee_actor_id)).toBe(true);
    expect(snapshot.items.some((item) => !item.assignee_actor_id)).toBe(true);
    expect(snapshot.item_links.filter((link) => link.kind === 'blocks').length).toBeGreaterThan(0);
  });

  it('has items that entered their status between creation and their last change', () => {
    const ages = new Set<number>();
    for (const item of snapshot.items) {
      const changed = Date.parse(item.status_changed_at as string);
      expect(changed).toBeGreaterThanOrEqual(Date.parse(item.created_at as string));
      expect(changed).toBeLessThanOrEqual(Date.parse(item.updated_at as string));
      ages.add(Math.floor((TODAY.getTime() - changed) / 86_400_000));
    }
    // The board shows a range of ages, not one.
    expect(ages.size).toBeGreaterThan(2);
  });

  it('puts nothing in the future', () => {
    for (const row of [...snapshot.items, ...snapshot.comments])
      expect(Date.parse(row.created_at as string)).toBeLessThanOrEqual(TODAY.getTime());
  });
});
