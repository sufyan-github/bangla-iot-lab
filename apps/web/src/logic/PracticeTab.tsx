import { sheetGateOutput } from '@banglalab/shared';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useT } from '../i18n';
import { bitsOf } from './numbers';
import {
  LEVELS,
  TOPICS,
  couldAnswer,
  isRight,
  keepScore,
  makeQuestion,
  readScore,
  scoreKey,
  type Level,
  type Question,
  type Topic,
} from './practice';
import { Steps } from './Steps';
import { useAsked } from './DeviceQuiz';
import { Card, Chips } from './ui';

const random = (n: number) => Math.floor(Math.random() * n);

/**
 * Practice (D-163): questions on numbers, gates and simplifying, at three
 * levels, answered on the spot with the reason. The score is kept in this
 * browser alone; nothing is sent.
 */
export function PracticeTab() {
  const { t, number } = useT();
  // ?topic= and ?level= open it where a level's path leads (D-166).
  const [first] = useState(() => {
    const asked = new URLSearchParams(window.location.search);
    return {
      topic: TOPICS.find((x) => x === asked.get('topic')) ?? 'numbers',
      level: ([1, 2, 3] as const).find((x) => String(x) === asked.get('level')) ?? 1,
    };
  });
  const [topic, setTopic] = useState<Topic>(first.topic);
  const [level, setLevel] = useState<Level>(first.level);
  const [question, setQuestion] = useState<Question>(() =>
    makeQuestion(first.topic, first.level, random),
  );
  const [given, setGiven] = useState('');
  const [problem, setProblem] = useState(false);
  const [right, setRight] = useState<boolean | null>(null);
  const [score, setScore] = useState(readScore);
  const next = useRef<HTMLButtonElement>(null);
  // Answered: Enter goes on to the next question.
  useEffect(() => {
    if (right !== null) next.current?.focus();
  }, [right]);

  const ask = (newTopic: Topic, newLevel: Level) => {
    setTopic(newTopic);
    setLevel(newLevel);
    let made = makeQuestion(newTopic, newLevel, random);
    // Not the same one twice running, where there are others.
    for (let i = 0; i < 5 && JSON.stringify(made) === JSON.stringify(question); i++)
      made = makeQuestion(newTopic, newLevel, random);
    setQuestion(made);
    setGiven('');
    setProblem(false);
    setRight(null);
  };
  const key = scoreKey(topic, level);
  const sofar = score[key] ?? { right: 0, all: 0 };
  const save = (value: typeof score) => {
    setScore(value);
    keepScore(value);
  };
  const check = () => {
    if (right !== null) return;
    if (!couldAnswer(question, given)) {
      setProblem(true);
      return;
    }
    const good = isRight(question, given);
    setRight(good);
    save({ ...score, [key]: { right: sofar.right + (good ? 1 : 0), all: sofar.all + 1 } });
  };

  return (
    <div className="space-y-5" data-testid="logic-practice-tab">
      <p className="max-w-2xl text-ink-soft">{t('practice.intro')}</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Chips
          label={t('practice.topic')}
          testId="practice-topic"
          options={TOPICS.map((x) => [x, t(`practice.topic.${x}`)])}
          chosen={topic}
          onChoose={(x) => ask(x, level)}
        />
        <Chips
          label={t('practice.level')}
          testId="practice-level"
          options={LEVELS.map((x) => [x, t(`practice.level.${x}`)])}
          chosen={level}
          onChoose={(x) => ask(topic, x)}
        />
      </div>

      <Card title={t('practice.question')} testId="practice-card">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            check();
          }}
        >
          <Asked question={question} />
          {question.topic === 'numbers' ? (
            <label className="block">
              <span className="mb-1 block text-sm text-ink-soft">{t('practice.answer')}</span>
              <input
                data-testid="practice-answer"
                value={given}
                readOnly={right !== null}
                aria-invalid={problem}
                aria-describedby="practice-problem"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                onChange={(event) => {
                  setGiven(event.target.value);
                  setProblem(false);
                }}
                className="field w-60 max-w-full font-mono text-lg"
              />
            </label>
          ) : (
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('practice.answer')}>
              {question.choices.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  className="chip font-mono text-base"
                  data-testid="practice-choice"
                  data-choice={choice}
                  aria-pressed={given === choice}
                  disabled={right !== null && given !== choice}
                  onClick={() => {
                    if (right !== null) return;
                    setGiven(choice);
                    setProblem(false);
                  }}
                >
                  {choice}
                </button>
              ))}
            </div>
          )}
          <p
            id="practice-problem"
            aria-live="polite"
            data-testid="practice-problem"
            className="font-medium text-danger empty:hidden"
          >
            {problem &&
              t(
                question.topic !== 'numbers'
                  ? 'practice.choose'
                  : given.trim() === ''
                    ? 'practice.write'
                    : 'practice.digits',
              )}
          </p>
          {right === null ? (
            <button type="submit" className="btn btn-primary px-5" data-testid="practice-check">
              {t('practice.check')}
            </button>
          ) : (
            <button
              ref={next}
              type="button"
              className="btn btn-primary px-5"
              data-testid="practice-next"
              onClick={() => ask(topic, level)}
            >
              {t('practice.next')}
            </button>
          )}
        </form>
        <div aria-live="polite">
          {right !== null && (
            <div
              data-testid="practice-verdict"
              data-right={right}
              className={`space-y-3 rounded-lg border-l-4 bg-sunk p-3 ${right ? 'border-ok' : 'border-danger'}`}
            >
              <p className={`font-semibold ${right ? 'text-ok' : 'text-danger'}`}>
                {right ? t('practice.right') : t('practice.wrong')}{' '}
                {!right && (
                  <span className="font-mono" data-testid="practice-right-answer">
                    {question.answer}
                  </span>
                )}
              </p>
              <Why question={question} />
              <Link
                to={question.address}
                className="inline-block font-medium text-accent underline"
              >
                {t(`practice.look.${question.topic}`)}
              </Link>
            </div>
          )}
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <p className="font-semibold" data-testid="practice-score">
          {t('practice.score', { all: number(sofar.all), right: number(sofar.right) })}
        </p>
        {sofar.all > 0 && (
          <button
            type="button"
            className="btn btn-quiet min-h-9 text-sm"
            data-testid="practice-reset"
            onClick={() => save({ ...score, [key]: { right: 0, all: 0 } })}
          >
            {t('practice.reset')}
          </button>
        )}
        <p className="text-sm text-ink-soft">{t('practice.kept')}</p>
      </div>
    </div>
  );
}

function Asked({ question }: { question: Question }) {
  const { t, number } = useT();
  const say = useAsked();
  if (question.topic === 'devices')
    return (
      <p className="text-lg" data-testid="practice-asked">
        {say('ask', question)}
      </p>
    );
  if (question.topic === 'numbers')
    return (
      <p className="text-lg" data-testid="practice-asked" data-ask={question.ask}>
        {t(`practice.ask.${question.ask}`, {
          given: question.given,
          count: number(question.width),
        })}
      </p>
    );
  if (question.topic === 'simplify')
    return (
      <div data-testid="practice-asked">
        <p className="text-lg">{t('practice.ask.simplify')}</p>
        <p className="font-mono text-xl font-bold break-words">Y = {question.given}</p>
      </div>
    );
  if (question.ask === 'output')
    return (
      <p className="text-lg" data-testid="practice-asked">
        {t('practice.ask.output', {
          gate: question.gate,
          inputs: question.inputs.map((on, i) => `${'AB'[i]} = ${on ? 1 : 0}`).join(', '),
        })}
      </p>
    );
  const { gate, count } = question;
  return (
    <div data-testid="practice-asked">
      <p className="mb-2 text-lg">{t('practice.ask.which')}</p>
      <table className="w-full max-w-xs text-center font-mono">
        <thead>
          <tr className="border-b border-line-strong text-sm text-ink-soft">
            {[...'ABC'.slice(0, count), 'Y'].map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: 1 << count }, (_, row) => {
            const bits = bitsOf(row, count);
            const y = sheetGateOutput(
              gate,
              bits.map((bit) => bit === 1),
            );
            return (
              <tr key={row} className="border-b border-line">
                {bits.map((bit, i) => (
                  <td key={i} className="py-0.5">
                    {bit}
                  </td>
                ))}
                <td className="py-0.5 font-bold">{y ? 1 : 0}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Why({ question }: { question: Question }) {
  const { t } = useT();
  const say = useAsked();
  if (question.topic === 'devices') return <p>{say('why', question)}</p>;
  if (question.topic === 'numbers')
    return (
      <div>
        {question.ask === 'negative' && <p className="text-sm">{t('practice.why.negative')}</p>}
        <p className="font-mono break-words">{question.why}</p>
      </div>
    );
  if (question.topic === 'gates') return <p>{t(`gates.rule.${question.gate}`)}</p>;
  return <Steps given={question.given} steps={question.steps} />;
}
