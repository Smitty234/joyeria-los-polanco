export type Role = 'owner' | 'employee'

export interface Profile {
  id: string
  username: string
  full_name: string
  role: Role
  active: boolean
}
