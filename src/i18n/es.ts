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

  sale: {
    category: 'Categoría',
    material: 'Material',
    purity: 'Pureza',
    perGram: '/g',
    noPrice: 'sin precio',
    grams: 'Gramos',
    gramsHint: 'Peso total de la venta',
    currency: 'Moneda',
    suggested: 'Precio sugerido',
    missingPrice: 'El dueño todavía no ha puesto el precio por gramo de esta pureza. Escriba el precio.',
    missingRate: 'Falta el tipo de cambio para calcular en dólares. Escriba el precio o cobre en córdobas.',
    price: 'Precio total',
    adjust: 'Ajustar precio sugerido',
    quantity: 'Cantidad',
    less: 'Menos',
    more: 'Más',
    productName: 'Nombre del producto (opcional)',
    payment: 'Forma de pago',
    submit: 'Registrar venta',
    submitting: 'Registrando…',
    recorded: 'Venta registrada',
    myToday: 'Mis ventas de hoy',
    noneToday: 'Todavía no hay ventas hoy.',
    voided: 'Anulada',
    loadError: 'No se pudieron cargar los datos. Revise el internet y recargue la página.',
  },

  saleValidation: {
    category: 'Elija una categoría.',
    material: 'Elija el material.',
    purity: 'Elija la pureza.',
    grams: 'Escriba los gramos.',
    price: 'Escriba el precio.',
    payment: 'Elija efectivo o tarjeta.',
  },

  // Messages for exceptions raised by the record_sale RPC.
  saleError: {
    not_authorized: 'Su cuenta no puede registrar ventas.',
    invalid_category: 'Esa categoría ya no está activa. Recargue la página.',
    invalid_material: 'Ese material no está disponible en esta categoría.',
    invalid_grams: 'Escriba los gramos.',
    invalid_metal_price: 'Esa pureza ya no está activa. Recargue la página.',
    grams_only_for_gold_or_silver: 'Los gramos solo se usan para oro y plata.',
    network: 'No hay conexión. La venta NO se guardó. Intente de nuevo.',
    unknown: 'La venta NO se guardó. Intente de nuevo.',
  },

  admin: {
    title: 'Administración',
    categories: 'Categorías',
    users: 'Usuarios',
  },

  prices: {
    title: 'Precios del oro y la plata',
    intro: 'Precio por gramo en córdobas. Las ventas en dólares usan el tipo de cambio.',
    purity: 'Pureza',
    pricePerGram: 'C$ por gramo',
    active: 'Activa',
    updated: 'Actualizado',
    never: 'Nunca',
    rate: 'Tipo de cambio',
    rateHint: 'Córdobas por 1 dólar',
    usdEquivalent: 'US$ por gramo',
    save: 'Guardar cambios',
    saving: 'Guardando…',
    saved: 'Cambios guardados',
    noChanges: 'No hay cambios para guardar.',
    invalidNumber: 'Revise los números: deben ser mayores que cero.',
    addTitle: 'Agregar pureza',
    addPurity: 'Pureza (ej. 21K)',
    add: 'Agregar',
    added: 'Pureza agregada',
    duplicate: 'Esa pureza ya existe.',
    saveError: 'No se pudieron guardar los cambios. Intente de nuevo.',
  },
} as const

export type AuthErrorKey = keyof typeof es.authError
export type SaleErrorKey = keyof typeof es.saleError

export type Currency = 'NIO' | 'USD'
export type PaymentMethod = keyof typeof es.payment
export type Material = keyof typeof es.material

// Symbols shown before amounts (Intl's es-NI output is "C$1,250.00" / "USD 1,250.00").
export const currencySymbol: Record<Currency, string> = {
  NIO: 'C$',
  USD: 'US$',
}
