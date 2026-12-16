const UNQUOTED_BANNED = /[;|&`$<>\\\n\r]/;

export function tokenizeCommand(input: string): string[] {
  const args: string[] = [];
  let index = 0;
  while (index < input.length) {
    while (index < input.length && (input[index] === " " || input[index] === "\t")) index += 1;
    if (index >= input.length) break;
    let token = "";
    let quote: "'" | '"' | null = null;
    while (index < input.length) {
      const char = input[index];
      if (char === undefined) break;
      if (quote) {
        if (char === quote) {
          quote = null;
          index += 1;
          continue;
        }
        if (char === "\n" || char === "\r" || char === "\0") {
          throw new Error("command token contains a control character");
        }
        token += char;
        index += 1;
        continue;
      }
      if (char === " " || char === "\t") break;
      if (char === "'" || char === '"') {
        quote = char;
        index += 1;
        continue;
      }
      if (UNQUOTED_BANNED.test(char) || char === "\0") {
        throw new Error(
          "command contains a shell operator; pass an argv array or quote plain text",
        );
      }
      token += char;
      index += 1;
    }
    if (quote) throw new Error("command has an unclosed quote");
    if (token.length === 0) throw new Error("command has an empty token");
    args.push(token);
  }
  if (args.length === 0) throw new Error("command is empty");
  return args;
}
