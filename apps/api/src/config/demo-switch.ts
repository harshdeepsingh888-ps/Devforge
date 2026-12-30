export interface DemoSwitch {
  enabled: boolean;
  /** One line for the server log. It never repeats a value that was set. */
  message: string;
}

/**
 * Reads DEMO_ENABLED. It is typed by hand into a hosting dashboard, so a capital
 * letter, a stray space or quotes around "true" still count. Anything else leaves
 * the demo off, and the message says why, because "off" looks the same from outside.
 */
export function readDemoSwitch(
  environment: Record<string, string | undefined>,
): DemoSwitch {
  const value = environment.DEMO_ENABLED;

  if (value === undefined) {
    const lookalike = Object.keys(environment).find(
      (name) => name.trim().toUpperCase().replaceAll("-", "_") === "DEMO_ENABLED",
    );
    return {
      enabled: false,
      message: lookalike
        ? `The demo is off: the variable is named "${lookalike}" and has to be named DEMO_ENABLED.`
        : "The demo is off: DEMO_ENABLED is not set.",
    };
  }

  return /^\s*(["']?)\s*true\s*\1\s*$/i.test(value)
    ? { enabled: true, message: "The demo is on." }
    : {
        enabled: false,
        message: "The demo is off: DEMO_ENABLED is set, but not to true.",
      };
}
