import { AIError } from "./errors.ts";
import { open, type SealedKey } from "./crypto.ts";
import type { AITask } from "./models.ts";

export type StoredCredential = SealedKey & { id: string; provider: string };

export type Resolved = {
  apiKey: string;
  model?: string;
  credentialId: string;
};

export type Preference = {
  credentialId: string | null;
  modelDiagram: string | null;
  modelEvaluate: string | null;
  modelEdit: string | null;
  modelChat: string | null;
};

const MODEL_FIELD: Record<AITask, keyof Preference> = {
  diagram: "modelDiagram",
  evaluate: "modelEvaluate",
  edit: "modelEdit",
  chat: "modelChat",
};

export const NEEDS_KEY = "Add your OpenAI API key in AI settings (the key icon on your rooms page) to use AI features.";

// AI runs only on the user's own key; the credential is never cached or logged
export function resolveCredential(
  task: AITask,
  pref: Preference | null,
  credential: StoredCredential | null,
): Resolved {
  if (!credential) throw new AIError("auth", NEEDS_KEY);
  return { apiKey: open(credential), model: pref?.[MODEL_FIELD[task]] ?? undefined, credentialId: credential.id };
}
