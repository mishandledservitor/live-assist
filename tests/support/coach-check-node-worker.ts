// The import check worker's behaviour on a Node worker thread, for the one test that needs a real thread (023 T033). The
// browser worker is src/entrypoints/sidepanel/checklist-check.worker.ts; both run `createCheckWorker`.
import { parentPort } from 'node:worker_threads';
import { createCheckWorker, type CheckRequest } from '../../src/core/coach/import';

const handle = createCheckWorker((event) => parentPort!.postMessage(event));
parentPort!.on('message', (request: CheckRequest) => handle(request));
