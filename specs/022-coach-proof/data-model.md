# Data model: Coach, phase 1 (022)

Nothing here is stored by the extension. These are the shapes the core passes around and the files the harness reads and writes.

## Checklist (`src/core/coach/checklist.ts`)

| Field | Type | Rule |
|---|---|---|
| `version` | `1` | any other value is refused |
| `name` | string | 1-80 characters |
| `items` | `ChecklistItem[]` | at least one; ids unique |
| `consent` | `{ item: string; host: string[] }` or absent | `item` names an existing item whose `who` is `host`; `host` is one or more patterns, all of which must match the host's line |
| `neverSay` | `NeverSayEntry[]` | may be empty; ids unique |
| `approvedLines` | `string[]` | may be empty; no pattern entry may match one |

**ChecklistItem**: `id` (1-40 characters, letters, digits, `-`), `label` (1-40), `who` (`host` or `other`), `description` (1-300), `group` (optional, 1-40), `mustHit` (optional boolean).

**NeverSayEntry**: `id`, `label`, then exactly one of `pattern` (a regular expression source, matched case-insensitively against the normalised line) or `description` (words for the model); `correct` (optional, the right figure, 1-80).

## Lines (`lines.ts`)

- **SpeakerRole**: `host`, `other`, `unknown`.
- **CoachLine**: `{ id, ref, startMs, endMs, role, label, text, rendered }`, derived from a settled `TranscriptSegment` and its meeting; `rendered` is `L12 [00:31] Name: text`, or with `Others` for an unknown speaker.

## Consent (`consent.ts`)

**ConsentState**: `{ status: 'waiting' }`, `{ status: 'asked', hostLine }`, `{ status: 'yes', hostLine, answerLine, by }`, `{ status: 'no', … }`, `{ status: 'unclear', hostLine, answerLine }`; `by` is `line` or `host` (the host said which). It is recomputed from the settled lines in order and the host's ruling, if any, so a relabelled line cannot leave a stale yes.

## Coach turn (`request.ts`)

`{ contextBlock, sentLines: Record<lineId, rendered>, question, briefVersion, answer }`. Only turns with an answer are replayed.

## Coach answer (`answer.ts`)

`{ done: {item, ref}[], slips: {entry, ref}[], risks: {text, ref}[], suggestion: {text, ref | null, fromNotes} | null, dropped: number }`, or `null` when the text holds no usable object.

## Tick state (`ticks.ts`)

- **Tick**: `{ item, lineId, role, text, atMs }`; `role` and `text` are the line's when it was ticked.
- **TickState**: `{ ticks: Record<itemId, Tick>, rejudge: string[], judgedSlips: {entry, lineId, text}[] }`.

Transitions: unticked → ticked (valid citation, FR-014); ticked → unticked and queued for re-judging (its line's role or text changed, or the line is gone, FR-015); nothing else removes a tick.

## Harness files

- **Transcript**: a text file of lines `[mm:ss] Name: text` (or `[h:mm:ss]`), blank lines between; anything else in the file makes the harness skip it.
- **Label file** (`<name>.labels.json`, see [contracts/replay-harness.md](contracts/replay-harness.md)): the transcript's path, the host's name as it appears in the transcript, per item the 1-based number of the transcript line that hit it or `"missed"`, the slips, and optional replay notes.
- **Score file** (`score-<stamp>.json` and `.md`): see the same contract.
