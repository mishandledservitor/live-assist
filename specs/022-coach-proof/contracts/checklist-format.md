# Contract: the checklist file (022)

One JSON document. `parseChecklist(value: unknown)` returns `{ ok: true, checklist }` or `{ ok: false, errors: string[] }` with every problem found; nothing is partly accepted.

```json
{
  "version": 1,
  "name": "Kite club sales call",
  "items": [
    {
      "id": "notice",
      "label": "Transcript notice",
      "who": "host",
      "description": "The host says the call is transcribed and read by AI, asks if that is okay, and the other party agrees.",
      "group": "Opening",
      "mustHit": true
    },
    {
      "id": "plan-yes",
      "label": "Yes to the plan",
      "who": "other",
      "description": "The other party agrees to the plan for the call."
    }
  ],
  "consent": { "item": "notice", "host": ["transcrib", "\\bai\\b", "okay|ok\\b|all right|alright"] },
  "neverSay": [
    { "id": "refund-window", "label": "Refund window", "pattern": "…", "correct": "30 days from the first payment" },
    { "id": "member-name", "label": "A member's name", "description": "The host names another member or where they fly." }
  ],
  "approvedLines": ["If you're not happy within 30 days of your first payment, we refund it in full."]
}
```

Rules, each a refusal when broken:

- `version` is `1`; `name`, every `id`, `label` and `description` is a non-empty string within its length (data-model.md).
- `items` has at least one entry; item ids are unique; `who` is `host` or `other`.
- `consent`, when present, names an existing item whose `who` is `host`, and has at least one pattern.
- A never-say entry has `pattern` or `description`, not both and not neither; ids are unique.
- Every pattern (consent and never-say) compiles as a JavaScript regular expression with the `i` and `u` flags.
- No never-say pattern matches any approved line after normalisation. The error names the entry id and quotes the line.

Matching (`never-say.ts`): a line is lower-cased, curly apostrophes become straight and white space is collapsed; the pattern is tested against that text and against the same text with number words up to ninety-nine turned into digits, and a match in either counts. A match is reported once per entry per line.

An error text never repeats a line of a transcript; it may quote the checklist's own content.
