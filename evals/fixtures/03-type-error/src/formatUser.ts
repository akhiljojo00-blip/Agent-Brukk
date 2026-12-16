export interface User {
  name: string;
  email: string;
}

export function formatUser(user: User): string {
  return `${user.name} <${user.emial}>`;
}
