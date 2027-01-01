import { LESSONS, REPAIRS } from '@banglalab/lessons';
import { emptyCircuit, emptySheet } from '@banglalab/shared';
import { translate } from '@banglalab/i18n';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { track } from '../account/usage';
import { needsAccount, useVisitor } from '../account/visitor';
import { exampleContent, isExample } from '../home/examples';
import { useLocale, useT } from '../i18n';
import { FREE_REPAIRS } from '../lab/repair';
import { lessonProjects, startLesson } from '../lessons/start';
import { projectStore } from '../storage/projects';

const LabPage = lazy(() => import('../lab/LabPage').then((m) => ({ default: m.LabPage })));

/**
 * Starts the work an address names and goes to it: /start/new, /start/sheet,
 * /start/lesson/<id> and /start/example/<id>. An address, so that someone who
 * must first open an account comes back to exactly what they wanted (D-150).
 */
async function begin(what: string | undefined, id: string | undefined): Promise<string | null> {
  const { locale } = useLocale.getState();
  if (what === 'lesson') {
    const lesson = LESSONS.find((l) => l.id === id);
    if (!lesson) return null;
    const started = lessonProjects(await projectStore.list()).get(lesson.id);
    return `/lab/${(started ?? (await startLesson(lesson, lesson.title[locale]))).id}`;
  }
  const sheet = what === 'sheet';
  const content =
    what === 'example' && isExample(id)
      ? await exampleContent(id)
      : what === 'new' || sheet
        ? {
            name: translate(locale, sheet ? 'logic.untitled' : 'home.untitled'),
            circuit: emptyCircuit(),
            programs: {},
            ...(sheet ? { sheet: emptySheet() } : {}),
          }
        : null;
  if (!content) return null;
  const project = await projectStore.create(content);
  track('circuit-made');
  return sheet ? `/logic?tab=sheet&p=${project.id}` : `/lab/${project.id}`;
}

function Begin({ what, id }: { what: string | undefined; id: string | undefined }) {
  const { t } = useT();
  const navigate = useNavigate();
  const begun = useRef(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    // Once, also when React runs effects twice in development.
    if (begun.current) return;
    begun.current = true;
    begin(what, id).then(
      (path) => void navigate(path ?? '/', { replace: true }),
      () => setFailed(true),
    );
  }, [what, id, navigate]);
  return (
    <main className="flex-1 px-4 py-16 text-center">
      <p role={failed ? 'alert' : 'status'}>{t(failed ? 'home.storageError' : 'lab.loading')}</p>
    </main>
  );
}

export function StartWork() {
  const { what, id } = useParams();
  return <Begin what={what} id={id} />;
}

/** /try/<example>: a visitor runs it as it is; someone signed in gets a copy of their own. */
export function TryExample() {
  const { example } = useParams();
  const visitor = useVisitor();
  if (!isExample(example)) return <Navigate to="/" replace />;
  if (!visitor) return <Begin what="example" id={example} />;
  return (
    <Suspense fallback={null}>
      <LabPage key={example} example={example} />
    </Suspense>
  );
}

/** /fix/<number>: a broken circuit to mend (D-169). The first few are open to visitors. */
export function FixCircuit() {
  const { number } = useParams();
  const visitor = useVisitor();
  const repair = REPAIRS[Number(number) - 1];
  const closed = visitor && Number(number) > FREE_REPAIRS;
  useEffect(() => {
    if (closed) needsAccount('lesson', `/fix/${number}`);
  }, [closed, number]);
  if (!repair || closed) return <Navigate to="/lessons?stage=repair" replace />;
  return (
    <Suspense fallback={null}>
      <LabPage key={repair.id} repair={repair} />
    </Suspense>
  );
}
