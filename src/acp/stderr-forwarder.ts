/**
 * Rate-limits forwarding of the agent CLI's stderr lines to a sink (the VS Code
 * OutputChannel). A chatty CLI — debug logging, warning loops, repeated stack
 * traces — would otherwise grow the OutputChannel without bound for the whole
 * session. Lines pass through until the window cap is reached; further lines
 * are suppressed but counted, and at most one summary line per window goes
 * through the same sink so diagnostics are never fully lost.
 *
 * The design is lazy: window expiry is decided when a line arrives, so the
 * forwarder never creates a timer of its own and never keeps the event loop
 * alive.
 */

/** How many lines may pass per window before the rest are suppressed. */
export const DEFAULT_STDERR_MAX_LINES_PER_WINDOW = 20;

/** The length of one rate-limit window. */
export const DEFAULT_STDERR_WINDOW_MS = 5_000;

const DEFAULT_SOURCE_LABEL = 'Alran agent stderr';

export interface StderrForwarderOptions {
  /** Lines forwarded per window; the default is {@link DEFAULT_STDERR_MAX_LINES_PER_WINDOW}. */
  readonly maxLinesPerWindow?: number;
  /** Window length in milliseconds; the default is {@link DEFAULT_STDERR_WINDOW_MS}. */
  readonly windowMs?: number;
  /** How the summary line names the suppressed stream. */
  readonly source?: string;
}

export class StderrForwarder {
  private windowStartedAt: number | undefined;
  private forwardedInWindow = 0;
  private suppressedInWindow = 0;

  constructor(
    private readonly sink: (line: string) => void,
    private readonly options: StderrForwarderOptions = {},
  ) {}

  private get maxLinesPerWindow(): number {
    return this.options.maxLinesPerWindow ?? DEFAULT_STDERR_MAX_LINES_PER_WINDOW;
  }

  private get windowMs(): number {
    return this.options.windowMs ?? DEFAULT_STDERR_WINDOW_MS;
  }

  /**
   * Forwards one line unless the current window's cap is used up. When the
   * window has expired by the time this line arrives, the closed window is
   * summarised first (at most one summary per window) and a fresh window opens.
   */
  write(line: string, now: number = Date.now()): void {
    if (this.windowStartedAt === undefined) {
      this.windowStartedAt = now;
    } else if (now - this.windowStartedAt >= this.windowMs) {
      this.closeWindow();
      this.windowStartedAt = now;
    }
    if (this.forwardedInWindow < this.maxLinesPerWindow) {
      this.forwardedInWindow += 1;
      this.sink(line);
    } else {
      this.suppressedInWindow += 1;
    }
  }

  /** Emits the closed window's summary (only when something was suppressed) and resets the counters. */
  private closeWindow(): void {
    if (this.suppressedInWindow > 0) {
      const source = this.options.source ?? DEFAULT_SOURCE_LABEL;
      const seconds = this.windowMs / 1_000;
      this.sink(
        `… suppressed ${String(this.suppressedInWindow)} ${source} lines in the last ${String(seconds)} s.`,
      );
    }
    this.forwardedInWindow = 0;
    this.suppressedInWindow = 0;
  }
}