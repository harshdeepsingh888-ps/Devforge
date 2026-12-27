/** Too many demos were started recently; try again in a while. */
export class DemoRateLimitedError extends Error {
  readonly code = "DEMO_RATE_LIMITED";

  constructor() {
    super(
      "Lots of people are trying the demo right now. Please try again in a few minutes.",
    );
    this.name = "DemoRateLimitedError";
  }
}

/** The ceiling on demo accounts alive at once was reached. */
export class DemoUnavailableError extends Error {
  readonly code = "DEMO_UNAVAILABLE";

  constructor() {
    super(
      "The demo is full at the moment. Please try again later, or register an account.",
    );
    this.name = "DemoUnavailableError";
  }
}
