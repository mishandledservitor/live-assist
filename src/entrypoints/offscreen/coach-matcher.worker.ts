// The pattern worker (023 FR-058). It runs the checklist's patterns off the offscreen document's thread and is stopped
// from outside when one overruns. All of its behaviour is `createMatchWorker`; this file only connects it to the port.
import { createMatchWorker, type MatcherRequest } from '../../core/coach/match';

const handle = createMatchWorker((event) => self.postMessage(event));
self.onmessage = (event: MessageEvent<MatcherRequest>) => handle(event.data);
