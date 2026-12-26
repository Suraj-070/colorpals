import { call, savedAccount } from '../account/api'

export interface Overview {
  users: number
  newUsers: number
  rooms: number
  painting: number
  system: Record<string, boolean>
}
export interface User {
  id: string
  created: string
  signIn: 'Google' | 'Email'
}
export interface Room {
  id: string
  pageId: string
  locked: boolean
  marks: number
  photo: boolean
  active: number | null
  people: string[]
}

export const admin = <T = object>(path: string, method = 'GET', body?: object) => call<T>(`/admin${path}`, method, body, savedAccount()?.token)
