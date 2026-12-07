import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { version } from '../package.json';
import { SessionAmbience } from './session-ambience';
import {
  IconCheck, IconEye, IconEyeOff, IconListCheck, IconAdjustmentsHorizontal,
  IconPencil, IconPlayerPauseFilled, IconPlayerPlayFilled, IconPlayerSkipForward, IconPlus, IconRotateClockwise,
  IconPlant, IconSparkles, IconStar, IconSun, IconTrash, IconVolume, IconX,
} from '@tabler/icons-react';
import {
  defaultQuote, loadSettings, loadTasks, loadTimer, planSignature, quoteIcons, soundModes, themes, writeStorage,
} from './preferences';
import type { Settings } from './preferences';
import { advanceTimer, createPlan, formatTime, resetTimer, skipPhase, summarize, toggleTimer } from './timer';
import type { Mode, Phase, PlanOptions } from './timer';

const artBase = `${import.meta.env.BASE_URL}art/`;
const modes = [
  { value: '25-5', label: '25 / 5' },
  { value: '50-10', label: '50 / 10' },
] as const;
const durationTypes = [
  { value: 'rounds', label: 'Intervals' },
  { value: 'hours', label: 'Hours' },
] as const;
const durationOptions = [1, 2, 3, 4];
const quoteIconViews = {
  sparkles: { Icon: IconSparkles, name: 'Sparkles' },
  plant: { Icon: IconPlant, name: 'Plant' },
  sun: { Icon: IconSun, name: 'Sun' },
  star: { Icon: IconStar, name: 'Star' },
} as const;

function Fruit({ theme }: { theme: typeof themes[number] }) {
  return <img src={`${artBase}${theme.id}.webp`} alt="" draggable={false} />;
}

function playChime(context: AudioContext | null) {
  if (!context || context.state !== 'running') return;
  const now = context.currentTime;
  for (const [index, frequency] of [660, 880].entries()) {
    const start = now + 0.13 * index;
    const note = context.createOscillator();
    const volume = context.createGain();
    note.type = 'sine';
    note.frequency.value = frequency;
    volume.gain.setValueAtTime(0.001, start);
    volume.gain.exponentialRampToValueAtTime(0.19, start + 0.025);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.36);
    note.connect(volume).connect(context.destination);
    note.start(start);
    note.stop(start + 0.39);
  }
}

function SegmentedPicker<T extends number | string>({ label, options, value, onChange }: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string; accessibleLabel?: string; disabled?: boolean }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return <div className="segmented" role="group" aria-label={label}>
    {options.map(option => <button type="button" key={option.value}
      aria-label={option.accessibleLabel} aria-pressed={option.value === value} disabled={option.disabled}
      onClick={() => onChange(option.value)}>{option.label}</button>)}
  </div>;
}

function TimerTextField({ id, label, value, placeholder, maxLength, visible, onChange, onToggle, leadingAction }: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  maxLength: number;
  visible: boolean;
  onChange: (value: string) => void;
  onToggle: () => void;
  leadingAction?: ReactNode;
}) {
  return <div className="text-field">
    <label htmlFor={id}>{label}</label>
    <div className="text-field-control" data-leading-action={leadingAction ? true : undefined}>
      {leadingAction}
      <input id={id} value={value} placeholder={placeholder} maxLength={maxLength}
        disabled={!visible} onChange={event => onChange(event.target.value)} />
      <button type="button" className="text-field-eye" aria-label={label + ' visibility on timer'}
        aria-pressed={visible} onClick={onToggle}>
        {visible ? <IconEye size={18} aria-hidden="true" /> : <IconEyeOff size={18} aria-hidden="true" />}
      </button>
    </div>
  </div>;
}

function SessionProgress({ phases, elapsed, percent, phaseLabel }: {
  phases: Phase[];
  elapsed: number;
  percent: number;
  phaseLabel: string;
}) {
  let remaining = elapsed;
  return <div className="session-progress-bar" role="progressbar" aria-label="Session progress"
    aria-valuenow={percent} aria-valuetext={percent + '% · ' + phaseLabel}>
    {phases.map(phase => {
      const fill = Math.min(Math.max(remaining / phase.duration, 0), 1);
      remaining -= phase.duration;
      return <div key={phase.round + '-' + phase.kind} className="progress-segment" data-kind={phase.kind}
        style={{ flexGrow: phase.duration }} title={phase.kind === 'focus' ? 'Focus' : 'Break'} aria-hidden="true">
        <div className="progress-fill" style={{ width: (fill * 100) + '%' }} />
      </div>;
    })}
  </div>;
}

export function App() {
  const [settings, setSettings] = useState(loadSettings);
  const phases = useMemo(() => createPlan(settings.plan), [settings.plan]);
  const signature = planSignature(settings.plan);
  const [timer, setTimer] = useState(() => loadTimer(phases, signature));
  const [now, setNow] = useState(Date.now);
  const [tasks, setTasks] = useState(loadTasks);
  const [taskDraft, setTaskDraft] = useState('');
  const [taskEdit, setTaskEdit] = useState<{ id: string; text: string } | null>(null);
  const [utility, setUtility] = useState<{ panel: 'tasks' | 'controls'; open: boolean }>({ panel: 'tasks', open: false });
  const utilityShell = useRef<HTMLDivElement>(null);
  const utilityCard = useRef<HTMLDivElement>(null);
  const utilityTrigger = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!utility.open) return;
    utilityCard.current?.focus({ preventScroll: true });
    const dismiss = (restoreFocus: boolean) => {
      setUtility(current => ({ ...current, open: false }));
      if (restoreFocus) requestAnimationFrame(() => utilityTrigger.current?.focus({ preventScroll: true }));
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !utilityShell.current?.contains(event.target)) dismiss(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        dismiss(true);
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [utility.open]);
  const audio = useRef<AudioContext | null>(null);
  const ambience = useRef<SessionAmbience | null>(null);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const previousTimer = useRef(timer);

  const theme = themes.find(item => item.id === settings.theme) ?? themes[0];
  const summary = summarize(timer, phases, now);
  const phase = summary.current?.kind ?? 'finished';

  useLayoutEffect(() => {
    const page = document.documentElement;
    page.dataset.theme = theme.id;
    page.dataset.phase = phase;
    const background = getComputedStyle(page).backgroundColor;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background);
  }, [theme.id, phase]);
  const { Icon: QuoteIcon, name: quoteIconName } = quoteIconViews[settings.quoteIcon];
  const running = timer.deadline !== null;
  const planLocked = Boolean(summary.current) && (running || timer.phaseIndex > 0 || summary.elapsed > 0);
  const chimeEnabled = settings.soundMode === 'alerts';
  const ambientPhase = settings.soundMode === 'background' && running ? summary.current?.kind ?? null : null;
  const finished = !summary.current;
  const byHours = settings.plan.durationType === 'hours';

  useEffect(() => {
    if (byHours || planLocked || finished || durationOptions.includes(settings.plan.rounds)) return;
    const plan = { ...settings.plan, rounds: 4 };
    setTimer(resetTimer(createPlan(plan)));
    setSettings(current => ({ ...current, plan }));
  }, [byHours, planLocked, finished, settings.plan]);
  const phaseLabel = finished ? 'Session complete' : summary.current.kind === 'break' ? 'Break time' : 'Focus time';
  const remainingLabel = formatTime(summary.remaining, true);
  const paused = !running && !finished && summary.phaseProgress > 0;
  const primaryAction = running ? 'Pause' : finished ? 'Start again' : paused ? 'Resume' : 'Start';
  const doneCount = tasks.filter(task => task.done).length;

  useEffect(() => writeStorage('settings', settings), [settings]);
  useEffect(() => writeStorage('timer', { signature, state: timer }), [signature, timer]);
  useEffect(() => writeStorage('tasks', tasks), [tasks]);
  useEffect(() => {
    document.title = running ? `${remainingLabel} · ${phaseLabel} | Pory` : 'Pory';
  }, [phaseLabel, remainingLabel, running]);

  useEffect(() => {
    if (!running) return;
    function tick() {
      const timestamp = Date.now();
      setNow(timestamp);
      setTimer(current => advanceTimer(current, phases, timestamp));
    }
    const handle = window.setInterval(tick, 200);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('pageshow', tick);
    return () => {
      window.clearInterval(handle);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('pageshow', tick);
    };
  }, [phases, running]);

  useEffect(() => {
    const previous = previousTimer.current;
    previousTimer.current = timer;
    if (chimeEnabled && previous.deadline !== null && now >= previous.deadline
      && timer.phaseIndex > previous.phaseIndex) playChime(audio.current);
  }, [chimeEnabled, now, timer]);

  useEffect(() => {
    const context = audio.current;
    if (!audioUnlocked || !context || context.state === 'closed') return;
    if (ambientPhase && !ambience.current) ambience.current = new SessionAmbience(context);
    ambience.current?.setPhase(ambientPhase);
  }, [ambientPhase, audioUnlocked]);

  useEffect(() => () => {
    const context = audio.current;
    if (context && context.state !== 'closed') void context.close().catch(() => {});
    ambience.current = null;
    audio.current = null;
  }, []);

  async function prepareAudio() {
    if (!window.AudioContext) return null;
    try {
      if (!audio.current || audio.current.state === 'closed') {
        audio.current = new AudioContext();
        ambience.current = null;
      }
      if (audio.current.state !== 'running') await audio.current.resume();
      if (audio.current.state !== 'running') return null;
      setAudioUnlocked(true);
      return audio.current;
    } catch {
      return null;
    }
  }

  async function previewChime() {
    playChime(await prepareAudio());
  }

  function toggle() {
    if (!running && settings.soundMode !== 'muted') void prepareAudio();
    const timestamp = Date.now();
    setNow(timestamp);
    setTimer(current => toggleTimer(current, phases, timestamp));
  }

  useEffect(() => {
    function handleSpace(event: KeyboardEvent) {
      if (event.defaultPrevented || event.code !== 'Space' || event.repeat || event.altKey || event.ctrlKey || event.metaKey
        || (event.target instanceof Element
          && event.target.closest('button, input, select, textarea, a, [contenteditable]'))) return;
      event.preventDefault();
      toggle();
    }
    window.addEventListener('keydown', handleSpace);
    return () => window.removeEventListener('keydown', handleSpace);
  });

  function applyTimerPlan(plan: PlanOptions) {
    if (planSignature(plan) === signature) return;
    setTimer(resetTimer(createPlan(plan)));
    setNow(Date.now());
    setSettings(current => ({ ...current, plan }));
  }

  function updateTimerPlan(change: Partial<PlanOptions>) {
    if (!planLocked) applyTimerPlan({ ...settings.plan, ...change });
  }

  function saveTaskEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!taskEdit) return;
    const { id, text } = taskEdit;
    const nextText = text.trim();
    if (!nextText) return;
    setTasks(current => current.map(task => task.id === id ? { ...task, text: nextText } : task));
    setTaskEdit(null);
  }

  function addTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = taskDraft.trim();
    if (!text) return;
    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    setTasks(current => [...current, { id, text, done: false }]);
    setTaskDraft('');
  }

  return <div className="app" data-theme={settings.theme}>
    <main className="main">
      <h1 className="sr-only">Pory</h1>
      <div className="workspace" data-phase={phase}>
        <section className="timer-card" aria-label="Pory timer">
          <div className="timer-content">
            <div className="clock-panel">
              <div className="sr-only" role="status">{phaseLabel}</div>
              <div className="clock" role="timer" aria-label="Time remaining">{remainingLabel}</div>
              <div className="clock-controls">
                <div className="timer-progress">
                  <SessionProgress phases={phases} elapsed={summary.plannedElapsed} percent={summary.percent} phaseLabel={phaseLabel} />
                </div>
                <div className="timer-actions">
                  <button type="button" className="square-button" aria-label="Reset timer"
                    onClick={() => { setTimer(resetTimer(phases)); setNow(Date.now()); }}><IconRotateClockwise size={22} /></button>
                  <button type="button" className="start-button"
                    aria-label={primaryAction} onClick={toggle}>
                    {running ? <IconPlayerPauseFilled size={17} /> : <IconPlayerPlayFilled size={17} />}
                  </button>
                  <button type="button" className="square-button" aria-label="Skip interval" disabled={finished}
                    onClick={() => {
                      const timestamp = Date.now();
                      setNow(timestamp);
                      setTimer(current => skipPhase(current, phases, timestamp));
                    }}><IconPlayerSkipForward size={22} /></button>
                </div>
              </div>
              <div className="quote" aria-hidden={!settings.showQuote}><QuoteIcon size={19} stroke={1.7} aria-hidden="true" /><p>{settings.quote.trim() || defaultQuote}</p></div>
            </div>
            <div className="hero-art" aria-hidden="true">
              <div className="art-disc" />
              <Fruit theme={theme} />
            </div>
          </div>

        </section>

        <div className="adech-signature">
          <span className="adech-mark" aria-hidden="true" style={{ maskImage: `url("${artBase}adech-mark.svg")` }} />
          <span className="app-version">v{version}</span>
        </div>

        <div ref={utilityShell} className="utility-pill" data-open={utility.open} data-panel={utility.panel}>
          <div className="utility-actions" role="group" aria-label="Pory tools" inert={utility.open}>
            <button type="button" aria-label="Tasks" aria-expanded={utility.open && utility.panel === 'tasks'}
              aria-controls="utility-panel" onClick={event => {
                utilityTrigger.current = event.currentTarget;
                setUtility({ panel: 'tasks', open: true });
              }}><IconListCheck size={21} aria-hidden="true" /></button>
            <button type="button" aria-label="Controls" aria-expanded={utility.open && utility.panel === 'controls'}
              aria-controls="utility-panel" onClick={event => {
                utilityTrigger.current = event.currentTarget;
                setUtility({ panel: 'controls', open: true });
              }}><IconAdjustmentsHorizontal size={21} aria-hidden="true" /></button>
          </div>
          <div ref={utilityCard} id="utility-panel" role="region" aria-label={utility.panel === 'tasks' ? 'Tasks' : 'Controls'}
            tabIndex={-1} className="utility-card" inert={!utility.open}>
            <header className="utility-header" hidden={utility.panel !== 'tasks'}>
              <h2>Tasks</h2>
              {tasks.length > 0 && <span className="task-count" aria-label={doneCount + ' of ' + tasks.length + ' tasks completed'}>{doneCount}/{tasks.length}</span>}
            </header>
            <div className="tasks-body" hidden={utility.panel !== 'tasks'}>
              {tasks.length > 0 && <ul className="task-list scroll-panel">
                {tasks.map(task => <li key={task.id}>
                  {taskEdit?.id === task.id
                    ? <form className="task-edit" onSubmit={saveTaskEdit}>
                        <input autoFocus aria-label="Edit task text" value={taskEdit.text} maxLength={180}
                          onChange={event => setTaskEdit({ id: task.id, text: event.target.value })}
                          onKeyDown={event => {
                            if (event.key === 'Escape') {
                              event.preventDefault();
                              setTaskEdit(null);
                            }
                          }} />
                        <button type="submit" aria-label="Save task" disabled={!taskEdit.text.trim()}><IconCheck size={17} /></button>
                        <button type="button" aria-label="Cancel editing" onClick={() => setTaskEdit(null)}><IconX size={16} /></button>
                      </form>
                    : <>
                        <label><input type="checkbox" checked={task.done} onChange={event => {
                          const done = event.target.checked;
                          setTasks(current => current.map(item => item.id === task.id ? { ...item, done } : item));
                        }} /><span>{task.text}</span></label>
                        <button type="button" className="task-row-action" aria-label={'Edit task: ' + task.text}
                          onClick={() => setTaskEdit({ id: task.id, text: task.text })}><IconPencil size={16} /></button>
                        <button type="button" className="task-row-action" aria-label={'Remove task: ' + task.text}
                          onClick={() => setTasks(current => current.filter(item => item.id !== task.id))}><IconTrash size={16} /></button>
                      </>}
                </li>)}
              </ul>}
              <form className="task-form" onSubmit={addTask}>
                <input aria-label="New task" placeholder="Add a task." value={taskDraft} maxLength={180}
                  onChange={event => setTaskDraft(event.target.value)} />
                <button type="submit" aria-label="Add task" disabled={!taskDraft.trim()}><IconPlus size={20} /></button>
              </form>
            </div>

            <div className="controls-body scroll-panel" hidden={utility.panel !== 'controls'}>
              <section className="controls-section" aria-labelledby="timer-settings-title">
                <div className="settings-row timer-heading">
                  <h3 id="timer-settings-title">Timer</h3>
                  {planLocked && <p className="settings-note">Reset the timer to change the plan</p>}
                </div>
                <fieldset className="settings-section timer-settings" aria-labelledby="timer-settings-title" disabled={planLocked}>
                  <div className="settings-row">
                    <span>Focus &amp; Break</span>
                    <SegmentedPicker label="Focus & Break" options={modes.map(mode => ({
                      ...mode, accessibleLabel: mode.label.replace(' / ', ' minutes focus, ') + ' minutes break',
                    }))} value={settings.plan.mode} onChange={mode => updateTimerPlan({ mode })} />
                  </div>
                  <div className="settings-row">
                    <span>Plan By</span>
                    <SegmentedPicker label="Plan By" options={durationTypes} value={settings.plan.durationType}
                      onChange={durationType => updateTimerPlan({
                        durationType,
                        ...(durationType === 'rounds' && !durationOptions.includes(settings.plan.rounds) ? { rounds: 4 } : {}),
                        ...(durationType === 'hours' && !durationOptions.includes(settings.plan.hours) ? { hours: 2 } : {}),
                      })} />
                  </div>
                  <div className="settings-row duration-choice">
                    <span>How many</span>
                    <SegmentedPicker label={byHours ? 'How many hours' : 'How many intervals'}
                      options={durationOptions.map(value => ({
                        value, label: String(value),
                        accessibleLabel: value + (byHours ? (value === 1 ? ' hour' : ' hours') : (value === 1 ? ' interval' : ' intervals')),
                      }))}
                      value={byHours ? settings.plan.hours : settings.plan.rounds}
                      onChange={value => updateTimerPlan(byHours ? { hours: value } : { rounds: value })} />
                  </div>
                </fieldset>
              </section>

              <section className="controls-section" aria-labelledby="appearance-title">
                <h3 id="appearance-title">Appearance</h3>
                <div className="settings-section">
                  <div className="theme-grid" id="theme-grid" role="group" aria-label="Themes">
                    {themes.map(item => <button type="button" className="theme-card" data-theme={item.id} key={item.id}
                      disabled={!item.enabled} aria-pressed={theme.id === item.id}
                      onClick={() => setSettings(current => ({ ...current, theme: item.id }))}>
                      <span className="theme-art"><Fruit theme={item} /></span><span className="theme-name">{item.name}</span>
                    </button>)}
                  </div>
                  <TimerTextField id="quote-input" label="Quote" value={settings.quote}
                    placeholder={defaultQuote} maxLength={150} visible={settings.showQuote}
                    leadingAction={<button type="button" className="text-field-icon"
                      aria-label={'Change quote icon. Current: ' + quoteIconName}
                      onClick={() => setSettings(current => ({
                        ...current,
                        quoteIcon: quoteIcons[(quoteIcons.indexOf(current.quoteIcon) + 1) % quoteIcons.length],
                      }))}>
                      <QuoteIcon size={18} aria-hidden="true" />
                    </button>}
                    onChange={quote => setSettings(current => ({ ...current, quote }))}
                    onToggle={() => setSettings(current => ({ ...current, showQuote: !current.showQuote }))} />
                </div>
              </section>

              <section className="controls-section" aria-labelledby="sound-title">
                <h3 id="sound-title">Sound</h3>
                <div className="settings-section sound-settings">
                  <div className="settings-row">
                    <div className="sound-heading">
                      <span>Timer alerts</span>
                      <button type="button" className="sound-preview" aria-label="Preview alert"
                        onClick={() => void previewChime()}><IconVolume size={18} aria-hidden="true" /></button>
                    </div>
                    <SegmentedPicker label="Timer alerts" options={soundModes}
                      value={settings.soundMode} onChange={soundMode => {
                        if (soundMode !== 'muted') void prepareAudio();
                        setSettings(current => ({ ...current, soundMode }));
                      }} />
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>
    </main>
  </div>;
}
