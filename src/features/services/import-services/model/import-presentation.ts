import type { Schema } from '@/shared/api'
import { formatPriceRange } from '@/entities/service'
import type { ImportPreview } from '../api/import-api'
import type {
  ServiceImportChoiceField,
  ServiceImportPlan,
  ServiceImportRow,
  ServiceImportSelection,
} from './presentation'

type Selection = Schema<'ImportSelectionRequired'>
type Price = Schema<'ImportPrice'>
type PriceRow = Pick<Schema<'ImportChange'>, 'row' | 'name' | 'currency' | 'before' | 'after'>
type ImportSource = Schema<'ImportSource'>

const sourceLabel = (source: ImportSource) =>
  source.format === 'CSV' ? 'CSV' : `Лист «${source.sheet.name}»`

function price(value: Price, currency: string) {
  return formatPriceRange(value.priceFrom, value.priceTo, currency)
}

function priceRow(row: PriceRow, action: string, tone: ServiceImportRow['tone']): ServiceImportRow {
  return {
    rowNumber: row.row,
    name: row.name,
    price: price(row.after, row.currency),
    action,
    tone,
    ...(row.before ? { previousPrice: price(row.before, row.currency) } : {}),
  }
}

export function presentPreview(preview: ImportPreview, fresh: boolean): ServiceImportPlan {
  const { summary, localCopiesByName } = preview
  const counts = [
    { label: 'Добавим', value: summary.create },
    { label: 'Обновим', value: summary.update },
    { label: 'Без изменений / пропущено', value: summary.skipped },
    { label: 'Ошибки', value: summary.error },
  ]
  return {
    kind: preview.state === 'NO_CHANGES' ? 'no-changes' : fresh ? 'fresh' : 'preview',
    source: sourceLabel(preview.source),
    ...(fresh ? { fresh: true } : {}),
    counts,
    confirmationCounts: counts.slice(0, 2),
    canConfirm: preview.state === 'READY',
    ...(preview.issues[0]
      ? {
          issue: {
            title:
              preview.state === 'INVALID'
                ? 'Исправьте прайс и проверьте заново'
                : 'Проверьте замечания',
            description: preview.issues[0].message,
          },
        }
      : {}),
    rows: preview.rows.map((row) => {
      if (row.action === 'ERROR') {
        return {
          rowNumber: row.row,
          name: row.name ?? '—',
          price: '—',
          action: 'Ошибка',
          tone: 'danger',
          issues: row.issues.map((issue) => ({
            location: [issue.sheet, issue.cell ?? issue.header].filter(Boolean).join(' · '),
            description: issue.message,
          })),
        }
      }
      if (row.action === 'DUPLICATE') {
        return {
          rowNumber: row.row,
          name: row.name ?? '—',
          price: '—',
          action: 'Пропустим',
          tone: 'neutral',
          detail: `Повтор строки ${row.duplicateOfRow}`,
        }
      }
      const labels = { CREATE: 'Добавим', UPDATE: 'Обновим', UNCHANGED: 'Без изменений' }
      const mapped = priceRow(
        { ...row, before: 'before' in row ? row.before : null },
        labels[row.action],
        row.action === 'UNCHANGED' ? 'neutral' : 'success',
      )
      const copies = row.localCopiesKey ? localCopiesByName[row.localCopiesKey] : undefined
      if (copies?.length) {
        mapped.detail = `Версии отдельных точек не изменятся: ${copies
          .map((copy) => `${copy.locationName} · ${price(copy.price, copy.currency)}`)
          .join(', ')}`
      }
      return mapped
    }),
  }
}

export function presentResult(result: Schema<'ImportResult'>): ServiceImportPlan {
  return {
    kind: 'result',
    source: result.source.sheetName ? `Лист «${result.source.sheetName}»` : result.source.format,
    counts: resultCounts(result),
    rows: result.changes.map((row) => ({
      ...priceRow(row, row.action === 'CREATE' ? 'Добавлено' : 'Обновлено', 'success'),
      detail: 'Все точки',
    })),
  }
}

export function resultCounts(result: { created: number; updated: number; skipped?: number }) {
  return [
    { label: 'Добавлено', value: result.created },
    { label: 'Обновлено', value: result.updated },
    ...(result.skipped === undefined
      ? []
      : [{ label: 'Без изменений / пропущено', value: result.skipped }]),
  ]
}

const encodings = { UTF_8: 'UTF-8', WINDOWS_1251: 'Windows-1251' }
const delimiters = { SEMICOLON: 'Точка с запятой', COMMA: 'Запятая', TAB: 'Табуляция' }
const columnLabels = { NAME: 'Название услуги', PRICE: 'Цена', CURRENCY: 'Валюта' }

export function presentSelection(response: Selection): ServiceImportSelection {
  const choice = response.choice
  let field: ServiceImportChoiceField
  if (choice.field === 'SHEET') {
    field = {
      name: 'SHEET',
      label: 'Лист',
      options: choice.sheets.map((sheet) => ({ value: sheet.id, label: sheet.name })),
    }
  } else if (choice.field === 'CSV_DIALECT') {
    field = {
      name: 'CSV_DIALECT',
      label: 'Кодировка и разделитель',
      options: choice.dialects.map((dialect, index) => ({
        value: String(index),
        label: `${encodings[dialect.encoding]} · ${delimiters[dialect.delimiter]}`,
      })),
    }
  } else {
    field = {
      name: choice.field,
      label: columnLabels[choice.field],
      options: choice.columns.map((column) => ({
        value: String(column.column),
        label: column.header || `Колонка ${column.column}`,
      })),
    }
    if (choice.field === 'CURRENCY' && choice.allowOmit) {
      field.options.push({ value: 'omit', label: 'Пропустить колонку валюты' })
    }
  }
  return {
    kind: 'selection',
    title:
      choice.field === 'SHEET'
        ? 'Выберите лист'
        : choice.field === 'CSV_DIALECT'
          ? 'Уточните параметры CSV'
          : 'Уточните колонки',
    source: response.format,
    description: 'Укажите, как прочитать прайс, и запустите проверку.',
    fields: [field],
  }
}

export function nextSelection(
  response: Selection,
  values: Readonly<Record<string, string>>,
  previous?: Schema<'ImportSelection'>,
): Schema<'ImportSelection'> | undefined {
  const choice = response.choice
  const selected = values[choice.field]
  if (!selected) return undefined
  const selectionToken = response.selectionToken
  if (choice.field === 'SHEET') return { selectionToken, sheetId: selected }
  if (choice.field === 'CSV_DIALECT') {
    const csv = choice.dialects[Number(selected)]
    return csv ? { selectionToken, csv } : undefined
  }
  const column = choice.field.toLowerCase()
  return {
    ...previous,
    selectionToken,
    columns: { ...previous?.columns, [column]: selected === 'omit' ? null : Number(selected) },
  }
}
