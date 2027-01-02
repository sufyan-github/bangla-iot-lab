import {
  emptyCircuit,
  esp32CircuitExample,
  partsOf,
  type CircuitDocument,
} from '@banglalab/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { useT } from '../i18n';
import { track } from '../account/usage';
import { LAB_ONLY } from '../api';
import { listCloud, openFromCloud, saveToCloud } from '../account/cloud';
import { useAccount } from '../account/client';
import { canvasBox } from '../lab/geometry';
import { ResumeLesson } from '../lessons/ResumeLesson';
import { Scene } from '../lab/Scene';
import { ShareButton } from '../share/ShareButton';
import { projectStore, type ProjectContent, type ProjectRecord } from '../storage/projects';
import { useMyProjects } from '../storage/useMyProjects';
import { useVisitor } from '../account/visitor';
import { EXAMPLES, exampleContent, type ExampleId } from './examples';
import { VisitorGuide, VisitorHero, VisitorProjects, VisitorWays } from './Visitor';

function Thumbnail({ circuit }: { circuit: CircuitDocument }) {
  const { quantity } = useT();
  const box = canvasBox(circuit);
  return (
    <svg
      viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
      preserveAspectRatio="xMidYMid meet"
      className="block aspect-[16/10] w-full rounded-[var(--radius-control)] bg-bench"
      aria-hidden
    >
      <Scene
        circuit={circuit}
        result={null}
        detailed={false}
        batteryLabel={(v) => quantity(v, 'V')}
      />
    </svg>
  );
}

/** The circuit drawn beside the page's title. */
const HERO = esp32CircuitExample();

/** The student's saved circuits, with ways to start a new one. */
export function HomePage() {
  const { t, relativeTime, number } = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const projects = useMyProjects();
  const visitor = useVisitor();

  const create = useMutation({
    // Content may be waiting for a ready-made program to load.
    mutationFn: async (content: ProjectContent | Promise<ProjectContent>) =>
      projectStore.create(await content),
    onSuccess: (project) => {
      track('circuit-made');
      navigate(`/lab/${project.id}`);
    },
  });
  const remove = useMutation({
    mutationFn: projectStore.remove,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['projects'] }),
  });

  const me = useAccount((s) => s.me);
  const cloud = useQuery({
    queryKey: ['cloud', me?.user.id],
    queryFn: async () => {
      const answer = await listCloud();
      return answer.ok ? answer.value.projects : [];
    },
    enabled: !!me,
  });
  const save = useMutation({
    mutationFn: async (project: ProjectRecord) => {
      const answer = await saveToCloud(project);
      if (!answer.ok) throw new Error(answer.error);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['cloud'] });
    },
  });
  const bring = useMutation({
    mutationFn: async (id: string) => {
      const answer = await openFromCloud(id);
      if (!answer.ok) throw new Error(answer.error);
      return answer.value;
    },
    onSuccess: (project) => navigate(`/lab/${project.id}`),
  });
  /** Cloud projects with no copy on this device. */
  const onlyInCloud = (cloud.data ?? []).filter(
    (item) => !projects.data?.some((project) => project.cloudId === item.id),
  );

  const confirmRemove = (project: ProjectRecord) => {
    if (window.confirm(t('home.deleteConfirm', { name: project.name }))) remove.mutate(project.id);
  };
  const storageFailed = projects.isError || create.isError;

  /** A visitor runs an example as it is; anyone else gets a copy to work on. */
  const openExample = (id: ExampleId) =>
    visitor ? void navigate(`/try/${id}`) : create.mutate(exampleContent(id));

  return (
    <main className="flex-1">
      <div className="band">
        {visitor ? (
          <VisitorHero />
        ) : (
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-10 gap-y-6 px-4 pt-8 pb-8 sm:pt-12 sm:pb-10">
            <div className="min-w-0 flex-[1_1_22rem]">
              <h1 className="text-3xl leading-tight font-extrabold sm:text-[2.75rem]">
                {t('app.tagline')}
              </h1>
              <p className="mt-3 max-w-xl text-lg text-chalk/80">
                {t(LAB_ONLY ? 'home.pitchLabOnly' : 'home.pitch')}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  data-testid="new-project"
                  onClick={() =>
                    create.mutate({
                      name: t('home.untitled'),
                      circuit: emptyCircuit(),
                      programs: {},
                    })
                  }
                  className="btn btn-primary min-h-12 px-6 text-lg"
                >
                  <span aria-hidden>＋</span>
                  {t('home.new')}
                </button>
                {/* D-147: gates, truth tables and Boolean equations, in a lab of their own. */}
                <Link
                  to="/logic"
                  data-testid="home-logic"
                  title={t('home.logicAbout')}
                  className="btn min-h-12 flex-col items-start gap-0 border-2 border-amber px-6 leading-tight text-chalk hover:bg-chalk/10"
                >
                  <span className="text-lg font-bold">
                    <span aria-hidden>⊕ </span>
                    {t('home.logic')}
                  </span>
                  <span className="text-xs font-normal text-chalk/80">{t('home.logicAbout')}</span>
                </Link>
                <Link
                  to="/lessons"
                  data-testid="home-lessons"
                  className="btn min-h-12 border-2 border-chalk/50 px-6 text-lg text-chalk hover:bg-chalk/10"
                >
                  {t('home.lessons')}
                </Link>
              </div>
            </div>
            {/* The lab's own drawing of a circuit, as the student will build it. */}
            <div className="min-w-0 max-w-md flex-[1_1_18rem]">
              <Thumbnail circuit={HERO} />
            </div>
          </div>
        )}
      </div>

      <div className="mx-auto max-w-5xl px-4 pt-6 pb-10">
        {visitor && (
          <>
            <VisitorWays />
            <VisitorProjects />
          </>
        )}
        <div className="mb-8 empty:hidden">
          <ResumeLesson projects={projects.data ?? []} />
        </div>

        {/* Three circuits to start from, drawn as they are. */}
        <section aria-labelledby="examples">
          <h2 id="examples" className="mb-3 text-xl font-bold">
            {t(visitor ? 'visitor.examples' : 'home.examplesTitle')}
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {Object.entries(EXAMPLES).map(([id, example]) => (
              <button
                key={id}
                type="button"
                data-testid={example.testId}
                onClick={() => openExample(id as ExampleId)}
                className="group rounded-[var(--radius-card)] border border-line bg-surface p-2 text-left transition hover:border-accent hover:shadow-[var(--shadow-raised)]"
              >
                <Thumbnail circuit={example.circuit()} />
                <span className="mt-2 block px-1 font-semibold leading-snug group-hover:text-accent">
                  {t(example.title)}
                </span>
                <span className="block px-1 pb-1 text-sm text-ink-soft">{t(example.kind)}</span>
              </button>
            ))}
          </div>
        </section>

        {visitor && <VisitorGuide />}

        {storageFailed && (
          <p
            role="alert"
            className="mt-6 rounded-lg border-2 border-danger bg-danger-soft px-4 py-3"
          >
            {t('home.storageError')}
          </p>
        )}
        {save.isError && (
          <p role="alert" className="mt-6 font-medium text-danger" data-testid="cloud-problem">
            {t('cloud.failed')}
          </p>
        )}
        {me && onlyInCloud.length > 0 && (
          <section className="mt-8" data-testid="cloud-list">
            <h2 className="mb-2 text-lg font-semibold">{t('cloud.title')}</h2>
            <ul className="flex flex-wrap gap-2">
              {onlyInCloud.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    data-testid="open-cloud"
                    disabled={bring.isPending}
                    onClick={() => bring.mutate(item.id)}
                    className="btn btn-secondary"
                  >
                    <span aria-hidden>☁</span>
                    {item.title} · {t('cloud.openHere')}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!visitor && (
          <>
            <div className="mt-10 mb-3 flex items-baseline gap-2">
              <h2 className="text-xl font-bold">{t('home.yours')}</h2>
              {projects.data && projects.data.length > 0 && (
                <span className="text-sm text-ink-faint tabular-nums">{projects.data.length}</span>
              )}
            </div>
            {projects.data?.length === 0 && (
              <div className="rounded-[var(--radius-card)] border-2 border-dashed border-line-strong px-6 py-10 text-center">
                <p className="text-lg font-semibold">{t('home.empty.title')}</p>
                <p className="mt-1 text-ink-soft">{t('home.empty.body')}</p>
              </div>
            )}
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="project-list">
              {projects.data?.map((project) => (
                <li
                  key={project.id}
                  className="flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface transition hover:shadow-[var(--shadow-raised)]"
                >
                  <Link
                    to={`/lab/${project.id}`}
                    data-testid="project-link"
                    className="block p-2 pb-0"
                  >
                    <Thumbnail circuit={project.circuit} />
                    <span className="mt-2.5 line-clamp-2 block px-1 text-lg leading-snug font-semibold">
                      {project.name}
                    </span>
                  </Link>
                  <p className="px-3 pt-0.5 text-sm text-ink-soft">
                    {t('home.parts', { count: partsOf(project.circuit).length })} ·{' '}
                    {t('home.updated', { time: relativeTime(project.updatedAt) })}
                  </p>
                  <div className="mt-auto flex items-center gap-1 px-1.5 pt-1 pb-1.5">
                    {project.cloudVersion && (
                      <span
                        className="ml-1.5 rounded-full bg-mat-soft px-2 py-0.5 text-xs font-semibold text-accent tabular-nums"
                        data-testid="cloud-badge"
                        title={t('cloud.savedVersion', { version: project.cloudVersion })}
                      >
                        ☁ {number(project.cloudVersion)}
                      </span>
                    )}
                    <span className="flex-1" />
                    <ShareButton
                      projectId={project.id}
                      iconOnly
                      className="btn btn-quiet min-h-10 px-2.5"
                    />
                    {me && (
                      <button
                        type="button"
                        data-testid="save-cloud"
                        disabled={save.isPending}
                        onClick={() => save.mutate(project)}
                        className="btn btn-quiet min-h-10 text-sm"
                      >
                        {t(project.cloudId ? 'cloud.update' : 'cloud.save')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => confirmRemove(project)}
                      className="btn btn-danger min-h-10 text-sm"
                    >
                      {t('home.delete')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-4 max-w-2xl text-sm text-ink-soft">{t('home.intro')}</p>
          </>
        )}
      </div>
    </main>
  );
}
