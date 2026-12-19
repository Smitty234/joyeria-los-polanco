// Supabase Edge Function: account management for the owner and the developer.
//
// The app calls it with the user's session (supabase.functions.invoke). It
// checks that the caller is an active owner or developer, then uses the service
// key (only available here, on the server) for the Auth admin API.
//
// Who manages whom (same rule as public.can_manage_user in the database):
//   developer -> creates owners; manages owners and employees
//   owner     -> creates employees; manages employees
//   anyone here may reset their own password or change their own name.
//
// Body: { action: 'create', username, full_name, password }  (role follows the caller)
//       { action: 'reset_password', user_id, password }
//       { action: 'set_active', user_id, active }
//       { action: 'set_name', user_id, full_name }
// Reply: { ok: true, user_id? } or { error: '<code>' } with a 4xx/5xx status.
//
// Deployed with --no-verify-jwt (see supabase/config.toml): the gateway check
// does not support the new JWT signing keys, so the caller is verified below.

import { createClient } from 'npm:@supabase/supabase-js@2'

const USERNAME_DOMAIN = 'lospolanco.app'
const USERNAME_RE = /^[a-z0-9._-]{2,32}$/
const MIN_PASSWORD = 6
const MAX_NAME = 60
const BAN_FOREVER = '876000h' // ~100 years

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  // Projects on the new API keys expose them as JSON: {"default": "sb_secret_..."}.
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
  return keys.default ?? Object.values(keys)[0] ?? ''
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // --- Who is calling? Must be an active owner or developer. ---
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  const { data: caller, error: callerError } = await admin.auth.getUser(token)
  if (callerError || !caller.user) return reply({ error: 'not_authenticated' }, 401)
  const { data: callerProfile } = await admin
    .from('profiles')
    .select('role, active')
    .eq('id', caller.user.id)
    .single()
  const callerRole = callerProfile?.active ? callerProfile.role : null
  if (callerRole !== 'owner' && callerRole !== 'developer') return reply({ error: 'not_authorized' }, 403)

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return reply({ error: 'invalid_body' }, 400)
  }

  const password = typeof body.password === 'string' ? body.password : ''
  const userId = typeof body.user_id === 'string' ? body.user_id : ''

  /** Whether the caller may act on this account (see the table at the top). */
  async function canManage(id: string, allowSelf: boolean): Promise<boolean> {
    if (id === caller.user!.id) return allowSelf
    const { data } = await admin.from('profiles').select('role').eq('id', id).single()
    if (!data) return false
    return callerRole === 'developer' ? data.role !== 'developer' : data.role === 'employee'
  }

  switch (body.action) {
    case 'create': {
      const username = String(body.username ?? '').trim().toLowerCase()
      const fullName = String(body.full_name ?? '').trim()
      // The developer creates owners; owners create employees.
      const role = callerRole === 'developer' ? 'owner' : 'employee'
      if (fullName.length > MAX_NAME) return reply({ error: 'invalid_name' }, 400)
      if (!USERNAME_RE.test(username)) return reply({ error: 'invalid_username' }, 400)
      if (password.length < MIN_PASSWORD) return reply({ error: 'weak_password' }, 400)

      // app_metadata.role makes the on_auth_user_created trigger create the
      // profile as ACTIVE with this role (users made in the dashboard start inactive).
      const { data, error } = await admin.auth.admin.createUser({
        email: `${username}@${USERNAME_DOMAIN}`,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
        app_metadata: { role },
      })
      if (error) {
        const exists = /already|exists|registered/i.test(error.message)
        return reply({ error: exists ? 'username_taken' : 'create_failed' }, exists ? 409 : 500)
      }
      return reply({ ok: true, user_id: data.user.id })
    }

    case 'reset_password': {
      if (!userId) return reply({ error: 'invalid_user' }, 400)
      if (password.length < MIN_PASSWORD) return reply({ error: 'weak_password' }, 400)
      if (!(await canManage(userId, true))) return reply({ error: 'not_authorized' }, 403)
      const { error } = await admin.auth.admin.updateUserById(userId, { password })
      if (error) return reply({ error: 'update_failed' }, 500)
      // Clears the "forgot password" notice for this person, if any.
      await admin
        .from('password_requests')
        .update({ status: 'done', resolved_by: caller.user.id, resolved_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('status', 'pending')
      return reply({ ok: true })
    }

    case 'set_active': {
      if (!userId) return reply({ error: 'invalid_user' }, 400)
      if (userId === caller.user.id) return reply({ error: 'cannot_deactivate_self' }, 400)
      if (!(await canManage(userId, false))) return reply({ error: 'not_authorized' }, 403)
      const active = body.active === true
      // Profile flag: RLS and the RPCs stop working for the user at once.
      const { error: profileError } = await admin.from('profiles').update({ active }).eq('id', userId)
      if (profileError) return reply({ error: 'update_failed' }, 500)
      // Ban: the user can't log in again or refresh an existing session.
      const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: active ? 'none' : BAN_FOREVER })
      if (error) return reply({ error: 'update_failed' }, 500)
      return reply({ ok: true })
    }

    case 'set_name': {
      if (!userId) return reply({ error: 'invalid_user' }, 400)
      const fullName = String(body.full_name ?? '').trim()
      if (!fullName || fullName.length > MAX_NAME) return reply({ error: 'invalid_name' }, 400)
      if (!(await canManage(userId, true))) return reply({ error: 'not_authorized' }, 403)
      const { error } = await admin.from('profiles').update({ full_name: fullName }).eq('id', userId)
      if (error) return reply({ error: 'update_failed' }, 500)
      return reply({ ok: true })
    }

    default:
      return reply({ error: 'invalid_action' }, 400)
  }
})
