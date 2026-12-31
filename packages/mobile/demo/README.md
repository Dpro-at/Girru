# The phone demo

"Try the demo" in the phone app shows Girru to somebody who has not paired a
computer yet. It is the real page (the core-ui build) on sample data.

| File | What it does |
|---|---|
| `story.cjs` | The sample company in English and German: agents, chats, requests, tasks, canned replies, terminal files. Change the content here. |
| `answers.cjs` | Answers the page's `/api` requests from the story, in memory. Unknown requests get a 404, other addresses are refused. |
| `faces/` | The agents' characters, one folder each (original designs): `still.webp` for the smallest faces and the layers that blink. From 56 px up the page's motion engine draws the character itself (`motion` in the story). |
| `prepare.mjs` | Copies the core-ui build and one `demo.js` into `../ios/DemoPage`. |
| `preview.mjs` | The demo in a browser at phone size: `node preview.mjs en` or `de`, then `http://127.0.0.1:41554/`. |

Rules: every text is a pair `[English, German]`; nothing in the demo is real
(no real names, addresses or companies); nothing is saved, so opening the demo
again starts it from the beginning. The agents never claim that work was
really done outside the demo.

Test: `node --test tests/phone-demo.test.cjs` in `packages/core-ui`. It checks
the answers against the page's own contracts.
