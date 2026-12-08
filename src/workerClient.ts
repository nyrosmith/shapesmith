// One shared worker for all tools (manifold-3d is embedded only once).
import BuildWorker from './worker?worker&inline';
import type { WorkerRequest, WorkerResponse } from './worker';

const worker = new BuildWorker();
const listeners = new Set<(msg: WorkerResponse) => void>();
worker.onmessage = (e: MessageEvent<WorkerResponse>) => listeners.forEach((l) => l(e.data));

export const send = (msg: WorkerRequest, transfer: Transferable[] = []) => worker.postMessage(msg, transfer);
export const listen = (l: (msg: WorkerResponse) => void) => listeners.add(l);
