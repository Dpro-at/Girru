// VOICE-LANG-01: which language each part of a reply is spoken in.
// Order: 1) the language of each part, found here; 2) unclear (very short text, a name) → Girru's own
// language when it is written in the same letters, otherwise the most common language for those letters;
// 3) a fixed language chosen in Settings always wins. Single foreign words stay in the sentence's language.

/** Every language Girru can speak with at least one engine (36). */
export const SPEECH_LANGUAGES = ['ar','bg','cs','da','de','el','en','es','et','fi','fr','he','hi','hr','hu','id','it','ja','ko','lt','lv','ms','nl','no','pl','pt','ro','ru','sk','sl','sv','sw','tr','uk','vi','zh'];

/** One short, neutral sample per language for “Try a sentence” and voice previews. Never a person's name. */
export const SAMPLE_SENTENCES = Object.freeze({
 ar:'مرحباً، كيف أقدر أساعدك اليوم؟', bg:'Здравейте, с какво мога да помогна днес?', cs:'Dobrý den, s čím vám dnes mohu pomoci?',
 da:'Hej, hvad kan jeg hjælpe dig med i dag?', de:'Hallo, wie kann ich dir heute helfen?', el:'Γεια σας, πώς μπορώ να βοηθήσω σήμερα;',
 en:'Hello, how can I help you today?', es:'Hola, ¿en qué puedo ayudarte hoy?', et:'Tere, kuidas saan täna aidata?',
 fi:'Hei, miten voin auttaa tänään?', fr:'Bonjour, comment puis-je vous aider aujourd’hui ?', he:'שלום, איך אפשר לעזור היום?',
 hi:'नमस्ते, आज मैं आपकी कैसे मदद कर सकता हूँ?', hr:'Bok, kako vam danas mogu pomoći?', hu:'Szia, miben segíthetek ma?',
 id:'Halo, apa yang bisa saya bantu hari ini?', it:'Ciao, come posso aiutarti oggi?', ja:'こんにちは。今日は何をお手伝いしましょうか?',
 ko:'안녕하세요, 오늘 무엇을 도와드릴까요?', lt:'Labas, kuo galiu šiandien padėti?', lv:'Sveiki, kā es šodien varu palīdzēt?',
 ms:'Helo, apa yang boleh saya bantu hari ini?', nl:'Hallo, waarmee kan ik je vandaag helpen?', no:'Hei, hva kan jeg hjelpe deg med i dag?',
 pl:'Cześć, w czym mogę dziś pomóc?', pt:'Olá, como posso ajudar hoje?', ro:'Bună, cu ce te pot ajuta astăzi?',
 ru:'Здравствуйте, чем я могу помочь сегодня?', sk:'Dobrý deň, s čím vám dnes môžem pomôcť?', sl:'Pozdravljeni, kako vam lahko danes pomagam?',
 sv:'Hej, vad kan jag hjälpa dig med i dag?', sw:'Habari, nikusaidie nini leo?', tr:'Merhaba, bugün sana nasıl yardımcı olabilirim?',
 uk:'Вітаю, чим я можу допомогти сьогодні?', vi:'Xin chào, hôm nay tôi có thể giúp gì cho bạn?', zh:'你好,今天我能帮你什么?',
});
export const sampleSentence = language => SAMPLE_SENTENCES[language] ?? SAMPLE_SENTENCES.en;

/** Language codes written in each family of letters; the first one is the default for those letters. */
const SCRIPT_LANGUAGES = { arabic:['ar'], hebrew:['he'], greek:['el'], cyrillic:['ru','uk','bg'], devanagari:['hi'], hangul:['ko'], kana:['ja'], han:['zh','ja'], latin:['en','de','fr','es','it','pt','nl','sv','no','da','fi','pl','cs','sk','sl','hr','hu','ro','tr','lt','lv','et','id','ms','sw','vi'] };
const scriptOf = ch => {
 const c = ch.codePointAt(0);
 if ((c >= 0x0600 && c <= 0x06ff) || (c >= 0x0750 && c <= 0x077f) || (c >= 0xfb50 && c <= 0xfdff) || (c >= 0xfe70 && c <= 0xfeff)) return 'arabic';
 if (c >= 0x0590 && c <= 0x05ff) return 'hebrew';
 if (c >= 0x0370 && c <= 0x03ff) return 'greek';
 if (c >= 0x0400 && c <= 0x04ff) return 'cyrillic';
 if (c >= 0x0900 && c <= 0x097f) return 'devanagari';
 if ((c >= 0xac00 && c <= 0xd7af) || (c >= 0x1100 && c <= 0x11ff)) return 'hangul';
 if (c >= 0x3040 && c <= 0x30ff) return 'kana';
 if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf)) return 'han';
 if (/\p{Script=Latin}/u.test(ch)) return 'latin';
 return null;
};
export const scriptOfLanguage = language => Object.keys(SCRIPT_LANGUAGES).find(s => SCRIPT_LANGUAGES[s].includes(language)) ?? null;

// Common short words per Latin-letter language (own lists). A word counts once per occurrence.
const WORDS = {
 en:'the and is are to of in it you that this for with was have not what how can will be my your we they do',
 de:'der die das und ist nicht ich du wir sie ein eine zu mit auf für von den dem ist es wie kann heute auch',
 fr:'le la les et est un une des pas je vous nous il elle que qui dans pour avec ce sur au du comment',
 es:'el la los las y es un una de que en no por para con se lo como qué pero muy está hoy',
 it:'il lo la gli le e è un una di che non per con sono come oggi anche ma della questo',
 pt:'o a os as e é um uma de que não para com em do da como você hoje mas está isso',
 nl:'de het een en is niet ik je wij zij van dat met voor op te zijn hoe kan vandaag ook',
 sv:'och är det en ett att jag du vi inte på med för som har kan vad hur i dag också',
 no:'og er det en et å jeg du vi ikke på med for som har kan hva hvordan i dag også snakke noe mye nå kanskje hjelpe fortelle hvorfor',
 da:'og er det en et at jeg du vi ikke på med for som har kan hvad hvordan i dag også tale noget meget nu måske hjælpe fortælle hvorfor',
 fi:'ja on ei se että minä sinä me he tämä mitä miten voin tänään myös kanssa',
 pl:'i jest nie to że ja ty my oni w na z do się jak co dziś czy',
 cs:'a je to že já ty my oni v na s do se jak co dnes být také',
 sk:'a je to že ja ty my oni v na s do sa ako čo dnes byť tiež',
 sl:'in je to da jaz ti mi oni v na s do se kako kaj danes biti tudi',
 hr:'i je to da ja ti mi oni u na s do se kako što danas biti također',
 hu:'a az és egy nem hogy én te mi ők van mit hogyan ma is meg',
 ro:'și este nu că eu tu noi ei în pe cu de la se cum ce astăzi un o',
 tr:'ve bir bu ne için ile da de ben sen biz onlar değil nasıl bugün mi çok',
 lt:'ir yra ne kad aš tu mes jie į su iš kaip ką šiandien taip',
 lv:'un ir ne ka es tu mēs viņi uz ar no kā ko šodien arī',
 et:'ja on ei see et mina sina meie nemad kuidas mida täna ka',
 id:'dan yang ini itu tidak saya kamu kami di ke dari untuk dengan apa bagaimana hari bisa karena',
 ms:'dan yang ini itu tidak saya awak kami di ke dari untuk dengan apa bagaimana hari boleh kerana',
 sw:'na ya wa ni kwa za la katika hii hiyo sana leo nini vipi mimi wewe sisi lakini kesho sasa sina nina una ana kama kwamba hapa ndiyo hapana asante karibu habari tunaweza',
 vi:'và là của có không tôi bạn chúng một những cho với được này hôm nay gì',
};
const WORD_SETS = Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, new Set(v.split(' '))]));
// Letters that mostly belong to one language (or a few); each one seen adds weight.
const LETTERS = [
 [/[ơư]|[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđ]/, {vi:3}], [/[ğış]/, {tr:3}], [/[șț]/, {ro:3}], [/[ăâî]/, {ro:1,vi:1}],
 [/[łńśźż]/, {pl:3}], [/[ąę]/, {pl:1,lt:1}], [/[ėįų]/, {lt:3}], [/[ěřů]/, {cs:3}], [/[ľĺŕô]/, {sk:3}], [/[őű]/, {hu:3}],
 [/[āēīūģķļņ]/, {lv:3}], [/õ/, {et:2,pt:1}], [/ß/, {de:3}], [/[æø]/, {no:2,da:2}], [/å/, {sv:1,no:1,da:1}],
 [/[äö]/, {de:1,sv:1,fi:1,et:1}], [/ü/, {de:1,tr:1,et:1,hu:1}], [/ñ|¿|¡/, {es:3}], [/[ãõ]/, {pt:2}], [/ç/, {fr:1,pt:1,tr:1}],
 [/[êèàùœ]/, {fr:1}], [/[ìò]/, {it:2}], [/đ/, {hr:2,vi:1}], [/[čšž]/, {cs:1,sk:1,sl:1,hr:1,lt:1,lv:1}], [/ć/, {hr:2,pl:1}],
];
const words = text => (text.toLowerCase().match(/[\p{L}\p{M}'’]+/gu) ?? []);

/** Best guess for text in Latin letters, or null when nothing points to a language. */
function latinLanguage(text, allowed) {
 const score = {};
 for (const w of words(text)) for (const [lang, set] of Object.entries(WORD_SETS)) if (set.has(w)) score[lang] = (score[lang] ?? 0) + 1;
 const lower = text.toLowerCase();
 for (const [re, add] of LETTERS) { const n = (lower.match(new RegExp(re.source, 'g')) ?? []).length; if (n) for (const [lang, w] of Object.entries(add)) score[lang] = (score[lang] ?? 0) + w * Math.min(n, 3); }
 let best = null, top = 0;
 for (const lang of allowed) if ((score[lang] ?? 0) > top) { best = lang; top = score[lang]; }
 return top >= 1 ? best : null;
}
const CYRILLIC_WORDS = {
 ru: new Set('и в не на я ты мы вы что это как с чем сегодня можно могу помочь привет здравствуйте он она они есть был где когда почему'.split(' ')),
 bg: new Set('и в не на аз ти ние вие какво това как с със днес мога да ще помогна здравейте той тя те е беше къде кога защо'.split(' ')),
};
function cyrillicLanguage(text) {
 const t = text.toLowerCase();
 if (/[іїєґ]/.test(t)) return 'uk';
 let ru = /[ыэё]/.test(t) ? 3 : 0, bg = /ъ/.test(t) ? 3 : 0;
 for (const w of words(t)) { if (CYRILLIC_WORDS.ru.has(w)) ru++; if (CYRILLIC_WORDS.bg.has(w)) bg++; }
 return ru > bg ? 'ru' : bg > ru ? 'bg' : null;
}

/** The language of a piece of text, or null when it cannot be told (callers then fall back). */
export function detectLanguage(text, allowed = SPEECH_LANGUAGES) {
 const counts = {};
 for (const ch of String(text)) { const s = scriptOf(ch); if (s) counts[s] = (counts[s] ?? 0) + 1; }
 const scripts = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
 if (!scripts.length) return null;
 const main = counts.kana ? 'kana' : scripts[0];
 if (main === 'latin') return latinLanguage(text, allowed.filter(l => SCRIPT_LANGUAGES.latin.includes(l)));
 if (main === 'cyrillic') return cyrillicLanguage(text);
 return SCRIPT_LANGUAGES[main][0];
}

const scriptOfWord = w => { for (const ch of w) { const s = scriptOf(ch); if (s) return s === 'kana' || s === 'han' ? 'cjk' : s; } return null; };
const SENTENCE = /[^.!?؟。!?\n]+[.!?؟。!?\n]*/g;

/** Splits a reply into parts, each with the language it is spoken in.
 * options: { fixed?: string ('auto' = none), appLanguage?: string, supported?: string[] } */
export function speechParts(text, options = {}) {
 const fixed = options.fixed && options.fixed !== 'auto' ? options.fixed : null;
 const clean = String(text).trim();
 if (!clean) return [];
 if (fixed) return [{ text: clean, language: fixed }];
 const app = options.appLanguage ? String(options.appLanguage).slice(0, 2).toLowerCase() : 'en';
 const fallbackFor = script => {
  if (script === 'cjk') return scriptOfLanguage(app) === 'han' || scriptOfLanguage(app) === 'kana' ? app : 'zh';
  return script && scriptOfLanguage(app) === script ? app : (SCRIPT_LANGUAGES[script]?.[0] ?? app);
 };
 const parts = [];
 for (const sentence of clean.match(SENTENCE) ?? [clean]) {
  // Runs of words in the same letters; a run of one word joins the run before it (D10).
  const tokens = sentence.split(/(\s+)/);
  const runs = [];
  for (const tok of tokens) {
   const s = /\S/.test(tok) ? scriptOfWord(tok) : null;
   const last = runs[runs.length - 1];
   if (!last || s === null || s === last.script) { if (last) { last.text += tok; if (s) last.words++; } else runs.push({ script: s, text: tok, words: s ? 1 : 0 }); continue; }
   runs.push({ script: s, text: tok, words: 1 });
  }
  const merged = [];
  for (const r of runs) {
   const prev = merged[merged.length - 1];
   if (prev && (r.words < 2 || r.script === null)) { prev.text += r.text; continue; }
   if (prev && prev.words < 2 && merged.length === 1 && r.words >= 2) { r.text = prev.text + r.text; merged.pop(); }
   merged.push({ ...r });
  }
  const sentenceLanguage = detectLanguage(sentence);
  for (const r of merged) {
   const here = merged.length === 1 ? sentenceLanguage : detectLanguage(r.text);
   parts.push({ text: r.text, language: here ?? fallbackFor(r.script) });
  }
 }
 // Join neighbours in the same language and drop empty pieces.
 const out = [];
 for (const p of parts) {
  const prev = out[out.length - 1];
  if (prev && prev.language === p.language) prev.text += p.text; else out.push({ ...p });
 }
 return out.map(p => ({ ...p, text: p.text.trim() })).filter(p => p.text);
}

/** Languages in the parts that the engine cannot speak (so the caller can say so instead of mis-speaking). */
export const unsupportedParts = (parts, supported) => [...new Set(parts.map(p => p.language).filter(l => !supported.includes(l)))];
