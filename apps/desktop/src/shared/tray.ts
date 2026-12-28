export const trayDefaults = {
  startup: false, quiet: true, enabled: true, close: true, minimize: false,
  counts: true, status: true, reminders: true, sync: true, confirm: false,
};
export type TrayOptions = typeof trayDefaults & {lowMemory?:boolean};
export function trayOptions(raw: unknown): TrayOptions {
  const result: TrayOptions = {...trayDefaults};
  if (raw && typeof raw === 'object') {
    const lowMemory = (raw as TrayOptions).lowMemory;
    if (typeof lowMemory === 'boolean') result.lowMemory = lowMemory;
    for (const key of Object.keys(trayDefaults) as (keyof typeof trayDefaults)[]) {
      const value = (raw as Partial<TrayOptions>)[key];
      if (typeof value === 'boolean') result[key] = value;
    }
  }
  if (!result.enabled) result.close = result.minimize = result.quiet = false;
  return result;
}
export const trayCommands = ['open','note','task','daily','today','overdue','sync','settings','update','quit'] as const;
export type TrayCommand = typeof trayCommands[number];
export interface TrayStatus {
  root: string; caption: string; canSync: boolean; conflict: boolean;
  accent: string; font: string; scale: number;
}
export interface TrayModel extends Omit<TrayStatus,'root'> {
  updateVersion?:string; name: string; theme: import('./theme.ts').Theme; counts?: {dueToday:number; overdue:number} | null;
}
