export const MINUTE = 60_000;

export const presets = {
  '25-5': { focus: 25, break: 5 },
  '50-10': { focus: 50, break: 10 },
} as const;

export type Mode = keyof typeof presets;
export type PhaseKind = 'focus' | 'break';

export interface PlanOptions {
  mode: Mode;
  durationType: 'rounds' | 'hours';
  rounds: number;
  hours: number;
}

export interface Phase {
  kind: PhaseKind;
  round: number;
  duration: number;
}

export interface TimerState {
  phaseIndex: number;
  remaining: number;
  deadline: number | null;
  elapsedBeforePhase: number;
}

export const defaultPlan: PlanOptions = {
  mode: '25-5',
  durationType: 'rounds',
  rounds: 4,
  hours: 2,
};

export function createPlan(options: PlanOptions): Phase[] {
  const lengths = presets[options.mode];
  let available = options.durationType === 'hours'
    ? Math.round(options.hours * 60) * MINUTE
    : options.rounds * (lengths.focus + lengths.break) * MINUTE;
  const phases: Phase[] = [];
  for (let round = 1; available > 0; round++) {
    for (const kind of ['focus', 'break'] as const) {
      const duration = Math.min(lengths[kind] * MINUTE, available);
      if (duration > 0) phases.push({ kind, round, duration });
      available -= duration;
    }
  }
  return phases;
}

export function roundDurations(phases: Phase[]): number[] {
  const durations = Array<number>(phases.at(-1)?.round ?? 0).fill(0);
  for (const phase of phases) durations[phase.round - 1] += phase.duration;
  return durations;
}

export function resetTimer(phases: Phase[], phaseIndex = 0, elapsedBeforePhase = 0): TimerState {
  return { phaseIndex, remaining: phases[phaseIndex]?.duration ?? 0, deadline: null, elapsedBeforePhase };
}

export function advanceTimer(state: TimerState, phases: Phase[], now: number): TimerState {
  if (state.deadline === null || state.deadline > now) return state;

  let phaseIndex = state.phaseIndex + 1;
  let deadline = state.deadline;
  let elapsedBeforePhase = state.elapsedBeforePhase + phases[state.phaseIndex].duration;
  while (phases[phaseIndex]) {
    const duration = phases[phaseIndex].duration;
    deadline += duration;
    if (deadline > now) return { phaseIndex, remaining: deadline - now, deadline, elapsedBeforePhase };
    elapsedBeforePhase += duration;
    phaseIndex++;
  }
  return resetTimer(phases, phases.length, elapsedBeforePhase);
}

export function timeRemaining(state: TimerState, now: number): number {
  return state.deadline === null ? state.remaining : Math.max(0, state.deadline - now);
}

export function toggleTimer(state: TimerState, phases: Phase[], now: number): TimerState {
  const current = advanceTimer(state, phases, now);
  if (current.deadline !== null) {
    return { ...current, remaining: timeRemaining(current, now), deadline: null };
  }
  const ready = current.phaseIndex >= phases.length ? resetTimer(phases) : current;
  return { ...ready, deadline: now + ready.remaining };
}

export function skipPhase(state: TimerState, phases: Phase[], now: number): TimerState {
  const current = advanceTimer(state, phases, now);
  const used = (phases[current.phaseIndex]?.duration ?? 0) - timeRemaining(current, now);
  const next = resetTimer(phases, Math.min(current.phaseIndex + 1, phases.length), current.elapsedBeforePhase + used);
  if (current.deadline === null || next.remaining === 0) return next;
  return { ...next, deadline: now + next.remaining };
}

export function summarize(state: TimerState, phases: Phase[], now: number) {
  const remaining = timeRemaining(state, now);
  const current = phases[state.phaseIndex];
  const phaseElapsed = (current?.duration ?? 0) - remaining;
  const elapsed = state.elapsedBeforePhase + phaseElapsed;
  // The progress bar tracks the plan position, not time actually spent.
  const plannedElapsed = phases.slice(0, state.phaseIndex).reduce((sum, phase) => sum + phase.duration, phaseElapsed);
  const total = phases.reduce((sum, phase) => sum + phase.duration, 0);
  const rounds = phases.at(-1)?.round ?? 1;
  return {
    current,
    remaining,
    elapsed,
    plannedElapsed,
    total,
    rounds,
    round: current?.round ?? rounds,
    percent: total > 0 ? Math.floor(plannedElapsed / total * 100) : 0,
    phaseProgress: current ? phaseElapsed / current.duration : 1,
  };
}

export function formatTime(milliseconds: number, roundUp = false): string {
  const seconds = (roundUp ? Math.ceil : Math.floor)(milliseconds / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const tail = String(seconds % 60).padStart(2, '0');
  const front = String(minutes % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${front}:${tail}` : `${front}:${tail}`;
}
