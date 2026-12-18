/**
 * DB room names and bedsList are stored in Portuguese; these maps translate the
 * known seeded values to `Rooms.names.*` / `Rooms.beds.*` i18n keys. Unknown
 * values fall back to the raw DB text so the page keeps rendering.
 */

export const ROOM_NAME_KEYS: Readonly<Record<string, string>> = {
  'Casa completa': 'whole',
  'Quarto 1': 'room1',
  'Quarto 2': 'room2',
  'Quarto 3': 'room3',
  'Quarto 4': 'room4',
}

export const BEDS_KEYS: Readonly<Record<string, string>> = {
  '1 cama de casal': 'double',
  '2 camas de solteiro': 'twin',
  '1 cama de casal + 3 quartos com 2 camas de solteiro': 'whole',
}

export function roomNameKey(name: string): string | undefined {
  return ROOM_NAME_KEYS[name]
}

export function bedsKey(bedsList: string | null | undefined): string | undefined {
  return bedsList ? BEDS_KEYS[bedsList] : undefined
}
