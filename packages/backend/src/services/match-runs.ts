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
   * the match as it was, the value is searched on its own: nothing inside it can reach past its closing quote.
   */
  inner?: number;
  /** The capture of `tail` for what follows when it is not clear where the value ends; `found` hides it with the value. */
  unclear?: number;
}

const OPENS = /(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]+)(["'`]?\s*(?::=|=>|[:=])\s*)(["'`])/g;

/**
 * The first place in `value` that opens a quoted value of this rule, when any such quote is still open at the end of
 * `value` and comes again after `end` on the same line. Every quote is checked against its own kind.
 */
function openedInside(rule: MatchRule, value: string, text: string, end: number): RegExpExecArray | null {
  const places = [...value.matchAll(OPENS)].filter((place) => !rule.has || rule.has.test(place[1])) as RegExpExecArray[];
  // Both answers depend only on the kind of quote, so each kind is searched once however many names there are.
  const kinds = new Map<string, { last: number; after: boolean }>();
  const kind = (quote: string) => {
    let known = kinds.get(quote);
    if (!known) {
      const close = text.indexOf(quote, end + 1);
      kinds.set(quote, known = { last: value.lastIndexOf(quote), after: close >= 0 && !text.slice(end, close).includes('\n') });
    }
    return known;
  };
  const goesOn = places.some((place) => kind(place[3]).last < place.index + place[0].length && kind(place[3]).after);
  return goesOn ? places[0] : null;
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
    const whole = run[0] + rest[0], value = rule.inner ? rest[rule.inner] : undefined;
    let answer = found(whole, [run[0], ...rest.slice(1)]);
    if (answer === whole && value && rule.unclear) {
      const from = run.index + whole.lastIndexOf(value), cut = openedInside(rule, value, text, from + value.length);
      if (cut) {
        // A value inside opens its own quote, which may close only after this closing quote. Which one is not knowable:
        // from its start the rest of the line goes.
        const line = text.indexOf('\n', from), end = line < 0 ? text.length : line, groups: string[] = [cut[1], cut[2], cut[3]];
        groups[rule.unclear] = text.slice(from + cut.index + cut[0].length, end);
        out += text.slice(done, from) + replaceMatches(rule, value.slice(0, cut.index), found) + found(text.slice(from + cut.index, end), groups);
        done = re.lastIndex = end;
        continue;
      }
    }
    if (answer === whole && value) { const at = whole.lastIndexOf(value); answer = whole.slice(0, at) + replaceMatches(rule, value, found) + whole.slice(at + value.length); }
    out += text.slice(done, run.index) + answer;
    done = re.lastIndex = tail.lastIndex;
  }
  return done ? out + text.slice(done) : text;
}
