import { advanceTimer, defaultPlan, resetTimer } from './timer';
import type { Phase, PlanOptions, TimerState } from './timer';

export const themes = [
  { id: 'tomato', name: 'Tomato', fruit: '🍅' },
  { id: 'banana', name: 'Banana', fruit: '🍌' },
  { id: 'carrot', name: 'Carrot', fruit: '🥕' },
  { id: 'apple', name: 'Green Apple', fruit: '🍏' },
  { id: 'blueberry', name: 'Blueberry', fruit: '🫐' },
  { id: 'grape', name: 'Grape', fruit: '🍇' },
  { id: 'pickle', name: 'Pickle', fruit: '🥒' },
  { id: 'onion', name: 'Onion', fruit: '🧅' },
  { id: 'broccoli', name: 'Broccoli', fruit: '🥦' },
] as const;

export const wallpapers = [
  { id: 'plain', name: 'Plain' },
  { id: 'grid', name: 'Grid' },
  { id: 'dots', name: 'Dots' },
] as const;

export const progressDisplays = [
  { id: 'bar', name: 'Bar' },
  { id: 'circle', name: 'Circle' },
] as const;

export const focusModes = [
  { id: 'simple', name: 'Simple' },
  { id: 'expand', name: 'Expand' },
  { id: 'fullscreen', name: 'Fullscreen' },
] as const;

export type FocusMode = typeof focusModes[number]['id'];

export const defaultTitle = 'Time to focus.';
export const defaultQuote = 'Good things grow at their own pace.';

export const soundModes = [
  { id: 'all', name: 'All sounds' },
  { id: 'alerts', name: 'Alerts only' },
  { id: 'muted', name: 'Mute all' },
] as const;

export interface Settings {
  plan: PlanOptions;
  theme: typeof themes[number]['id'];
  wallpaper: typeof wallpapers[number]['id'];
  progressDisplay: typeof progressDisplays[number]['id'];
  focusMode: FocusMode;
  title: string;
  quote: string;
  showQuote: boolean;
  soundMode: typeof soundModes[number]['id'];
}

export interface Task {
  id: string;
  text: string;
  done: boolean;
}

const prefix = 'pomodoro-frutal:';

function readStorage(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(prefix + key) ?? 'null');
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(prefix + key, JSON.stringify(value));
  } catch {
    // The app remains usable for the current tab when storage is unavailable.
  }
}

function within(value: unknown, low: number, high: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
}

export function loadSettings(): Settings {
  const data = readStorage('settings') as (Partial<Settings> & { chime?: boolean }) | null;
  const plan = data?.plan;
  return {
    plan: {
      mode: plan?.mode === '50-10' ? '50-10' : defaultPlan.mode,
      durationType: plan?.durationType === 'hours' ? 'hours' : defaultPlan.durationType,
      rounds: within(plan?.rounds, 1, 24) ? Math.round(plan.rounds) : defaultPlan.rounds,
      hours: within(plan?.hours, 0.25, 12) ? plan.hours : defaultPlan.hours,
    },
    theme: themes.find(theme => theme.id === data?.theme)?.id ?? 'tomato',
    wallpaper: wallpapers.find(wallpaper => wallpaper.id === data?.wallpaper)?.id ?? 'plain',
    progressDisplay: data?.progressDisplay === 'circle' ? 'circle' : 'bar',
    focusMode: focusModes.find(mode => mode.id === data?.focusMode)?.id ?? 'expand',
    title: typeof data?.title === 'string' ? data.title.slice(0, 64) : defaultTitle,
    quote: typeof data?.quote === 'string' ? data.quote.slice(0, 150) : defaultQuote,
    showQuote: data?.showQuote !== false,
    soundMode: soundModes.find(mode => mode.id === data?.soundMode)?.id ?? (data?.chime === false ? 'muted' : 'alerts'),
  };
}

export function loadTimer(phases: Phase[], signature: string): TimerState {
  const saved = readStorage('timer') as { signature?: string; state?: TimerState } | null;
  const state = saved?.state;
  const total = phases.reduce((sum, phase) => sum + phase.duration, 0);
  if (saved?.signature !== signature || !state || !Number.isInteger(state.phaseIndex)
    || !within(state.phaseIndex, 0, phases.length)
    || !within(state.remaining, 0, phases[state.phaseIndex]?.duration ?? 0)
    || !within(state.elapsedBeforePhase, 0, total)
    || (state.deadline !== null && (!phases[state.phaseIndex] || !within(state.deadline, 1, Number.MAX_SAFE_INTEGER)))) {
    return resetTimer(phases);
  }
  return advanceTimer(state, phases, Date.now());
}

export function loadTasks(): Task[] {
  const tasks = readStorage('tasks');
  if (!Array.isArray(tasks)) return [];
  return tasks.filter((task): task is Task => task && typeof task.id === 'string'
    && typeof task.text === 'string' && typeof task.done === 'boolean');
}

export function planSignature(plan: PlanOptions): string {
  return `${plan.mode}:${plan.durationType}:${plan.durationType === 'rounds' ? plan.rounds : plan.hours}`;
}
