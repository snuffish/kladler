// Your task in the first message of a session that was brought home from claude.ai: main writes it, the chat reads it.

const TASK = /(?:^|\n\n)Its task was:\n\n<task>\n([\s\S]*?)\n<\/task>(?=\n\n|$)/;

/** The part of the message with your task in it. The tags say where it ends, for Claude and for the chat. */
export const taskPart = (task: string): string => `Its task was:\n\n<task>\n${task.trim()}\n</task>`;

/** Your task and the rest of the message; null for any other message. */
export function taskIn(text: string): { task: string; rest: string } | null {
  const [part, task] = TASK.exec(text) ?? [];
  return part === undefined || task === undefined ? null : { task, rest: text.replace(part, () => "").trim() };
}
