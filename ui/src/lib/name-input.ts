/**
 * Attributes shared by the fields a player's name is typed into. A plain text input: the browser opens the device's
 * native keyboard on a phone or tablet and nothing on a desktop, where the physical keyboard is used.
 */
export const NAME_MAX_LENGTH = 24;

export const NAME_INPUT_PROPS = {
  type: "text",
  autoComplete: "off",
  autoCapitalize: "words",
  autoCorrect: "off",
  spellCheck: false,
  maxLength: NAME_MAX_LENGTH,
} as const;
