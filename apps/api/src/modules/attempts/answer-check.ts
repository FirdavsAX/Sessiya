import { BadRequestException } from '@nestjs/common';

/**
 * Checks a student's choice for one question (D27) and returns how many of the
 * chosen options are correct. Rejects options that were not shown, repeats and
 * more picks than the question has correct options. Shared by the attempts of
 * every mode and by assessment attempts (D134).
 */
export function checkSelection(shown: readonly string[], correctIds: readonly string[], selected: readonly string[]): number {
  const visible = new Set(shown);
  if (new Set(selected).size !== selected.length || selected.some((id) => !visible.has(id))) {
    throw new BadRequestException('Invalid options');
  }
  if (selected.length > correctIds.length) throw new BadRequestException('Too many options selected');
  const correct = new Set(correctIds);
  return selected.filter((id) => correct.has(id)).length;
}
