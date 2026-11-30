// The matcher worker's behaviour on a Node worker thread, for the one test that needs a real thread (023 T032). The
// browser worker is src/entrypoints/offscreen/coach-matcher.worker.ts; both run `createMatchWorker`.
import { parentPort } from 'node:worker_threads';
import { createMatchWorker, type MatcherRequest } from '../../src/core/coach/match';

const handle = createMatchWorker((event) => parentPort!.postMessage(event));
parentPort!.on('message', (request: MatcherRequest) => handle(request));
