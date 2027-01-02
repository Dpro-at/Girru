// TEAM-FILES-01: the folders an agent may work in and the files in use. Shared by the browser boundary and the local bridge.
import { validAgentId } from './agent-id.js';

export const GIVEN_PATHS = '/api/agent-paths';
export const RESERVATIONS = '/api/file-reservations';
const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CODES = ['invalid', 'invalid_path', 'not_found', 'not_a_folder', 'closed_folder', 'too_many', 'main_agent'];
const record = x => !!x && typeof x === 'object' && !Array.isArray(x);
const line = (x, max) => typeof x === 'string' && x.length <= max;
const access = x => x === 'read' || x === 'edit';
const fail = () => { throw Error('Invalid agent paths response'); };

/** What a path of this contract points at, or null. */
export function agentPathsTarget(path) {
  if (path === GIVEN_PATHS) return { kind: 'given' };
  if (path === RESERVATIONS) return { kind: 'files' };
  const file = new RegExp(`^/api/file-reservations/(${ID})$`).exec(path);
  if (file) return { kind: 'file', id: file[1] };
  const m = new RegExp(`^/api/agents/([^/?#]+)/paths(?:/(${ID}))?$`).exec(path);
  return m && validAgentId(m[1]) ? { kind: m[2] ? 'row' : 'agent', agentId: m[1], id: m[2] } : null;
}

export function allowedAgentPaths(method, path, body) {
  const t = agentPathsTarget(path);
  if (!t) return false;
  if (method === 'GET') return body === undefined && ['agent', 'given', 'files'].includes(t.kind);
  if (method === 'DELETE') return body === undefined && ['row', 'given', 'file'].includes(t.kind);
  if (!record(body) || !access(body.access)) return false;
  if (method === 'POST') return t.kind === 'agent' && Object.keys(body).sort().join() === 'access,path' && line(body.path, 4096) && body.path.length > 0 && !/[\u0000-\u001f\u007f]/.test(body.path);
  return method === 'PUT' && t.kind === 'row' && Object.keys(body).join() === 'access';
}

const row = (x, named) => {
  if (!record(x) || !line(x.id, 64) || !validAgentId(x.agentId) || !line(x.path, 4096) || !access(x.access) || !line(x.task, 200)) fail();
  if (named && !line(x.agentName, 200)) fail();
  return { id: x.id, agentId: x.agentId, path: x.path, access: x.access, lasting: x.lasting === true, task: x.task, byMain: x.byMain === true, ...(named ? { agentName: x.agentName } : {}) };
};
const list = (x, max, each) => Array.isArray(x) && x.length <= max ? x.map(each) : fail();

export function agentPathsResponse(path, status, body) {
  const t = agentPathsTarget(path);
  if (!t) fail();
  if (status !== 200 && status !== 201) { const code = record(body) ? body.code : undefined; return CODES.includes(code) ? { code } : null; }
  if (record(body) && body.ok === true) return { ok: true };
  if (t.kind === 'agent' && status === 200) {
    if (!record(body)) fail();
    return { main: body.main === true, own: list(body.own, 50, p => { if (!record(p) || !line(p.name, 200) || !line(p.path, 4096)) fail(); return { name: p.name, path: p.path }; }), paths: list(body.paths, 1000, x => row(x)) };
  }
  if (t.kind === 'given') return { paths: list(record(body) ? body.paths : null, 5000, x => row(x, true)) };
  if (t.kind === 'files') return { files: list(record(body) ? body.files : null, 5000, x => {
    if (!record(x) || !line(x.id, 64) || !line(x.path, 4096) || !line(x.agentId, 128) || !line(x.agentName, 200) || !line(x.task, 400) || !line(x.takenAt, 40)) fail();
    return { id: x.id, path: x.path, agentId: x.agentId, agentName: x.agentName, task: x.task, takenAt: x.takenAt };
  }) };
  return row(body);
}
