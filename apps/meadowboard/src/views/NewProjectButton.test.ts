import { describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'project',
    record: { id: 'p2', key: 'OLD', name: 'Old', archived_at: '2026-01-01T00:00:00Z' },
  },
];

async function openDialog() {
  const mounted = await mountApp({ path: '/projects', records });
  await mounted.wrapper
    .findAll('button')
    .find((b) => b.text() === 'New project')!
    .trigger('click');
  await flush();
  return mounted;
}

async function fill(
  wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper'],
  name: string,
  key: string,
) {
  const [nameInput, keyInput] = wrapper.findAll('dialog input');
  await nameInput!.setValue(name);
  await keyInput!.setValue(key);
  await wrapper.get('dialog form').trigger('submit');
  await flush();
}

describe('New project', () => {
  it('creates a project with an upper-cased key and lists it', async () => {
    const { wrapper, engine } = await openDialog();
    await fill(wrapper, ' Mobile apps ', 'mob');
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'createProject',
      args: { key: 'MOB', name: 'Mobile apps', method: 'relay' },
    });
    expect(
      wrapper.findAll('main section .project-list .project-name').map((n) => n.text()),
    ).toEqual(['Mobile apps', 'Website']);
  });

  it('offers every method with Relay preselected', async () => {
    const { wrapper, engine } = await openDialog();
    const radios = wrapper.findAll('dialog input[type="radio"]');
    expect(radios.map((r) => r.attributes('data-method'))).toEqual(['relay', 'kanban', 'scrum']);
    expect((radios[0]!.element as HTMLInputElement).checked).toBe(true);
    const about = document.getElementById(radios[2]!.attributes('aria-describedby')!);
    expect(about?.textContent).toBe('Work planned in cycles and estimated up front.');
    await radios[2]!.setValue(true);
    await fill(wrapper, 'Mobile', 'MOB');
    expect(engine.pendingMutations[0]?.args).toMatchObject({ method: 'scrum' });
  });

  it.each([
    ['', 'MOB', 'Enter a name.'],
    ['Mobile', 'M', 'Use 2 to 10 capital letters or digits, starting with a letter.'],
    ['Mobile', '1AB', 'Use 2 to 10 capital letters or digits, starting with a letter.'],
    ['Mobile', 'web', 'Another project already uses WEB.'],
    ['Mobile', 'OLD', 'Another project already uses OLD.'],
  ])('refuses name %j and key %j', async (name, key, message) => {
    const { wrapper, engine } = await openDialog();
    await fill(wrapper, name, key);
    expect(engine.pendingMutations).toEqual([]);
    expect(wrapper.get('dialog').text()).toContain(message);
  });
});
