export const templateColumns = ['Название услуги', 'Цена', 'Валюта'] as const

export const templateRows = [
  ['Чистка ковриков', '1500,50', 'RUB'],
  ['Химчистка', '8000–12000', 'RUB'],
  ['Озонация', 'по запросу', 'RUB'],
] as const

export const templateUrl = `${import.meta.env.BASE_URL}templates/service-price-list.xlsx`
