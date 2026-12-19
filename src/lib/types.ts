export type Role = 'developer' | 'owner' | 'employee'

export interface Profile {
  id: string
  username: string
  full_name: string
  role: Role
  active: boolean
}

/** The owner and the developer see every screen; employees only "Nueva venta". */
export const MANAGER_ROLES: Role[] = ['owner', 'developer']

export function isManager(role: Role): boolean {
  return role === 'owner' || role === 'developer'
}

/** First word of the full name ("Frank Polanco" → "Frank"), else the username. */
export function firstName(p: Pick<Profile, 'full_name' | 'username'>): string {
  return p.full_name.trim().split(/\s+/)[0] || p.username
}
