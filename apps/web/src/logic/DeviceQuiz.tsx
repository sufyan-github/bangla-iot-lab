import type { Device } from '@banglalab/simulation';
import { useState } from 'react';
import { useT } from '../i18n';
import { DEVICE_ASKS, deviceQuestion, type DeviceQuestion } from './device-questions';
import { Card } from './ui';

const random = (n: number) => Math.floor(Math.random() * n);

/** A question's values in the reader's digits where they are counts. */
export function useAsked() {
  const { t, number } = useT();
  return (part: 'ask' | 'why', question: DeviceQuestion) =>
    t(
      `practice.${part}.${question.ask}`,
      Object.fromEntries(
        Object.entries(question.values).map(([name, value]) => [
          name,
          typeof value === 'number' ? number(value) : value,
        ]),
      ),
    );
}

/** Questions on one device as an exam asks them, answered with a press (D-167). Nothing is kept. */
export function DeviceQuiz({ device }: { device: Device }) {
  const { t } = useT();
  const say = useAsked();
  const asks = DEVICE_ASKS[device];
  const [turn, setTurn] = useState(0);
  const [question, setQuestion] = useState(() => deviceQuestion(asks[0], random));
  const [given, setGiven] = useState<string | null>(null);
  const next = () => {
    // Each kind in turn, and not the same question twice running.
    const ask = asks[(turn + 1) % asks.length]!;
    let made = deviceQuestion(ask, random);
    for (let i = 0; i < 8 && say('ask', made) === say('ask', question); i++)
      made = deviceQuestion(ask, random);
    setTurn(turn + 1);
    setQuestion(made);
    setGiven(null);
  };
  const right = given === question.answer;
  return (
    <Card title={t('devices.quiz')} testId="device-quiz">
      <p className="text-lg" data-testid="device-asked">
        {say('ask', question)}
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('practice.answer')}>
        {question.choices.map((choice) => (
          <button
            key={choice}
            type="button"
            className="chip font-mono text-base"
            data-testid="device-choice"
            data-right={choice === question.answer}
            aria-pressed={given === choice}
            disabled={given !== null && given !== choice}
            onClick={() => given ?? setGiven(choice)}
          >
            {choice}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {given !== null && (
          <div
            data-testid="device-verdict"
            data-right={right}
            className={`rounded-lg border-l-4 bg-sunk p-3 ${right ? 'border-ok' : 'border-danger'}`}
          >
            <p className={`font-semibold ${right ? 'text-ok' : 'text-danger'}`}>
              {right ? t('practice.right') : t('practice.wrong')}{' '}
              {!right && <span className="font-mono">{question.answer}</span>}
            </p>
            <p>{say('why', question)}</p>
          </div>
        )}
      </div>
      <button type="button" className="btn btn-secondary" data-testid="device-next" onClick={next}>
        {t('practice.next')}
      </button>
    </Card>
  );
}
