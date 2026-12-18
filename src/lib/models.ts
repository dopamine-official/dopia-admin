export type Model = {
  id: string;
  name: string;
  credits_per_turn: number;
  enabled: boolean;
  is_default: boolean;
};
/** What was edited in one row and not applied yet. */
export type Draft = { name?: string; credits?: string; enabled?: boolean };

/**
 * The requests that turn the saved models into the edited ones: one per changed model.
 * A value that cannot be saved (an empty name, credits outside 0..1000) is left out.
 */
export function modelPatches(
  models: Model[],
  drafts: Record<string, Draft>,
  defaultId: string | null,
) {
  const patches: [string, Record<string, unknown>][] = [];
  for (const model of models) {
    const draft = drafts[model.id] ?? {};
    const body: Record<string, unknown> = {};
    const name = draft.name?.trim();
    if (name && name !== model.name) body.name = name;
    const credits = Number(draft.credits);
    if (
      draft.credits?.trim() &&
      Number.isInteger(credits) &&
      credits >= 0 &&
      credits <= 1000 &&
      credits !== model.credits_per_turn
    )
      body.credits_per_turn = credits;
    if (draft.enabled !== undefined && draft.enabled !== model.enabled)
      body.enabled = draft.enabled;
    const makeDefault = model.id === defaultId && !model.is_default;
    if (makeDefault) body.is_default = true;
    // The new default goes first: only after it can the old default be turned off.
    if (Object.keys(body).length)
      patches[makeDefault ? "unshift" : "push"]([model.id, body]);
  }
  return patches;
}
