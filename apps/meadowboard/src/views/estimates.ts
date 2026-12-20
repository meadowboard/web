import type { I18n } from '../i18n/index.ts';
import type { EstimateScale } from '../workspace/index.ts';

/** The values a project's estimate scale allows (see `estimate_scale` in the data model). */
const fixedValues: Partial<Record<EstimateScale, readonly number[]>> = {
  fibonacci: [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89],
  tshirt: [1, 2, 3, 4, 5, 6],
};

/** The values a person picks from on this scale, or undefined when any whole number 0–1000 fits. */
export function estimateChoices(scale: EstimateScale | undefined): readonly number[] | undefined {
  return scale ? fixedValues[scale] : undefined;
}

/** Whether a value fits the scale; the server refuses the rest with `item.estimate_not_in_scale`. */
export function fitsScale(scale: EstimateScale | undefined, value: number): boolean {
  const choices = estimateChoices(scale);
  if (choices) return choices.includes(value);
  return Number.isInteger(value) && value >= 0 && value <= 1000;
}

/** An estimate as people read it on its scale: a size such as M, hours, or a number. */
export function estimateText(i18n: I18n, scale: EstimateScale | undefined, value: number): string {
  if (scale === 'tshirt' && i18n.has(`estimate.size.${value}`))
    return i18n.t(`estimate.size.${value}`);
  if (scale === 'hours') return i18n.t('estimate.hours', { hours: value });
  return i18n.n(value);
}
