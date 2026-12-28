export const weatherModes = ['auto', 'storm', 'after', 'clear'] as const;
export type WeatherMode = typeof weatherModes[number];

export const weatherLabels: Record<WeatherMode, string> = {
  auto: '自动', storm: '雷阵雨', after: '雨后', clear: '晴天',
};

// Active play time only. Precipitation and standing water have different time scales.
export class WeatherCycle {
  mode: WeatherMode = 'auto';
  elapsed = 0;
  cloud = 0;
  rain = 0;
  wetness = 0;
  flash = 0;
  flashesEnabled = true;
  strikes = 0;
  thunder = false;
  private phase = 0;
  private untilStrike = 3;
  private strikeAge = Infinity;
  private thunderDelay = Infinity;

  get label(): string {
    if (this.rain > .08) return this.rain > .58 ? '雷阵雨' : '阵雨';
    if (this.wetness > .05) return '雨后';
    return this.cloud > .25 ? '多云' : '晴天';
  }

  select(mode: WeatherMode): void {
    if (!weatherModes.includes(mode)) return;
    this.mode = mode;
    this.phase = 0;
    this.untilStrike = 3;
    this.strikeAge = this.thunderDelay = Infinity;
    this.flash = 0;
    this.thunder = false;
    // The after-rain preset is also available directly from a dry start.
    if (mode === 'after') this.wetness = 1;
  }

  step(dt: number): void {
    this.elapsed += dt;
    this.phase += dt;
    const auto = this.mode === 'auto';
    const t = this.phase % 210;
    const storm = this.mode === 'storm' || (auto && t >= 58 && t < 102);
    const overcast = storm || (auto && t >= 45 && t < 58);
    const strength = storm ? .88 + .12 * Math.sin(this.elapsed * .72) : 0;
    const approach = (n: number, target: number, rate: number) =>
      n + (target - n) * (1 - Math.exp(-dt * rate));
    this.cloud = approach(this.cloud, overcast ? 1 : 0, auto ? .19 : 1.65);
    this.rain = approach(this.rain, strength, auto ? .52 : 2.6);
    if (this.rain < .001) this.rain = 0;
    if (this.mode === 'clear') {
      this.wetness = approach(this.wetness, 0, 2);
    } else if (this.rain > .03) {
      this.wetness = approach(this.wetness, 1, this.rain * .88);
    } else {
      this.wetness = Math.max(0, this.wetness - dt / 85);
    }
    if (this.mode === 'after' && this.wetness === 0) this.mode = 'clear';

    this.thunder = false;
    this.strikeAge += dt;
    this.thunderDelay -= dt;
    if (this.thunderDelay <= 0) {
      this.thunder = true;
      this.thunderDelay = Infinity;
    }
    if (storm && this.rain > .55) {
      this.untilStrike -= dt;
      if (this.untilStrike <= 0) {
        this.strikes++;
        this.strikeAge = 0;
        this.thunderDelay = .85 + Math.random() * 1.4;
        this.untilStrike = 8 + Math.random() * 9;
      }
    }
    // A single soft pulse, never a rapid series of full-screen flashes.
    this.flash = this.flashesEnabled && this.strikeAge < .65
      ? Math.exp(-this.strikeAge * 5.7) : 0;
  }
}
