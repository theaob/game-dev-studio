// Turkish lines, keyed by the English text. Split by area so each file stays readable:
// every other file in this folder exports one Record, and they are merged here.
const modules = import.meta.glob<Record<string, Record<string, string>>>(['./*.ts', '!./index.ts'], { eager: true });

export const TR: Record<string, string> = Object.assign({}, ...Object.values(modules).flatMap((m) => Object.values(m)));
