/** Logs em JSON, fáceis de consultar no Workers Logs/Observability. */

type LogLevel = "info" | "warn" | "error";

export interface LogFields {
  [key: string]: unknown;
}

export function log(
  level: LogLevel,
  event: string,
  fields: LogFields = {},
): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...fields,
  };

  try {
    console[level](JSON.stringify(entry));
  } catch {
    // Serialização defensiva: nunca deixar o logging derrubar a request.
    console[level](`[radar-preco-ce] ${event}`);
  }
}
