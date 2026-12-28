import { platform as hostPlatform } from '../../../platform/index.ts';
import {
type Policy
} from '../../../shared/mcp.ts';
import './mcp.css';


export const request = hostPlatform.integrations.mcp;
export const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter(Boolean);
export const labels = { install: '配置', remove: '移除', restore: '恢复' };
export type McpSettingsProps = {
  root: string;
  draft?: Policy;
  edit: (p?: Policy) => void;
};

