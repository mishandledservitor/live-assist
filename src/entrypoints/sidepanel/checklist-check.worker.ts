// The side panel's import check (023 T033, FR-005, FR-058). It runs a checklist file's patterns off the panel's thread and
// is stopped from outside when one does not finish. All of its behaviour is `createCheckWorker`.
import { createCheckWorker, type CheckRequest } from '../../core/coach/import';

const handle = createCheckWorker((event) => self.postMessage(event));
self.onmessage = (event: MessageEvent<CheckRequest>) => handle(event.data);
