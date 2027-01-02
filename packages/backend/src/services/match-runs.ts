/** Pattern replacement for secret scans that reads a long text once (see `tail`). */

export interface MatchRule {
  re: RegExp;
  /**
   * For rules whose start is a long run of characters: `re` takes the whole run
   * once, `has` must be found in it, and `tail` must follow directly. A start
   * further inside the same run can never match where the first one did not, so
   * the text is read once instead of again from every place in the run.
   * The captures are then the run itself, followed by those of `tail`.
   */
  tail?: RegExp;
  has?: RegExp;
  /**
   * The capture of `tail` that can itself hold further matches (a value in quotes). When it is there and `found` leaves
   * the match as it was, the search goes on inside the value instead of after it.
   */
  inner?: number;
}

/** Calls `found(match, captures)` for every match of a rule, left to right, and puts its answer in the place. */
export function replaceMatches(rule: MatchRule, text: string, found: (m: string, groups: string[]) => string): string {
  if (!rule.tail) {
    return text.replace(rule.re, (...args: any[]) => {
      // replace() passes (match, ...groups, offset, string[, groups]); keep the captures only.
      const tailNamed = typeof args[args.length - 1] === 'object' && args[args.length - 1] !== null ? 1 : 0;
      return found(args[0] as string, args.slice(1, args.length - 2 - tailNamed) as string[]);
    });
  }
  const re = new RegExp(rule.re), tail = new RegExp(rule.tail); // own positions for this call
  let out = '', done = 0;
  for (let run = re.exec(text); run; run = re.exec(text)) {
    if (rule.has && !rule.has.test(run[0])) continue;
    tail.lastIndex = re.lastIndex;
    const rest = tail.exec(text);
    if (!rest) continue;
    const whole = run[0] + rest[0], answer = found(whole, [run[0], ...rest.slice(1)]);
    if (answer === whole && rule.inner && rest[rule.inner] !== undefined) continue;
    out += text.slice(done, run.index) + answer;
    done = re.lastIndex = tail.lastIndex;
  }
  return done ? out + text.slice(done) : text;
}
