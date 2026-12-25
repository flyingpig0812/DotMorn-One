export type Info = {
  version: string;
  platform: string;
  arch: string;
  electron: string;
  chrome: string;
  node: string;
  profile: string;
  program: string;
  upgrade: string;
  pending: boolean;
};
export type Latest = { version: string; newer: boolean; sha256?: string };
export function diagnostics(info: Info) {
  const { version, platform, arch, electron, chrome, node } = info;
  return { app: 'DotMorn One', version, platform, arch, electron, chrome, node, updates: 'configurable' };
}
export const validVersion = (v: string) =>
  /^(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})$/.test(v);
export function releaseData(value: unknown, current: string): Latest {
  const d = value as { product?: string; version?: string; sha256?: string; arch?: string };
  if (
    d?.product !== 'DotMorn One' ||
    !d.version ||
    typeof d.version !== 'string' ||
    !validVersion(d.version) ||
    d.arch !== 'x64' ||
    !validVersion(current)
  )
    throw Error('版本清单无效或产品、架构不匹配');
  if (d.sha256 !== undefined && (typeof d.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(d.sha256)))
    throw Error('清单中的校验值无效');
  const old = current.split('.').map(Number),
    next = d.version.split('.').map(Number);
  const at = next.findIndex((x, i) => x !== old[i]);
  return { version: d.version, newer: at >= 0 && next[at] > old[at], sha256: d.sha256 };
}
