// All user-facing (Spanish) text lives here. Components must import from this
// file instead of hard-coding strings. Keys are English; values are Spanish.

export const es = {
  app: {
    name: 'Joyería Los Polanco',
    tagline: 'Ventas e inventario',
  },

  nav: {
    newSale: 'Nueva venta',
    sales: 'Ventas',
    inventory: 'Inventario',
    admin: 'Administración',
    logout: 'Cerrar sesión',
  },

  payment: {
    cash: 'Efectivo',
    card: 'Tarjeta',
  },

  material: {
    gold: 'Oro',
    silver: 'Plata',
    other: 'Otro',
  },

  common: {
    loading: 'Cargando…',
    save: 'Guardar',
    cancel: 'Cancelar',
    total: 'Total',
    error: 'Ocurrió un error. Intente de nuevo.',
    comingSoon: 'Esta pantalla estará lista pronto.',
  },

  roles: {
    owner: 'Dueño',
    employee: 'Empleado',
  },

  login: {
    title: 'Iniciar sesión',
    username: 'Usuario',
    password: 'Contraseña',
    showPassword: 'Mostrar contraseña',
    hidePassword: 'Ocultar contraseña',
    submit: 'Ingresar',
    submitting: 'Ingresando…',
    forgot: '¿Olvidó su contraseña? Pídale al dueño que se la cambie.',
  },

  authError: {
    invalidUsername: 'Escriba su usuario (solo letras, números, punto o guion).',
    missingPassword: 'Escriba su contraseña.',
    invalidCredentials: 'Usuario o contraseña incorrectos.',
    network: 'No hay conexión. Revise el internet e intente de nuevo.',
    inactive: 'Su cuenta está desactivada. Hable con el dueño.',
    profileError: 'No se pudo cargar su cuenta. Intente de nuevo.',
    unknown: 'Ocurrió un error. Intente de nuevo.',
  },
} as const

export type AuthErrorKey = keyof typeof es.authError

export type Currency = 'NIO' | 'USD'
export type PaymentMethod = keyof typeof es.payment
export type Material = keyof typeof es.material

// Symbols shown before amounts (Intl's es-NI output is "C$1,250.00" / "USD 1,250.00").
export const currencySymbol: Record<Currency, string> = {
  NIO: 'C$',
  USD: 'US$',
}
