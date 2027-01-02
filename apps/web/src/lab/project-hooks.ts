import { useEffect, useState } from 'react';
import { saveToAccountSoon } from '../account/autosave';
import { track } from '../account/usage';
import { useLessonState } from '../lessons/progress';
import { exampleContent, type ExampleId } from '../home/examples';
import { projectStore, type ProjectRecord } from '../storage/projects';
import type { Repair } from '@banglalab/lessons';
import type { SharedCircuit } from '../account/share';
import { repairContent, useRepair } from './repair';
import { useLab } from './store';

/*
 * Opening a project into the lab's store and saving it as it changes: shared
 * by the lab page and the digital logic lab's sheet (D-147), so a circuit is
 * opened and kept the same way wherever it is edited.
 */

const SAVE_DELAY_MS = 400;

/** What an example or a broken circuit is called in the store; neither is ever kept, so no project has this id. */
const EXAMPLE_ID = 'example';

/**
 * Opens the project in the URL, or an example for a visitor to run as it is
 * (D-150), or a broken circuit to mend (D-169), or one from someone's link
 * (D-171); and closes it when the page is left.
 */
export function useProject(
  id: string | undefined,
  example?: ExampleId,
  repair?: Repair,
  shared?: SharedCircuit,
) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing'>('loading');
  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    const content = example
      ? exampleContent(example)
      : repair
        ? repairContent(repair)
        : shared
          ? Promise.resolve(shared.content)
          : undefined;
    const found: Promise<ProjectRecord | undefined> = content
      ? content.then((content) => ({
          ...content,
          id: EXAMPLE_ID,
          createdAt: 0,
          updatedAt: 0,
        }))
      : projectStore.get(id ?? '');
    void found
      .catch(() => undefined)
      .then((project) => {
        if (cancelled) return;
        if (project) {
          const from = shared && { code: shared.code, copy: shared.copy };
          useLab.getState().open(project, Boolean(example ?? shared), from);
          if (repair) useRepair.getState().open(repair);
          useLessonState.getState().open(project.id, project.lesson);
          if (project.lesson) track('lesson-open', project.lesson.id);
        }
        setStatus(project ? 'ready' : 'missing');
      });
    return () => {
      cancelled = true;
      useLab.getState().close();
      useLessonState.getState().close();
      useRepair.getState().close();
    };
  }, [id, example, repair, shared]);
  return status;
}

/** Saves to this device shortly after every change, and immediately when the page is hidden. */
export function useAutosave(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const save = () => {
      clearTimeout(timer);
      timer = undefined;
      const { projectId, name, circuit, programs, settings, sheet, observations, setSaveState } =
        useLab.getState();
      if (!projectId) return;
      projectStore.save(projectId, { name, circuit, programs, settings, sheet, observations }).then(
        () => {
          setSaveState('saved');
          // Then to the account, once the circuit has been left alone (D-146).
          saveToAccountSoon(projectId);
        },
        () => setSaveState('error'),
      );
    };
    const unsubscribe = useLab.subscribe((state, previous) => {
      if (
        state.circuit === previous.circuit &&
        state.name === previous.name &&
        state.programs === previous.programs &&
        state.settings === previous.settings &&
        state.sheet === previous.sheet &&
        state.observations === previous.observations
      ) {
        return;
      }
      if (state.projectId !== previous.projectId) return; // a project was just opened
      state.setSaveState('saving');
      clearTimeout(timer);
      timer = setTimeout(save, SAVE_DELAY_MS);
    });
    const flush = () => timer !== undefined && save();
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [enabled]);
}
