/**
 * Marks a reactive read whose value isn't needed: calling it with `ref.value` inside a computed
 * or a render makes that computed or render update when the ref changes.
 */
export function dependOn(_value: unknown): void {}
