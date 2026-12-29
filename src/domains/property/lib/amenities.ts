import type { Locale } from '@/i18n/config'

export const PROPERTY_SERVICES = {
  CONDICOES_GERAIS: {
    label: { pt: 'Condições Gerais', en: 'General conditions', es: 'Condiciones generales' },
    services: [
      { key: 'agua_quente', label: { pt: 'Água quente', en: 'Hot water', es: 'Agua caliente' } },
      { key: 'estacionamento_rua', label: { pt: 'Estacionamento na rua', en: 'Street parking', es: 'Aparcamiento en la calle' } },
      { key: 'estacionamento_privado', label: { pt: 'Estacionamento privado', en: 'Private parking', es: 'Aparcamiento privado' } },
      { key: 'elevador', label: { pt: 'Elevador', en: 'Elevator', es: 'Ascensor' } },
      { key: 'varanda', label: { pt: 'Varanda', en: 'Balcony', es: 'Balcón' } },
      { key: 'aquecimento', label: { pt: 'Aquecimento', en: 'Heating', es: 'Calefacción' } },
      { key: 'champo', label: { pt: 'Champô', en: 'Shampoo', es: 'Champú' } },
      { key: 'climatizacao', label: { pt: 'Climatização', en: 'Climate control', es: 'Climatización' } },
      { key: 'internet', label: { pt: 'Router de Internet', en: 'Internet router', es: 'Router de Internet' } },
      { key: 'maquina_lavar', label: { pt: 'Máquina de lavar', en: 'Washing machine', es: 'Lavadora' } },
      { key: 'maquina_louca', label: { pt: 'Máquina de lavar loiça', en: 'Dishwasher', es: 'Lavavajillas' } },
      { key: 'limpeza_prof', label: { pt: 'Limpeza profissional', en: 'Professional cleaning', es: 'Limpieza profesional' } },
      { key: 'checkin_contactless', label: { pt: 'Check-in sem contacto', en: 'Contactless check-in', es: 'Check-in sin contacto' } },
      { key: 'ferro_passar', label: { pt: 'Ferro e tábua de engomar', en: 'Iron and ironing board', es: 'Plancha y tabla de planchar' } },
      { key: 'proibido_fumar', label: { pt: 'Proibido fumar', en: 'No smoking', es: 'Prohibido fumar' } },
      { key: 'secador', label: { pt: 'Secador de cabelo', en: 'Hair dryer', es: 'Secador de pelo' } },
      { key: 'estendal', label: { pt: 'Estendal de roupa', en: 'Clothes drying rack', es: 'Tendedero de ropa' } },
      { key: 'wifi', label: { pt: 'WiFi', en: 'WiFi', es: 'WiFi' } },
      { key: 'ar_condicionado', label: { pt: 'Ar condicionado', en: 'Air conditioning', es: 'Aire acondicionado' } },
    ]
  },
  COZINHA: {
    label: { pt: 'Cozinha', en: 'Kitchen', es: 'Cocina' },
    services: [
      { key: 'cafeteira', label: { pt: 'Cafeteira', en: 'Coffee maker', es: 'Cafetera' } },
      { key: 'cozinha_equipada', label: { pt: 'Cozinha totalmente equipada', en: 'Fully equipped kitchen', es: 'Cocina totalmente equipada' } },
      { key: 'basicos_cozinha', label: { pt: 'Básicos de cozinha', en: 'Kitchen essentials', es: 'Básicos de cocina' } },
      { key: 'congelador', label: { pt: 'Congelador', en: 'Freezer', es: 'Congelador' } },
      { key: 'chaleira', label: { pt: 'Chaleira', en: 'Kettle', es: 'Hervidor' } },
      { key: 'mesa_jantar', label: { pt: 'Mesa de jantar', en: 'Dining table', es: 'Mesa de comedor' } },
      { key: 'microondas', label: { pt: 'Micro-ondas', en: 'Microwave', es: 'Microondas' } },
      { key: 'frigorifico', label: { pt: 'Frigorífico', en: 'Refrigerator', es: 'Frigorífico' } },
      { key: 'placa_cozinha', label: { pt: 'Placa de cozinha', en: 'Stovetop', es: 'Placa de cocina' } },
      { key: 'torradeira', label: { pt: 'Torradeira', en: 'Toaster', es: 'Tostadora' } },
    ]
  },
  QUARTO: {
    label: { pt: 'Quarto', en: 'Bedroom', es: 'Dormitorio' },
    services: [
      { key: 'cabides', label: { pt: 'Cabides', en: 'Hangers', es: 'Perchas' } },
      { key: 'toalhas_lencois', label: { pt: 'Toalhas e lençóis', en: 'Towels and linens', es: 'Toallas y ropa de cama' } },
    ]
  },
  CRIANCAS: {
    label: { pt: 'Crianças', en: 'Children', es: 'Niños' },
    services: [
      { key: 'apto_criancas', label: { pt: 'Apto para crianças (+2 anos)', en: 'Suitable for children (+2 years)', es: 'Apto para niños (+2 años)' } },
    ]
  },
  DESPORTO: {
    label: { pt: 'Desporto', en: 'Sports', es: 'Deporte' },
    services: [
      { key: 'ciclismo', label: { pt: 'Ciclismo', en: 'Cycling', es: 'Ciclismo' } },
      { key: 'caminhadas', label: { pt: 'Caminhadas', en: 'Hiking', es: 'Senderismo' } },
      { key: 'surf', label: { pt: 'Surf', en: 'Surf', es: 'Surf' } },
      { key: 'windsurf', label: { pt: 'Windsurf', en: 'Windsurf', es: 'Windsurf' } },
    ]
  },
  LAZER: {
    label: { pt: 'Lazer', en: 'Leisure', es: 'Ocio' },
    services: [
      { key: 'compras', label: { pt: 'Compras', en: 'Shopping', es: 'Compras' } },
      { key: 'museus', label: { pt: 'Museus', en: 'Museums', es: 'Museos' } },
      { key: 'tv', label: { pt: 'TV', en: 'TV', es: 'TV' } },
    ]
  }
}

export const AMENITY_TO_SERVICE_KEY: Record<string, string> = {
  'WiFi': 'wifi',
  'Air conditioning': 'ar_condicionado',
  'Heating': 'aquecimento',
  'Washing machine': 'maquina_lavar',
  'Dishwasher': 'maquina_louca',
  'Full kitchen': 'cozinha_equipada',
  'Refrigerator': 'frigorifico',
  'Microwave': 'microondas',
  'Coffee maker': 'cafeteira',
  'Hair dryer': 'secador',
  'Smart TV': 'tv',
  'Netflix': 'tv',
  'Free parking': 'estacionamento_privado',
  'Private pool': 'piscina',
  'Garden': 'jardim',
  'Terrace': 'varanda',
  'BBQ grill': 'basicos_cozinha',
  'Linens provided': 'toalhas_lencois',
  'Iron': 'ferro_passar',
  'Smoke detector': 'wifi',
  'Hot water': 'agua_quente',
}

/**
 * Display labels for the `Amenity.name` values stored in the DB (English).
 * Public pages translate them; unknown names fall back to the raw DB value so
 * nothing is invented.
 */
export const AMENITY_LABELS: Readonly<Record<string, Readonly<Record<Locale, string>>>> = {
  'Air conditioning': { pt: 'Ar condicionado', en: 'Air conditioning', es: 'Aire acondicionado' },
  'BBQ grill': { pt: 'Churrasqueira', en: 'BBQ grill', es: 'Barbacoa' },
  'Bathtub': { pt: 'Banheira', en: 'Bathtub', es: 'Bañera' },
  'Coffee maker': { pt: 'Cafeteira', en: 'Coffee maker', es: 'Cafetera' },
  'Dishwasher': { pt: 'Máquina de lavar loiça', en: 'Dishwasher', es: 'Lavavajillas' },
  'Fire extinguisher': { pt: 'Extintor', en: 'Fire extinguisher', es: 'Extintor' },
  'First aid kit': { pt: 'Kit de primeiros socorros', en: 'First aid kit', es: 'Botiquín de primeros auxilios' },
  'Free parking': { pt: 'Estacionamento gratuito', en: 'Free parking', es: 'Aparcamiento gratuito' },
  'Full kitchen': { pt: 'Cozinha totalmente equipada', en: 'Full kitchen', es: 'Cocina totalmente equipada' },
  'Garden': { pt: 'Jardim', en: 'Garden', es: 'Jardín' },
  'Hair dryer': { pt: 'Secador de cabelo', en: 'Hair dryer', es: 'Secador de pelo' },
  'Heating': { pt: 'Aquecimento', en: 'Heating', es: 'Calefacción' },
  'Hot water': { pt: 'Água quente', en: 'Hot water', es: 'Agua caliente' },
  'Iron': { pt: 'Ferro de engomar', en: 'Iron', es: 'Plancha' },
  'Linens provided': { pt: 'Roupa de cama e banho', en: 'Linens provided', es: 'Ropa de cama y toallas' },
  'Microwave': { pt: 'Micro-ondas', en: 'Microwave', es: 'Microondas' },
  'Netflix': { pt: 'Netflix', en: 'Netflix', es: 'Netflix' },
  'Private pool': { pt: 'Piscina privada', en: 'Private pool', es: 'Piscina privada' },
  'Refrigerator': { pt: 'Frigorífico', en: 'Refrigerator', es: 'Frigorífico' },
  'Smart TV': { pt: 'Smart TV', en: 'Smart TV', es: 'Smart TV' },
  'Smoke detector': { pt: 'Detetor de fumo', en: 'Smoke detector', es: 'Detector de humo' },
  'Terrace': { pt: 'Terraço', en: 'Terrace', es: 'Terraza' },
  'Wardrobe': { pt: 'Roupeiro', en: 'Wardrobe', es: 'Armario' },
  'Washing machine': { pt: 'Máquina de lavar', en: 'Washing machine', es: 'Lavadora' },
  'WiFi': { pt: 'WiFi', en: 'WiFi', es: 'WiFi' },
}

/** Translated label for a stored `Amenity.name`, or the raw value when unknown. */
export function amenityLabel(name: string, locale: Locale): string {
  return AMENITY_LABELS[name]?.[locale] ?? name
}
