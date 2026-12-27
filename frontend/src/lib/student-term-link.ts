const id = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const termRoute = new RegExp('^/student/packages/' + id + '/terms/' + id + '$');

export function studentTermLink(value: unknown): string | null {
  return typeof value === 'string' && termRoute.test(value) ? value : null;
}
