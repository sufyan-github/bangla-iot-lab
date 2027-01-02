import {
  isCircuitDocument,
  isLogicSheet,
  migrateCircuit,
  type LogicSheet,
} from '@banglalab/shared';
import { matchingStarter, starterProgram } from '../lab/starters';
import {
  programText,
  projectStore,
  type BoardProgram,
  type ProjectContent,
  type ProjectRecord,
} from '../storage/projects';
import { saveToAccountNow } from './autosave';
import { call, type Answer } from './client';
import { saveToCloud } from './cloud';

/**
 * Links to circuits (D-171). A link shows a copy of the circuit as it was when
 * shared. It carries the built program of a board, as someone with no account
 * cannot build it and the circuit would not run for them; a ready-made one is
 * left out, as the lab has it. What the student measured is left out too.
 */
export interface Share {
  code: string;
  /** Whether others may make a copy of their own. */
  copy: boolean;
  /** Whether the page says who made it. */
  name: boolean;
  updatedAt: string;
}

export const shareAddress = (code: string) => `${window.location.origin}/s/${code}`;

const boardType = (project: Pick<ProjectRecord, 'circuit'>, id: string) =>
  project.circuit.components.find((c) => c.id === id)?.type === 'esp32' ? 'esp32' : 'uno';

/** A program as it was last uploaded, with what was built from it unless the lab has that itself. */
function sharedProgram(project: ProjectRecord, id: string, program: BoardProgram): BoardProgram {
  const current = program.hex !== null && program.hexSource === programText(program);
  const readyMade = matchingStarter(programText(program), boardType(project, id)) !== undefined;
  return current && !readyMade ? program : { ...program, hex: null, hexSource: null };
}

/** Programs that someone with the link could not run, as they were not uploaded since they changed. */
export const notUploaded = (project: ProjectRecord): string[] =>
  Object.entries(project.programs).flatMap(([id, program]) =>
    program.source.trim() === '' ||
    (program.hex !== null && program.hexSource === programText(program)) ||
    matchingStarter(programText(program), boardType(project, id)) !== undefined
      ? []
      : [id],
  );

const sharedDocument = (project: ProjectRecord) => ({
  name: project.name,
  circuit: project.circuit,
  programs: Object.fromEntries(
    Object.entries(project.programs).map(([id, p]) => [id, sharedProgram(project, id, p)]),
  ),
  ...(project.sheet === undefined ? {} : { sheet: project.sheet }),
});

/** The circuit's id in the account, saved there first when it is not yet. */
async function inAccount(projectId: string): Promise<Answer<ProjectRecord>> {
  await saveToAccountNow(projectId);
  let project = await projectStore.get(projectId);
  if (!project) return { ok: false, error: 'no-such-project' };
  if (!project.cloudId) {
    const saved = await saveToCloud(project);
    if (!saved.ok) return saved;
    project = (await projectStore.get(projectId))!;
  }
  return { ok: true, value: project };
}

/** The link this circuit has now, if it has one. */
export async function currentShare(project: ProjectRecord): Promise<Answer<Share | null>> {
  if (!project.cloudId) return { ok: true, value: null };
  const answer = await call<{ share: Share | null }>(`/v1/projects/${project.cloudId}/share`);
  // The account's copy is gone, and its link with it: sharing saves it anew.
  if (!answer.ok && answer.error === 'no-such-project') return { ok: true, value: null };
  return answer.ok ? { ok: true, value: answer.value.share } : answer;
}

/** Makes a link to the circuit, or shows the circuit as it is now at the link it has. */
export async function shareCircuit(
  projectId: string,
  shows: { copy: boolean; name: boolean },
): Promise<Answer<Share>> {
  const saved = await inAccount(projectId);
  if (!saved.ok) return saved;
  const send = (project: ProjectRecord) =>
    call<{ share: Share }>(`/v1/projects/${project.cloudId}/share`, {
      document: sharedDocument(project),
      ...shows,
    });
  let answer = await send(saved.value);
  if (!answer.ok && answer.error === 'no-such-project') {
    const anew = await saveToCloud({ ...saved.value, cloudId: undefined });
    if (!anew.ok) return anew;
    answer = await send({ ...saved.value, cloudId: anew.value.id });
  }
  return answer.ok ? { ok: true, value: answer.value.share } : answer;
}

export const closeShare = (project: ProjectRecord) =>
  call<{ ok: true }>(`/v1/projects/${project.cloudId}/share/close`, {});

/** A circuit someone else shared, ready to open. */
export interface SharedCircuit {
  code: string;
  copy: boolean;
  by: string | null;
  content: ProjectContent;
}

const text = (value: unknown): value is string => typeof value === 'string';

/** A program from a link, or null when it is not one: it was written by someone else. */
function readProgram(value: unknown): BoardProgram | null {
  const p = value as Partial<BoardProgram> | null;
  if (typeof p !== 'object' || p === null || !text(p.source)) return null;
  const files = Array.isArray(p.files)
    ? p.files.filter((f) => text(f?.name) && text(f?.source))
    : [];
  return {
    source: p.source,
    hex: text(p.hex) ? p.hex : null,
    hexSource: text(p.hex) && text(p.hexSource) ? p.hexSource : null,
    ...(files.length > 0 ? { files: files.map(({ name, source }) => ({ name, source })) } : {}),
  };
}

/** Opens a link's circuit. Everything in it is checked, as anyone may have made it. */
export async function openShared(code: string): Promise<Answer<SharedCircuit>> {
  const answer = await call<{
    copy: boolean;
    by: string | null;
    document: { name?: unknown; circuit?: unknown; programs?: unknown; sheet?: unknown };
  }>(`/v1/shared/${encodeURIComponent(code)}`);
  if (!answer.ok) return answer;
  const { copy, by, document } = answer.value;
  const circuit = migrateCircuit(document.circuit);
  if (!circuit || !isCircuitDocument(circuit)) return { ok: false, error: 'cannot-open' };
  const programs: Record<string, BoardProgram> = {};
  for (const [id, value] of Object.entries(document.programs ?? {})) {
    const program = readProgram(value);
    if (!program || !circuit.components.some((c) => c.id === id)) continue;
    const board = boardType({ circuit }, id);
    const starter = program.hex ? undefined : matchingStarter(programText(program), board);
    programs[id] = starter ? await starterProgram(starter, board) : program;
  }
  const sheet: LogicSheet | undefined = isLogicSheet(document.sheet) ? document.sheet : undefined;
  return {
    ok: true,
    value: {
      code,
      copy: copy === true,
      by: text(by) ? by : null,
      content: {
        name: text(document.name) ? document.name.slice(0, 80) : '',
        circuit,
        programs,
        ...(sheet ? { sheet } : {}),
      },
    },
  };
}
