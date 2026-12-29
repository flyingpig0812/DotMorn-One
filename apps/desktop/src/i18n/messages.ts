// Only strings in the native catalog are eligible for variable substitution.
// Capture complete fields without replacing Chinese characters inside file names.
export function messagePatterns(messages: Record<string,string>) {
  const patterns = Object.entries(messages).flatMap(([key, template]) => {
    const parts = template.split(/\{\{v\d+\}\}/g);
    if (parts.length < 2) return [];
    const escaped = parts.map(s => s.replace(/[.*+?^${}|[\]\\]/g, '\\$&'));
    return [{key, specificity: parts.join('').length, pattern: new RegExp('^' + escaped.join('(.+?)') + '$','u')}];
  }).sort((a, b) => b.specificity - a.specificity);
  return (value: string) => {
    if (value.length > 4096) return;
    for (const {key, pattern} of patterns) {
      const match = pattern.exec(value);
      if (match) return {
        key, values: Object.fromEntries(match.slice(1).map((arg,i)=>['v'+i,arg])) as Record<string,string>,
      };
    }
  };
}
