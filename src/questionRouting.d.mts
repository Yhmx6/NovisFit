import type { PostureConcern } from "./intakePreferences.ts";

export type Intent =
  | "start"
  | "equipment"
  | "weight"
  | "effect"
  | "energy"
  | "body"
  | "recovery"
  | "change"
  | "growth"
  | "gaps"
  | "posture"
  | "progress"
  | "goal"
  | "urgent"
  | "injury";

export const safetyChecks: ReadonlyArray<readonly [Intent, RegExp]>;
export const postureWords: Partial<Record<PostureConcern, RegExp>>;
export const contextChecks: ReadonlyArray<readonly [Intent, RegExp]>;
export function isTopic(input: string): input is Intent;
export function routeQuestion(question: string): Intent | undefined;
