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
  },

  home: {
    comingSoon: 'La aplicación está en construcción.',
  },
} as const

export type Currency = 'NIO' | 'USD'
export type PaymentMethod = keyof typeof es.payment
export type Material = keyof typeof es.material

// Symbols shown before amounts (Intl's es-NI output is "C$1,250.00" / "USD 1,250.00").
export const currencySymbol: Record<Currency, string> = {
  NIO: 'C$',
  USD: 'US$',
}
