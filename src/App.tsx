import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  IconAdjustmentsHorizontal, IconCheck, IconChevronDown, IconChevronUp, IconClockHour4, IconListCheck,
  IconMaximize, IconMinimize,
  IconPlayerPauseFilled, IconPlayerPlayFilled, IconPlayerSkipForward, IconPlus, IconRotateClockwise,
  IconSparkles, IconX,
} from '@tabler/icons-react';
import {
  defaultQuote, defaultTitle, focusModes, loadSettings, loadTasks, loadTimer, planSignature, progressDisplays, soundModes, themes, wallpapers, writeStorage,
} from './preferences';
import type { FocusMode, Settings } from './preferences';
import { advanceTimer, createPlan, formatTime, resetTimer, roundDurations, skipPhase, summarize, toggleTimer } from './timer';
import type { Mode, PlanOptions } from './timer';

const featuredThemes = themes.slice(0, 3);
const artBase = `${import.meta.env.BASE_URL}art/`;
const soundEnabled = false;
const modes = [
  { value: '25-5', label: '25 / 5' },
  { value: '50-10', label: '50 / 10' },
] as const;

function Fruit({ theme, featured = false }: { theme: typeof themes[number]; featured?: boolean }) {
  return featured
    ? <img src={`${artBase}${theme.id}.webp`} alt="" draggable={false} />
    : <span className="fruit-emoji" aria-hidden="true">{theme.fruit}</span>;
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

function ModePicker({ value, onChange }: { value: Mode; onChange: (mode: Mode) => void }) {
  return <div className="segmented" role="group" aria-label="Timer mode">
    {modes.map(mode => <button type="button" key={mode.value} aria-pressed={mode.value === value}
      aria-label={`${mode.label.replace(' / ', ' minutes focus, ')} minutes break`}
      onClick={() => onChange(mode.value)}>{mode.label}</button>)}
  </div>;
}

function SessionProgress({ durations, elapsed, percent, display }: {
  durations: number[];
  elapsed: number;
  percent: number;
  display: Settings['progressDisplay'];
}) {
  let remaining = elapsed;
  const segments = durations.map(duration => {
    const fill = Math.min(Math.max(remaining / duration, 0), 1);
    remaining -= duration;
    return { duration, fill };
  });
  const accessibility = { role: 'progressbar', 'aria-label': 'Session progress', 'aria-valuenow': percent };

  if (display === 'bar') {
    return <div className="session-progress-bar" {...accessibility}>
      {segments.map(({ duration, fill }, index) => (
        <div key={index} className="progress-segment" style={{ flexGrow: duration }} aria-hidden="true">
          <div className="progress-fill" style={{ width: `${fill * 100}%` }} />
        </div>
      ))}
    </div>;
  }

  const total = durations.reduce((sum, duration) => sum + duration, 0);
  const gap = segments.length > 1 ? 5 : 0;
  const track = 360 - gap * segments.length;
  let angle = gap / 2;
  const stops = [`transparent 0deg ${angle}deg`];
  for (const { duration, fill } of segments) {
    const arc = duration / total * track;
    const filled = angle + arc * fill;
    const end = angle + arc;
    const next = Math.min(360, end + gap);
    stops.push(`var(--accent) ${angle}deg ${filled}deg`, `var(--progress-track, var(--wash)) ${filled}deg ${end}deg`, `transparent ${end}deg ${next}deg`);
    angle = next;
  }

  return <div className="session-progress-circle" {...accessibility}
    style={{ backgroundImage: `conic-gradient(${stops.join(', ')})` }}>
    <div className="progress-circle-value" aria-hidden="true">{percent}%</div>
  </div>;
}

export function App() {
  const [settings, setSettings] = useState(loadSettings);
  const phases = useMemo(() => createPlan(settings.plan), [settings.plan]);
  const durations = useMemo(() => roundDurations(phases), [phases]);
  const signature = planSignature(settings.plan);
  const [timer, setTimer] = useState(() => loadTimer(phases, signature));
  const [now, setNow] = useState(Date.now);
  const [tasks, setTasks] = useState(loadTasks);
  const [taskDraft, setTaskDraft] = useState('');
  const [allThemes, setAllThemes] = useState(() => !featuredThemes.some(theme => theme.id === settings.theme));
  const [pendingMode, setPendingMode] = useState<Mode | null>(null);
  const [planDraft, setPlanDraft] = useState(settings.plan);
  const [focusView, setFocusView] = useState<FocusMode | null>(null);
  const [fullscreenUnavailable, setFullscreenUnavailable] = useState(false);
  const controlsDialog = useRef<HTMLDialogElement>(null);
  const timerPanel = useRef<HTMLElement>(null);
  const timerAction = useRef<HTMLButtonElement>(null);
  const focusTrigger = useRef<HTMLButtonElement>(null);
  const hadFocusView = useRef(false);
  const audio = useRef<AudioContext | null>(null);
  const lastPhase = useRef(timer.phaseIndex);

  const theme = themes.find(item => item.id === settings.theme) ?? themes[0];
  const timerPlanChanged = planSignature({ ...planDraft, mode: settings.plan.mode }) !== signature;
  const progressDisplay = settings.progressDisplay ?? 'bar';
  const focusMode = settings.focusMode ?? 'expand';
  const summary = summarize(timer, phases, now);
  const running = timer.deadline !== null;
  const inFocusView = focusView !== null;
  const expandedFocus = focusView === 'expand' || focusView === 'fullscreen';
  const sessionStarted = running || timer.phaseIndex > 0 || summary.elapsed > 0;
  const chimeEnabled = soundEnabled && settings.soundMode !== 'muted';
  const finished = !summary.current;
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
    function syncFullscreen() {
      const isTimerFullscreen = timerPanel.current !== null && document.fullscreenElement === timerPanel.current;
      setFocusView(current => isTimerFullscreen ? 'fullscreen' : current === 'fullscreen' ? null : current);
    }
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  async function enterFocusView() {
    setFullscreenUnavailable(false);
    if (focusMode !== 'fullscreen') {
      setFocusView(focusMode);
      return;
    }
    const panel = timerPanel.current;
    if (!document.fullscreenEnabled || !panel?.requestFullscreen) {
      setFullscreenUnavailable(true);
      return;
    }
    try {
      await panel.requestFullscreen();
    } catch {
      setFullscreenUnavailable(true);
    }
  }

  function exitFocusView() {
    if (document.fullscreenElement && document.fullscreenElement === timerPanel.current) {
      void document.exitFullscreen().catch(() => {
        if (document.fullscreenElement !== timerPanel.current) setFocusView(null);
      });
    } else setFocusView(null);
  }

  useEffect(() => {
    if (hadFocusView.current === inFocusView) return;
    hadFocusView.current = inFocusView;
    if (inFocusView) timerAction.current?.focus({ preventScroll: true });
    else focusTrigger.current?.focus({ preventScroll: true });
  }, [inFocusView]);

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
    if (timer.phaseIndex > lastPhase.current && chimeEnabled) playChime(audio.current);
    lastPhase.current = timer.phaseIndex;
  }, [chimeEnabled, timer.phaseIndex]);

  function prepareChime() {
    if (!chimeEnabled || !window.AudioContext) return;
    audio.current ??= new AudioContext();
    if (audio.current.state === 'suspended') void audio.current.resume().catch(() => {});
  }

  function toggle() {
    prepareChime();
    const timestamp = Date.now();
    setNow(timestamp);
    setTimer(current => toggleTimer(current, phases, timestamp));
  }

  useEffect(() => {
    function handleSpace(event: KeyboardEvent) {
      if (controlsDialog.current?.open) return;
      if (event.key === 'Escape' && inFocusView && focusView !== 'fullscreen') {
        event.preventDefault();
        exitFocusView();
        return;
      }
      if (event.code !== 'Space' || event.repeat || event.altKey || event.ctrlKey || event.metaKey
        || (event.target instanceof Element
          && event.target.closest('button, input, select, textarea, a, [contenteditable], .sidebar-panel'))) return;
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

  function openControls() {
    setPlanDraft(settings.plan);
    setPendingMode(null);
    controlsDialog.current?.showModal();
  }

  function changeMode(mode: Mode) {
    if (settings.plan.mode === mode) {
      setPendingMode(null);
      return;
    }
    if (sessionStarted) {
      setPendingMode(mode);
      return;
    }
    applyTimerPlan({ ...settings.plan, mode });
  }

  function setDraftPlan(value: Partial<PlanOptions>) {
    setPlanDraft(current => ({ ...current, ...value }));
  }

  function saveTimerPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { durationType, rounds, hours } = planDraft;
    const plan = durationType === 'rounds'
      ? { ...settings.plan, durationType, rounds }
      : { ...settings.plan, durationType, hours };
    applyTimerPlan(plan);
    setPlanDraft(plan);
  }

  function addTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = taskDraft.trim();
    if (!text) return;
    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    setTasks(current => [...current, { id, text, done: false }]);
    setTaskDraft('');
  }

  return <div className="app" data-theme={settings.theme} data-wallpaper={settings.wallpaper} data-focus-view={focusView ?? undefined}>
    <main className="shell main">
      <div className="page-heading" hidden={expandedFocus}>
        <h1>{settings.title.trim() || defaultTitle}</h1>
      </div>

      <div className="workspace" data-phase={summary.current?.kind ?? 'finished'}>
        <section ref={timerPanel} className="timer-card" aria-label="Pory timer"
          data-focus-view={focusView ?? undefined}>
          <div className="timer-utilities">
            <button type="button" className="square-button timer-controls-button" hidden={inFocusView}
              aria-label="Controls" title="Controls" aria-haspopup="dialog" aria-controls="controls-dialog" onClick={openControls}>
              <IconAdjustmentsHorizontal size={20} aria-hidden="true" />
            </button>
            <button ref={focusTrigger} type="button" className="square-button timer-focus-button"
              aria-label={inFocusView ? 'Exit focus mode' : 'Enter focus mode'} title={inFocusView ? 'Exit focus mode' : 'Focus mode'}
              onClick={inFocusView ? exitFocusView : enterFocusView}>
              {inFocusView ? <IconMinimize size={20} /> : <IconMaximize size={20} />}
            </button>
          </div>
          <div className="timer-content">
            <div className="clock-panel">
              <div className="sr-only" role="status">{phaseLabel}</div>
              <div className="clock" role="timer" aria-label="Time remaining">{remainingLabel}</div>
              <div className="clock-controls">
                <div className="timer-actions">
                  <button type="button" className="square-button" aria-label="Reset timer" title="Reset timer"
                    onClick={() => { setTimer(resetTimer(phases)); setNow(Date.now()); }}><IconRotateClockwise size={22} /></button>
                  <button ref={timerAction} type="button" className="start-button"
                    aria-label={primaryAction} onClick={toggle}>
                    {running ? <IconPlayerPauseFilled size={17} /> : <IconPlayerPlayFilled size={17} />}
                  </button>
                  <button type="button" className="square-button" aria-label="Skip interval" title="Skip interval" disabled={finished}
                    onClick={() => {
                      prepareChime();
                      const timestamp = Date.now();
                      setNow(timestamp);
                      setTimer(current => skipPhase(current, phases, timestamp));
                    }}><IconPlayerSkipForward size={22} /></button>
                </div>
                {inFocusView && <div className="fullscreen-progress">
                  <SessionProgress durations={durations} elapsed={summary.elapsed} percent={summary.percent} display={progressDisplay} />
                </div>}
              </div>
            </div>
            <div className="hero-art" aria-hidden="true">
              <div className="art-disc" />
              <Fruit theme={theme} featured={featuredThemes.some(item => item.id === theme.id)} />
            </div>
          </div>
          {settings.showQuote && <div className="quote"><IconSparkles size={19} stroke={1.7} /><p>{settings.quote.trim() || defaultQuote}</p></div>}
        </section>

        <aside className="sidebar" aria-labelledby="session-title" hidden={inFocusView}>
          {fullscreenUnavailable && <p className="sidebar-notice" role="status">Fullscreen is unavailable in this browser.</p>}

          <div className="sidebar-panel scroll-panel" tabIndex={0}>
            <section className="session-summary" data-progress-display={progressDisplay} aria-labelledby="session-title">
              <h2 id="session-title"><IconClockHour4 size={20} />Your session</h2>
              <p className="session-elapsed"><span className="sr-only">Elapsed time </span>{formatTime(summary.elapsed)}</p>
              <SessionProgress durations={durations} elapsed={summary.elapsed} percent={summary.percent} display={progressDisplay} />
            </section>

            <section className="session-tasks" aria-labelledby="tasks-title">
              <div className="tasks-heading">
                <h2 id="tasks-title"><IconListCheck size={20} />Session tasks</h2>
                {tasks.length > 0 && <span className="task-count" aria-label={`${doneCount} of ${tasks.length} tasks completed`}>{doneCount}/{tasks.length}</span>}
              </div>
              {tasks.length > 0 && <ul className="task-list">
                {tasks.map(task => <li key={task.id}>
                  <label><input type="checkbox" checked={task.done} onChange={event => {
                    const done = event.target.checked;
                    setTasks(current => current.map(item => item.id === task.id ? { ...item, done } : item));
                  }} /><span>{task.text}</span></label>
                  <button type="button" aria-label={`Remove task: ${task.text}`} title="Remove task"
                    onClick={() => setTasks(current => current.filter(item => item.id !== task.id))}><IconX size={16} /></button>
                </li>)}
              </ul>}
              <form className="task-form" onSubmit={addTask}>
                <input aria-label="New task" placeholder="Add a task…" value={taskDraft} maxLength={180}
                  onChange={event => setTaskDraft(event.target.value)} />
                <button type="submit" aria-label="Add task" disabled={!taskDraft.trim()}><IconPlus size={20} /></button>
              </form>
            </section>
          </div>

        </aside>
      </div>

      <dialog ref={controlsDialog} className="controls-dialog" id="controls-dialog" aria-labelledby="controls-title">
        <div className="controls-header">
          <h2 id="controls-title">Controls</h2>
          <button type="button" className="square-button" aria-label="Close controls" title="Close"
            onClick={() => controlsDialog.current?.close()}><IconX size={20} aria-hidden="true" /></button>
        </div>
        <div className="controls-body scroll-panel">
          <section className="controls-section" aria-labelledby="mode-title">
            <div className="settings-row"><h3 id="mode-title">Focus / break</h3><ModePicker value={pendingMode ?? settings.plan.mode} onChange={changeMode} /></div>
            {pendingMode && <div className="mode-confirmation">
              <p className="settings-note">Changing mode restarts the clock.</p>
              <div className="panel-actions">
                <button type="button" className="cancel-button" onClick={() => setPendingMode(null)}>Cancel</button>
                <button type="button" className="start-button" onClick={() => {
                  applyTimerPlan({ ...settings.plan, mode: pendingMode });
                  setPendingMode(null);
                }}>Change mode</button>
              </div>
            </div>}
          </section>

          <form className="controls-section" onSubmit={saveTimerPlan} aria-labelledby="timer-settings-title">
            <fieldset className="settings-section">
              <legend id="timer-settings-title">Timer</legend>
              <div className="duration-fields">
                <label>Plan by<select value={planDraft.durationType} onChange={event => setDraftPlan({ durationType: event.target.value as PlanOptions['durationType'] })}><option value="rounds">Intervals</option><option value="hours">Hours</option></select></label>
                {planDraft.durationType === 'rounds'
                  ? <label>Intervals<input key="rounds" type="number" min={1} max={24} step={1} required value={Number.isNaN(planDraft.rounds) ? '' : planDraft.rounds} onChange={event => setDraftPlan({ rounds: event.target.valueAsNumber })} /></label>
                  : <label>Hours<input key="hours" type="number" min={0.25} max={12} step={0.25} required value={Number.isNaN(planDraft.hours) ? '' : planDraft.hours} onChange={event => setDraftPlan({ hours: event.target.valueAsNumber })} /></label>}
              </div>
              {timerPlanChanged && <p id="timer-plan-warning" className="settings-note" role="status">Saving this timer plan restarts the clock.</p>}
            </fieldset>
            <div className="panel-actions">
              <button type="button" className="cancel-button" disabled={!timerPlanChanged} onClick={() => setPlanDraft(settings.plan)}>Cancel</button>
              <button type="submit" className="start-button" disabled={!timerPlanChanged} aria-describedby={timerPlanChanged ? 'timer-plan-warning' : undefined}>Save timer</button>
            </div>
          </form>

          <section className="controls-section" aria-labelledby="focus-mode-title">
            <div className="section-heading"><h3 id="focus-mode-title">Focus mode</h3></div>
            <div className="segmented focus-mode-picker" role="group" aria-labelledby="focus-mode-title">
              {focusModes.map(mode => <button type="button" key={mode.id} aria-pressed={focusMode === mode.id} onClick={() => {
                setFullscreenUnavailable(false);
                setSettings(current => ({ ...current, focusMode: mode.id }));
              }}>{mode.name}</button>)}
            </div>
          </section>

          <section className="controls-section" aria-labelledby="themes-title">
            <div className="section-heading">
              <h3 id="themes-title">Theme</h3>
              <button className="all-themes" type="button" aria-expanded={allThemes} aria-controls="theme-grid"
                onClick={() => setAllThemes(value => !value)}>{allThemes ? 'Show fewer' : 'All themes'}
                {allThemes ? <IconChevronUp size={17} /> : <IconChevronDown size={17} />}</button>
            </div>
            <div className="theme-grid" id="theme-grid" role="group" aria-label="Themes">
              {themes.map((item, index) => <button type="button" className="theme-card" data-theme={item.id} key={item.id}
                hidden={index >= featuredThemes.length && !allThemes} aria-pressed={theme.id === item.id}
                onClick={() => setSettings(current => ({ ...current, theme: item.id }))}>
                <span className="theme-art"><Fruit theme={item} featured={index < featuredThemes.length} /></span><span className="theme-name">{item.name}</span>
                {theme.id === item.id && <IconCheck className="theme-check" size={15} stroke={2.5} />}
              </button>)}
            </div>
          </section>

          <section className="controls-section" aria-labelledby="appearance-title">
            <h3 id="appearance-title">Appearance</h3>
            <div className="settings-section">
              <div className="settings-row"><span>Background</span><div className="segmented" role="group" aria-label="Background">
                {wallpapers.map(item => <button type="button" key={item.id} aria-pressed={settings.wallpaper === item.id} onClick={() => setSettings(current => ({ ...current, wallpaper: item.id }))}>{item.name}</button>)}
              </div></div>
              <div className="settings-row"><span>Progress display</span><div className="segmented" role="group" aria-label="Progress display">
                {progressDisplays.map(item => <button type="button" key={item.id} aria-pressed={settings.progressDisplay === item.id}
                  onClick={() => setSettings(current => ({ ...current, progressDisplay: item.id }))}>{item.name}</button>)}
              </div></div>
              <label className="text-field">Page title<input value={settings.title} placeholder={defaultTitle} maxLength={64} onChange={event => setSettings(current => ({ ...current, title: event.target.value }))} /></label>
              <label className="quote-toggle"><input type="checkbox" checked={settings.showQuote} onChange={event => setSettings(current => ({ ...current, showQuote: event.target.checked }))} />Show an inspirational quote</label>
              {settings.showQuote && <label className="text-field">Quote<input value={settings.quote} placeholder={defaultQuote} maxLength={150} onChange={event => setSettings(current => ({ ...current, quote: event.target.value }))} /></label>}
            </div>
          </section>

          <section className="controls-section" aria-labelledby="sound-title">
            <div className="section-heading"><h3 id="sound-title">Sound</h3>{!soundEnabled && <span id="sound-status" className="sound-status">Disabled for now</span>}</div>
            <fieldset className="sound-controls" disabled={!soundEnabled} aria-label="Sound options" aria-describedby={!soundEnabled ? 'sound-status' : undefined}>
              <label className="sound-row">Background sound<select disabled defaultValue=""><option value="">No sounds available</option></select></label>
              <div className="sound-modes">
                {soundModes.map(mode => <label key={mode.id}>
                  <input type="radio" name="sound-mode" value={mode.id} checked={(soundEnabled ? settings.soundMode : 'muted') === mode.id}
                    onChange={() => setSettings(current => ({ ...current, soundMode: mode.id }))} />{mode.name}
                </label>)}
              </div>
            </fieldset>
          </section>
        </div>
      </dialog>

      <footer className="page-footer" hidden={expandedFocus}><kbd>Space</kbd><span>Start or pause</span></footer>
    </main>
  </div>;
}
