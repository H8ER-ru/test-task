export type LogKind = 'ok' | 'error';

export interface LogEntry {
  id: number;
  at: Date;
  text: string;
  kind: LogKind;
}

export type OnLog = (text: string, kind?: LogKind) => void;
