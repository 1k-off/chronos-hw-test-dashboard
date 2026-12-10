import {
  expandAutoTests,
  expandFirmwareRows,
  expandManualTests,
  expandPhases,
  loadHardwareValidation,
} from "./catalog.js";
import type { AutoTest, FirmwareRow, ManualTest, PhaseCounts } from "./types.js";

const hv = loadHardwareValidation();

/** Mock bench device IDs from SPECTRE-shaped `.github/hardware-validation/bench.yaml`. */
export const DEMO_DEVICES = hv.bench.devices;

export const DEFAULT_RELEASE = hv.defaults.releaseVersion;
export const DEFAULT_CANDIDATE = hv.defaults.candidateVersion;

export function demoFirmwareRows(
  release = DEFAULT_RELEASE,
  candidate = DEFAULT_CANDIDATE,
): FirmwareRow[] {
  return expandFirmwareRows(hv, release, candidate);
}

export function demoAutoTests(
  release = DEFAULT_RELEASE,
  candidate = DEFAULT_CANDIDATE,
): AutoTest[] {
  return expandAutoTests(hv, release, candidate);
}

export function demoPhases(autoCount: number): PhaseCounts[] {
  return expandPhases(autoCount, hv);
}

export function defaultManualSuite(): ManualTest[] {
  return expandManualTests(hv, "pending");
}
