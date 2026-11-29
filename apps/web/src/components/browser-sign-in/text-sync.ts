interface TextEdit {
  /** Characters to delete from the end of what the page already received. */
  backspaces: number;
  insert: string;
}

/**
 * Turns the hidden input's old and new value into the edit to replay on the remote page. Phone
 * keyboards rewrite the word being composed instead of sending key events, so the viewer mirrors
 * the input's value rather than its keystrokes.
 */
export function textEdit(sent: string, value: string): TextEdit {
  const sentCharacters = Array.from(sent);
  const valueCharacters = Array.from(value);
  let shared = 0;

  while (
    shared < sentCharacters.length &&
    shared < valueCharacters.length &&
    sentCharacters[shared] === valueCharacters[shared]
  ) {
    shared += 1;
  }

  return {
    backspaces: sentCharacters.length - shared,
    insert: valueCharacters.slice(shared).join(""),
  };
}
