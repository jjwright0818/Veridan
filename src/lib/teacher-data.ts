export const DEFAULT_TYPES = [
  'Lecture notes',
  'Reading',
  'Problem set',
  'Homework',
  'Worksheet',
  'Answer key',
  'Rubric',
];

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(
    new Date(y, m - 1, d)
  );
}
