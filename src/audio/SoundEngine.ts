export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private screechGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private hornOsc1: OscillatorNode | null = null;
  private hornOsc2: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private rainGain: GainNode | null = null;
  private weatherGain: GainNode | null = null;
  private lastRain = 0;
  public muted = false;
  private stepAcc = 0;

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.36;
      this.masterGain.connect(this.ctx.destination);

      // Shared white noise buffer for tire screech & crashes
      const sampleRate = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, sampleRate * 2, sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      // One continuous filtered noise bed shares the existing mute and volume controls.
      this.weatherGain = this.ctx.createGain();
      this.weatherGain.connect(this.masterGain);
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      const rain = this.ctx.createBufferSource();
      rain.buffer = this.noiseBuffer;
      rain.loop = true;
      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'lowpass';
      rainFilter.frequency.value = 3200;
      rain.connect(rainFilter).connect(this.rainGain).connect(this.weatherGain);
      rain.start();

      // Engine synth (dual oscillators -> lowpass -> gain)
      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc2.type = 'triangle';
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 260;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc1.connect(this.engineFilter);
      this.engineOsc2.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);
      this.engineOsc1.start();
      this.engineOsc2.start();

      // Tire screech loop (bandpass noise)
      const screechSrc = this.ctx.createBufferSource();
      screechSrc.buffer = this.noiseBuffer;
      screechSrc.loop = true;
      const screechFilter = this.ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1350;
      screechFilter.Q.value = 6.5;
      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0;
      screechSrc.connect(screechFilter);
      screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.masterGain);
      screechSrc.start();

      // Police siren osc
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'sine';
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(this.sirenGain);
      this.sirenGain.connect(this.masterGain);
      this.sirenOsc.start();

      // Dual-tone car horn
      this.hornOsc1 = this.ctx.createOscillator();
      this.hornOsc2 = this.ctx.createOscillator();
      this.hornOsc1.type = 'sawtooth';
      this.hornOsc2.type = 'sawtooth';
      this.hornOsc1.frequency.value = 392;
      this.hornOsc2.frequency.value = 494;
      const hornFilter = this.ctx.createBiquadFilter();
      hornFilter.type = 'lowpass';
      hornFilter.frequency.value = 1100;
      this.hornGain = this.ctx.createGain();
      this.hornGain.gain.value = 0;
      this.hornOsc1.connect(hornFilter);
      this.hornOsc2.connect(hornFilter);
      hornFilter.connect(this.hornGain);
      this.hornGain.connect(this.masterGain);
      this.hornOsc1.start();
      this.hornOsc2.start();
    } catch {
      this.ctx = null;
    }
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.36, this.ctx.currentTime, 0.04);
    }
  }

  public pauseWeather(paused: boolean): void {
    if (!this.ctx || !this.weatherGain) return;
    this.weatherGain.gain.setTargetAtTime(paused ? 0 : 1, this.ctx.currentTime, .035);
  }

  public updateWeather(rain: number, thunder: boolean): void {
    if (!this.ctx || !this.weatherGain || !this.rainGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (Math.abs(rain - this.lastRain) > .01 || (rain === 0 && this.lastRain !== 0)) {
      this.rainGain.gain.setTargetAtTime(.21 * rain, now, .14);
      this.lastRain = rain;
    }
    if (!thunder) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.playbackRate.value = .55;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(480, now);
    filter.frequency.exponentialRampToValueAtTime(76, now + 2.9);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(.95, now + .09);
    gain.gain.exponentialRampToValueAtTime(.002, now + 3.2);
    source.connect(filter).connect(gain).connect(this.weatherGain);
    source.start(now);
    source.stop(now + 3.3);
  }

  public updateVehicleAudio(
    driving: boolean,
    speedKmh: number,
    throttle: number,
    basePitch: number,
    driftIntensity: number,
    horn: boolean,
    sirenActive: boolean
  ): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter) return;
    const now = this.ctx.currentTime;

    if (!driving) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.screechGain?.gain.setTargetAtTime(0, now, 0.06);
      this.hornGain?.gain.setTargetAtTime(0, now, 0.04);
      this.sirenGain?.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    // Simulate 5-gear RPM sawtooth curve
    const absSpd = Math.abs(speedKmh);
    const gearSpan = 42;
    const gearProgress = (absSpd % gearSpan) / gearSpan;
    const rpm = 0.25 + gearProgress * 0.75 + Math.abs(throttle) * 0.22;
    const freq = basePitch * (0.72 + rpm * 1.45);

    this.engineOsc1.frequency.setTargetAtTime(freq, now, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(freq * 1.505, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(220 + rpm * 950, now, 0.06);
    this.engineGain.gain.setTargetAtTime(0.11 + Math.abs(throttle) * 0.09, now, 0.06);

    // Tire screech proportional to Rapier lateral slip
    if (this.screechGain) {
      const targetScreech = Math.min(0.24, driftIntensity * 0.22);
      this.screechGain.gain.setTargetAtTime(targetScreech, now, 0.05);
    }

    // Horn vs Police Siren
    if (this.hornGain) {
      this.hornGain.gain.setTargetAtTime(horn && !sirenActive ? 0.14 : 0, now, 0.02);
    }
    if (this.sirenGain && this.sirenOsc) {
      if (sirenActive) {
        const wail = 660 + Math.sin(now * 5.2) * 240;
        this.sirenOsc.frequency.setTargetAtTime(wail, now, 0.03);
        this.sirenGain.gain.setTargetAtTime(0.12, now, 0.05);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, now, 0.06);
      }
    }
  }

  public updateFootsteps(dt: number, speed: number, grounded: boolean): void {
    if (!this.ctx || !this.masterGain || !grounded || speed < 1.2) {
      this.stepAcc = 0;
      return;
    }
    this.stepAcc += dt * (speed > 6.5 ? 3.2 : 2.1);
    if (this.stepAcc >= 1) {
      this.stepAcc -= 1;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(115 + Math.random() * 25, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.06);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.08);
    }
  }

  public playImpact(strength: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.45, 0.1 + strength * 0.025);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(650 + strength * 35, now);
    filter.frequency.exponentialRampToValueAtTime(90, now + 0.24);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.28);
  }

  public playChime(high = false): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = high ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      const t0 = now + idx * 0.06;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.12, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    });
  }
}
