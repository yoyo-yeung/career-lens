import type { JobApplication } from './application';

const aliases: Record<string, string[]> = {
  JavaScript: ['javascript', 'js', 'ecmascript'],
  TypeScript: ['typescript', 'ts'],
  React: ['react', 'react.js', 'reactjs'],
  'React Native': ['react native', 'react-native'],
  'Node.js': ['node.js', 'nodejs', 'node js'],
  'Next.js': ['next.js', 'nextjs', 'next js'],
  'Vue.js': ['vue.js', 'vuejs', 'vue'],
  Angular: ['angular'],
  AngularJS: ['angularjs', 'angular.js'],
  Python: ['python'],
  Java: ['java'],
  'C++': ['c++', 'cpp'],
  'C#': ['c#', 'c sharp'],
  C: ['c'],
  '.NET': ['.net', 'dotnet'],
  'ASP.NET': ['asp.net'],
  SQL: ['sql'],
  PostgreSQL: ['postgresql', 'postgres'],
  MySQL: ['mysql'],
  'SQL Server': ['sql server', 'mssql', 'ms sql server'],
  MongoDB: ['mongodb', 'mongo db'],
  Redis: ['redis'],
  AWS: ['aws', 'amazon web services'],
  Azure: ['azure', 'microsoft azure'],
  GCP: ['gcp', 'google cloud platform', 'google cloud'],
  Kubernetes: ['kubernetes', 'k8s'],
  Docker: ['docker'],
  Terraform: ['terraform'],
  Git: ['git'],
  GitHub: ['github'],
  HTML: ['html', 'html5'],
  CSS: ['css', 'css3'],
  'Tailwind CSS': ['tailwind css', 'tailwindcss', 'tailwind'],
  REST: ['rest', 'rest api', 'restful api'],
  GraphQL: ['graphql'],
  Go: ['golang', 'go'],
  Rust: ['rust'],
  Swift: ['swift'],
  Kotlin: ['kotlin'],
  Ruby: ['ruby'],
  Rails: ['ruby on rails', 'rails'],
  PHP: ['php'],
  Django: ['django'],
  Flask: ['flask'],
  FastAPI: ['fastapi'],
  'Spring Boot': ['spring boot'],
  Linux: ['linux'],
  Bash: ['bash'],
  PowerShell: ['powershell'],
  Figma: ['figma'],
  Excel: ['excel', 'microsoft excel'],
  'Power BI': ['power bi', 'powerbi'],
  Tableau: ['tableau'],
  Pandas: ['pandas'],
  NumPy: ['numpy'],
  PyTorch: ['pytorch'],
  TensorFlow: ['tensorflow'],
  'CI/CD': ['ci/cd', 'continuous integration and delivery'],
};
const fold = (value: string) =>
  value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const aliasLookup = new Map(
  Object.entries(aliases).flatMap(([canonical, values]) =>
    values.map((value) => [fold(value), canonical] as const),
  ),
);
export function normaliseSkill(value: string) {
  const cleaned = value.trim().replace(/\s+/g, ' ');
  return aliasLookup.get(fold(cleaned)) ?? cleaned;
}
export function uniqueSkills(values: string[]) {
  const found = new Map<string, string>();
  for (const value of values) {
    const skill = normaliseSkill(value);
    if (skill && !found.has(fold(skill))) found.set(fold(skill), skill);
  }
  return [...found.values()];
}
export function skillFrequency(records: JobApplication[]) {
  const map = new Map<
    string,
    { skill: string; required: number; desirable: number; total: number }
  >();
  for (const record of records) {
    const required = new Set(uniqueSkills(record.requiredSkills).map(fold));
    const desirable = new Set(uniqueSkills(record.desirableSkills).map(fold));
    for (const skill of uniqueSkills([
      ...record.requiredSkills,
      ...record.desirableSkills,
    ])) {
      const key = fold(skill);
      const row = map.get(key) ?? {
        skill,
        required: 0,
        desirable: 0,
        total: 0,
      };
      if (required.has(key)) row.required++;
      if (desirable.has(key)) row.desirable++;
      row.total++;
      map.set(key, row);
    }
  }
  return [...map.values()].sort(
    (a, b) => b.total - a.total || a.skill.localeCompare(b.skill),
  );
}
export function matchSkills(record: JobApplication, profile: string[]) {
  const known = new Set(uniqueSkills(profile).map(fold));
  const compare = (skills: string[]) => {
    const values = uniqueSkills(skills);
    return {
      matched: values.filter((skill) => known.has(fold(skill))),
      missing: values.filter((skill) => !known.has(fold(skill))),
    };
  };
  return {
    required: compare(record.requiredSkills),
    desirable: compare(record.desirableSkills),
  };
}
export function cvSkillMentions(text: string, recordedSkills: string[] = []) {
  const candidates = new Map<string, string>();
  for (const [canonical, values] of Object.entries(aliases))
    for (const value of values) candidates.set(fold(value), canonical);
  for (const skill of uniqueSkills(recordedSkills))
    candidates.set(fold(skill), skill);
  // Longer phrases take precedence over substrings such as React in React Native.
  // Short ambiguous aliases are only accepted with their explicit canonical spelling, or via manual entry.
  const source = text.normalize('NFKC').slice(0, 200000);
  const matches: { start: number; end: number; skill: string }[] = [];
  for (const [term, skill] of [...candidates].sort(
    ([a], [b]) => b.length - a.length,
  )) {
    if (['c', 'go', 'js', 'ts', 'vue', 'rest'].includes(term)) continue;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(
      '(?<![\\p{L}\\p{N}_+#.])' +
        escaped +
        '(?![\\p{L}\\p{N}_+#]|\\.[\\p{L}\\p{N}])',
      'giu',
    );
    for (const match of source.matchAll(regex)) {
      const start = match.index,
        end = start + match[0].length;
      if (
        !matches.some(
          (existing) => start < existing.end && end > existing.start,
        )
      )
        matches.push({ start, end, skill });
    }
  }
  return uniqueSkills(matches.map((match) => match.skill)).sort((a, b) =>
    a.localeCompare(b),
  );
}
