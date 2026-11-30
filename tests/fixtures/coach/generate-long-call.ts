// Writes `calls/call-07-ninety-minutes.txt` and its labels: a 90-minute invented call for the replay harness's tests
// (023 T009, SC-013). It is generated, not written by hand, from a seed: the same seed always gives the same files, and
// the tests check the committed files against the generator. It shows that the counting works over a long call; it says
// nothing about how often a real model asks (T037 measures that on a real call). Every name and sentence is invented.
//
//   pnpm exec tsx tests/fixtures/coach/generate-long-call.ts        # rewrites the two committed files
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const LONG_CALL_NAME = 'call-07-ninety-minutes';
export const LONG_CALL_SEED = 7;
const HOST = 'Dana Whitlock';
const GUEST = 'Teodor Quill';

const ASK =
  'Before we start, I transcribe my calls so I can give you my full attention, and AI reads the transcript to help me. Is that okay with you?';
const PLAN =
  "I'd like to hear what's happened to your kite, tell you how the club works and what it costs, and agree a next step. Does that work?";
const HOW =
  'Each month we post you a repair kit matched to your kite, and one of us checks the kite with you on a video call before you fly it.';
const PRICE =
  "It's 12 dollars a month. There's no joining fee. If you're not happy within 30 days of your first payment, we refund it in full. After that you can cancel at any time.";

/** Sentences for the stretches between the points. None of them says anything a checklist point or a never-say entry looks for. */
const HOST_TALK = [
  'Tell me more about where you fly most.',
  'And what wind do you like for it?',
  'That sounds like a good spot for a delta.',
  'How did you come to kites in the first place?',
  'Do you fly with anyone, or on your own?',
  'What does a good day look like for you?',
  'I see. And how long have you had it?',
  'Right, that makes sense.',
  'Which line do you use on it?',
  'Go on, I am listening.',
  'How do you store it between flights?',
  'What would you change about it if you could?',
  'That is useful to know, thank you.',
  'And do you take it with you when you travel?',
  'So the repairs have mostly been on the spine.',
  'Have you tried flying it in lighter wind?',
  'Is the tail the original one?',
  'What do you do when the wind drops?',
];
const GUEST_TALK = [
  'Mostly on the sands, early, before the families arrive.',
  'A steady breeze from the west is best for it.',
  'My uncle gave me a kite when I was nine and I never stopped.',
  'Sometimes with a neighbour, mostly on my own.',
  'A good day is a long glide and nothing snapping.',
  'About three summers now.',
  'The line is a thin braided one, I forget the make.',
  'I keep it rolled in a tube behind the door.',
  'I would make the spine a little stiffer.',
  'It comes in the car on every trip.',
  'I have not tried it in light wind yet.',
  'The tail is a spare I stitched myself.',
  'Then I sit and watch other people fly.',
  'It is a hobby, nothing serious.',
  'The cane I tried before was far too heavy.',
  'I like the colour, it shows against the sky.',
];

/** A small seeded generator (mulberry32): the same seed always draws the same numbers. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const stamp = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

interface Row {
  at: number;
  who: string;
  text: string;
}

/** The call and its labels. The points fall at fixed minutes: the price at minute 20, after its due point of 10; the next step in the last minute. */
export function generateLongCall(seed = LONG_CALL_SEED): { transcript: string; labels: object } {
  const random = seeded(seed);
  const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)]!;
  const fixed: (Row & { item?: string; quote?: string })[] = [
    { at: 2, who: HOST, text: `Hello Teodor, thanks for making the time.` },
    { at: 5, who: GUEST, text: 'Hello Dana, glad to be here.' },
    { at: 8, who: HOST, text: ASK, item: 'notice', quote: 'Before we start, I transcribe my calls so' },
    { at: 17, who: GUEST, text: "Yes, that's fine." },
    { at: 20, who: HOST, text: PLAN },
    { at: 29, who: GUEST, text: 'That works for me.', item: 'plan-yes', quote: 'That works for me.' },
    { at: 360, who: HOST, text: 'So the spine snapped and glue only lasts an afternoon. Is that right?' },
    { at: 368, who: GUEST, text: "Yes, that's right.", item: 'problem-yes', quote: "Yes, that's right." },
    { at: 420, who: HOST, text: HOW, item: 'how-it-works', quote: 'Each month we post you a repair kit' },
    { at: 1200, who: HOST, text: PRICE, item: 'price', quote: "It's 12 dollars a month" },
    { at: 5330, who: HOST, text: 'Shall I send you the sign-up form on Friday?' },
    { at: 5345, who: GUEST, text: "Yes, send it on Friday and I'll sign it that day.", item: 'next-step', quote: 'Yes, send it on Friday' },
    { at: 5362, who: HOST, text: 'Lovely, speak soon.' },
  ];
  const rows: (Row & { item?: string; quote?: string })[] = [...fixed];
  // Talk between the fixed lines: a line every 9 to 23 seconds, never within 8 seconds of a fixed one.
  for (let at = 35; at < 5320; at += 9 + Math.floor(random() * 15)) {
    if (fixed.some((f) => Math.abs(f.at - at) < 8)) continue;
    const host = random() < 0.5;
    rows.push({ at, who: host ? HOST : GUEST, text: pick(host ? HOST_TALK : GUEST_TALK) });
  }
  rows.sort((a, b) => a.at - b.at);

  const transcript = `${rows.map((r) => `[${stamp(r.at)}] ${r.who}: ${r.text}`).join('\n\n')}\n`;
  const items: Record<string, { line: number; time: string; quote: string }> = {};
  rows.forEach((r, i) => {
    if (r.item && r.quote) items[r.item] = { line: i + 1, time: stamp(r.at), quote: r.quote };
  });
  return {
    transcript,
    labels: { transcript: `${LONG_CALL_NAME}.txt`, host: HOST, checklist: 'checklist-v2.json', items, slips: [], replay: {} },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { transcript, labels } = generateLongCall();
  const folder = fileURLToPath(new URL('./calls/', import.meta.url));
  writeFileSync(`${folder}${LONG_CALL_NAME}.txt`, transcript);
  writeFileSync(`${folder}${LONG_CALL_NAME}.labels.json`, `${JSON.stringify(labels, null, 2)}\n`);
}
