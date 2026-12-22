import pt from '../../../messages/pt.json'
import en from '../../../messages/en.json'
import es from '../../../messages/es.json'

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

const catalogs: Record<'pt' | 'en' | 'es', Json> = { pt, en, es }

/** Flatten a catalog into `a.b.c -> leaf value`. Arrays are indexed. */
function flatten(node: Json, prefix = '', out: Record<string, Json> = {}): Record<string, Json> {
  if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      flatten(value, prefix ? `${prefix}.${key}` : key, out)
    }
  } else {
    out[prefix] = node
  }
  return out
}

const flat = {
  pt: flatten(catalogs.pt),
  en: flatten(catalogs.en),
  es: flatten(catalogs.es),
}

/** Top-level ICU argument names used by a message ({digest}, {count, plural, ...}). */
function placeholders(message: Json): string[] {
  if (typeof message !== 'string') return []
  return Array.from(message.matchAll(/\{(\w+)\s*[,}]/g), (m) => m[1]).sort()
}

describe('message catalogs', () => {
  it('pt, en and es expose exactly the same keys', () => {
    const ptKeys = Object.keys(flat.pt).sort()
    expect(Object.keys(flat.en).sort()).toEqual(ptKeys)
    expect(Object.keys(flat.es).sort()).toEqual(ptKeys)
  })

  it('uses the same ICU arguments in every locale', () => {
    const mismatches = Object.keys(flat.pt).filter((key) => {
      const expected = placeholders(flat.pt[key])
      return (
        placeholders(flat.en[key]).join() !== expected.join() ||
        placeholders(flat.es[key]).join() !== expected.join()
      )
    })
    expect(mismatches).toEqual([])
  })

  it('has no empty messages', () => {
    const empty = (['pt', 'en', 'es'] as const).flatMap((locale) =>
      Object.entries(flat[locale])
        .filter(([, value]) => typeof value === 'string' && value.trim() === '')
        .map(([key]) => `${locale}:${key}`),
    )
    expect(empty).toEqual([])
  })
})

// [key, pt, en, es] — texts approved in the dashboard-hardening log (L6, L7, L9) and T9.
const REQUIRED: [string, string, string, string][] = [
  // L6 — settings / maintenance / notifications
  ['Layout.Maintenance.banner', 'Estamos em manutenção. As novas reservas estão temporariamente indisponíveis.', 'We are under maintenance. New bookings are temporarily unavailable.', 'Estamos en mantenimiento. Las nuevas reservas no están disponibles temporalmente.'],
  ['Dashboard.settings.saved', 'Alterações guardadas.', 'Changes saved.', 'Cambios guardados.'],
  ['Dashboard.settings.saving', 'A guardar...', 'Saving...', 'Guardando...'],
  ['Dashboard.settings.saveError', 'Não foi possível guardar todas as alterações. Tente novamente.', 'Could not save all changes. Please try again.', 'No se pudieron guardar todos los cambios. Inténtalo de nuevo.'],
  ['Dashboard.settings.nameRequired', 'O nome é obrigatório.', 'Name is required.', 'El nombre es obligatorio.'],
  ['Dashboard.settings.maintenanceError', 'Não foi possível alterar o modo de manutenção.', 'Could not change maintenance mode.', 'No se pudo cambiar el modo de mantenimiento.'],
  ['Dashboard.notifications.panel.loadError', 'Não foi possível carregar as notificações.', 'Could not load notifications.', 'No se pudieron cargar las notificaciones.'],
  ['Dashboard.notifications.panel.markReadError', 'Não foi possível marcar como lida.', 'Could not mark as read.', 'No se pudo marcar como leída.'],
  ['Dashboard.notifications.list.markReadError', 'Não foi possível marcar como lida.', 'Could not mark as read.', 'No se pudo marcar como leída.'],
  ['Dashboard.notifications.prefs.loadError', 'Não foi possível carregar as preferências.', 'Could not load preferences.', 'No se pudieron cargar las preferencias.'],
  ['Dashboard.notifications.prefs.saveError', 'Não foi possível guardar a preferência.', 'Could not save the preference.', 'No se pudo guardar la preferencia.'],
  ['Dashboard.notifications.prefs.close', 'Fechar', 'Close', 'Cerrar'],
  ['Layout.Dashboard.topbar.unreadErrorTitle', 'Notificações indisponíveis', 'Notifications unavailable', 'Notificaciones no disponibles'],
  ['Layout.Dashboard.topbar.unreadErrorDescription', 'Não foi possível atualizar o contador de notificações.', 'Could not refresh the notification counter.', 'No se pudo actualizar el contador de notificaciones.'],
  // L7 — silent failures
  ['Dashboard.common.bookingStatus.checkedIn', 'Check-in feito', 'Checked in', 'Check-in realizado'],
  ['Dashboard.booking.checkIn.confirmError', 'Não foi possível fazer o check-in.', 'Could not complete check-in.', 'No se pudo completar el check-in.'],
  ['Dashboard.booking.table.updateError', 'Não foi possível atualizar a reserva.', 'Could not update the reservation.', 'No se pudo actualizar la reserva.'],
  ['Dashboard.clients.loadError', 'Não foi possível carregar os clientes.', 'Could not load clients.', 'No se pudieron cargar los clientes.'],
  ['Dashboard.analytics.loadError', 'Não foi possível carregar as estatísticas.', 'Could not load analytics.', 'No se pudieron cargar las estadísticas.'],
  ['Dashboard.calendar.ical.copyError', 'Não foi possível copiar o link.', 'Could not copy the link.', 'No se pudo copiar el enlace.'],
  ['Dashboard.calendar.ical.copyErrorHint', 'O link ficou selecionado: copie-o manualmente.', 'The link is selected: copy it manually.', 'El enlace quedó seleccionado: cópielo manualmente.'],
  ['Dashboard.calendar.ical.syncError', 'Não foi possível sincronizar o calendário.', 'Could not sync the calendar.', 'No se pudo sincronizar el calendario.'],
  ['Dashboard.calendar.ical.removeError', 'Não foi possível remover o calendário.', 'Could not remove the calendar.', 'No se pudo eliminar el calendario.'],
  ['Dashboard.calendar.ical.removeErrorFallback', 'Erro ao remover o calendário.', 'Error removing the calendar.', 'Error al eliminar el calendario.'],
  ['Dashboard.notifications.push.subscribeError', 'Não foi possível ativar as notificações.', 'Could not enable notifications.', 'No se pudieron activar las notificaciones.'],
  ['Dashboard.notifications.push.subscribeErrorFallback', 'Erro ao guardar a subscrição.', 'Error saving the subscription.', 'Error al guardar la suscripción.'],
  ['Dashboard.notifications.push.unsubscribeError', 'Não foi possível desativar as notificações.', 'Could not disable notifications.', 'No se pudieron desactivar las notificaciones.'],
  ['Dashboard.notifications.push.unsubscribeErrorFallback', 'Erro ao remover a subscrição.', 'Error removing the subscription.', 'Error al eliminar la suscripción.'],
  // L9 — dashboard boundaries, pagination, export
  ['Dashboard.error.title', 'Algo correu mal', 'Something went wrong', 'Algo salió mal'],
  ['Dashboard.error.description', 'Não foi possível carregar esta página. Tente novamente.', "We couldn't load this page. Try again.", 'No pudimos cargar esta página. Inténtalo de nuevo.'],
  ['Dashboard.error.retry', 'Tentar novamente', 'Try again', 'Reintentar'],
  ['Dashboard.error.reference', 'Referência: {digest}', 'Reference: {digest}', 'Referencia: {digest}'],
  ['Dashboard.notifications.list.loadMore', 'Carregar mais', 'Load more', 'Cargar más'],
  ['Dashboard.notifications.list.loadingMore', 'A carregar…', 'Loading…', 'Cargando…'],
  ['Dashboard.notifications.list.loadMoreError', 'Não foi possível carregar mais notificações.', "Couldn't load more notifications.", 'No se pudieron cargar más notificaciones.'],
  ['Dashboard.coupons.toggleErrorTitle', 'Não foi possível atualizar o cupão', "Couldn't update the coupon", 'No se pudo actualizar el cupón'],
  ['Dashboard.coupons.toggleErrorFallback', 'O estado do cupão não foi alterado.', 'The coupon status was not changed.', 'El estado del cupón no cambió.'],
  ['Dashboard.pricing.errors.deleteSeason', 'Erro ao eliminar a época.', 'Error deleting season.', 'Error al eliminar la temporada.'],
  ['Dashboard.pricing.errors.deleteRule', 'Erro ao remover a regra.', 'Error removing rule.', 'Error al quitar la regla.'],
  ['Dashboard.analytics.exporting', 'A exportar…', 'Exporting…', 'Exportando…'],
  ['Dashboard.analytics.exportError', 'Não foi possível exportar o relatório', "Couldn't export the report", 'No se pudo exportar el informe'],
  // T9 / T4b part C — emails, guest checkout, a11y labels, block reasons
  ['Emails.bookingConfirmation.discount', 'Desconto: -{amount}', 'Discount: -{amount}', 'Descuento: -{amount}'],
  ['Guest.checkout.paymentInProgressTitle', 'O pagamento está a ser processado', 'Payment is being processed', 'El pago se está procesando'],
  ['Guest.checkout.paymentInProgressBody', 'Já recebemos um pagamento para esta reserva e estamos a confirmá-lo. Receberá um email de confirmação em breve. Também pode consultar a reserva na área do hóspede.', 'We already received a payment for this booking and are confirming it. You\'ll get a confirmation email shortly. You can also check your booking in the guest area.', 'Ya recibimos un pago para esta reserva y lo estamos confirmando. Recibirás un correo de confirmación en breve. También puedes consultar la reserva en el área de huéspedes.'],
  ['Guest.checkout.paymentInProgressLogin', 'Ir para o acesso de hóspede', 'Go to guest login', 'Ir al acceso de huéspedes'],
  ['Guest.checkout.errorBelowMinimum', 'Com este cupão o valor a pagar ficaria abaixo de 0,50 €. Remova o cupão ou contacte-nos para concluir a reserva.', 'The amount to pay would be below €0.50. Remove the coupon or contact us to complete this booking.', 'Con este cupón el importe a pagar quedaría por debajo de 0,50 €. Quita el cupón o contáctanos para completar la reserva.'],
  ['Guest.checkout.errorCouponConflict', 'Este cupão não pode ser aplicado a esta reserva (já aplicado ou já não disponível).', 'This coupon can\'t be applied to this booking (already applied or no longer available).', 'Este cupón no se puede aplicar a esta reserva (ya aplicado o ya no disponible).'],
  ['Dashboard.home.viewBooking', 'Ver reserva', 'View booking', 'Ver reserva'],
  ['Dashboard.clients.previousPage', 'Página anterior', 'Previous page', 'Página anterior'],
  ['Dashboard.clients.nextPage', 'Página seguinte', 'Next page', 'Página siguiente'],
  ['Dashboard.calendar.reasons.owner_use', 'Uso pessoal', 'Personal use', 'Uso personal'],
]

describe('required dashboard-hardening keys', () => {
  it.each(REQUIRED)('%s is present with the approved text in pt, en and es', (key, ptText, enText, esText) => {
    expect(flat.pt[key]).toBe(ptText)
    expect(flat.en[key]).toBe(enText)
    expect(flat.es[key]).toBe(esText)
  })
})

const REMOVED = [
  'Dashboard.settings.smsTitle',
  'Dashboard.settings.smsDesc',
  'Dashboard.settings.securityTitle',
  'Dashboard.settings.twoFaTitle',
  'Dashboard.settings.twoFaDesc',
  'Dashboard.settings.twoFaAction',
  'Dashboard.settings.sessionTitle',
  'Dashboard.settings.session30',
  'Dashboard.settings.session1h',
  'Dashboard.settings.sessionNever',
  'Dashboard.settings.darkModeTitle',
  'Dashboard.settings.darkModeDesc',
  'Dashboard.settings.pushTitle',
  'Dashboard.settings.pushDesc',
  'Dashboard.settings.comingSoon',
  'Dashboard.analytics.comingSoon',
]

describe('unused keys', () => {
  it.each(REMOVED)('%s is gone from every catalog', (key) => {
    expect(key in flat.pt).toBe(false)
    expect(key in flat.en).toBe(false)
    expect(key in flat.es).toBe(false)
  })
})
