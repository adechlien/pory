import type { PhaseKind } from './timer';

const seconds = 16;
const sampleRate = 24_000;
const tau = 2 * Math.PI;

type Track = { phase: PhaseKind; source: AudioBufferSourceNode; gain: GainNode; started: number; fade?: { from: number; start: number; end: number } };

export class SessionAmbience {
  private readonly buffers = new Map<PhaseKind, AudioBuffer>();
  private active: Track | null = null;
  private readonly fading = new Set<Track>();

  constructor(private readonly audio: AudioContext) {}

  setPhase(phase: PhaseKind | null) {
    if (phase && this.active?.phase === phase) return;
    const now = this.audio.currentTime;

    if (this.active) {
      this.fading.add(this.active);
      this.fadeOut(this.active, now, phase ? 0.9 : 0.08);
      this.active = null;
    }

    if (!phase) {
      for (const track of this.fading) {
        if ((track.fade?.end ?? now) > now + 0.08) this.fadeOut(track, now, 0.08);
      }
      return;
    }
    const source = this.audio.createBufferSource();
    const gain = this.audio.createGain();
    source.buffer = this.getBuffer(phase);
    source.loop = true;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + 0.9);
    source.connect(gain).connect(this.audio.destination);
    const track: Track = { phase, source, gain, started: now };
    source.onended = () => {
      this.fading.delete(track);
      source.disconnect();
      gain.disconnect();
    };
    source.start(now);
    this.active = track;
  }

  private fadeOut(track: Track, now: number, duration: number) {
    const from = track.fade
      ? track.fade.from * Math.max(0, (track.fade.end - now) / (track.fade.end - track.fade.start))
      : Math.min(1, (now - track.started) / 0.9);
    const end = now + duration;
    const volume = track.gain.gain;
    volume.cancelScheduledValues(now);
    volume.setValueAtTime(from, now);
    volume.linearRampToValueAtTime(0, end);
    track.fade = { from, start: now, end };
    track.source.stop(end);
  }

  private getBuffer(phase: PhaseKind) {
    const cached = this.buffers.get(phase);
    if (cached) return cached;

    // Original ambient pads. Frequencies are rounded to whole cycles per
    // buffer and modulation is periodic, so the loop has no hard seam.
    const focus = phase === 'focus';
    const pitches = focus ? [110, 164.81, 220, 277.18, 329.63] : [82.41, 123.47, 164.81, 246.94];
    const frequencies = pitches.map(hz => Math.round(hz * seconds));
    const buffer = this.audio.createBuffer(2, seconds * sampleRate, sampleRate);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const samples = buffer.getChannelData(channel);
      for (let i = 0; i < samples.length; i++) {
        const position = i / samples.length;
        let sample = 0;
        frequencies.forEach((cycles, index) => {
          const pan = (channel === index % 2) ? 1 : 0.78;
          const motion = 0.65 + 0.35 * Math.cos(tau * (position * (index % 2 + 1) + index / pitches.length));
          const angle = tau * (cycles * position + (channel === 0 ? 0 : 0.04 * index));
          sample += pan * motion * (Math.sin(angle) + (focus ? 0.17 : 0.08) * Math.sin(2 * angle)) / (index + 1);
        });
        samples[i] = sample * (focus ? 0.078 : 0.042);
      }
    }
    this.buffers.set(phase, buffer);
    return buffer;
  }
}
