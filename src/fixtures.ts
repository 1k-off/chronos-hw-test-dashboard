import type { AutoTest, FirmwareRow, ManualTest, PhaseCounts } from "./types.js";

/** Mock bench device IDs (demo only — not real Chronos hardware). */
export const DEMO_DEVICES = [
  "158812474185272",
  "158812474185248",
  "158812474185176",
  "158812474185204",
  "158812474185188",
] as const;

export const DEFAULT_RELEASE = "1.4.20.8315deb";
export const DEFAULT_CANDIDATE = "1.5.0.demo";

export function demoFirmwareRows(
  release = DEFAULT_RELEASE,
  candidate = DEFAULT_CANDIDATE,
): FirmwareRow[] {
  return DEMO_DEVICES.map((device) => ({
    device,
    before: release,
    release,
    candidate,
  }));
}

export function demoAutoTests(
  release = DEFAULT_RELEASE,
  candidate = DEFAULT_CANDIDATE,
): AutoTest[] {
  const rows: AutoTest[] = [
    {
      name: "bench_standby/before",
      result: "PASS",
      details: `${DEMO_DEVICES.length} device(s) in standby`,
    },
  ];
  for (const id of DEMO_DEVICES) {
    rows.push(
      {
        name: `release/${id}`,
        result: "PASS",
        details: `cached dev tag ${release} for esp32s3_spectre_node`,
      },
      {
        name: `provisioning_preflight/${id}`,
        result: "PASS",
        details: "restoration release cached; unsigned hardware verified",
      },
      {
        name: `firmware_install/${id}`,
        result: "PASS",
        details: `candidate firmware version verified (${candidate})`,
      },
      {
        name: `standby_wake/${id}`,
        result: "PASS",
        details: "ranging enabled",
      },
      {
        name: `configuration/${id}`,
        result: "PASS",
        details: "valid roundtrip and invalid update rejection",
      },
      {
        name: `standby_idle/${id}`,
        result: "PASS",
        details: "radio idle",
      },
      {
        name: `firmware_restore/${id}`,
        result: "PASS",
        details: "restoration release firmware version verified",
      },
    );
  }
  return rows;
}

export function demoPhases(autoCount: number): PhaseCounts[] {
  // Compact mock counts in SPECTRE table shape (not a real campaign).
  const provisionPass = DEMO_DEVICES.length * 4 + 1;
  const restoreCfg = DEMO_DEVICES.length * 3 + 1;
  const restoreFw = DEMO_DEVICES.length;
  const testsPass = Math.max(0, autoCount - provisionPass - restoreCfg - restoreFw);
  return [
    {
      phase: "provisioning",
      PASS: provisionPass,
      FAIL: 0,
      BLOCKED: 0,
      INFRA_ERROR: 0,
      NOT_APPLICABLE: 0,
    },
    {
      phase: "tests",
      PASS: testsPass,
      FAIL: 0,
      BLOCKED: 0,
      INFRA_ERROR: 0,
      NOT_APPLICABLE: 0,
    },
    {
      phase: "configuration_restoration",
      PASS: restoreCfg,
      FAIL: 0,
      BLOCKED: 0,
      INFRA_ERROR: 0,
      NOT_APPLICABLE: 0,
    },
    {
      phase: "firmware_restoration",
      PASS: restoreFw,
      FAIL: 0,
      BLOCKED: 0,
      INFRA_ERROR: 0,
      NOT_APPLICABLE: 0,
    },
    {
      phase: "manual_qa",
      PASS: 0,
      FAIL: 0,
      BLOCKED: 0,
      INFRA_ERROR: 0,
      NOT_APPLICABLE: 0,
    },
  ];
}

export function defaultManualSuite(): ManualTest[] {
  return [
    {
      id: "visual-led",
      name: "manual/visual_led_pattern",
      required: true,
      status: "pending",
      details: "Confirm RGB status pattern on bench node #1",
    },
    {
      id: "button-reset",
      name: "manual/button_reset_recovery",
      required: true,
      status: "pending",
      details: "Hold reset 5s; node rejoins MQTT within 30s",
    },
    {
      id: "rf-smoke",
      name: "manual/rf_smoke_optional",
      required: false,
      status: "pending",
      details: "Optional RF sniff — not required for gate",
    },
  ];
}
