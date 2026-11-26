# Contract: the coach's request and answer (022)

## Request

`buildCoachRequest` returns a `ChatRequest` (`src/core/chat/provider.ts`) and the turn to record once answered.

- `system`: `COACH_PROMPT`, byte-identical on every request.
- Turns: each earlier answered turn replayed exactly (`notes` if it carried the brief, `context`, `question`, then the assistant's `text`), then the new turn.
- First turn's `context`: the checklist block, a blank line, then the lines block. Later turns: the lines block only.
- Checklist block: `Checklist:` then one line per item, `- <id> (the host must say it): <description>` or `(the other party must say it)`; then, if the checklist has described never-say entries, `Never say (the host):` and `- <id>: <description>`. The consent item is not listed: it is decided on the machine. Pattern entries are not listed either.
- Lines block: a header (`Lines so far:` on the first turn, `New and changed lines (a changed line replaces the earlier one with the same reference):` later, `No new lines.` when a turn is sent only to re-judge), then one line each: `L12 [00:31] Dana Whitlock: text`. A line with no confirmed speaker is `L13 [00:35] Others: text`. The host is named once in the header of the first block: `The host is <name>.`
- `notes`: the brief, under `Notes for this call (not said in the call):`, on the first turn, and again on the turn after it is replaced, under `These notes replace the earlier notes:`. A turn records which version it carried, never the text; once notes are replaced, the earlier turn replays `Earlier notes, since replaced.` in their place, so superseded notes are never sent again (008 FR-012, FR-017).
- `question`: `Answer with the JSON object only.`, preceded by `Re-judge: <item ids>.` when a tick was withdrawn.
- `maxOutputTokens`: 600.

No request is built when consent is not yes, or when there is no settled line not yet sent and nothing to re-judge. A turn whose request failed has no answer: it is not replayed and its lines count as not sent.

## Answer

```json
{
  "done": [{ "item": "plan-yes", "line": "L7" }],
  "slips": [{ "entry": "member-name", "line": "L22" }],
  "risks": [{ "text": "Flies only on one beach", "line": "L9" }],
  "suggestion": { "text": "Ask how far they will travel to fly.", "line": "L9", "fromNotes": false }
}
```

`parseCoachAnswer(text)`: the first balanced JSON object in the text; `null` if there is none or it does not parse. Every array is optional. An entry is dropped, and counted in `dropped`, when a field is missing or of the wrong type, when a `line` is not of the form `L<digits>` with an optional `.w<digits>`, when a suggestion has 20 words or more, or when a suggestion has neither a line nor `fromNotes: true`.

## Applying an answer

`applyAnswer(state, answer, { checklist, lines, sent, nowMs, asked })`:

- an item is ticked when it exists, is not the consent item, is not already ticked, and its `line` is a reference that was sent, resolves to a current settled line, and that line's role equals the item's `who`;
- a slip counts when its entry exists and has a description, and its line was sent, is current and settled, and is the host's;
- everything else in the answer is ignored and counted;
- nothing in the answer removes a tick.

`rejudge(state, lines)` withdraws every tick (and judged slip) whose line is gone or whose role or text differs from when it was recorded, and lists the items to put to the model again.
