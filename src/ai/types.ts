export type ProviderId = "claude" | "gpt" | "gemini" | "grok" | "open";
// What an AI may do: ask before every change, work inside the folder, or only look.
export type Access = "ask" | "go" | "look";

export type StepKind = "read" | "edit" | "run" | "search" | "web" | "picture" | "helper" | "plan" | "other";

export interface TextBlock { kind: "text" | "thought"; id: string; text: string }
export interface StepBlock {
  kind: "step"; id: string; what: StepKind; label: string;
  state: "working" | "done" | "failed";
  detail?: string;   // the command, the change, the query
  output?: string;
  files?: string[];
}
export interface PictureBlock { kind: "picture"; id: string; path: string }
export type Block = TextBlock | StepBlock | PictureBlock;

export interface Choice { label: string; description?: string }
export interface Question { id: string; question: string; choices: Choice[]; many?: boolean }

// Something an AI needs from the person before it can go on.
export interface Ask {
  id: string;
  title: string;
  detail?: string;
  what: StepKind;
  canAlways?: boolean;
  questions?: Question[];
  raw: unknown; // what the adapter needs to answer it
}
export type Answer = "yes" | "always" | "no" | Record<string, string[]>;

export interface Turn {
  id: string;
  role: "you" | "ai";
  ai?: ProviderId;
  at: number;
  ms?: number;
  blocks: Block[];
  files?: string[];
  to?: ProviderId[];
  stage?: "answer" | "compare" | "final"; // in an everyone-answers round
  state?: "working" | "done" | "stopped" | "failed";
  error?: string;
}

export interface ChatMeta {
  id: string;
  title: string;
  ai: ProviderId;
  everyone?: ProviderId[];  // ask these together; `ai` writes the final answer
  discuss?: boolean;
  project?: string;
  folder: string;
  access: Access;
  models?: Partial<Record<ProviderId, string>>;
  depth?: "quick" | "normal" | "deep";
  chrome?: boolean;         // Claude may use the person's own browser; unset: whatever their terminal does
  sessions: Partial<Record<ProviderId, string>>;
  seen: Partial<Record<ProviderId, number>>; // how many turns each AI has been told about
  created: number;
  at: number;
  preview?: string;
  unread?: boolean;
  failed?: boolean;         // the last answer ended in a problem
  pinned?: boolean;
  named?: boolean;
}
export interface Chat { meta: ChatMeta; turns: Turn[] }

export interface ModelInfo {
  id: string; name: string; note?: string;
  alias?: string;                          // an older, looser name for it ("opus")
  group?: string;                          // the heading it sits under, if not the first ones
  levels?: { id: string; name: string }[]; // the same model, thinking for longer or shorter
}

export type AiEvent =
  | { t: "session"; id: string }
  | { t: "lost" }                       // the old session could not be reopened
  | { t: "models"; models: ModelInfo[]; auto?: string }
  | { t: "heard"; id: string }          // a message sent mid-answer has reached the AI
  | { t: "alone" }                      // it started writing by itself: something it left running has finished
  | { t: "behind"; tasks: string[] }    // what it has running in the background right now
  | { t: "chrome"; error?: string }     // how reconnecting the browser went
  | { t: "text"; id: string; delta: string }
  | { t: "thought"; id: string; delta: string }
  | { t: "block"; block: Block }        // add, or merge into the block with this id
  | { t: "ask"; ask: Ask }
  | { t: "unask"; id: string }
  | { t: "done"; stopped?: boolean; error?: string };

export interface Reply { send: string[]; events: AiEvent[] }

export interface Adapter {
  open(): string[];
  say(text: string, files: string[]): string[];
  more(id: string, text: string, files: string[]): Reply; // something to add while it is still working
  read(line: string): Reply;
  answer(ask: Ask, answer: Answer): string[];
  stop(): string[];
  retell?(text: string): void;       // the old session is gone: swap the waiting message for one with the whole story
  tighten?(access: Access): string[]; // less freedom, starting now
  chrome?(): string[];                // connect to the browser again
}

export interface AdapterOptions {
  folder: string;
  access: Access;
  session?: string;
  model?: string;
  depth?: ChatMeta["depth"];
  live?: () => Access; // what the person allows right now; a switch to "Just do it" answers permission questions from then on
  attached?: () => string[]; // files the person attached: reading those is never a question
}
