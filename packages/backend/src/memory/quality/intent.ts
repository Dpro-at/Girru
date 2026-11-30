/**
 * Recall intent (STORE-MAP-01 P9b, MD5). Pure, rule based, no model: a reply
 * never waits for a generative model (LAT rule 1).
 *
 * What does the message need?
 *   decision  a decision and its why ("why did we choose X", "ليش قررنا")
 *   howto     how to do something ("how do I deploy", "شلون نوقّع")
 *   history   what happened when ("what happened last week", "شصار أمس")
 *   person    who someone is ("who is our accountant", "منو المحاسبة")
 *   fact      anything else (the default)
 *
 * The first match in that order wins. Each intent prefers some memory types
 * and drawers (INTENT_ROUTES); recall.ts gives those a small boost and, for
 * history, weighs recency more. It never hides the others: a question that
 * was classified wrongly still finds its memory, only a little lower.
 * Words in English, Arabic (MSA and Iraqi) and German.
 */

export type RecallIntent = 'fact' | 'howto' | 'history' | 'person' | 'decision';

const PATTERNS: ReadonlyArray<[RecallIntent, RegExp]> = [
  ['decision', /\b(why (did|do|have) (we|you|i)|what did we decide|decid\w*|decision|chose|chosen|agreed on|our policy)\b|لماذا (قرر|اختر|اتفق)\w*|ليش (قرر|اختر|اتفق|سوي)\w*|قرار|قررنا|اخترنا|اتفقنا|\b(warum haben wir|entschieden|entscheidung|beschlossen)\b/iu],
  // "How does Samir like his tea" / "كيف يحب" asks for a preference, not a procedure: only "how do I/we", "how can", "how to".
  ['howto', /\b(how (do|can|should) (i|we|you)|how to|steps? (to|for)|way to|procedure|instructions? for|guide to)\b|(كيف|شلون) (أ|ا|ن|يمكن|يتم)|طريقة|خطوات|\b(wie (kann|mache|machen|soll) (ich|man|wir)|anleitung|schritte)\b/iu],
  ['history', /\b(what happened|when did|when was|last (time|week|month|year)|yesterday|ago|previously|earlier this|history of|lately|recently|these days)\b|ماذا حدث|ما الذي حدث|شصار|شنو صار|أمس|امس|البارحة|سابقا|سابقاً|الأسبوع الماضي|الاسبوع الماضي|\b(was ist passiert|wann war|gestern|letzte woche|früher)\b/iu],
  ['person', /\b(who|whom|whose)\b|من (هو|هي|هم)|منو|مين|\b(wer|wem|wessen)\b/iu],
];

/**
 * MEM-HIST-01: does the message ask what WAS true (a month or year, "before the switch", "used to",
 * "originally", "چانت", "قبل التغيير", "früher", "vorher")? Then recall also reads replaced facts,
 * labelled as no longer current. Rules only.
 */
const MONTH = /\b(in|im|during|before|since|bis|seit)\s+(january|february|march|april|may|june|july|august|september|october|november|december|januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember)\b|\b(19|20)\d{2}\b/iu;
const AR_MONTH = /(ب|في |قبل |بشهر |في شهر )(كانون|شباط|آذار|اذار|نيسان|أيار|ايار|حزيران|تموز|آب|اب|أيلول|ايلول|تشرين|يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر)/u;
// Explicit time words only: a bare past verb (was, چان, چنا, كان) is also how a current question is
// asked in conversation ("منو چان الشخص اللي نتواصل وياه؟"), and reading replaced facts then adds noise.
const PAST_STATE = /\b(before (the|we) (switch|change|move|migration|update)|used to|originally|at first|at the time|back then|previously)\b|قبل (التغيير|التبديل|الانتقال|النقل)|سابقاً|سابقا|في البداية|بالبداية|\b(früher|vorher|ursprünglich|damals)\b/iu;

export function asksAboutThePast(query: string): boolean {
  const q = String(query ?? '').slice(0, 2000);
  return MONTH.test(q) || AR_MONTH.test(q) || PAST_STATE.test(q);
}

export function classifyIntent(query: string): RecallIntent {
  const q = String(query ?? '').slice(0, 2000);
  for (const [intent, re] of PATTERNS) if (re.test(q)) return intent;
  return 'fact';
}

/** Memory types and drawer kinds each intent prefers. */
export const INTENT_ROUTES: Readonly<Record<RecallIntent, { types: ReadonlySet<string>; drawers: ReadonlySet<string>; text?: RegExp }>> = {
  fact: { types: new Set(['fact', 'preference']), drawers: new Set() },
  howto: { types: new Set(['procedure', 'skill', 'instruction', 'experience', 'lesson', 'howto']), drawers: new Set(['experience']) },
  history: { types: new Set(['event', 'episode', 'conversation', 'task', 'task-summary', 'summary']), drawers: new Set(['task']) },
  person: { types: new Set(['relationship', 'person', 'contact']), drawers: new Set(['people']) },
  decision: {
    types: new Set(['decision']),
    drawers: new Set(),
    text: /\b(decided|decision|because|so that|from now on|we chose)\b|قرار|قررنا|لأن|لان|من الآن|\b(entschieden|weil|ab jetzt)\b/iu,
  },
};

/** Does this memory fit what the intent looks for? (fact: no preference, never boosted) */
export function fitsIntent(intent: RecallIntent, m: { type?: string; drawer?: { kind: string } | null; content?: string }, viaGraph = false): boolean {
  if (intent === 'fact') return false;
  const r = INTENT_ROUTES[intent];
  if (m.type && r.types.has(m.type)) return true;
  if (m.drawer && r.drawers.has(m.drawer.kind)) return true;
  if (intent === 'person' && viaGraph) return true;
  return !!(r.text && m.content && r.text.test(m.content));
}

const QUESTION = /[?؟]|\b(what|who|whom|whose|where|when|which|how|why|do you (know|remember)|did (i|we)|is there|are there)\b|(^|\s)(ماذا|من هو|من هي|أين|اين|وين|متى|شوكت|كم|شگد|شكد|شنو|شنهو|منو|مين|هل|ليش|لماذا|كيف|شلون)(\s|$)|\b(wer|wo|wann|wie|welche[rsmn]?|warum|weißt du)\b/iu;

/**
 * MD8: is this message a question that memory could answer? Only then does
 * "no reliable memory" tell the agent to ask; a greeting, thanks or an order
 * gets no memory line at all (as before).
 */
export function isMemoryQuestion(query: string, contentWords: number): boolean {
  return contentWords >= 2 && QUESTION.test(String(query ?? '').slice(0, 2000));
}

/**
 * Memory Phase 4 (answer for the date asked): the end of the month a past question names, as a time
 * ("in January 2026", "im März", "بشباط", "في كانون الثاني"), or null. Without a year: this year, or
 * last year when that month is still ahead. Rules only; months in English, German and Arabic.
 */
const MONTH_INDEX: ReadonlyArray<[RegExp, number]> = [
  [/\b(january|januar)\b|يناير|كانون الثاني/iu, 0], [/\b(february|februar)\b|فبراير|شباط/iu, 1], [/\b(march|märz|maerz)\b|مارس|آذار|اذار/iu, 2],
  [/\b(april)\b|أبريل|ابريل|نيسان/iu, 3], [/\b(may|mai)\b|مايو|أيار|ايار/iu, 4], [/\b(june|juni)\b|يونيو|حزيران/iu, 5], [/\b(july|juli)\b|يوليو|تموز/iu, 6],
  [/\b(august)\b|أغسطس|اغسطس|(^|[\sبفي])آب|(^|[\sبفي])اب(?=[\s؟?.,]|$)/iu, 7], [/\b(september)\b|سبتمبر|أيلول|ايلول/iu, 8], [/\b(october|oktober)\b|أكتوبر|اكتوبر|تشرين الأول|تشرين الاول/iu, 9],
  [/\b(november)\b|نوفمبر|تشرين الثاني/iu, 10], [/\b(december|dezember)\b|ديسمبر|كانون الأول|كانون الاول/iu, 11],
];
export function askedMonthEnd(query: string, now = Date.now()): number | null {
  const q = String(query ?? '').slice(0, 2000);
  if (!(MONTH.test(q) || AR_MONTH.test(q))) return null;
  const hit = MONTH_INDEX.find(([re]) => re.test(q));
  if (!hit) return null;
  const y = /\b(19|20)\d{2}\b/.exec(q);
  const today = new Date(now);
  let year = y ? Number(y[0]) : today.getUTCFullYear();
  if (!y && hit[1] > today.getUTCMonth()) year -= 1;
  return Date.UTC(year, hit[1] + 1, 1) - 1;
}

/** "before the switch", "used to", "früher", "قبل التغيير": the older state is asked, without a date. */
export const asksTheOlderState = (query: string): boolean => PAST_STATE.test(String(query ?? '').slice(0, 2000));
