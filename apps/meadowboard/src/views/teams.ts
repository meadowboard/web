import { computed } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { useRecords, type LabelColor, type Project, type Team } from '../workspace/index.ts';

/** The colour tokens of the createTeam spec, in the order they are offered. */
export const TEAM_COLORS: LabelColor[] = [
  'gray',
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
];

/** A team key: 2–10 upper-case letters or digits, starting with a letter. */
export const TEAM_KEY = /^[A-Z][A-Z0-9]{1,9}$/;

/** Suggests a key from a name: the first letters of its words, else its first letters. */
export function suggestKey(name: string): string {
  const words = name
    .normalize('NFD')
    .replace(/[^A-Za-z0-9\s]/g, '')
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean);
  const initials = words.map((w) => w[0]).join('');
  const key = (words.length > 1 ? initials : (words[0] ?? '')).replace(/^[0-9]+/, '');
  return key.slice(0, words.length > 1 ? 10 : 4);
}

/** Every team, by name in the UI locale, with its projects. */
export function useTeams() {
  const i18n = useI18n();
  const teams = useRecords<Team>('team');
  const projects = useRecords<Project>('project');
  return computed(() => {
    const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
    return teams.value
      .map((team) => ({
        team,
        projects: projects.value
          .filter((p) => p.team_id === team.id)
          .toSorted((a, b) => collator.compare(a.name, b.name)),
      }))
      .toSorted((a, b) => collator.compare(a.team.name, b.team.name));
  });
}
