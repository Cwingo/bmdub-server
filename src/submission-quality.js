// Keep this rule identical in the separately deployed frontend and API.
const hints = {
  name: "Enter the part name or part number, such as B58 charge pipe.",
  brand: "Enter the part brand, such as BBS or H&R.",
  category: "Enter a category, such as Suspension or Brakes.",
  car: "Enter a car or model, such as G80 M3.",
  instagram: "Enter your owner handle, such as @e46daily.",
  mods: "Describe your modifications, or enter “stock” if the car is unmodified.",
};

export function submissionTextIssue(field, value) {
  if (!Object.hasOwn(hints, field) || typeof value !== "string" || !value.trim()) return "";
  // Normalize only for this check. Preserve the original spelling in the submission.
  const characters = value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]/gu) ?? [];
  if (!characters.length) return hints[field];

  const compact = characters.join("");
  const justOneLetter = /^(\p{L})\1{2,}$/u.test(compact);
  // Require long runs to dominate the field. A repeated letter in an otherwise
  // descriptive note or a digit sequence in a model or part number is fine.
  const runs = compact.match(/(\p{L})\1{3,}/gu) ?? [];
  const runLetters = runs.reduce((sum, run) => sum + [...run].length, 0);
  if (justOneLetter || (runLetters >= 5 && runLetters / characters.length >= 0.6)) {
    return "This field contains too many repeated letters. " + hints[field];
  }
  return "";
}
